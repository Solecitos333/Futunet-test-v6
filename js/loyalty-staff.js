/**
 * Futunet Fidelidad — panel de caja dentro de Facturación.
 * Escanear/buscar tarjeta, registrar visitas, canjear premios, vincular con el cliente
 * de facturación y (administradores) configurar puntos, niveles y premios.
 * También otorga los puntos de pago a tiempo cuando Facturación registra un cobro.
 */
window.FutunetLoyaltyStaff = (function () {
  'use strict';

  const Service = window.FutunetLoyalty;
  const Core = window.FutunetLoyaltyCore;
  const ADMIN_ROLES = ['superadmin', 'admin', 'futunetsrl_admin', 'erp_admin'];

  let enabledTenant = false;
  let isAdmin = false;
  let companyCode = '';
  let prefix = '';
  let currentMember = null;
  let lookupSeq = 0;
  let clientsCache = null;
  let cameraStream = null;
  let cameraTimer = null;
  let initialized = false;

  function $(id) { return document.getElementById(id); }
  const HTML_ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  function escapeHTML(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, char => HTML_ESCAPES[char]);
  }
  function formatPoints(value) {
    return Number(value || 0).toLocaleString('es-DO');
  }
  function formatDateTime(value) {
    const date = value && value.toDate ? value.toDate() : null;
    return date ? date.toLocaleString('es-DO', { dateStyle: 'medium', timeStyle: 'short' }) : 'Ahora';
  }
  function notify(message, type) {
    if (window.ERPBilling && typeof window.ERPBilling.showToast === 'function') {
      window.ERPBilling.showToast(message, type || 'info');
    } else {
      console.info(message);
    }
  }
  async function confirmAction(message, options) {
    if (window.ERPBilling && typeof window.ERPBilling.confirmAction === 'function') {
      return window.ERPBilling.confirmAction(message, options || {});
    }
    return window.confirm(message);
  }
  function refreshIcons() { if (window.lucide) window.lucide.createIcons(); }
  function userRoles(userData) {
    const roles = Array.isArray(userData && userData.roles) ? userData.roles.slice() : [];
    if (userData && userData.role) roles.push(userData.role);
    return roles;
  }

  function init(userData) {
    if (initialized) return;
    initialized = true;
    companyCode = window.ERPBillingCore.resolveCompanyCode(userData, localStorage.getItem('active_company_code') || 'CREATICOS');
    prefix = companyCode === 'CREATICOS' ? 'creaticos' : 'futunet';
    enabledTenant = companyCode === 'FUTUNETSRL';
    isAdmin = userRoles(userData).some(role => ADMIN_ROLES.includes(role));

    const nav = document.querySelector('[data-nav="loyalty"]');
    if (nav) {
      nav.hidden = !enabledTenant;
      if (!enabledTenant) nav.dataset.accessAllowed = 'false';
    }
    if (!enabledTenant) return;

    const form = $('loyalty-scan-form');
    if (form) form.addEventListener('submit', event => { event.preventDefault(); lookup($('loyalty-card-input').value); });
    const cameraBtn = $('loyalty-camera-btn');
    if (cameraBtn) {
      cameraBtn.hidden = !('BarcodeDetector' in window) || !navigator.mediaDevices;
      cameraBtn.addEventListener('click', startCamera);
    }
    const stopBtn = $('loyalty-camera-stop');
    if (stopBtn) stopBtn.addEventListener('click', stopCamera);
    const memberBox = $('loyalty-member');
    if (memberBox) {
      memberBox.addEventListener('click', onMemberClick);
      memberBox.addEventListener('submit', onMemberSubmit);
      memberBox.addEventListener('input', onMemberInput);
    }
    const settingsForm = $('loyalty-settings-form');
    if (settingsForm) {
      settingsForm.addEventListener('submit', saveSettings);
      settingsForm.addEventListener('click', onSettingsClick);
    }
    const adminSection = $('loyalty-admin-section');
    if (adminSection) adminSection.hidden = !isAdmin;

    document.addEventListener('futunet:invoices-paid', onInvoicesPaid);
    document.querySelectorAll('[data-nav]').forEach(item => {
      if (item.getAttribute('data-nav') !== 'loyalty') item.addEventListener('click', stopCamera);
    });
  }

  async function load() {
    if (!enabledTenant) return;
    const settings = await Service.loadSettings(true);
    renderRules(settings);
    if (isAdmin) renderSettingsForm(settings);
    const input = $('loyalty-card-input');
    if (input) input.focus();
  }

  function renderRules(settings) {
    const box = $('loyalty-rules-summary');
    if (!box) return;
    const pending = settings.saved ? '' : '<span class="loyalty-rules-warning">Falta activar: un administrador debe pulsar «Guardar configuración» abajo para que los puntos empiecen a sumar.</span>';
    box.innerHTML = pending + (settings.enabled
      ? `<span><strong>+${formatPoints(settings.pointsOnTimeInvoice)}</strong> factura pagada a tiempo</span>
         <span><strong>+${formatPoints(settings.pointsOnTimeInternet)}</strong> mensualidad de internet a tiempo</span>
         <span><strong>+${formatPoints(settings.pointsPerVisit)}</strong> por visita (una al día)</span>`
      : '<span>El programa está desactivado.</span>');
  }

  // ─── Búsqueda y cámara ───
  // Cada búsqueda invalida las anteriores: un resultado lento nunca reemplaza al más reciente.
  async function lookup(rawValue) {
    const result = $('loyalty-member');
    const seq = ++lookupSeq;
    currentMember = null;
    if (result) {
      result.dataset.memberUid = '';
      result.innerHTML = '<div class="erp-empty-state">Buscando tarjeta…</div>';
    }
    try {
      const member = await Service.findMemberByCard(rawValue);
      if (seq !== lookupSeq) return;
      currentMember = member;
      $('loyalty-card-input').value = member.cardNumber;
      await renderMember(seq);
    } catch (error) {
      if (seq !== lookupSeq) return;
      currentMember = null;
      if (result) result.innerHTML = `<div class="erp-empty-state">${escapeHTML(error.message)}</div>`;
    }
  }

  async function startCamera() {
    const wrap = $('loyalty-camera-wrap');
    const video = $('loyalty-camera-video');
    if (!wrap || !video) return;
    try {
      const detector = new window.BarcodeDetector({ formats: ['code_128', 'qr_code'] });
      cameraStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      video.srcObject = cameraStream;
      await video.play();
      wrap.hidden = false;
      cameraTimer = setInterval(async () => {
        try {
          const codes = await detector.detect(video);
          const match = codes.map(code => Core.normalizeCardNumber(code.rawValue)).find(Boolean);
          if (match) {
            stopCamera();
            lookup(match);
          }
        } catch (error) { /* cuadro sin código: seguir intentando */ }
      }, 350);
    } catch (error) {
      stopCamera();
      notify('No se pudo abrir la cámara. Escribe el número de la tarjeta o usa un lector.', 'warning');
    }
  }

  function stopCamera() {
    if (cameraTimer) clearInterval(cameraTimer);
    cameraTimer = null;
    if (cameraStream) cameraStream.getTracks().forEach(track => track.stop());
    cameraStream = null;
    const wrap = $('loyalty-camera-wrap');
    if (wrap) wrap.hidden = true;
  }

  // ─── Ficha del cliente ───
  async function linkedClientName(member) {
    if (!member.billingClientId) return '';
    const clients = await loadClients();
    const client = clients.find(item => item.id === member.billingClientId);
    return client ? client.name : 'Cliente de facturación';
  }

  async function renderMember(seq) {
    const box = $('loyalty-member');
    if (!box || !currentMember) return;
    const renderSeq = seq || lookupSeq;
    const member = currentMember;
    const settings = await Service.loadSettings();
    const tier = Core.tierFor(member.lifetimePoints, settings.tiers);
    const [linkedName, movements] = await Promise.all([
      linkedClientName(member).catch(() => ''),
      Service.listTransactions(member.uid, 10).catch(() => [])
    ]);

    const rewards = settings.rewards.filter(reward => reward.active).map(reward => {
      const ok = Core.canRedeem(member.points, reward);
      return `<li class="loyalty-reward-row">
        <div><strong>${escapeHTML(reward.name)}</strong><span>${formatPoints(reward.cost)} puntos</span></div>
        <button type="button" class="admin-btn ${ok ? 'admin-btn-primary' : 'admin-btn-secondary'}" data-loyalty-redeem="${escapeHTML(reward.id)}" ${ok ? '' : 'disabled'}>${ok ? 'Canjear' : `Faltan ${formatPoints(reward.cost - member.points)}`}</button>
      </li>`;
    }).join('') || '<li class="loyalty-muted">No hay premios activos.</li>';

    const history = movements.map(item => `<tr>
        <td>${escapeHTML(formatDateTime(item.createdAt))}</td>
        <td>${escapeHTML(item.reason || Core.describeTransaction(item.type))}</td>
        <td class="${item.points < 0 ? 'loyalty-negative' : 'loyalty-positive'}">${item.points > 0 ? '+' : ''}${formatPoints(item.points)}</td>
        <td>${formatPoints(item.balanceAfter)}</td>
      </tr>`).join('') || '<tr><td colspan="4" class="loyalty-muted">Sin movimientos todavía.</td></tr>';

    // Otra búsqueda empezó mientras se cargaba esta ficha: descartarla.
    if (renderSeq !== lookupSeq || !currentMember || currentMember.uid !== member.uid) return;
    box.dataset.memberUid = member.uid;
    box.innerHTML = `
      <div class="loyalty-staff-grid">
        <section class="admin-table-card loyalty-staff-card">
          <div class="loyalty-staff-head">
            <div>
              <h2>${escapeHTML(member.displayName)}</h2>
              <p>${escapeHTML(member.email || 'Sin correo')} · <code>${escapeHTML(member.cardNumber)}</code></p>
            </div>
            <span class="loyalty-tier-badge" data-tier="${escapeHTML(tier.current.id)}">${escapeHTML(tier.current.name)}</span>
          </div>
          <div class="loyalty-balance"><strong>${formatPoints(member.points)}</strong><span>puntos disponibles</span></div>
          <p class="loyalty-muted">${tier.next ? `${formatPoints(tier.pointsToNext)} puntos para nivel ${escapeHTML(tier.next.name)}` : 'Nivel máximo alcanzado'} · ${formatPoints(member.lifetimePoints)} acumulados</p>
          <button type="button" class="admin-btn admin-btn-primary loyalty-visit-btn" data-loyalty-action="visit" ${settings.enabled && settings.pointsPerVisit ? '' : 'disabled'}>
            <i data-lucide="store"></i>Registrar visita (+${formatPoints(settings.pointsPerVisit)})
          </button>
          <div class="loyalty-link-box">
            <h3>Cliente de facturación</h3>
            ${linkedName
              ? `<p>Vinculado a <strong>${escapeHTML(linkedName)}</strong>. Sus facturas saldadas a tiempo suman puntos.</p>`
              : '<p class="loyalty-muted">Sin vincular: sus facturas pagadas a tiempo todavía no suman puntos.</p>'}
            <label class="form-label" for="loyalty-client-search">${linkedName ? 'Cambiar vínculo' : 'Vincular con cliente'}</label>
            <input id="loyalty-client-search" class="form-input" type="search" placeholder="Nombre, RNC/cédula o teléfono" autocomplete="off">
            <ul class="loyalty-client-results" id="loyalty-client-results"></ul>
          </div>
        </section>
        <section class="admin-table-card loyalty-staff-card">
          <h3>Premios</h3>
          <ul class="loyalty-reward-list">${rewards}</ul>
          ${isAdmin ? `<form class="loyalty-adjust-form" id="loyalty-adjust-form">
            <h3>Ajuste manual</h3>
            <div class="loyalty-adjust-fields">
              <input class="form-input" type="number" id="loyalty-adjust-points" step="1" placeholder="Puntos (+/-)" required>
              <input class="form-input" type="text" id="loyalty-adjust-reason" maxlength="150" placeholder="Motivo" required>
              <button type="submit" class="admin-btn admin-btn-secondary">Aplicar</button>
            </div>
          </form>` : ''}
        </section>
      </div>
      <section class="admin-table-card loyalty-staff-card">
        <h3>Últimos movimientos</h3>
        <div class="erp-table-scroll"><table class="admin-table"><thead><tr><th>Fecha</th><th>Detalle</th><th>Puntos</th><th>Saldo</th></tr></thead><tbody>${history}</tbody></table></div>
      </section>`;
    refreshIcons();
  }

  async function reloadMember(uid) {
    const seq = lookupSeq;
    const fresh = await Service.getMember(uid);
    if (seq !== lookupSeq || !fresh) return;
    currentMember = fresh;
    await renderMember(seq);
  }

  /** El miembro de la ficha que el cajero está viendo, o null si cambió. */
  function displayedMember() {
    const box = $('loyalty-member');
    if (!box || !currentMember || box.dataset.memberUid !== currentMember.uid) return null;
    return currentMember;
  }

  async function onMemberClick(event) {
    const button = event.target.closest('button');
    const member = displayedMember();
    if (!button || !member || button.disabled) return;
    try {
      if (button.dataset.loyaltyAction === 'visit') {
        button.disabled = true;
        const result = await Service.registerVisit(member.uid);
        notify(`Visita registrada: +${formatPoints(result.points)} puntos para ${member.displayName}.`, 'success');
        await reloadMember(member.uid);
      } else if (button.dataset.loyaltyRedeem) {
        const settings = await Service.loadSettings();
        const reward = settings.rewards.find(item => item.id === button.dataset.loyaltyRedeem);
        if (!reward) return;
        const confirmed = await confirmAction(`¿Canjear "${reward.name}" por ${formatPoints(reward.cost)} puntos para ${member.displayName}? Entrega el premio después de confirmar.`, {
          title: 'Canjear premio', confirmLabel: 'Canjear'
        });
        if (!confirmed) return;
        button.disabled = true;
        await Service.redeem(member.uid, reward.id);
        notify(`Premio canjeado: ${reward.name}.`, 'success');
        await reloadMember(member.uid);
      } else if (button.dataset.loyaltyLink) {
        button.disabled = true;
        await Service.linkBillingClient(member.uid, `${prefix}_clients`, button.dataset.loyaltyLink, companyCode);
        clientsCache = null;
        notify('Tarjeta vinculada con el cliente de facturación.', 'success');
        await reloadMember(member.uid);
      }
    } catch (error) {
      button.disabled = false;
      notify(error.message || 'No se pudo completar la operación.', 'danger');
    }
  }

  async function onMemberSubmit(event) {
    if (event.target.id !== 'loyalty-adjust-form') return;
    event.preventDefault();
    const member = displayedMember();
    if (!member) return;
    const points = Math.trunc(Number($('loyalty-adjust-points').value));
    const reason = $('loyalty-adjust-reason').value;
    try {
      await Service.adjust(member.uid, points, reason);
      notify('Ajuste aplicado.', 'success');
      await reloadMember(member.uid);
    } catch (error) {
      notify(error.message || 'No se pudo aplicar el ajuste.', 'danger');
    }
  }

  async function loadClients() {
    if (clientsCache) return clientsCache;
    const snap = await window.FutunetFirebase.db.collection(`${prefix}_clients`).get();
    clientsCache = snap.docs.map(doc => Object.assign({ id: doc.id }, doc.data()));
    return clientsCache;
  }

  let searchTimer = null;
  function onMemberInput(event) {
    if (event.target.id !== 'loyalty-client-search') return;
    clearTimeout(searchTimer);
    const query = event.target.value.trim().toLowerCase();
    searchTimer = setTimeout(async () => {
      const list = $('loyalty-client-results');
      if (!list) return;
      if (query.length < 2) { list.innerHTML = ''; return; }
      const digits = query.replace(/\D/g, '');
      const clients = await loadClients().catch(() => []);
      const matches = clients.filter(client => {
        const name = String(client.name || '').toLowerCase();
        const rnc = String(client.rnc || '').replace(/\D/g, '');
        const phone = String(client.phone || '').replace(/\D/g, '');
        return name.includes(query) || (digits.length >= 3 && (rnc.includes(digits) || phone.includes(digits)));
      }).slice(0, 6);
      list.innerHTML = matches.map(client => `<li><button type="button" class="loyalty-client-option" data-loyalty-link="${escapeHTML(client.id)}">
          <strong>${escapeHTML(client.name)}</strong><span>${escapeHTML(client.rnc || client.phone || client.email || '')}${client.loyaltyCardNumber ? ` · ya tiene tarjeta ${escapeHTML(client.loyaltyCardNumber)}` : ''}</span>
        </button></li>`).join('') || '<li class="loyalty-muted">Sin coincidencias.</li>';
    }, 200);
  }

  // ─── Puntos por pagos a tiempo ───
  async function onInvoicesPaid(event) {
    const detail = event.detail || {};
    if (detail.companyCode !== 'FUTUNETSRL') return;
    for (const invoiceId of detail.invoiceIds || []) {
      try {
        const result = await Service.awardOnTimeInvoice({ companyCode: detail.companyCode, invoiceId });
        if (result && !result.skipped) {
          notify(`Fidelidad: +${formatPoints(result.points)} puntos para ${result.clientName || 'el cliente'} por pagar a tiempo.`, 'success');
        }
      } catch (error) {
        console.warn('Fidelidad: no se pudieron otorgar los puntos de la factura', invoiceId, error);
      }
    }
  }

  // ─── Configuración (administradores) ───
  function rewardRow(reward) {
    return `<div class="loyalty-setting-row" data-reward-row>
      <input class="form-input" type="text" maxlength="100" value="${escapeHTML(reward.name)}" placeholder="Nombre del premio" data-field="name" aria-label="Nombre del premio">
      <input class="form-input" type="number" min="1" step="1" value="${escapeHTML(reward.cost)}" placeholder="Puntos" data-field="cost" aria-label="Costo en puntos">
      <label class="loyalty-check"><input type="checkbox" data-field="active" ${reward.active ? 'checked' : ''}> Activo</label>
      <input type="hidden" data-field="id" value="${escapeHTML(reward.id)}">
      <button type="button" class="admin-btn admin-btn-secondary" data-remove-row aria-label="Quitar premio">Quitar</button>
    </div>`;
  }

  function tierRow(tier) {
    return `<div class="loyalty-setting-row loyalty-setting-row--tier" data-tier-row>
      <input class="form-input" type="text" maxlength="40" value="${escapeHTML(tier.name)}" data-field="name" aria-label="Nombre del nivel">
      <input class="form-input" type="number" min="0" step="1" value="${escapeHTML(tier.min)}" data-field="min" aria-label="Puntos acumulados mínimos">
      <button type="button" class="admin-btn admin-btn-secondary" data-remove-row aria-label="Quitar nivel">Quitar</button>
    </div>`;
  }

  function renderSettingsForm(settings) {
    $('loyalty-set-enabled').checked = settings.enabled;
    $('loyalty-set-invoice').value = settings.pointsOnTimeInvoice;
    $('loyalty-set-internet').value = settings.pointsOnTimeInternet;
    $('loyalty-set-visit').value = settings.pointsPerVisit;
    $('loyalty-tiers-list').innerHTML = settings.tiers.map(tierRow).join('');
    $('loyalty-rewards-list').innerHTML = settings.rewards.map(rewardRow).join('');
  }

  function onSettingsClick(event) {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.hasAttribute('data-remove-row')) {
      button.closest('.loyalty-setting-row').remove();
    } else if (button.id === 'loyalty-add-reward') {
      $('loyalty-rewards-list').insertAdjacentHTML('beforeend', rewardRow({ id: '', name: '', cost: 500, active: true }));
    } else if (button.id === 'loyalty-add-tier') {
      $('loyalty-tiers-list').insertAdjacentHTML('beforeend', tierRow({ name: '', min: 0 }));
    }
  }

  function readRows(selector, fields) {
    return Array.from(document.querySelectorAll(selector)).map(row => {
      const item = {};
      fields.forEach(field => {
        const input = row.querySelector(`[data-field="${field}"]`);
        if (!input) return;
        item[field] = input.type === 'checkbox' ? input.checked : input.value;
      });
      return item;
    });
  }

  async function saveSettings(event) {
    event.preventDefault();
    const button = event.target.querySelector('button[type="submit"]');
    if (button) button.disabled = true;
    try {
      const settings = await Service.saveSettings({
        enabled: $('loyalty-set-enabled').checked,
        pointsOnTimeInvoice: $('loyalty-set-invoice').value,
        pointsOnTimeInternet: $('loyalty-set-internet').value,
        pointsPerVisit: $('loyalty-set-visit').value,
        tiers: readRows('[data-tier-row]', ['name', 'min']),
        rewards: readRows('[data-reward-row]', ['id', 'name', 'cost', 'active'])
      });
      renderSettingsForm(settings);
      renderRules(settings);
      notify('Configuración de fidelidad guardada.', 'success');
      if (currentMember) await renderMember();
    } catch (error) {
      notify('No se pudo guardar la configuración: ' + (error.message || ''), 'danger');
    } finally {
      if (button) button.disabled = false;
    }
  }

  return { init, load, lookup, stopCamera };
})();
