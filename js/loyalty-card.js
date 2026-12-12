/**
 * Futunet Fidelidad — tarjeta del cliente en "Mi cuenta".
 * Muestra la tarjeta con su código de barras, los puntos, el nivel, los premios y el historial.
 */
(function () {
  'use strict';

  const Service = window.FutunetLoyalty;
  const Core = window.FutunetLoyaltyCore;
  if (!Service || !Core) return;

  const HTML_ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  function escapeHTML(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, char => HTML_ESCAPES[char]);
  }
  function formatPoints(value) { return Number(value || 0).toLocaleString('es-DO'); }
  function formatDate(value) {
    const date = value && value.toDate ? value.toDate() : null;
    return date ? date.toLocaleDateString('es-DO', { day: 'numeric', month: 'short', year: 'numeric' }) : 'Hoy';
  }
  function root() { return document.getElementById('loyalty-card-root'); }
  function refreshIcons() { if (window.lucide) window.lucide.createIcons(); }

  let loaded = false;
  let busy = false;

  function renderMessage(html) {
    const box = root();
    if (box) box.innerHTML = `<div class="up-empty">${html}</div>`;
  }

  function renderEnroll(settings, user) {
    const box = root();
    if (!box) return;
    const verified = user.emailVerified;
    box.innerHTML = `
      <div class="loyalty-enroll">
        <div class="loyalty-enroll__icon"><i data-lucide="award"></i></div>
        <h3>Tarjeta de fidelidad Futunet</h3>
        <p>Acumula puntos y cámbialos por premios:</p>
        <ul class="loyalty-earn-list">
          <li><strong>+${formatPoints(settings.pointsOnTimeInternet)}</strong> por pagar tu mensualidad de internet a tiempo</li>
          <li><strong>+${formatPoints(settings.pointsOnTimeInvoice)}</strong> por saldar tus facturas antes del vencimiento</li>
          <li><strong>+${formatPoints(settings.pointsPerVisit)}</strong> cada día que visites la tienda y muestres tu tarjeta</li>
        </ul>
        ${verified
          ? '<button type="button" class="up-btn-save loyalty-enroll__btn" id="loyalty-enroll-btn">Activar mi tarjeta</button>'
          : '<p class="loyalty-warning">Verifica tu correo electrónico para activar la tarjeta.</p>'}
      </div>`;
    const button = document.getElementById('loyalty-enroll-btn');
    if (button) {
      button.addEventListener('click', async () => {
        if (busy) return;
        busy = true;
        button.disabled = true;
        button.textContent = 'Activando…';
        try {
          const userData = window.FutunetAuth && window.FutunetAuth.getUserData ? window.FutunetAuth.getUserData() || {} : {};
          await Service.enroll({ displayName: userData.displayName || user.displayName || '', email: user.email || '' });
          await render(true);
        } catch (error) {
          console.error(error);
          button.disabled = false;
          button.textContent = 'Activar mi tarjeta';
          renderInlineError('No pudimos activar tu tarjeta. Intenta de nuevo en unos minutos.');
        } finally {
          busy = false;
        }
      });
    }
    refreshIcons();
  }

  function renderInlineError(message) {
    const box = root();
    if (!box) return;
    const existing = box.querySelector('.loyalty-warning[data-inline]');
    if (existing) existing.remove();
    box.insertAdjacentHTML('beforeend', `<p class="loyalty-warning" data-inline>${escapeHTML(message)}</p>`);
  }

  function renderCard(member, settings, movements) {
    const box = root();
    if (!box) return;
    const tier = Core.tierFor(member.lifetimePoints, settings.tiers);
    const progress = Math.round(tier.progress * 100);
    const barcode = Core.code128Svg(member.cardNumber, { moduleWidth: 2, height: 64 });

    const rewards = settings.rewards.filter(reward => reward.active).map(reward => {
      const ready = Core.canRedeem(member.points, reward);
      return `<li class="loyalty-reward-row ${ready ? 'is-ready' : ''}">
        <div><strong>${escapeHTML(reward.name)}</strong><span>${formatPoints(reward.cost)} puntos</span></div>
        <span class="loyalty-reward-status">${ready ? 'Disponible: pídelo en caja' : `Te faltan ${formatPoints(reward.cost - member.points)}`}</span>
      </li>`;
    }).join('') || '<li class="loyalty-muted">Pronto anunciaremos nuevos premios.</li>';

    const history = movements.map(item => `<li>
        <div><strong>${escapeHTML(item.reason || Core.describeTransaction(item.type))}</strong><span>${escapeHTML(formatDate(item.createdAt))}</span></div>
        <span class="${item.points < 0 ? 'loyalty-negative' : 'loyalty-positive'}">${item.points > 0 ? '+' : ''}${formatPoints(item.points)}</span>
      </li>`).join('') || '<li class="loyalty-muted">Aún no tienes movimientos. ¡Tu primera visita suma puntos!</li>';

    box.innerHTML = `
      <div class="loyalty-layout">
        <div>
          <article class="loyalty-card" data-tier="${escapeHTML(tier.current.id)}" aria-label="Tarjeta de fidelidad">
            <div class="loyalty-card__top">
              <span class="loyalty-card__brand">FUTUNET</span>
              <span class="loyalty-card__tier">${escapeHTML(tier.current.name)}</span>
            </div>
            <div class="loyalty-card__points"><strong>${formatPoints(member.points)}</strong><span>puntos</span></div>
            <div class="loyalty-card__name">${escapeHTML(member.displayName)}</div>
            <div class="loyalty-card__barcode">${barcode}<span>${escapeHTML(member.cardNumber)}</span></div>
          </article>
          <p class="loyalty-muted loyalty-card__hint">Muestra este código en caja para sumar tu visita o canjear premios.</p>
          <div class="loyalty-progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${progress}" aria-label="Progreso al siguiente nivel">
            <div class="loyalty-progress__bar" style="width:${progress}%"></div>
          </div>
          <p class="loyalty-muted">${tier.next ? `Te faltan ${formatPoints(tier.pointsToNext)} puntos para el nivel ${escapeHTML(tier.next.name)}.` : '¡Alcanzaste el nivel más alto!'}</p>
          <div class="loyalty-wallet-note"><i data-lucide="wallet"></i><span>Muy pronto podrás guardarla en Google Wallet y Apple Wallet.</span></div>
        </div>
        <div>
          <h3>Premios</h3>
          <ul class="loyalty-reward-list">${rewards}</ul>
          <h3>Cómo ganar puntos</h3>
          <ul class="loyalty-earn-list">
            <li><strong>+${formatPoints(settings.pointsOnTimeInternet)}</strong> mensualidad de internet pagada dentro del mes</li>
            <li><strong>+${formatPoints(settings.pointsOnTimeInvoice)}</strong> factura saldada antes del vencimiento</li>
            <li><strong>+${formatPoints(settings.pointsPerVisit)}</strong> visita a la tienda (una por día)</li>
          </ul>
          <h3>Mis movimientos</h3>
          <ul class="loyalty-history">${history}</ul>
        </div>
      </div>`;
    refreshIcons();
  }

  async function render(force) {
    if (loaded && !force) return;
    loaded = true;
    const auth = window.FutunetAuth;
    if (!auth) return;
    await auth.authReady;
    const user = auth.getCurrentUser();
    if (!user) { renderMessage('Inicia sesión para ver tu tarjeta.'); return; }
    renderMessage('Cargando tu tarjeta…');
    try {
      const settings = await Service.loadSettings(force);
      if (!settings.enabled) { renderMessage('El programa de fidelidad no está disponible en este momento.'); return; }
      const member = await Service.getMember(user.uid);
      if (!member) { renderEnroll(settings, user); return; }
      const movements = await Service.listTransactions(user.uid, 15).catch(error => {
        console.warn('Fidelidad: historial no disponible', error);
        return [];
      });
      renderCard(member, settings, movements);
    } catch (error) {
      console.error(error);
      loaded = false;
      renderMessage('No pudimos cargar tu tarjeta en este momento.');
    }
  }

  function init() {
    const tab = document.querySelector('[data-up-tab="loyalty"]');
    if (tab) tab.addEventListener('click', () => render(false));
    const panel = document.querySelector('[data-up-panel="loyalty"]');
    if (panel && panel.classList.contains('is-active')) render(false);
    if (new URLSearchParams(window.location.search).get('tab') === 'loyalty') render(false);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
