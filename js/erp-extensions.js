/**
 * ERP extensions for the billing workspace: alerts, purchases/AP, banking and inventory audit.
 * Restricted to the Creaticos and Futunet tenants.
 */
window.ERPExtensions = (function () {
  'use strict';

  let user = null;
  let companyCode = 'CREATICOS';
  let prefix = 'creaticos';
  let purchases = [];
  let bankMovements = [];

  function db() { return window.FutunetFirebase.db; }
  function serverTime() { return firebase.firestore.FieldValue.serverTimestamp(); }
  function money(value) {
    return 'RD$ ' + Number(value || 0).toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  function escapeHTML(value) {
    const div = document.createElement('div');
    div.textContent = String(value == null ? '' : value);
    return div.innerHTML;
  }
  function localDate() {
    const now = new Date();
    const offset = now.getTimezoneOffset() * 60000;
    return new Date(now.getTime() - offset).toISOString().slice(0, 10);
  }
  function parseDate(value) {
    if (window.ERPBillingCore && typeof window.ERPBillingCore.parseDateOnly === 'function') {
      return window.ERPBillingCore.parseDateOnly(value);
    }
    return value ? new Date(value + 'T12:00:00') : null;
  }
  function formatDate(value) {
    const date = value && value.toDate ? value.toDate() : parseDate(value);
    return date && !Number.isNaN(date.getTime()) ? date.toLocaleDateString('es-DO') : '—';
  }
  function notify(message, type) {
    const normalizedType = type === 'error' ? 'danger' : (type || 'info');
    if (window.ERPBilling && typeof window.ERPBilling.showToast === 'function') {
      window.ERPBilling.showToast(message, normalizedType);
      return;
    }
    const container = document.getElementById('toast-container');
    if (!container) { console.warn(message); return; }
    const toast = document.createElement('div');
    toast.className = `erp-toast toast-${normalizedType}`;
    toast.textContent = message;
    container.appendChild(toast);
    setTimeout(() => toast.remove(), 3000);
  }
  function statCard(label, value, tone) {
    return `<div class="admin-stat-card"><div class="admin-stat-icon stat-icon-${tone || 'blue'}"><i data-lucide="activity"></i></div><div class="admin-stat-label">${escapeHTML(label)}</div><div class="admin-stat-value">${escapeHTML(value)}</div></div>`;
  }
  function refreshIcons() {
    if (window.lucide) window.lucide.createIcons();
  }
  function setDefaultDates() {
    const today = localDate();
    ['purchase-date', 'purchase-due-date', 'bank-date'].forEach(id => {
      const input = document.getElementById(id);
      if (input && !input.value) input.value = today;
    });
    const fiscalPeriod = document.getElementById('purchase-fiscal-period');
    if (fiscalPeriod && !fiscalPeriod.value) fiscalPeriod.value = today.slice(0, 7);
  }

  function numericInput(id) {
    const input = document.getElementById(id);
    const value = Number(input && input.value || 0);
    return Number.isFinite(value) ? Math.round(value * 100) / 100 : 0;
  }

  function updatePurchaseItbisAdvance() {
    const input = document.getElementById('purchase-itbis-advance');
    if (!input) return;
    input.value = Math.max(0, Math.round((numericInput('purchase-itbis') - numericInput('purchase-itbis-cost')) * 100) / 100).toFixed(2);
  }

  function init(userData) {
    user = userData || {};
    companyCode = window.ERPBillingCore.resolveCompanyCode(userData, localStorage.getItem('active_company_code') || 'CREATICOS');
    prefix = companyCode === 'CREATICOS' ? 'creaticos' : 'futunet';
    setDefaultDates();
    ['purchase-itbis', 'purchase-itbis-cost'].forEach(id => {
      const input = document.getElementById(id);
      if (input) input.addEventListener('input', updatePurchaseItbisAdvance);
    });
    updatePurchaseItbisAdvance();
  }

  async function load(target) {
    if (target === 'alerts') return loadAlerts();
    if (target === 'receivables') return loadReceivables();
    if (target === 'purchases') return loadPurchases();
    if (target === 'banking') return loadBanking();
    if (target === 'inventory-audit') return loadInventoryAudit();
  }

  function openPanel(target) {
    const safeTarget = (typeof CSS !== 'undefined' && typeof CSS.escape === 'function')
      ? CSS.escape(target)
      : String(target || '').replace(/["\\]/g, '');
    try {
      const nav = document.querySelector(`[data-nav="${safeTarget}"]`);
      if (nav) nav.click();
    } catch (e) { }
  }

  async function loadReceivables() {
    const body = document.getElementById('erp-receivables-body');
    if (body) body.innerHTML = '<tr><td colspan="8" class="erp-empty-state">Cargando cartera…</td></tr>';
    try {
      const snapshot = await db().collection(`${prefix}_invoices`).orderBy('createdAt', 'desc').limit(1000).get();
      const today = parseDate(localDate());
      const rows = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })).filter(item =>
        item.docType === 'invoice' && item.status !== 'cancelled' && window.ERPBillingCore.invoiceBalance(item) > 0.009
      ).map(item => {
        const due = parseDate(item.dueDate);
        const ageDays = due ? Math.max(0, Math.floor((today.getTime() - due.getTime()) / 86400000)) : 0;
        const netTotal = window.ERPBillingCore.invoiceNetTotal(item);
        const netPaid = typeof window.ERPBillingCore.invoiceEffectivePaid === 'function'
          ? window.ERPBillingCore.invoiceEffectivePaid(item)
          : Math.max(0, window.ERPBillingCore.roundMoney(Number(item.paidAmount || 0) - Number(item.refundedAmount || 0)));
        const balance = window.ERPBillingCore.invoiceBalance(item);
        const bucket = ageDays <= 30 ? '0-30 días' : (ageDays <= 60 ? '31-60 días' : (ageDays <= 90 ? '61-90 días' : '+90 días'));
        return { ...item, netTotal, netPaid, ageDays, bucket, balance };
      }).sort((a, b) => b.ageDays - a.ageDays);
      const balances = {
        current: rows.filter(item => item.ageDays <= 30).reduce((sum, item) => sum + item.balance, 0),
        mid: rows.filter(item => item.ageDays > 30 && item.ageDays <= 60).reduce((sum, item) => sum + item.balance, 0),
        late: rows.filter(item => item.ageDays > 60 && item.ageDays <= 90).reduce((sum, item) => sum + item.balance, 0),
        critical: rows.filter(item => item.ageDays > 90).reduce((sum, item) => sum + item.balance, 0)
      };
      const stats = document.getElementById('erp-receivable-stats');
      if (stats) stats.innerHTML = [statCard('0-30 días', money(balances.current), 'blue'), statCard('31-60 días', money(balances.mid), 'orange'), statCard('61-90 días', money(balances.late), 'orange'), statCard('+90 días', money(balances.critical), 'orange')].join('');
      if (!rows.length) {
        if (body) body.innerHTML = '<tr><td colspan="8" class="erp-empty-state">No hay cuentas por cobrar pendientes.</td></tr>';
        refreshIcons();
        return;
      }
      if (body) body.innerHTML = rows.map(item => `<tr><td><strong>${escapeHTML(item.invoiceNumber)}</strong><small>${escapeHTML(item.ncf || 'Sin NCF')}</small></td><td>${escapeHTML(item.clientName)}</td><td>${escapeHTML(formatDate(item.dueDate))}</td><td><span class="erp-status is-${item.ageDays > 60 ? 'pending' : 'reconciled'}">${escapeHTML(item.bucket)}</span></td><td>${escapeHTML(money(item.netTotal))}</td><td>${escapeHTML(money(item.netPaid))}</td><td><strong>${escapeHTML(money(item.balance))}</strong></td><td><div class="table-actions"><button class="table-btn table-btn-label table-btn-primary" type="button" data-erp-click="ERPBilling.viewInvoice('${escapeHTML(item.id)}')">Ver / cobrar</button><button class="table-btn table-btn-label table-btn-secondary" type="button" data-erp-click="ERPBillingWorkflows.openReminderDialog('${escapeHTML(item.id)}')">Recordar</button></div></td></tr>`).join('');
      refreshIcons();
    } catch (error) {
      if (body) body.innerHTML = `<tr><td colspan="8" class="erp-empty-state is-error">${escapeHTML(error.message)}</td></tr>`;
    }
  }

  async function loadPurchases() {
    setDefaultDates();
    const body = document.getElementById('erp-purchases-body');
    if (body) body.innerHTML = '<tr><td colspan="6" class="erp-empty-state">Cargando compras…</td></tr>';
    try {
      const snapshot = await db().collection(`${prefix}_purchases`).orderBy('createdAt', 'desc').limit(500).get();
      purchases = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      renderPurchases();
    } catch (error) {
      console.error('Unable to load purchases', error);
      if (body) body.innerHTML = `<tr><td colspan="6" class="erp-empty-state is-error">${escapeHTML(error.message)}</td></tr>`;
    }
  }

  function renderPurchases() {
    const pending = purchases.filter(item => item.status === 'pending');
    const paid = purchases.filter(item => item.status === 'paid');
    const totalPending = pending.reduce((sum, item) => sum + Number(item.total || 0), 0);
    const totalPaid = paid.reduce((sum, item) => sum + Number(item.total || 0), 0);
    const stats = document.getElementById('erp-purchase-stats');
    if (stats) stats.innerHTML = [
      statCard('Compras registradas', String(purchases.length), 'blue'),
      statCard('Cuentas pendientes', String(pending.length), 'orange'),
      statCard('Balance por pagar', money(totalPending), 'orange'),
      statCard('Compras pagadas', money(totalPaid), 'green')
    ].join('');

    const body = document.getElementById('erp-purchases-body');
    if (!body) return;
    if (!purchases.length) {
      body.innerHTML = '<tr><td colspan="6" class="erp-empty-state">Todavía no hay compras registradas.</td></tr>';
      refreshIcons();
      return;
    }
    body.innerHTML = purchases.map(item => `
      <tr>
        <td>${escapeHTML(formatDate(item.date))}</td>
        <td><strong>${escapeHTML(item.supplierName)}</strong><small>${escapeHTML(item.supplierRnc)} · ${escapeHTML(item.ncf)}</small></td>
        <td>${escapeHTML(money(item.total))}</td>
        <td>${escapeHTML(formatDate(item.dueDate))}</td>
        <td><span class="erp-status is-${item.status}">${item.status === 'paid' ? 'Pagada' : 'Pendiente'}</span></td>
        <td>${item.status === 'pending' ? `<button class="table-btn table-btn-label table-btn-primary" type="button" data-erp-click="ERPExtensions.markPurchasePaid('${escapeHTML(item.id)}')">Marcar pagada</button>` : '—'}</td>
      </tr>`).join('');
    refreshIcons();
  }

  async function savePurchase(event) {
    event.preventDefault();
    // El enrutador delega desde document: el formulario real es el destino del evento.
    const form = (event.target && event.target.closest && event.target.closest('form')) || event.target;
    const submit = form && form.querySelector ? form.querySelector('[type="submit"]') : null;
    if (submit && submit.disabled) return;
    if (submit) submit.disabled = true;
    try {
      const supplierRnc = (document.getElementById('purchase-supplier-rnc')?.value || '').replace(/\D/g, '');
      const ncf = (document.getElementById('purchase-ncf')?.value || '').trim().toUpperCase();
      const date = document.getElementById('purchase-date')?.value || '';
      const dueDate = document.getElementById('purchase-due-date')?.value || '';
      const goodsAmount = numericInput('purchase-goods-amount');
      const servicesAmount = numericInput('purchase-services-amount');
      const subtotal = Math.round((goodsAmount + servicesAmount) * 100) / 100;
      const itbis = numericInput('purchase-itbis');
      const selectiveTax = numericInput('purchase-selective-tax');
      const otherTaxes = numericInput('purchase-other-taxes');
      const legalTip = numericInput('purchase-legal-tip');
      const itbisWithheld = numericInput('purchase-itbis-withheld');
      const itbisProportional = numericInput('purchase-itbis-proportional');
      const itbisCost = numericInput('purchase-itbis-cost');
      const itbisAdvance = Math.max(0, Math.round((itbis - itbisCost) * 100) / 100);
      const itbisPerceived = numericInput('purchase-itbis-perceived');
      const incomeTaxWithheld = numericInput('purchase-income-tax-withheld');
      const incomeTaxPerceived = numericInput('purchase-income-tax-perceived');
      const paymentMethod = document.getElementById('purchase-payment-method')?.value || '04';
      const supplierName = (document.getElementById('purchase-supplier-name')?.value || '').trim();
      if (![9, 11].includes(supplierRnc.length)) throw new Error('El RNC o cédula debe tener 9 u 11 dígitos.');
      if (!supplierName) throw new Error('Indica el nombre del proveedor.');
      if (!/^(B\d{10}|E\d{12})$/.test(ncf)) throw new Error('El NCF debe tener un formato fiscal válido.');
      if (!date || !dueDate || dueDate < date) throw new Error('Revisa las fechas de compra y vencimiento.');
      if (
        goodsAmount < 0 || servicesAmount < 0 || itbis < 0 ||
        selectiveTax < 0 || otherTaxes < 0 || legalTip < 0 ||
        itbisWithheld < 0 || itbisProportional < 0 || itbisCost < 0 || itbisPerceived < 0 ||
        incomeTaxWithheld < 0 || incomeTaxPerceived < 0 ||
        subtotal + itbis <= 0
      ) throw new Error('Los montos de la compra no son válidos.');
      const isPaid = paymentMethod !== '04';
      const paymentDateInput = document.getElementById('purchase-payment-date')?.value || '';
      const paymentDate = isPaid ? (paymentDateInput || date) : '';
      if ((itbisWithheld > 0 || incomeTaxWithheld > 0) && !paymentDate) {
        throw new Error('Las retenciones requieren indicar la fecha de pago.');
      }
      const modifiedNcf = (document.getElementById('purchase-modified-ncf')?.value || '').trim().toUpperCase();
      if (modifiedNcf && !/^(B\d{10}|E\d{12})$/.test(modifiedNcf)) throw new Error('El NCF modificado no tiene un formato válido.');
      const uid = (user && user.uid) || '';
      const purchaseData = {
        companyCode,
        supplierRnc,
        supplierName,
        ncf,
        modifiedNcf,
        date,
        dueDate,
        paymentDate,
        retentionDate: document.getElementById('purchase-retention-date')?.value || '',
        expenseType: document.getElementById('purchase-expense-type')?.value || '02',
        goodsAmount,
        servicesAmount,
        subtotal,
        itbis,
        itbisWithheld,
        itbisProportional,
        itbisCost,
        itbisAdvance,
        itbisPerceived,
        incomeWithholdingType: (document.getElementById('purchase-income-withholding-type')?.value || '').trim(),
        incomeTaxWithheld,
        incomeTaxPerceived,
        selectiveTax,
        otherTaxes,
        legalTip,
        total: Math.round((subtotal + itbis + selectiveTax + otherTaxes + legalTip) * 100) / 100,
        paymentMethod,
        concept: (document.getElementById('purchase-concept')?.value || '').trim(),
        status: isPaid ? 'paid' : 'pending',
        paidAt: isPaid ? serverTime() : null,
        createdBy: uid,
        updatedBy: uid,
        createdAt: serverTime(),
        updatedAt: serverTime()
      };
      const database = db();
      const purchaseRef = database.collection(`${prefix}_purchases`).doc();
      const registryId = `${supplierRnc}_${ncf}`;
      const registryRef = database.collection(`${prefix}_purchase_ncf_registry`).doc(registryId);
      await database.runTransaction(async transaction => {
        const registry = await transaction.get(registryRef);
        if (registry.exists) throw new Error('Este NCF ya fue registrado para el mismo proveedor.');
        transaction.set(purchaseRef, purchaseData);
        transaction.set(registryRef, {
          supplierRnc,
          ncf,
          purchaseId: purchaseRef.id,
          companyCode,
          createdBy: uid,
          timestamp: serverTime()
        });
      });
      if (form && typeof form.reset === 'function') form.reset();
      setDefaultDates();
      updatePurchaseItbisAdvance();
      notify('Compra registrada y agregada al control 606.', 'success');
      await loadPurchases();
    } catch (error) {
      notify(error.message, 'error');
    } finally {
      if (submit) submit.disabled = false;
    }
  }

  async function markPurchasePaid(id) {
    if (!await window.ERPBilling.confirmAction('¿Confirmas que esta cuenta por pagar fue saldada?', {
      title: 'Saldar cuenta por pagar',
      confirmLabel: 'Marcar pagada'
    })) return;
    try {
      await db().collection(`${prefix}_purchases`).doc(id).update({
        status: 'paid', paymentDate: localDate(), paidAt: serverTime(), updatedAt: serverTime(), updatedBy: (user && user.uid) || ''
      });
      notify('Cuenta por pagar marcada como pagada.', 'success');
      await loadPurchases();
    } catch (error) { notify(error.message, 'error'); }
  }

  function clean606(value) {
    return String(value == null ? '' : value).replace(/[|\t\r\n]/g, ' ').trim();
  }
  async function export606() {
    const core = window.ERPBillingCore;
    const periodInput = document.getElementById('purchase-fiscal-period');
    let period;
    try {
      period = core.normalizeFiscalPeriod(periodInput && periodInput.value ? periodInput.value : localDate().slice(0, 7));
    } catch (error) {
      notify(error.message, 'error');
      return;
    }
    try {
      const [snapshot, settingsDoc] = await Promise.all([
        db().collection(`${prefix}_purchases`)
          .where('date', '>=', `${period}-01`)
          .where('date', '<=', `${period}-31`)
          .orderBy('date', 'asc')
          .get(),
        db().collection(`${prefix}_settings`).doc('general').get()
      ]);
      const periodPurchases = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      const companyRnc = String(settingsDoc.exists ? settingsDoc.data().rnc || '' : '').replace(/\D/g, '');
      if (companyRnc.length !== 9) { notify('Configura un RNC empresarial válido antes de generar el 606.', 'error'); return; }
      const rows = periodPurchases.map(item => core.build606Record(item).map((value, index) =>
        clean606(index >= 7 && index <= 21 && index !== 16 ? Number(value || 0).toFixed(2) : value)
      ).join('|'));
      const header = ['606', companyRnc, period.replace('-', ''), rows.length].join('|');
      const content = [header, ...rows].join('\r\n');
      const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
      const link = document.createElement('a');
      const downloadUrl = URL.createObjectURL(blob);
      link.href = downloadUrl;
      link.download = `DGII_F_606_${companyRnc}_${period.replace('-', '')}.TXT`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(downloadUrl), 1000);
      notify(`Reporte 606 de ${period} generado con ${rows.length} registro(s). Prevalídalo antes de remitirlo a DGII.`, 'success');
    } catch (error) {
      notify(error.message || 'No se pudo generar el reporte 606.', 'error');
    }
  }

  async function loadBanking() {
    setDefaultDates();
    const body = document.getElementById('erp-bank-body');
    if (body) body.innerHTML = '<tr><td colspan="7" class="erp-empty-state">Cargando movimientos…</td></tr>';
    try {
      const snapshot = await db().collection(`${prefix}_bank_movements`).orderBy('createdAt', 'desc').limit(500).get();
      bankMovements = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      renderBanking();
    } catch (error) {
      console.error('Unable to load banking', error);
      if (body) body.innerHTML = `<tr><td colspan="7" class="erp-empty-state is-error">${escapeHTML(error.message)}</td></tr>`;
    }
  }

  function isBankIncome(type) { return type === 'deposit' || type === 'transfer_in'; }
  function renderBanking() {
    const income = bankMovements.filter(item => isBankIncome(item.type)).reduce((sum, item) => sum + Number(item.amount || 0), 0);
    const expense = bankMovements.filter(item => !isBankIncome(item.type)).reduce((sum, item) => sum + Number(item.amount || 0), 0);
    const pending = bankMovements.filter(item => item.status !== 'reconciled').length;
    const stats = document.getElementById('erp-bank-stats');
    if (stats) stats.innerHTML = [statCard('Entradas', money(income), 'green'), statCard('Salidas', money(expense), 'orange'), statCard('Balance libro', money(income - expense), 'blue'), statCard('Por conciliar', String(pending), 'orange')].join('');
    const body = document.getElementById('erp-bank-body');
    if (!body) return;
    if (!bankMovements.length) { body.innerHTML = '<tr><td colspan="7" class="erp-empty-state">No hay movimientos bancarios.</td></tr>'; refreshIcons(); return; }
    body.innerHTML = bankMovements.map(item => {
      const incomeMovement = isBankIncome(item.type);
      return `<tr><td>${escapeHTML(formatDate(item.date))}</td><td>${escapeHTML(item.account)}</td><td><strong>${escapeHTML(item.reference)}</strong><small>${escapeHTML(item.description)}</small></td><td>${incomeMovement ? escapeHTML(money(item.amount)) : '—'}</td><td>${!incomeMovement ? escapeHTML(money(item.amount)) : '—'}</td><td><span class="erp-status is-${item.status}">${item.status === 'reconciled' ? 'Conciliado' : 'Pendiente'}</span></td><td>${item.status !== 'reconciled' ? `<button class="table-btn table-btn-label table-btn-primary" type="button" data-erp-click="ERPExtensions.reconcileBankMovement('${escapeHTML(item.id)}')">Conciliar</button>` : '—'}</td></tr>`;
    }).join('');
    refreshIcons();
  }

  async function saveBankMovement(event) {
    event.preventDefault();
    const form = (event.target && event.target.closest && event.target.closest('form')) || null;
    const submit = form ? form.querySelector('[type="submit"]') : null;
    if (submit && submit.disabled) return;
    if (submit) submit.disabled = true;
    try {
      const date = document.getElementById('bank-date')?.value || localDate();
      const account = (document.getElementById('bank-account')?.value || '').trim();
      const amount = Number(document.getElementById('bank-amount')?.value || 0);
      if (!account) throw new Error('Indica la cuenta o banco.');
      if (!Number.isFinite(amount) || amount <= 0) throw new Error('El monto debe ser mayor que cero.');
      const uid = (user && user.uid) || '';
      await db().collection(`${prefix}_bank_movements`).add({
        companyCode,
        date,
        account,
        type: document.getElementById('bank-type')?.value || 'deposit',
        reference: (document.getElementById('bank-reference')?.value || '').trim(),
        amount: Math.round(amount * 100) / 100,
        description: (document.getElementById('bank-description')?.value || '').trim(),
        status: 'pending',
        createdBy: uid,
        createdAt: serverTime(),
        updatedAt: serverTime()
      });
      if (form) form.reset();
      setDefaultDates();
      notify('Movimiento bancario registrado.', 'success');
      await loadBanking();
    } catch (error) { notify(error.message, 'error'); }
    finally { if (submit) submit.disabled = false; }
  }

  async function reconcileBankMovement(id) {
    if (!await window.ERPBilling.confirmAction('¿Marcar este movimiento como conciliado con el estado bancario?', {
      title: 'Conciliar movimiento',
      confirmLabel: 'Conciliar'
    })) return;
    try {
      await db().collection(`${prefix}_bank_movements`).doc(id).update({
        status: 'reconciled', reconciledAt: serverTime(), reconciledBy: (user && user.uid) || '', updatedAt: serverTime()
      });
      notify('Movimiento conciliado.', 'success');
      await loadBanking();
    } catch (error) { notify(error.message, 'error'); }
  }

  async function loadInventoryAudit() {
    const body = document.getElementById('erp-inventory-audit-body');
    if (body) body.innerHTML = '<tr><td colspan="6" class="erp-empty-state">Cargando kardex…</td></tr>';
    try {
      const snapshot = await db().collection(`${prefix}_inventory_movements`).orderBy('timestamp', 'desc').limit(500).get();
      const movements = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      if (!movements.length) {
        if (body) body.innerHTML = '<tr><td colspan="6" class="erp-empty-state">Aún no hay movimientos. Se crearán con las próximas ventas y anulaciones.</td></tr>';
        return;
      }

      const productNames = new Map();
      const userLabels = new Map();
      if (user && user.uid) {
        userLabels.set(user.uid, user.displayName || user.email || user.uid);
      }

      const snap = (window.ERPBilling && typeof window.ERPBilling.getBillingSnapshot === 'function')
        ? window.ERPBilling.getBillingSnapshot()
        : null;
      if (snap) {
        const allProds = [
          ...(Array.isArray(snap.products) ? snap.products : []),
          ...(Array.isArray(snap.creaticosProducts) ? snap.creaticosProducts : []),
          ...(Array.isArray(snap.futunetProducts) ? snap.futunetProducts : [])
        ];
        allProds.forEach(p => {
          if (!p || !p.id) return;
          const label = p.name || p.title || p.id;
          productNames.set(p.id, label);
          productNames.set(`${p._isCreaticos ? 'creaticos' : 'futunet'}_${p.id}`, label);
          productNames.set(`${p._isCreaticos ? 'creaticos_products' : 'products'}_${p.id}`, label);
        });
        (Array.isArray(snap.invoices) ? snap.invoices : []).forEach(inv => {
          if (!inv) return;
          if (inv.createdBy && (inv.createdByName || inv.createdByEmail)) {
            userLabels.set(inv.createdBy, inv.createdByName || inv.createdByEmail);
          }
          (Array.isArray(inv.items) ? inv.items : []).forEach(it => {
            if (it && it.productId && (it.name || it.description) && !productNames.has(it.productId)) {
              productNames.set(it.productId, it.name || it.description);
            }
          });
        });
      }

      const missingUserIds = Array.from(new Set(
        movements.map(m => m.createdBy).filter(uid => uid && !userLabels.has(uid))
      ));
      if (missingUserIds.length) {
        try {
          const eventsSnap = await db().collection(`${prefix}_document_events`).limit(250).get();
          eventsSnap.docs.forEach(doc => {
            const ev = doc.data() || {};
            if (ev.userId && (ev.userEmail || ev.userName) && !userLabels.has(ev.userId)) {
              userLabels.set(ev.userId, ev.userName || ev.userEmail);
            }
          });
        } catch (e) { /* optional enrichment */ }
      }

      const stillMissingUids = missingUserIds.filter(uid => !userLabels.has(uid));
      const roles = Array.from(new Set([
        (user && user.role) || '',
        ...((user && Array.isArray(user.roles)) ? user.roles : [])
      ].map(r => String(r).toLowerCase())));
      const canReadUsers = roles.some(r => ['superadmin', 'admin', 'erp_admin', 'editor', `${companyCode.toLowerCase()}_admin`].includes(r));
      if (stillMissingUids.length && canReadUsers) {
        await Promise.all(stillMissingUids.slice(0, 20).map(uid =>
          db().collection('users').doc(uid).get().then(doc => {
            if (doc && doc.exists) {
              const u = doc.data() || {};
              if (u.displayName || u.email) userLabels.set(uid, u.displayName || u.email);
            }
          }).catch(() => null)
        ));
      }

      if (body) body.innerHTML = movements.map(item => {
        const productLabel = item.productName || productNames.get(item.productId) || item.productId || '—';
        const userLabel = item.createdByName || item.createdByEmail || userLabels.get(item.createdBy) || item.createdBy || '—';
        return `<tr><td>${escapeHTML(formatDate(item.timestamp))}</td><td><strong>${escapeHTML(item.invoiceNumber)}</strong><small>${escapeHTML(item.invoiceId)}</small></td><td>${escapeHTML(productLabel)}</td><td><span class="erp-status is-${item.type === 'sale' ? 'pending' : 'paid'}">${item.type === 'sale' ? 'Salida por venta' : 'Reverso'}</span></td><td class="${Number(item.quantity) < 0 ? 'erp-negative' : 'erp-positive'}">${escapeHTML(item.quantity)}</td><td>${escapeHTML(userLabel)}</td></tr>`;
      }).join('');
      refreshIcons();
    } catch (error) {
      if (body) body.innerHTML = `<tr><td colspan="6" class="erp-empty-state is-error">${escapeHTML(error.message)}</td></tr>`;
    }
  }

  async function loadAlerts() {
    const list = document.getElementById('erp-alert-list');
    if (list) list.innerHTML = '<div class="erp-empty-state">Analizando operaciones…</div>';
    try {
      const invoicePromise = db().collection(`${prefix}_invoices`).orderBy('createdAt', 'desc').limit(500).get();
      const purchasePromise = db().collection(`${prefix}_purchases`).orderBy('createdAt', 'desc').limit(500).get();
      const productCollections = companyCode === 'CREATICOS' ? ['creaticos_products', 'products'] : ['products'];
      const [invoiceSnapshot, purchaseSnapshot, productSnapshots] = await Promise.all([
        invoicePromise, purchasePromise, Promise.all(productCollections.map(name => db().collection(name).get()))
      ]);
      const invoices = invoiceSnapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      const purchaseRows = purchaseSnapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      const products = productSnapshots.flatMap(snapshot => snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })));
      const today = parseDate(localDate());
      const inSevenDays = new Date(today.getTime() + 7 * 86400000);
      // Sin fecha de vencimiento no se considera vencida (null < fecha es true en JS).
      const dueOf = item => parseDate(item.dueDate);
      const owes = item => item.docType === 'invoice' && item.status !== 'cancelled' && window.ERPBillingCore.invoiceBalance(item) > 0.009;
      const overdueInvoices = invoices.filter(item => owes(item) && dueOf(item) && dueOf(item) < today);
      const dueSoonInvoices = invoices.filter(item => owes(item) && dueOf(item) && dueOf(item) >= today && dueOf(item) <= inSevenDays);
      const overduePurchases = purchaseRows.filter(item => item.status === 'pending' && dueOf(item) && dueOf(item) < today);
      const lowStock = products.filter(item => item.isActive !== false && item.stock != null && Number(item.stock) <= 5);
      const missingNcf = invoices.filter(item => item.docType === 'invoice' && item.status !== 'cancelled' && !item.ncf);
      const stats = document.getElementById('erp-alert-stats');
      if (stats) stats.innerHTML = [statCard('CxC vencidas', String(overdueInvoices.length), 'orange'), statCard('Vencen en 7 días', String(dueSoonInvoices.length), 'blue'), statCard('CxP vencidas', String(overduePurchases.length), 'orange'), statCard('Stock bajo', String(lowStock.length), 'orange')].join('');
      const groups = [
        ['Cuentas por cobrar vencidas', overdueInvoices, item => `${item.invoiceNumber} · ${item.clientName} · ${money(window.ERPBillingCore.invoiceBalance(item))}`],
        ['Facturas próximas a vencer', dueSoonInvoices, item => `${item.invoiceNumber} · vence ${formatDate(item.dueDate)}`],
        ['Cuentas por pagar vencidas', overduePurchases, item => `${item.supplierName} · ${item.ncf} · ${money(item.total)}`],
        ['Inventario bajo o agotado', lowStock, item => `${item.name || item.title || item.id} · stock ${Number(item.stock || 0)}`],
        ['Facturas sin NCF', missingNcf, item => `${item.invoiceNumber} · ${item.clientName}`]
      ];
      if (list) list.innerHTML = groups.map(([title, rows, describe]) => `<section class="admin-table-card erp-alert-card"><h3>${escapeHTML(title)} <span>${rows.length}</span></h3>${rows.length ? `<ul>${rows.slice(0, 12).map(item => `<li>${escapeHTML(describe(item))}</li>`).join('')}</ul>` : '<p>Sin novedades.</p>'}</section>`).join('');
      refreshIcons();
    } catch (error) {
      console.error('Unable to load alerts', error);
      if (list) list.innerHTML = `<div class="erp-empty-state is-error">${escapeHTML(error.message)}</div>`;
    }
  }

  return { init, load, openPanel, loadAlerts, loadReceivables, loadPurchases, savePurchase, markPurchasePaid, export606, loadBanking, saveBankMovement, reconcileBankMovement, loadInventoryAudit };
})();
