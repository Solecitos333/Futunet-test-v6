(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.ERPBillingCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const NCF_TYPES = ['B01', 'B02', 'B03', 'B04', 'B12', 'B14', 'B15'];
  const RESTAURANT_ORDER_STATUSES = ['pending', 'preparing', 'ready', 'served', 'pending_payment', 'closed', 'cancelled'];
  const RESTAURANT_ACTIVE_STATUSES = ['pending', 'preparing', 'ready', 'served', 'pending_payment', 'delivered'];
  const RESTAURANT_STATUS_TRANSITIONS = {
    pending: ['preparing', 'closed', 'cancelled'],
    preparing: ['pending', 'ready', 'closed', 'cancelled'],
    ready: ['pending', 'served', 'closed', 'cancelled'],
    served: ['pending_payment', 'closed', 'cancelled'],
    pending_payment: ['closed', 'cancelled'],
    delivered: ['closed', 'cancelled'],
    closed: ['pending'],
    cancelled: ['pending']
  };

  const SUPPORTED_COMPANY_CODES = ['CREATICOS', 'FUTUNETSRL'];

  function normalizeCompanyCode(value) {
    const normalized = String(value || '').trim().toUpperCase();
    return normalized === 'FUTUNET' ? 'FUTUNETSRL' : normalized;
  }

  function resolveCompanyCode(userData, storedCompanyCode = 'CREATICOS') {
    const assigned = normalizeCompanyCode(userData && userData.companyCode);
    if (assigned && !SUPPORTED_COMPANY_CODES.includes(assigned)) {
      throw new Error('La empresa seleccionada no está habilitada en este sistema.');
    }
    if (assigned) return assigned;
    const stored = normalizeCompanyCode(storedCompanyCode);
    return SUPPORTED_COMPANY_CODES.includes(stored) ? stored : 'CREATICOS';
  }

  function paymentMethodGroup(value) {
    const method = String(value || '').trim().toLowerCase();
    if (method.includes('efectivo') || method === 'cash') return 'cash';
    if (method.includes('tarjeta') || method === 'card' || method === 'nfc') return 'card';
    if (method.includes('transferencia') || method.includes('cheque') || method === 'transfer') return 'transfer';
    if (method.includes('crédito') || method.includes('credito') || method === 'credit') return 'credit';
    return 'other';
  }

  function isCreditTerms(value) {
    const terms = String(value || '').trim().toLowerCase();
    return terms.includes('crédito') || terms.includes('credito') || /^\d+\s*d[ií]as?$/.test(terms);
  }

  function toNumber(value, fallback = 0) {
    const number = Number(value);
    return Number.isFinite(number) ? number : fallback;
  }

  function roundMoney(value) {
    return Math.round((toNumber(value) + Number.EPSILON) * 100) / 100;
  }

  function toCents(value) {
    return Math.round((toNumber(value) + Number.EPSILON) * 100);
  }

  function fromCents(value) {
    return Math.round(toNumber(value)) / 100;
  }

  function toLocalDateInput(value = new Date()) {
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  function parseDateOnly(value) {
    if (value instanceof Date) return new Date(value.getTime());
    if (value && typeof value === 'object' && Number.isFinite(value.seconds)) {
      return new Date(value.seconds * 1000);
    }
    const raw = String(value || '').trim();
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
    if (match) return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    const parsed = new Date(raw);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }

  function formatDate(value, locale = 'es-DO') {
    const date = parseDateOnly(value);
    if (!date) return '';
    return date.toLocaleDateString(locale, {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    });
  }

  function isOverdue(dueDate, balance, now = new Date()) {
    if (roundMoney(balance) <= 0) return false;
    const parsed = parseDateOnly(dueDate);
    const due = parsed ? toLocalDateInput(parsed) : String(dueDate || '').slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(due) && due < toLocalDateInput(now);
  }

  function extractTimestampMs(value) {
    if (!value) return 0;
    if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
    if (value instanceof Date) return Number.isNaN(value.getTime()) ? 0 : value.getTime();
    if (typeof value.toMillis === 'function') return value.toMillis();
    if (typeof value.toDate === 'function') {
      const d = value.toDate();
      return d instanceof Date && !Number.isNaN(d.getTime()) ? d.getTime() : 0;
    }
    if (typeof value === 'object' && Number.isFinite(value.seconds)) {
      return (value.seconds * 1000) + Math.round((value.nanoseconds || 0) / 1e6);
    }
    if (typeof value === 'string') {
      const parsed = Date.parse(value);
      return Number.isNaN(parsed) ? 0 : parsed;
    }
    return 0;
  }

  function getDocumentModificationTime(doc) {
    if (!doc || typeof doc !== 'object') return 0;
    const updated = extractTimestampMs(doc.updatedAt);
    if (updated > 0) return updated;
    const clientResponded = extractTimestampMs(doc.clientRespondedAt);
    if (clientResponded > 0) return clientResponded;
    const shared = extractTimestampMs(doc.sharedAt);
    if (shared > 0) return shared;
    const converted = extractTimestampMs(doc.convertedAt);
    if (converted > 0) return converted;
    const statusChanged = extractTimestampMs(doc.statusChangedAt);
    if (statusChanged > 0) return statusChanged;
    const cancelled = extractTimestampMs(doc.cancelledAt);
    if (cancelled > 0) return cancelled;
    const created = extractTimestampMs(doc.createdAt);
    if (created > 0) return created;
    const inventoryPosted = extractTimestampMs(doc.inventoryPostedAt);
    if (inventoryPosted > 0) return inventoryPosted;
    const issueDate = parseDateOnly(doc.date);
    if (issueDate) return issueDate.getTime();
    return 0;
  }

  function normalizeNcfPrefix(value, expectedType) {
    const type = String(expectedType || '').toUpperCase();
    if (!NCF_TYPES.includes(type)) throw new Error('Tipo de NCF no soportado.');
    const normalized = String(value || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    return normalized.startsWith(type) ? type : type;
  }

  function buildNcf(type, prefix, sequence) {
    const normalizedType = String(type || '').toUpperCase();
    const seq = Number(sequence);
    if (!NCF_TYPES.includes(normalizedType)) throw new Error('Tipo de NCF no soportado.');
    if (!Number.isInteger(seq) || seq < 1 || seq > 99999999) {
      throw new Error('La secuencia NCF debe ser un entero entre 1 y 99,999,999.');
    }
    return normalizeNcfPrefix(prefix, normalizedType) + String(seq).padStart(8, '0');
  }

  function isValidNcf(value, options = {}) {
    const ncf = String(value || '').trim().toUpperCase();
    if (/^B\d{10}$/.test(ncf)) return true;
    return options.allowElectronic !== false && /^E\d{12}$/.test(ncf);
  }

  function calculateInvoiceTotals(items = [], globalDiscountPct = 0) {
    const globalRate = Math.min(100, Math.max(0, toNumber(globalDiscountPct)));
    const lines = [];
    let subtotalCents = 0;
    let rowDiscountCents = 0;
    let globalDiscountCents = 0;
    let taxableCents = 0;
    let itbisCents = 0;

    (Array.isArray(items) ? items : []).forEach(rawItem => {
      const item = rawItem && typeof rawItem === 'object' ? rawItem : {};
      const price = Math.max(0, toNumber(item.price));
      const qty = Math.max(0, toNumber(item.qty, 1));
      const discountPct = Math.min(100, Math.max(0, toNumber(item.discount)));
      const grossCents = toCents(price * qty);
      const lineDiscountCents = Math.round(grossCents * discountPct / 100);
      const netBeforeGlobalCents = Math.max(0, grossCents - lineDiscountCents);
      const lineGlobalDiscountCents = Math.round(netBeforeGlobalCents * globalRate / 100);
      const netCents = Math.max(0, netBeforeGlobalCents - lineGlobalDiscountCents);
      const resolvedTax = resolveLineTax({ ...item, price, qty, discount: discountPct });
      const taxBeforeGlobalCents = toCents(resolvedTax.amount);
      const taxCents = Math.max(0, Math.round(taxBeforeGlobalCents * (100 - globalRate) / 100));

      subtotalCents += grossCents;
      rowDiscountCents += lineDiscountCents;
      globalDiscountCents += lineGlobalDiscountCents;
      taxableCents += netCents;
      itbisCents += taxCents;
      lines.push({
        ...item,
        price: roundMoney(price),
        qty,
        discount: discountPct,
        grossAmount: fromCents(grossCents),
        rowDiscountAmount: fromCents(lineDiscountCents),
        globalDiscountAmount: fromCents(lineGlobalDiscountCents),
        netAmount: fromCents(netCents),
        tax: fromCents(taxBeforeGlobalCents),
        taxAfterGlobalDiscount: fromCents(taxCents),
        taxMode: resolvedTax.mode,
        taxRate: roundMoney(resolvedTax.rate),
        total: fromCents(netCents + taxCents)
      });
    });

    return {
      items: lines,
      subtotal: fromCents(subtotalCents),
      rowDiscountAmount: fromCents(rowDiscountCents),
      globalDiscountAmount: fromCents(globalDiscountCents),
      discountAmount: fromCents(rowDiscountCents + globalDiscountCents),
      taxableAmount: fromCents(taxableCents),
      itbis: fromCents(itbisCents),
      total: fromCents(taxableCents + itbisCents),
      discountPct: globalRate
    };
  }

  function normalizeFiscalPeriod(value) {
    const raw = String(value || '').trim();
    const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(raw);
    if (!match) throw new Error('El período fiscal debe tener el formato AAAA-MM.');
    return raw;
  }

  function recordBelongsToPeriod(record, period, dateField = 'date') {
    const normalizedPeriod = normalizeFiscalPeriod(period);
    return String(record && record[dateField] || '').slice(0, 7) === normalizedPeriod;
  }

  function ncfRangeStatus(settings = {}, type, issueDate = new Date()) {
    const cfg = settings && typeof settings === 'object' ? settings : {};
    const normalizedType = String(type || '').toUpperCase();
    if (!NCF_TYPES.includes(normalizedType)) throw new Error('Tipo de NCF no soportado.');
    const key = `ncf${normalizedType}`;
    const next = Math.max(1, Math.trunc(toNumber(cfg[`${key}Seq`], 1)));
    const start = Math.max(1, Math.trunc(toNumber(cfg[`${key}Start`], 1)));
    const end = Math.min(99999999, Math.max(start, Math.trunc(toNumber(cfg[`${key}End`], 99999999))));
    const expiry = String(cfg[`${key}Expiry`] || '').slice(0, 10);
    const issue = toLocalDateInput(parseDateOnly(issueDate) || issueDate);
    const expired = Boolean(expiry && issue > expiry);
    const exhausted = next < start || next > end;
    const remaining = exhausted ? 0 : Math.max(0, end - next + 1);
    const warningThreshold = Math.max(1, Math.trunc(toNumber(cfg.ncfLowStockWarning, 25)));
    return {
      type: normalizedType,
      next,
      start,
      end,
      expiry,
      expired,
      exhausted,
      remaining,
      low: !expired && !exhausted && remaining <= warningThreshold,
      valid: !expired && !exhausted
    };
  }

  function assertNcfRangeAvailable(settings, type, issueDate) {
    const status = ncfRangeStatus(settings, type, issueDate);
    if (status.expired) throw new Error(`El rango ${status.type} venció el ${status.expiry}.`);
    if (status.exhausted) throw new Error(`El rango ${status.type} está agotado o fuera de secuencia.`);
    return status;
  }

  function resolveLineTax(rawLine = {}) {
    const line = rawLine && typeof rawLine === 'object' ? rawLine : {};
    const price = Math.max(0, toNumber(line.price));
    const qty = Math.max(0, toNumber(line.qty, 1));
    const discount = Math.min(100, Math.max(0, toNumber(line.discount)));
    const net = price * qty * (1 - discount / 100);
    const tax = Math.max(0, toNumber(line.tax));
    const explicitRate = Math.max(0, toNumber(line.taxRate, NaN));

    if (line.taxMode === 'amount') {
      return { amount: roundMoney(tax), rate: Number.isFinite(explicitRate) ? explicitRate : (net > 0 ? tax / net * 100 : 0), mode: 'amount' };
    }
    if (line.taxMode === 'rate') {
      const rate = Number.isFinite(explicitRate) ? explicitRate : tax;
      return { amount: roundMoney(net * rate / 100), rate: rate, mode: 'rate' };
    }

    const storedTotal = Number(line.total);
    if (Number.isFinite(storedTotal)) {
      const asAmount = net + tax;
      const asRate = net + (net * tax / 100);
      if (Math.abs(storedTotal - asAmount) <= Math.abs(storedTotal - asRate)) {
        return { amount: roundMoney(tax), rate: net > 0 ? tax / net * 100 : 0, mode: 'amount' };
      }
      return { amount: roundMoney(net * tax / 100), rate: tax, mode: 'rate' };
    }

    if (tax > 0 && tax <= 100) {
      return { amount: roundMoney(net * tax / 100), rate: tax, mode: 'rate' };
    }
    return { amount: roundMoney(tax), rate: net > 0 ? tax / net * 100 : 0, mode: 'amount' };
  }

  // Total neto de una factura tras notas de débito (+) y de crédito (-).
  function invoiceNetTotal(invoice) {
    const doc = invoice || {};
    return roundMoney(toNumber(doc.total) + toNumber(doc.debitedAmount) - toNumber(doc.creditedAmount));
  }

  // Cobro neto efectivo: cobros menos devoluciones, acotado a >= 0.
  function invoiceEffectivePaid(invoice) {
    const doc = invoice || {};
    return Math.max(0, roundMoney(toNumber(doc.paidAmount) - toNumber(doc.refundedAmount)));
  }

  // Balance pendiente real: neto menos lo cobrado efectivamente (cobros menos
  // devoluciones). Las notas de crédito/débito no tienen balance propio.
  function invoiceBalance(invoice) {
    const doc = invoice || {};
    if (doc.docType === 'credit_note' || doc.docType === 'debit_note') return 0;
    const effectivePaid = invoiceEffectivePaid(doc);
    return Math.max(0, roundMoney(invoiceNetTotal(doc) - effectivePaid));
  }

  function paymentStatus(total, paidAmount) {
    const totalValue = Math.max(0, roundMoney(total));
    const paid = Math.max(0, roundMoney(paidAmount));
    if (totalValue > 0 && paid >= totalValue - 0.01) return 'paid';
    if (paid > 0) return 'partial';
    return 'pending';
  }

  function normalizeTableName(value) {
    const name = String(value || '').replace(/\s+/g, ' ').trim();
    if (!name || name.length > 50) {
      throw new Error('La mesa debe tener entre 1 y 50 caracteres.');
    }
    if (!/^[\p{L}\p{N}\s#()._-]+$/u.test(name)) {
      throw new Error('La mesa contiene caracteres no permitidos.');
    }
    return name;
  }

  function normalizeRestaurantTables(value) {
    const source = Array.isArray(value) ? value : String(value || '').split(/[\n,]+/);
    const result = [];
    const seen = new Set();
    source.forEach(item => {
      const normalized = normalizeTableName(item);
      const key = normalized.toLocaleLowerCase('es-DO');
      if (!seen.has(key)) {
        seen.add(key);
        result.push(normalized);
      }
    });
    if (result.length < 1 || result.length > 50) {
      throw new Error('Configura entre 1 y 50 mesas.');
    }
    return result;
  }

  function restaurantItemsFingerprint(items) {
    if (!Array.isArray(items)) return '[]';
    return JSON.stringify(items.map(item => ({
      productId: String(item.productId || ''),
      name: String(item.name || ''),
      price: roundMoney(item.price),
      qty: Math.max(0, toNumber(item.qty)),
      tax: Math.max(0, toNumber(item.tax)),
      notes: String(item.notes || ''),
      modifiers: Array.isArray(item.modifiers) ? item.modifiers.map(String) : [],
      allergyWarning: Boolean(item.allergyWarning)
    })));
  }

  function restaurantItemsChanged(previousItems, nextItems) {
    return restaurantItemsFingerprint(previousItems) !== restaurantItemsFingerprint(nextItems);
  }

  function canTransitionRestaurantOrder(fromStatus, toStatus) {
    const from = String(fromStatus || '');
    const to = String(toStatus || '');
    if (from === to) return RESTAURANT_ORDER_STATUSES.includes(from);
    return Boolean(RESTAURANT_STATUS_TRANSITIONS[from] && RESTAURANT_STATUS_TRANSITIONS[from].includes(to));
  }

  function isActiveRestaurantOrder(order) {
    return Boolean(order && RESTAURANT_ACTIVE_STATUSES.includes(String(order.status || 'pending')));
  }

  function restaurantOrderTotal(items) {
    if (!Array.isArray(items)) return 0;
    return roundMoney(items.reduce((sum, item) => {
      const base = Math.max(0, toNumber(item.price)) * Math.max(0, toNumber(item.qty));
      return sum + base + (base * Math.max(0, toNumber(item.tax)) / 100);
    }, 0));
  }

  function restaurantStatusMeta(status) {
    const values = {
      pending: { label: 'Pendiente', tone: 'warning' },
      preparing: { label: 'Preparando', tone: 'info' },
      ready: { label: 'Lista', tone: 'success' },
      served: { label: 'Servida', tone: 'purple' },
      delivered: { label: 'Servida', tone: 'purple' },
      pending_payment: { label: 'Por cobrar', tone: 'purple' },
      closed: { label: 'Cerrada', tone: 'neutral' },
      cancelled: { label: 'Cancelada', tone: 'danger' }
    };
    return values[status] || values.pending;
  }

  function csvCell(value) {
    let text = value === undefined || value === null ? '' : String(value);
    if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
    return `"${text.replace(/"/g, '""')}"`;
  }

  function paymentBucketsFor607(invoice, allPayments = []) {
    const buckets = { cash: 0, transfer: 0, card: 0, credit: 0, gift: 0, barter: 0, other: 0 };
    if (!invoice || typeof invoice !== 'object') return buckets;
    const total = Math.max(0, roundMoney(invoice.total));
    const invoicePayments = (Array.isArray(allPayments) ? allPayments : []).filter(
      payment => payment && payment.invoiceId === invoice.id
    );

    invoicePayments.forEach(payment => {
      const amount = Math.max(0, roundMoney(payment.amount));
      const method = String(payment.method || '').toLowerCase();
      if (method.includes('efectivo') || method === 'cash') buckets.cash += amount;
      else if (method.includes('transfer') || method.includes('cheque') || method.includes('depósito') || method.includes('deposito')) buckets.transfer += amount;
      else if (method.includes('tarjeta') || method.includes('nfc') || method.includes('contactless') || method === 'card') buckets.card += amount;
      else if (method.includes('bono') || method.includes('certificado')) buckets.gift += amount;
      else if (method.includes('permuta')) buckets.barter += amount;
      else buckets.other += amount;
    });

    let allocated = Object.values(buckets).reduce((sum, value) => sum + value, 0);
    if (allocated === 0 && toNumber(invoice.paidAmount) > 0) {
      const legacyPaid = Math.min(total, Math.max(0, roundMoney(invoice.paidAmount)));
      const legacyMethod = String(invoice.paymentMethod || invoice.paymentTerms || invoice.paymentTerm || '').toLowerCase();
      if (legacyMethod.includes('transfer') || legacyMethod.includes('cheque')) buckets.transfer = legacyPaid;
      else if (legacyMethod.includes('tarjeta') || legacyMethod.includes('nfc') || legacyMethod === 'card') buckets.card = legacyPaid;
      else buckets.cash = legacyPaid;
      allocated = legacyPaid;
    }

    const fullyAllocated = allocated >= total - 0.005 && total > 0;
    if (allocated > total && allocated > 0) {
      const factor = total / allocated;
      Object.keys(buckets).forEach(key => { buckets[key] = roundMoney(buckets[key] * factor); });
      allocated = Object.values(buckets).reduce((sum, value) => sum + value, 0);
    }
    buckets.credit = fullyAllocated ? 0 : roundMoney(Math.max(0, total - allocated));
    Object.keys(buckets).forEach(key => { buckets[key] = roundMoney(buckets[key]); });
    return buckets;
  }

  function classify607Invoice(invoice) {
    if (!invoice || !['invoice', 'credit_note', 'debit_note'].includes(invoice.docType) || invoice.status === 'cancelled') return 'excluded';
    const ncf = String(invoice.ncf || '').trim().toUpperCase();
    if (/^E\d{12}$/.test(ncf)) return 'electronic';
    if (!/^B\d{10}$/.test(ncf)) return 'invalid';
    const total = Math.max(0, toNumber(invoice.total));
    if (ncf.startsWith('B02') && total < 250000) return 'consumer-summary';
    const rnc = String(invoice.clientRnc || '').replace(/\D/g, '');
    if (ncf.startsWith('B02') && total >= 250000 && ![9, 11].includes(rnc.length)) return 'invalid';
    return 'detail';
  }

  function build607Record(invoice, allPayments = []) {
    if (classify607Invoice(invoice) !== 'detail') return null;
    const rnc = String(invoice.clientRnc || '').replace(/\D/g, '');
    const typeId = rnc.length === 9 ? 1 : (rnc.length === 11 ? 2 : 3);
    const buckets = paymentBucketsFor607(invoice, allPayments);
    return [
      rnc,
      typeId,
      String(invoice.ncf || '').trim().toUpperCase(),
      String(invoice.modifiedNcf || ''),
      Number(invoice.incomeType) || 1,
      String(invoice.date || '').replace(/\D/g, '').slice(0, 8),
      String(invoice.retentionDate || '').replace(/\D/g, '').slice(0, 8),
      roundMoney(invoice.taxableAmount !== undefined
        ? invoice.taxableAmount
        : Math.max(0, toNumber(invoice.subtotal) - toNumber(invoice.discountAmount))),
      roundMoney(invoice.itbis),
      roundMoney(invoice.itbisWithheld),
      roundMoney(invoice.itbisPerceived),
      roundMoney(invoice.incomeTaxWithheld),
      roundMoney(invoice.incomeTaxPerceived),
      roundMoney(invoice.selectiveTax),
      roundMoney(invoice.otherTaxes),
      roundMoney(invoice.legalTip),
      buckets.cash,
      buckets.transfer,
      buckets.card,
      buckets.credit,
      buckets.gift,
      buckets.barter,
      buckets.other
    ];
  }

  function build606Record(purchase) {
    const rnc = String(purchase && purchase.supplierRnc || '').replace(/\D/g, '');
    const typeId = rnc.length === 9 ? 1 : (rnc.length === 11 ? 2 : 3);
    const services = roundMoney(purchase && purchase.servicesAmount);
    const goods = roundMoney(purchase && (
      purchase.goodsAmount !== undefined
        ? purchase.goodsAmount
        : (services > 0 ? Math.max(0, toNumber(purchase.subtotal) - services) : purchase.subtotal)
    ));
    const totalBeforeTax = roundMoney(services + goods);
    return [
      rnc,
      typeId,
      String(purchase && purchase.expenseType || '09'),
      String(purchase && purchase.ncf || '').trim().toUpperCase(),
      String(purchase && purchase.modifiedNcf || '').trim().toUpperCase(),
      String(purchase && purchase.date || '').replace(/\D/g, '').slice(0, 8),
      String(purchase && purchase.paymentDate || '').replace(/\D/g, '').slice(0, 8),
      services,
      goods,
      totalBeforeTax,
      roundMoney(purchase && purchase.itbis),
      roundMoney(purchase && purchase.itbisWithheld),
      roundMoney(purchase && purchase.itbisProportional),
      roundMoney(purchase && purchase.itbisCost),
      roundMoney(purchase && purchase.itbisAdvance),
      roundMoney(purchase && purchase.itbisPerceived),
      String(purchase && purchase.incomeWithholdingType || ''),
      roundMoney(purchase && purchase.incomeTaxWithheld),
      roundMoney(purchase && purchase.incomeTaxPerceived),
      roundMoney(purchase && purchase.selectiveTax),
      roundMoney(purchase && purchase.otherTaxes),
      roundMoney(purchase && purchase.legalTip),
      String(purchase && purchase.paymentMethod || '04')
    ];
  }

  function build608Record(invoice) {
    if (!invoice || invoice.docType !== 'invoice' || invoice.status !== 'cancelled') return null;
    const ncf = String(invoice.ncf || '').trim().toUpperCase();
    if (!/^B\d{10}$/.test(ncf)) return null;
    const invoiceDate = String(invoice.date || '')
      .replace(/\D/g, '')
      .slice(0, 8);
    const cancellationType = String(invoice.cancellationType || '04').replace(/\D/g, '').padStart(2, '0');
    if (invoiceDate.length !== 8 || !/^(0[1-9]|10)$/.test(cancellationType)) return null;
    return [ncf, invoiceDate, cancellationType];
  }

  const QUOTE_WORKFLOW_STATUSES = ['draft', 'sent', 'viewed', 'accepted', 'rejected', 'expired', 'converted'];
  const RECURRING_FREQUENCIES = ['none', 'weekly', 'monthly', 'quarterly'];

  function quoteWorkflowMeta(value, dueDate, now = new Date()) {
    let status = QUOTE_WORKFLOW_STATUSES.includes(value) ? value : 'draft';
    const due = parseDateOnly(dueDate);
    const today = parseDateOnly(toLocalDateInput(now));
    if (due && today && due < today && !['accepted', 'rejected', 'converted'].includes(status)) {
      status = 'expired';
    }
    const metadata = {
      draft: { label: 'Borrador', tone: 'neutral' },
      sent: { label: 'Enviada', tone: 'blue' },
      viewed: { label: 'Vista', tone: 'indigo' },
      accepted: { label: 'Aceptada', tone: 'green' },
      rejected: { label: 'Rechazada', tone: 'red' },
      expired: { label: 'Vencida', tone: 'orange' },
      converted: { label: 'Convertida', tone: 'green' }
    };
    return { status, ...metadata[status] };
  }

  function calculateCommercialMetrics(items, globalDiscountPct = 0) {
    const rows = Array.isArray(items) ? items : [];
    const clampedGlobalPct = Math.min(100, Math.max(0, toNumber(globalDiscountPct)));
    const globalRate = clampedGlobalPct / 100;
    let netSales = 0;
    let knownCostSales = 0;
    let totalCost = 0;
    let coveredRows = 0;
    let maxLineDiscountPct = 0;

    rows.forEach(item => {
      const quantity = Math.max(0, toNumber(item && item.qty));
      const price = Math.max(0, toNumber(item && item.price));
      const lineDiscountPct = Math.min(100, Math.max(0, toNumber(item && item.discount)));
      const lineNet = price * quantity * (1 - (lineDiscountPct / 100)) * (1 - globalRate);
      netSales += lineNet;
      maxLineDiscountPct = Math.max(maxLineDiscountPct, lineDiscountPct);
      if (item && item.unitCost !== undefined && item.unitCost !== null && item.unitCost !== '' && Number.isFinite(Number(item.unitCost))) {
        const unitCost = Math.max(0, toNumber(item.unitCost));
        totalCost += unitCost * quantity;
        knownCostSales += lineNet;
        coveredRows += 1;
      }
    });

    const grossProfit = roundMoney(netSales - totalCost);
    const marginPct = netSales > 0 ? roundMoney((grossProfit / netSales) * 100) : 0;
    const costCoveragePct = netSales > 0 ? roundMoney((knownCostSales / netSales) * 100) : 0;
    return {
      netSales: roundMoney(netSales),
      totalCost: roundMoney(totalCost),
      grossProfit,
      marginPct,
      costCoveragePct,
      coveredRows,
      totalRows: rows.length,
      globalDiscountPct: roundMoney(clampedGlobalPct),
      maxLineDiscountPct: roundMoney(maxLineDiscountPct),
      maxDiscountPct: roundMoney(Math.max(clampedGlobalPct, maxLineDiscountPct))
    };
  }

  function commercialApprovalReasons(metrics, policy) {
    const source = metrics || {};
    const rules = policy || {};
    const reasons = [];
    const maxDiscountPct = Math.max(0, toNumber(rules.maxOperatorDiscountPct, 10));
    const minimumMarginPct = Math.max(0, toNumber(rules.minimumMarginPct, 15));
    const minimumCoveragePct = Math.min(100, Math.max(0, toNumber(rules.minimumCostCoveragePct, 80)));
    if (toNumber(source.maxDiscountPct) > maxDiscountPct) {
      reasons.push(`Descuento de ${roundMoney(source.maxDiscountPct)}% supera el máximo operativo de ${maxDiscountPct}%`);
    }
    if (toNumber(source.costCoveragePct) >= minimumCoveragePct && toNumber(source.marginPct) < minimumMarginPct) {
      reasons.push(`Margen de ${roundMoney(source.marginPct)}% queda por debajo del mínimo de ${minimumMarginPct}%`);
    }
    return reasons;
  }

  function nextRecurringDate(value, frequency) {
    const current = parseDateOnly(value);
    if (!current || !RECURRING_FREQUENCIES.includes(frequency) || frequency === 'none') return '';
    const next = new Date(current.getTime());
    if (frequency === 'weekly') next.setDate(next.getDate() + 7);
    if (frequency === 'monthly' || frequency === 'quarterly') {
      const originalDay = next.getDate();
      const monthsToAdd = frequency === 'monthly' ? 1 : 3;
      next.setDate(1);
      next.setMonth(next.getMonth() + monthsToAdd);
      const lastDay = new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate();
      next.setDate(Math.min(originalDay, lastDay));
    }
    return toLocalDateInput(next);
  }

  function stableCommercialFingerprint(documentData) {
    const data = documentData || {};
    const source = JSON.stringify({
      docType: data.docType || '',
      clientId: data.clientId || '',
      clientName: data.clientName || '',
      dueDate: data.dueDate || '',
      discountPct: roundMoney(data.discountPct),
      items: (Array.isArray(data.items) ? data.items : []).map(item => ({
        productId: item.productId || 'custom',
        description: item.description || '',
        price: roundMoney(item.price),
        qty: roundMoney(item.qty),
        discount: roundMoney(item.discount),
        unitCost: item.unitCost === undefined ? null : roundMoney(item.unitCost)
      }))
    });
    let hash = 2166136261;
    for (let index = 0; index < source.length; index += 1) {
      hash ^= source.charCodeAt(index);
      hash = Math.imul(hash, 16777619);
    }
    return (hash >>> 0).toString(36);
  }

﻿  // ─── Reporte Z / cierre de caja (M3B) ───
  function requireOpenCashSession(session) {
    if (!session || typeof session !== 'object' || !session.id) {
      throw new Error('Debes abrir una sesión de caja antes de vender en el POS.');
    }
    if (session.status && session.status !== 'open') {
      throw new Error('La sesión de caja está cerrada. Abre una nueva para vender.');
    }
    return true;
  }

  function expectedCashFor(session) {
    const s = session || {};
    return roundMoney(toNumber(s.initialCash) + toNumber(s.salesCash));
  }

  function buildZReport(session, invoices, options) {
    const opts = options || {};
    if (!session || typeof session !== 'object') throw new Error('Sesión de caja requerida para el reporte Z.');
    const sessionId = String(session.id || '');
    const byMethod = { cash: 0, card: 0, transfer: 0, credit: 0, other: 0 };
    const sales = [];
    const cancelled = [];
    (Array.isArray(invoices) ? invoices : []).forEach(inv => {
      if (!inv || typeof inv !== 'object') return;
      if (sessionId && String(inv.cashSessionId || '') !== sessionId) return;
      if (inv.docType && inv.docType !== 'invoice') return;
      const total = roundMoney(inv.total);
      const entry = { id: inv.id || '', number: String(inv.invoiceNumber || ''), total, method: String(inv.paymentMethod || '') };
      if (inv.status === 'cancelled') { cancelled.push(entry); return; }
      sales.push(entry);
      const group = paymentMethodGroup(inv.paymentMethod);
      byMethod[group] = roundMoney(byMethod[group] + total);
    });
    const salesTotal = roundMoney(sales.reduce((sum, s) => sum + s.total, 0));
    const cancelledTotal = roundMoney(cancelled.reduce((sum, s) => sum + s.total, 0));
    const expectedCash = expectedCashFor(session);
    const hasReal = session.realCash !== undefined && session.realCash !== null && session.realCash !== '' && Number.isFinite(Number(session.realCash));
    const realCash = hasReal ? roundMoney(session.realCash) : null;
    return {
      sessionId,
      openedBy: String(session.openedBy || ''),
      openedAt: opts.openedAt || '',
      closedAt: opts.closedAt || '',
      initialCash: roundMoney(session.initialCash),
      sessionTotals: {
        cash: roundMoney(session.salesCash),
        card: roundMoney(roundMoney(session.salesCard) + roundMoney(session.salesNfc)),
        transfer: roundMoney(session.salesTransfer),
        credit: roundMoney(session.salesCredit)
      },
      byMethod,
      salesCount: sales.length,
      salesTotal,
      cancelledCount: cancelled.length,
      cancelledTotal,
      cancelled,
      expectedCash,
      realCash,
      difference: hasReal ? roundMoney(realCash - expectedCash) : null,
      notes: String(session.notes || '')
    };
  }

  function zReportToCsv(report) {
    const r = report || {};
    const t = r.sessionTotals || {};
    const num = v => (v === null || v === undefined ? '' : (typeof v === 'number' ? String(v) : csvCell(v)));
    const rows = [
      ['Campo', 'Valor'],
      ['Sesion', r.sessionId], ['Cajero', r.openedBy], ['Apertura', r.openedAt], ['Cierre', r.closedAt],
      ['Fondo inicial', r.initialCash],
      ['Ventas efectivo', t.cash], ['Ventas tarjeta/NFC', t.card],
      ['Ventas transferencia', t.transfer], ['Ventas credito', t.credit],
      ['Cantidad de ventas', r.salesCount], ['Total ventas', r.salesTotal],
      ['Anulaciones', r.cancelledCount], ['Total anulado', r.cancelledTotal],
      ['Efectivo esperado', r.expectedCash], ['Efectivo contado', r.realCash],
      ['Diferencia', r.difference], ['Notas', r.notes]
    ];
    return rows.map(([k, v]) => `${csvCell(k)},${num(v)}`).join('\r\n');
  }

  function matchPosProductByCode(products, code) {
    const needle = String(code || '').trim().toLowerCase();
    if (!needle || !Array.isArray(products)) return null;
    return products.find(p => p && ((p.barcode && String(p.barcode).trim().toLowerCase() === needle) ||
      (p.sku && String(p.sku).trim().toLowerCase() === needle))) || null;
  }

  return {
    requireOpenCashSession,
    expectedCashFor,
    buildZReport,
    zReportToCsv,
    matchPosProductByCode,
    NCF_TYPES,
    SUPPORTED_COMPANY_CODES,
    RESTAURANT_ORDER_STATUSES,
    RESTAURANT_ACTIVE_STATUSES,
    normalizeCompanyCode,
    resolveCompanyCode,
    paymentMethodGroup,
    isCreditTerms,
    roundMoney,
    toCents,
    fromCents,
    toLocalDateInput,
    parseDateOnly,
    formatDate,
    isOverdue,
    extractTimestampMs,
    getDocumentModificationTime,
    normalizeNcfPrefix,
    buildNcf,
    isValidNcf,
    calculateInvoiceTotals,
    normalizeFiscalPeriod,
    recordBelongsToPeriod,
    ncfRangeStatus,
    assertNcfRangeAvailable,
    resolveLineTax,
    paymentStatus,
    invoiceEffectivePaid,
    invoiceNetTotal,
    invoiceBalance,
    normalizeTableName,
    normalizeRestaurantTables,
    restaurantItemsFingerprint,
    restaurantItemsChanged,
    canTransitionRestaurantOrder,
    isActiveRestaurantOrder,
    restaurantOrderTotal,
    restaurantStatusMeta,
    csvCell,
    paymentBucketsFor607,
    classify607Invoice,
    build607Record,
    build606Record,
    build608Record,
    QUOTE_WORKFLOW_STATUSES,
    RECURRING_FREQUENCIES,
    quoteWorkflowMeta,
    calculateCommercialMetrics,
    commercialApprovalReasons,
    nextRecurringDate,
    stableCommercialFingerprint
  };
});
