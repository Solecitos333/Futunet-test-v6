/**
 * M3 Automated Feature & Regression Test Suite
 *
 * M3A Coverage (Features #15, #16, #19, M2P, #20a):
 * - M3A-TAX: Per-row ITBIS rate selector (18%, 16%, 0% Exento, custom override) & Futunet product tax
 * - M3A-SHARE: Finalized invoice / NC / ND sharing, phone/email resolution, cancelled guard, detail & list triggers
 * - M3A-DIR: Clients & Products pagination, debounced search, primary CTAs, Cost/Margin/Stock badges
 * - M3A-QUICK: Client row & profile quick actions (Nueva Factura / Nueva Cotización)
 * - M3A-MULTIDRAFT: Multi-draft park, resume, discard, cloud/local sync, tenant/user isolation, corrupt JSON resilience
 * - M3A-M2P: All 5 M2 minor polish items
 * - M3A-CSP: Strict CSP, print block count, and .table-btn-label contracts
 *
 * (Structured cleanly so M3B can append #17 POS & #18 Cashier/Z-Report/Cash Guard tests.)
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const projectRoot = path.resolve(__dirname, '..');
const core = require('../js/billing-core.js');

async function createM3Env(options = {}) {
  const companyCode = options.companyCode || 'FUTUNETSRL';
  const user = Object.assign({
    uid: 'm3-user-1',
    email: 'admin@futunet.com.do',
    role: 'erp_admin',
    roles: ['erp_admin'],
    companyCode,
    displayName: 'Admin M3'
  }, options.user || {});

  const htmlContent = fs.readFileSync(path.join(projectRoot, 'facturacion.html'), 'utf8');
  const dom = new JSDOM(htmlContent, {
    url: 'https://futunet.test/facturacion.html',
    runScripts: 'outside-only'
  });
  const win = dom.window;

  if (options.initialLocalStorage && typeof options.initialLocalStorage === 'object') {
    for (const [k, v] of Object.entries(options.initialLocalStorage)) {
      win.localStorage.setItem(k, v);
    }
  }
  win.localStorage.setItem('active_company_code', companyCode);
  win.sessionStorage.setItem('active_company_code', companyCode);

  win.scrollTo = () => {};
  win.Chart = function () { return { destroy: () => {}, update: () => {} }; };
  win.URL.createObjectURL = () => 'blob:m3-test';
  win.URL.revokeObjectURL = () => {};
  win.print = () => {};
  if (win.HTMLElement && win.HTMLElement.prototype) {
    win.HTMLElement.prototype.scrollIntoView = () => {};
  }
  if (win.HTMLImageElement && win.HTMLImageElement.prototype) {
    Object.defineProperty(win.HTMLImageElement.prototype, 'complete', {
      configurable: true,
      get: () => true
    });
  }
  win.requestAnimationFrame = (cb) => setTimeout(cb, 0);
  win.confirm = () => true;

  const waUrls = [];
  const copiedTexts = [];
  const pdfCalls = [];
  const collectionCalls = [];

  win.safeOpenWhatsApp = (url) => { waUrls.push(url); };
  Object.defineProperty(win.navigator, 'clipboard', {
    configurable: true,
    value: {
      writeText: async (text) => { copiedTexts.push(text); }
    }
  });
  win.html2pdf = () => ({
    set: (opts) => {
      pdfCalls.push(opts);
      return { from: () => ({ save: async () => {} }) };
    }
  });

  const mockDatabase = new Map();
  if (options.seedData && typeof options.seedData === 'object') {
    for (const [key, val] of Object.entries(options.seedData)) {
      mockDatabase.set(key, val);
    }
  }

  const settingsColl = companyCode === 'FUTUNETSRL' ? 'futunet_settings' : 'creaticos_settings';
  if (!mockDatabase.has(`${settingsColl}/general`)) {
    mockDatabase.set(`${settingsColl}/general`, Object.assign({
      name: companyCode === 'CREATICOS' ? 'Creaticos Group' : 'Futunet',
      rnc: '132702077',
      phone: '809-555-0100',
      email: 'info@futunet.com.do',
      address: 'Santiago, RD',
      defaultTax: 18,
      invoicePrefix: companyCode === 'CREATICOS' ? 'CRE-' : 'FUT-',
      nextInvoiceNum: 1001,
      quotePrefix: 'COT-',
      nextQuoteNum: 1001,
      proformaPrefix: 'PROF-',
      nextProformaNum: 1001,
      ncfB01Prefix: 'B01',
      ncfB01Seq: 1,
      ncfB01Start: 1,
      ncfB01End: 99999999,
      ncfB02Prefix: 'B02',
      ncfB02Seq: 1,
      ncfB02Start: 1,
      ncfB02End: 99999999,
      ncfB03Prefix: 'B03',
      ncfB03Seq: 1,
      ncfB03Start: 1,
      ncfB03End: 99999999,
      ncfB04Prefix: 'B04',
      ncfB04Seq: 1,
      ncfB04Start: 1,
      ncfB04End: 99999999,
      ncfB12Prefix: 'B12',
      ncfB12Seq: 1,
      ncfB12Start: 1,
      ncfB12End: 99999999,
      ncfB14Prefix: 'B14',
      ncfB14Seq: 1,
      ncfB14Start: 1,
      ncfB14End: 99999999,
      ncfB15Prefix: 'B15',
      ncfB15Seq: 1,
      ncfB15Start: 1,
      ncfB15End: 99999999
    }, options.initialSettings || {}));
  }

  const failCollections = new Set(options.failWriteCollections || []);

  const createMockDocRef = (collName, docId) => ({
    id: docId,
    get: async () => {
      if (failCollections.has(collName)) throw new Error(`Simulated read error on ${collName}`);
      const key = `${collName}/${docId}`;
      const exists = mockDatabase.has(key);
      return { id: docId, exists, data: () => (exists ? mockDatabase.get(key) : {}) };
    },
    set: async (data, setOpts) => {
      if (failCollections.has(collName)) throw new Error(`Simulated write error on ${collName}`);
      const key = `${collName}/${docId}`;
      const existing = (setOpts && setOpts.merge && mockDatabase.has(key)) ? mockDatabase.get(key) : {};
      mockDatabase.set(key, Object.assign({}, existing, data));
    },
    delete: async () => {
      if (failCollections.has(collName)) throw new Error(`Simulated delete error on ${collName}`);
      mockDatabase.delete(`${collName}/${docId}`);
    },
    update: async (data) => {
      if (failCollections.has(collName)) throw new Error(`Simulated update error on ${collName}`);
      const key = `${collName}/${docId}`;
      const existing = mockDatabase.get(key) || {};
      mockDatabase.set(key, Object.assign({}, existing, data));
    }
  });

  const buildQuery = (name, filters = [], limitVal = null) => ({
    doc: (id) => createMockDocRef(name, id || 'doc_' + Math.random().toString(36).slice(2)),
    where: (field, op, val) => buildQuery(name, [...filters, { field, op, val }], limitVal),
    orderBy: () => buildQuery(name, filters, limitVal),
    limit: (n) => buildQuery(name, filters, n),
    startAfter: () => buildQuery(name, filters, limitVal),
    add: async (data) => {
      if (failCollections.has(name)) throw new Error(`Simulated add error on ${name}`);
      const id = 'auto_' + Math.random().toString(36).slice(2);
      mockDatabase.set(`${name}/${id}`, data);
      return createMockDocRef(name, id);
    },
    get: async () => {
      const prefix = `${name}/`;
      let docs = [];
      for (const [key, val] of mockDatabase.entries()) {
        if (!key.startsWith(prefix)) continue;
        const matches = filters.every(f => {
          if (f.op === '==') return val && val[f.field] === f.val;
          return true;
        });
        if (matches) docs.push({ id: key.slice(prefix.length), data: () => val });
      }
      if (typeof limitVal === 'number' && limitVal >= 0) {
        docs = docs.slice(0, limitVal);
      }
      return { docs, empty: docs.length === 0, size: docs.length, forEach: (cb) => docs.forEach(cb) };
    },
    onSnapshot: (cb) => { cb({ docs: [] }); return () => {}; }
  });

  win.FutunetFirebase = {
    db: {
      collection: (name) => {
        collectionCalls.push(name);
        return buildQuery(name);
      },
      batch: () => {
        const ops = [];
        return {
          set: (ref, data, opts) => ops.push(() => ref.set(data, opts)),
          update: (ref, data) => ops.push(() => ref.update(data)),
          delete: (ref) => ops.push(() => ref.delete()),
          commit: async () => { for (const op of ops) await op(); }
        };
      },
      runTransaction: async (callback) => {
        const tx = {
          get: async (docRef) => docRef.get(),
          set: (docRef, data, opts) => docRef.set(data, opts),
          update: (docRef, data) => docRef.update(data),
          delete: (docRef) => docRef.delete()
        };
        return callback(tx);
      }
    },
    auth: { signOut: async () => {} }
  };
  win.FutunetAuth = { signOut: async () => {} };
  win.FutunetGuard = {
    requireErpAccess: (_role, cb) => {
      if (typeof cb === 'function') cb({ uid: user.uid, email: user.email }, user);
    }
  };
  win.firebase = {
    firestore: {
      FieldValue: {
        serverTimestamp: () => new Date().toISOString(),
        increment: (n) => n,
        delete: () => undefined
      }
    },
    auth: () => ({
      currentUser: {
        uid: user.uid,
        email: user.email,
        displayName: user.displayName,
        emailVerified: true,
        getIdToken: async () => 'mock-id-token'
      }
    })
  };
  win.crypto = {
    getRandomValues: (arr) => {
      for (let i = 0; i < arr.length; i += 1) arr[i] = (i * 19 + 7) % 256;
      return arr;
    }
  };

  win.ERPBillingCore = core;
  win.BillingCore = core;

  const scripts = [
    path.join(projectRoot, 'js', 'facturacion.js'),
    path.join(projectRoot, 'js', 'erp-extensions.js'),
    path.join(projectRoot, 'js', 'billing-workflows.js'),
    path.join(projectRoot, 'js', 'billing-events.js')
  ];
  for (const scriptPath of scripts) {
    win.eval(fs.readFileSync(scriptPath, 'utf8'));
  }

  if (!options.skipInit) {
    await win.ERPBilling.init(user);
    await win.ERPBillingWorkflows.init(user);
    win.ERPExtensions.init(user);
  }

  return {
    win,
    mockDatabase,
    waUrls,
    copiedTexts,
    pdfCalls,
    collectionCalls,
    failCollections,
    $: (id) => win.document.getElementById(id),
    $$: (sel) => Array.from(win.document.querySelectorAll(sel)),
    getToasts: () => Array.from(win.document.querySelectorAll('#toast-container .erp-toast')).map(el => ({
      text: el.textContent,
      type: el.className
    })),
    clearToasts: () => {
      const c = win.document.getElementById('toast-container');
      if (c) c.innerHTML = '';
    },
    close: () => dom.window.close()
  };
}

// ============================================================================
// 1. FEATURE #15 — PER-ROW ITBIS RATE SELECTOR & FUTUNET PRODUCT TAX
// ============================================================================

test('M3A-TAX: per-row ITBIS selector (18%, 16%, 0% Exento) persists 0% across edits, save, reload, duplicate & quote conversion', async () => {
  const env = await createM3Env({
    companyCode: 'FUTUNETSRL',
    seedData: {
      'futunet_clients/c1': { name: 'Cliente Fiscal SRL', rnc: '132702077', phone: '8095550101', email: 'c1@test.do' },
      'products/p_exempt': { title: 'Libro Educativo', price: 500, tax: 0, stock: 12, isActive: true },
      'products/p_legacy_null': { title: 'Cable Legacy', price: 100, tax: null, stock: 20, isActive: true }
    }
  });
  try {
    env.win.ERPBilling.openNewInvoiceForm();
    env.$('form-invoice-client-name').value = 'Cliente Fiscal SRL';
    env.$('form-invoice-client-id').value = 'c1';
    env.$('form-invoice-client-rnc').value = '132702077';
    env.$('form-invoice-ncf-type').value = 'B02';

    const tbody = env.$('invoice-form-items-body');
    const row1 = tbody.querySelector('tr');
    row1.querySelector('.row-product-search').value = 'Servicio 16%';
    row1.querySelector('.row-price').value = '1000';
    row1.querySelector('.row-qty').value = '1';
    const sel1 = row1.querySelector('.row-tax-rate');
    assert.ok(sel1, 'Row must render .row-tax-rate select');
    sel1.value = '16';
    env.win.ERPBilling.handleRowTaxRateChange(sel1);
    assert.equal(row1.querySelector('.row-tax').value, '160.00');

    // Add row 2 with 0% Exento and verify editing price/qty never snaps back to 18%
    env.win.ERPBilling.addInvoiceFormItemRow();
    const row2 = tbody.querySelectorAll('tr')[1];
    row2.querySelector('.row-product-search').value = 'Producto Exento';
    row2.querySelector('.row-price').value = '500';
    row2.querySelector('.row-qty').value = '1';
    const sel2 = row2.querySelector('.row-tax-rate');
    sel2.value = '0';
    env.win.ERPBilling.handleRowTaxRateChange(sel2);
    assert.equal(row2.querySelector('.row-tax').value, '0.00');
    assert.equal(row2.querySelector('.row-tax').dataset.percent, '0');

    row2.querySelector('.row-price').value = '750';
    row2.querySelector('.row-qty').value = '2';
    env.win.ERPBilling.handleRowPriceQtyChange(row2.querySelector('.row-price'));
    assert.equal(row2.querySelector('.row-tax').value, '0.00');
    assert.equal(row2.querySelector('.row-tax').dataset.percent, '0');
    assert.equal(sel2.value, '0');

    // Subtotal = 1000 + 1500 = 2500; ITBIS = 160; Total = 2660
    assert.match(env.$('form-summary-subtotal').textContent, /2,500\.00/);
    assert.match(env.$('form-summary-itbis').textContent, /160\.00/);
    assert.match(env.$('form-summary-total').textContent, /2,660\.00/);

    // Save as quote first so we can test editQuote, duplicateDocument, and convertQuoteFromList
    env.$('form-invoice-doc-type').value = 'quote';
    env.win.ERPBilling.handleDocTypeChange('quote');
    await env.win.ERPBilling.saveInvoice({ preventDefault: () => {} });

    const savedQuoteEntry = Array.from(env.mockDatabase.entries()).find(([k, v]) => k.startsWith('futunet_invoices/') && v.docType === 'quote');
    assert.ok(savedQuoteEntry, 'Quote must be saved in Firestore');
    const [savedKey, savedQuote] = savedQuoteEntry;
    const savedQuoteId = savedKey.split('/')[1];
    assert.equal(savedQuote.items[0].taxRate, 16);
    assert.equal(savedQuote.items[1].taxRate, 0);
    assert.equal(savedQuote.items[1].tax, 0);

    // Reload via editQuote and confirm 0% and 16% selectors stay intact
    env.win.ERPBilling.editQuote(savedQuoteId);
    const reloadedRows = env.$('invoice-form-items-body').querySelectorAll('tr');
    assert.equal(reloadedRows[0].querySelector('.row-tax-rate').value, '16');
    assert.equal(reloadedRows[1].querySelector('.row-tax-rate').value, '0');
    assert.equal(reloadedRows[1].querySelector('.row-tax').value, '0.00');

    // Draft snapshot also preserves 0%
    const draftSnap = env.win.ERPBillingWorkflows.documentSnapshotFromForm();
    assert.equal(draftSnap.items[1].taxRate, 0);

    // Duplicate & Convert preserve 0%
    env.win.ERPBilling.duplicateDocument(savedQuoteId);
    assert.equal(env.$('invoice-form-items-body').querySelectorAll('tr')[1].querySelector('.row-tax-rate').value, '0');

    env.win.ERPBilling.convertQuoteFromList(savedQuoteId);
    const convRows = env.$('invoice-form-items-body').querySelectorAll('tr');
    assert.equal(convRows[1].querySelector('.row-tax-rate').value, '0');
    assert.equal(convRows[1].querySelector('.row-tax').value, '0.00');

    // Manual RD$ override selects hidden 'custom' option and uses taxMode: 'amount'
    const manualTaxInput = convRows[1].querySelector('.row-tax');
    manualTaxInput.value = '45.00';
    env.win.ERPBilling.handleRowTaxChange(manualTaxInput);
    assert.equal(convRows[1].querySelector('.row-tax-rate').value, 'custom');
    assert.equal(manualTaxInput.dataset.override, 'true');

    // Remove/Restore batch actions sync .row-tax-rate
    env.win.ERPBilling.removeAllRowTaxes();
    assert.equal(convRows[0].querySelector('.row-tax-rate').value, '0');
    assert.equal(convRows[0].querySelector('.row-tax').value, '0.00');
    env.win.ERPBilling.restoreAllRowTaxes();
    assert.equal(convRows[0].querySelector('.row-tax-rate').value, '16');
    assert.equal(convRows[0].querySelector('.row-tax').value, '160.00');

    // Legacy null product tax falls back to defaultTax (18%), not 0%
    env.win.ERPBilling.addInvoiceFormItemRow();
    const row3 = env.$('invoice-form-items-body').querySelectorAll('tr')[2];
    const search3 = row3.querySelector('.row-product-search');
    search3.value = 'Cable Legacy';
    env.win.ERPBilling.searchRowProductAutocomplete(search3, row3.id);
    const acItems = Array.from(row3.querySelectorAll('.row-autocomplete-list .autocomplete-item'));
    const legacyChoice = acItems.find(el => el.textContent.includes('Cable Legacy'));
    assert.ok(legacyChoice);
    legacyChoice.click();
    assert.equal(row3.querySelector('.row-tax-rate').value, '18');
    assert.equal(row3.querySelector('.row-tax').value, '18.00');
  } finally {
    env.close();
  }
});

test('M3A-TAX: Futunet product tax UI enabled, persisted, and applied in POS without null-coercion to 0%', async () => {
  const env = await createM3Env({
    companyCode: 'FUTUNETSRL',
    initialSettings: { defaultTax: undefined },
    seedData: {
      'products/p_fut_0': { title: 'Producto Exento Futunet', desc: 'Libro', price: 200, tax: 0, stock: 5, isActive: true },
      'products/p_fut_null': { title: 'Router Sin Tax', desc: 'Legacy', price: 1000, tax: null, stock: 5, isActive: true }
    }
  });
  try {
    // handleModalSourceChange keeps #form-product-tax-group visible for Futunet
    env.win.ERPBilling.openNewProductForm();
    assert.equal(env.$('form-product-source').value, 'futunet');
    assert.equal(env.$('form-product-tax-group').style.display, 'block');
    // Fallback defaultTax when undefined is 18 (not NaN)
    assert.equal(env.$('form-product-tax').value, '18');

    // Edit existing Futunet product with 0% tax
    env.win.ERPBilling.openEditProductForm('p_fut_0', false);
    assert.equal(env.$('form-product-tax').value, '0');

    // Save Futunet product with 16% tax
    env.$('form-product-tax').value = '16';
    env.$('form-product-stock').value = '8';
    await env.win.ERPBilling.saveProduct({ preventDefault: () => {} });
    assert.equal(env.mockDatabase.get('products/p_fut_0').tax, 16);

    // POS addPosCartItem: tax: null falls back to 18 (not 0), tax: 16 stays 16
    env.win.ERPBilling.switchSubTab('invoices', 'pos');
    env.$('form-cash-open-amount').value = '100';
    await env.win.ERPBilling.openCashSession({ preventDefault: () => {} });

    env.win.ERPBilling.addPosCartItem({ id: 'p_fut_null', title: 'Router Sin Tax', price: 1000, tax: null, stock: 5, _isCreaticos: false });
    env.win.ERPBilling.addPosCartItem({ id: 'p_fut_0', title: 'Producto Exento Futunet', price: 200, tax: 16, stock: 5, _isCreaticos: false });
    // ITBIS: 1000 * 18% + 200 * 16% = 180 + 32 = 212
    assert.match(env.$('pos-total-itbis').textContent, /212\.00/);
  } finally {
    env.close();
  }
});

// ============================================================================
// 2. FEATURE #16 — FINALIZED INVOICE SHARING & CUSTOMER DELIVERY
// ============================================================================

test('M3A-SHARE: finalized invoices share via WhatsApp/Email/Copy/PDF without public_quote_links; cancelled invoices blocked', async () => {
  const env = await createM3Env({
    companyCode: 'FUTUNETSRL',
    seedData: {
      'futunet_clients/c_phone': { name: 'Ana Comercial', phone: '809-555-0199', email: 'ana@empresa.do' },
      'futunet_invoices/inv_final': {
        docType: 'invoice', invoiceNumber: 'FUT-2001', ncf: 'B0100000010',
        clientId: 'c_phone', clientName: 'Ana Comercial',
        date: '2026-11-10', dueDate: '2026-11-25', paymentTerms: '15 días',
        subtotal: 1000, discountAmount: 0, itbis: 180, total: 1180, paidAmount: 200, status: 'partial',
        items: [{ description: 'Router Pro', price: 1000, qty: 1, tax: 180, taxRate: 18, total: 1180 }]
      },
      'futunet_invoices/inv_no_contact': {
        docType: 'invoice', invoiceNumber: 'FUT-2002',
        clientName: 'Cliente Sin Datos', date: '2026-11-12', dueDate: '2026-11-12',
        subtotal: 500, itbis: 90, total: 590, paidAmount: 590, status: 'paid',
        customerSnapshot: { phone: 'N/D', email: undefined },
        items: [{ description: 'Cable', price: 500, qty: 1, tax: 90, total: 590 }]
      },
      'futunet_invoices/nc_1': {
        docType: 'credit_note', invoiceNumber: 'NC-100', ncf: 'B0400000001', modifiedNcf: 'B0100000010',
        clientId: 'c_phone', clientName: 'Ana Comercial', date: '2026-11-14',
        subtotal: 100, itbis: 18, total: 118, status: 'issued',
        items: [{ description: 'Ajuste', price: 100, qty: 1, tax: 18, total: 118 }]
      },
      'futunet_invoices/inv_cancelled': {
        docType: 'invoice', invoiceNumber: 'FUT-9999',
        clientName: 'Anulada SRL', date: '2026-11-01', dueDate: '2026-11-01',
        subtotal: 100, itbis: 18, total: 118, status: 'cancelled',
        items: [{ description: 'Item', price: 100, qty: 1, tax: 18, total: 118 }]
      }
    }
  });
  try {
    // 1. Detail view slot shows Compartir for finalized invoice and hides for cancelled
    await env.win.ERPBilling.viewInvoice('inv_final');
    assert.equal(env.$('view-share-actions-slot').hidden, false);
    assert.ok(env.$('btn-view-share-invoice'), '#btn-view-share-invoice must render in #view-share-actions-slot');

    // Click Compartir from detail view via delegated event
    env.$('btn-view-share-invoice').click();
    await new Promise(r => setTimeout(r, 15));

    const summaryEl = env.$('commercial-share-summary');
    assert.ok(summaryEl, 'Share summary dialog must open for finalized invoice');
    assert.match(summaryEl.textContent, /FUT-2001/);
    assert.match(summaryEl.textContent, /B0100000010/);
    assert.match(summaryEl.textContent, /980\.00/);
    assert.doesNotMatch(summaryEl.textContent, /undefined/);

    // Must NOT touch public_quote_links
    const quoteLinks = Array.from(env.mockDatabase.keys()).filter(k => k.startsWith('public_quote_links/'));
    assert.equal(quoteLinks.length, 0);

    // WhatsApp button has prefilled DR phone +18095550199
    const waBtn = env.win.document.querySelector('[data-share-channel="whatsapp"]');
    assert.match(waBtn.dataset.shareUrl, /^https:\/\/wa\.me\/18095550199\?text=/);
    waBtn.click();
    await new Promise(r => setTimeout(r, 15));
    assert.equal(env.waUrls.length, 1);

    // Email button has valid mailto without undefined
    const emailBtn = env.win.document.querySelector('[data-share-channel="email"]');
    assert.match(emailBtn.dataset.shareUrl, /^mailto:ana%40empresa\.do\?subject=/);
    assert.doesNotMatch(emailBtn.dataset.shareUrl, /undefined/);

    // Copy summary
    const copyBtn = env.win.document.querySelector('[data-share-channel="copy"]');
    copyBtn.click();
    await new Promise(r => setTimeout(r, 15));
    assert.equal(env.copiedTexts.length, 1);
    assert.match(env.copiedTexts[0], /FUT-2001/);

    // PDF download trigger
    const pdfBtn = env.win.document.querySelector('[data-share-channel="pdf"]');
    pdfBtn.click();
    for (let attempt = 0; attempt < 250 && env.pdfCalls.length === 0; attempt += 1) {
      await new Promise(r => setTimeout(r, 20));
    }
    assert.ok(env.pdfCalls.length >= 1, 'PDF share channel must trigger downloadInvoicePDF');

    // delivery_prepared events logged
    const events = Array.from(env.mockDatabase.entries()).filter(([k, v]) => k.startsWith('futunet_document_events/') && v.action === 'delivery_prepared');
    assert.ok(events.length >= 2);

    // Close any open dialog
    const openDialogClose = env.win.document.querySelector('.erp-action-dialog [data-close-dialog]');
    if (openDialogClose) openDialogClose.click();

    // 2. Invoice without phone/email falls back safely to wa.me/?text= and mailto:?subject=
    await env.win.ERPBillingWorkflows.openShareDialog('inv_no_contact');
    const waFallbackBtn = env.win.document.querySelector('[data-share-channel="whatsapp"]');
    const emailFallbackBtn = env.win.document.querySelector('[data-share-channel="email"]');
    assert.match(waFallbackBtn.dataset.shareUrl, /^https:\/\/wa\.me\/\?text=/);
    assert.match(emailFallbackBtn.dataset.shareUrl, /^mailto:\?subject=/);
    assert.doesNotMatch(emailFallbackBtn.dataset.shareUrl, /undefined|N\/D/);
    env.win.document.querySelector('.erp-action-dialog [data-close-dialog]')?.click();

    // 3. Credit note sharing works even if document_events write fails
    env.failCollections.add('futunet_document_events');
    await env.win.ERPBillingWorkflows.openShareDialog('nc_1');
    assert.match(env.$('commercial-share-summary').textContent, /Nota de Crédito NC-100/);
    env.win.document.querySelector('.erp-action-dialog [data-close-dialog]')?.click();
    env.failCollections.delete('futunet_document_events');

    // 4. Cancelled invoice blocked with warning toast and hidden in view/list
    await env.win.ERPBilling.viewInvoice('inv_cancelled');
    assert.equal(env.$('view-share-actions-slot').hidden, true);
    assert.equal(env.$('btn-view-share-invoice'), null);
    env.clearToasts();
    await env.win.ERPBillingWorkflows.openShareDialog('inv_cancelled');
    assert.ok(env.getToasts().some(t => t.text.includes('anulado')));

    // List table has share buttons for inv_final, inv_no_contact, nc_1, and NOT inv_cancelled
    env.win.ERPBilling.renderInvoicesTable();
    const listShareAttrs = env.$$('#invoices-table-body [data-erp-click*="openShareDialog"]').map(el => el.getAttribute('data-erp-click'));
    assert.ok(listShareAttrs.some(s => s.includes('inv_final')));
    assert.ok(listShareAttrs.some(s => s.includes('nc_1')));
    assert.equal(listShareAttrs.some(s => s.includes('inv_cancelled')), false);
  } finally {
    env.close();
  }
});

// ============================================================================
// 3. FEATURE #19 — DIRECTORIES, QUICK ACTIONS & MULTI-DRAFTS
// ============================================================================

test('M3A-DIR: Clients & Products pagination, debounced search, CTAs, Cost/Margin/Stock columns & non-admin gating', async () => {
  const seedData = {};
  for (let i = 1; i <= 12; i += 1) {
    const pad = String(i).padStart(2, '0');
    seedData[`creaticos_clients/c_${pad}`] = {
      name: i === 12 ? null : `Cliente ${pad}`,
      rnc: `1310000${pad}`,
      phone: `809-555-00${pad}`,
      email: `c${pad}@test.do`
    };
  }
  for (let i = 1; i <= 12; i += 1) {
    const pad = String(i).padStart(2, '0');
    seedData[`products/p_${pad}`] = {
      title: `Producto ${pad}`,
      desc: `Desc ${pad}`,
      price: i === 1 ? 0 : (i * 100),
      cost: i === 1 ? 50 : (i === 2 ? null : (i === 3 ? 350 : i * 60)),
      stock: i === 1 ? 0 : (i === 2 ? 3 : 25),
      reorderPoint: 5,
      tax: i === 4 ? 0 : 18,
      isActive: true
    };
  }
  seedData['creaticos_products/cp_1'] = { name: 'Servicio Diseño', price: 1000, cost: 900, tax: 18, isActive: true };

  const adminEnv = await createM3Env({ companyCode: 'CREATICOS', seedData });
  try {
    // Clients pagination (>10 items)
    adminEnv.win.ERPBilling.renderClientsTable();
    assert.equal(adminEnv.$$('#clients-table-body tr').length, 10);
    const clientPageBtns = adminEnv.$$('#clients-pagination .pagination-btn');
    assert.ok(clientPageBtns.some(b => b.textContent === '2'));
    clientPageBtns.find(b => b.textContent === '2').click();
    assert.equal(adminEnv.$$('#clients-table-body tr').length, 2);

    // Debounced client search resets to page 1 and empty clears pagination
    adminEnv.$('clients-search').value = 'Cliente 05';
    adminEnv.win.ERPBilling.applyClientFilters('debounce');
    await new Promise(r => setTimeout(r, 240));
    assert.equal(adminEnv.$$('#clients-table-body tr').length, 1);

    adminEnv.$('clients-search').value = 'NO_EXISTE_XYZ';
    adminEnv.win.ERPBilling.applyClientFilters();
    assert.equal(adminEnv.$('clients-pagination').innerHTML, '');

    // Primary + Nuevo Cliente CTA opens client form
    assert.ok(adminEnv.$('btn-new-client'));
    adminEnv.$('btn-new-client').click();
    assert.equal(adminEnv.$('subtab-clients-form').classList.contains('is-active'), true);

    // Products pagination & Cost/Margin/Stock badges on Futunet catalog
    adminEnv.$('products-source-filter').value = 'futunet';
    adminEnv.win.ERPBilling.applyProductFilters();
    assert.equal(adminEnv.$$('#products-table-body tr').length, 10);
    adminEnv.$$('#products-pagination .pagination-btn').find(b => b.textContent === '2').click();
    assert.equal(adminEnv.$$('#products-table-body tr').length, 2);

    // Reset to page 1 to inspect edge rows (p_01 price=0, p_02 cost=null & stock=3 Bajo, p_03 negative margin)
    adminEnv.$('products-search').value = 'Producto 01';
    adminEnv.win.ERPBilling.applyProductFilters();
    const row01Text = adminEnv.$('products-table-body').textContent;
    assert.match(row01Text, /RD\$\s*50\.00/);
    assert.match(row01Text, /Agotado \(0\)/);
    assert.doesNotMatch(row01Text, /NaN|Infinity/);

    adminEnv.$('products-search').value = 'Producto 02';
    adminEnv.win.ERPBilling.applyProductFilters();
    const row02Text = adminEnv.$('products-table-body').textContent;
    assert.match(row02Text, /Bajo \(3\)/);
    assert.match(row02Text, /—/);

    adminEnv.$('products-search').value = 'Producto 03';
    adminEnv.win.ERPBilling.applyProductFilters();
    const row03Badge = adminEnv.win.document.querySelector('#products-table-body .badge-cancelled');
    assert.ok(row03Badge && row03Badge.textContent.includes('%'), 'Negative margin must render danger badge');

    // Creaticos service without stock shows N/A and <15% margin shows warning badge
    adminEnv.$('products-source-filter').value = 'creaticos';
    adminEnv.$('products-search').value = '';
    adminEnv.win.ERPBilling.applyProductFilters();
    const crText = adminEnv.$('products-table-body').textContent;
    assert.match(crText, /N\/A/);
    assert.match(crText, /10\.0%/);

    // Blank cost saves as null (not 0)
    adminEnv.win.ERPBilling.openNewProductForm();
    adminEnv.$('form-product-name').value = 'Servicio Sin Costo';
    adminEnv.$('form-product-price').value = '500';
    adminEnv.$('form-product-cost').value = '';
    await adminEnv.win.ERPBilling.saveProduct({ preventDefault: () => {} });
    const savedNoCost = Array.from(adminEnv.mockDatabase.entries()).find(([k, v]) => k.startsWith('creaticos_products/') && v.name === 'Servicio Sin Costo');
    assert.ok(savedNoCost);
    assert.equal(savedNoCost[1].cost, null);
  } finally {
    adminEnv.close();
  }

  // Non-admin operator hides #btn-new-product
  const opEnv = await createM3Env({
    companyCode: 'FUTUNETSRL',
    user: { uid: 'op-1', role: 'erp_operator', roles: ['erp_operator'], companyCode: 'FUTUNETSRL' }
  });
  try {
    assert.equal(opEnv.$('btn-new-product').hidden, true);
  } finally {
    opEnv.close();
  }
});

test('M3A-QUICK: Client row and profile quick actions prefill invoice/quote without double-init or state leaks', async () => {
  const env = await createM3Env({
    companyCode: 'FUTUNETSRL',
    seedData: {
      'futunet_clients/c_vip': {
        name: 'Distribuidora VIP', rnc: '132702077', phone: '809-555-7777', email: 'vip@cliente.do', address: 'Av. Central 45'
      }
    }
  });
  try {
    let bannerCalls = 0;
    const origCheckBanner = env.win.ERPBillingWorkflows.checkDraftBanner;
    env.win.ERPBillingWorkflows.checkDraftBanner = () => {
      bannerCalls += 1;
      return origCheckBanner();
    };

    // 1. From Clients table row: Nueva Cotización
    env.win.ERPBilling.renderClientsTable();
    const quoteQuickBtn = env.win.document.querySelector('#clients-table-body [data-erp-click*="\'quote\'"]');
    assert.ok(quoteQuickBtn, 'Client row must render Nueva Cotización quick action');
    quoteQuickBtn.click();

    assert.equal(bannerCalls, 1, 'Quick action must call checkDraftBanner exactly once');
    assert.equal(env.$('panel-invoices').classList.contains('is-active'), true);
    assert.equal(env.$('subtab-invoices-form').classList.contains('is-active'), true);
    assert.equal(env.$('form-invoice-doc-type').value, 'quote');
    assert.equal(env.$('form-invoice-ncf-type').disabled, true);
    assert.equal(env.$('form-invoice-client-id').value, 'c_vip');
    assert.equal(env.$('form-invoice-client-name').value, 'Distribuidora VIP');
    assert.equal(env.$('form-invoice-client-rnc').value, '132702077');
    assert.equal(env.$('form-invoice-client-phone').value, '809-555-7777');
    assert.equal(env.$('form-invoice-client-email').value, 'vip@cliente.do');
    assert.equal(env.$('form-invoice-client-address').value, 'Av. Central 45');

    // 2. From Client Profile: Nueva Factura
    await env.win.ERPBilling.viewClientProfile('c_vip');
    assert.equal(env.$('panel-client-profile').classList.contains('is-active'), true);
    env.$('btn-profile-new-invoice').click();

    assert.equal(env.$('form-invoice-doc-type').value, 'invoice');
    assert.equal(env.$('form-invoice-ncf-type').disabled, false);
    assert.equal(env.$('form-invoice-client-id').value, 'c_vip');
    assert.equal(env.$('form-invoice-client-name').value, 'Distribuidora VIP');

    // 3. Invalid clientId shows danger toast cleanly
    env.clearToasts();
    env.win.ERPBilling.openNewInvoiceForClient('missing_id', 'invoice');
    assert.ok(env.getToasts().some(t => t.type.includes('danger')));
  } finally {
    env.close();
  }
});

test('M3A-MULTIDRAFT: park, resume, discard, cloud/local persistence, tenant/user isolation & corrupt JSON safety', async () => {
  const corruptKey = 'erp_billing_parked_drafts_FUTUNETSRL_m3-user-1';
  const env = await createM3Env({
    companyCode: 'FUTUNETSRL',
    initialLocalStorage: {
      [corruptKey]: '{broken-json'
    }
  });
  try {
    // Corrupted JSON did not throw during init and keeps parked panel hidden
    assert.equal(env.$('billing-parked-drafts-panel').hidden, true);

    // Parking empty form warns without adding entry
    env.win.ERPBilling.openNewInvoiceForm();
    env.clearToasts();
    const emptyRes = await env.win.ERPBillingWorkflows.parkCurrentDraft();
    assert.equal(emptyRes, null);
    assert.ok(env.getToasts().some(t => t.type.includes('warning')));

    // Park Draft #1
    env.$('form-invoice-client-name').value = 'Cliente Borrador 1';
    env.$('invoice-form-items-body').querySelector('.row-product-search').value = 'Servicio A';
    env.$('invoice-form-items-body').querySelector('.row-price').value = '1000';
    const parked1 = await env.win.ERPBillingWorkflows.parkCurrentDraft();
    assert.ok(parked1 && parked1.draftId);
    assert.equal(env.$('form-invoice-client-name').value, '');
    assert.equal(env.win.localStorage.getItem('erp_billing_draft_FUTUNETSRL_m3-user-1'), null);

    // Park Draft #2 (quote)
    env.$('form-invoice-doc-type').value = 'quote';
    env.$('form-invoice-client-name').value = 'Cliente Borrador 2';
    env.$('invoice-form-items-body').querySelector('.row-product-search').value = 'Servicio B';
    env.$('invoice-form-items-body').querySelector('.row-price').value = '2000';
    const parked2 = await env.win.ERPBillingWorkflows.parkCurrentDraft();
    assert.ok(parked2 && parked2.draftId);

    assert.equal(env.$('billing-parked-drafts-panel').hidden, false);
    assert.equal(env.$('billing-parked-drafts-count').textContent, '2');

    // Cloud doc uses deterministic ID with allow get & valid billing_draft schema
    const cloudParked = env.mockDatabase.get('futunet_billing_drafts/m3-user-1_invoice_editor_parked');
    assert.ok(cloudParked);
    assert.equal(cloudParked.ownerId, 'm3-user-1');
    assert.equal(cloudParked.companyCode, 'FUTUNETSRL');
    assert.equal(cloudParked.formType, 'invoice-editor');
    assert.equal(cloudParked.data.drafts.length, 2);

    // Resume Draft #1 -> populates form and leaves Draft #2 parked
    const resumed = await env.win.ERPBillingWorkflows.resumeParkedDraft(parked1.draftId);
    assert.equal(resumed, true);
    assert.equal(env.$('form-invoice-client-name').value, 'Cliente Borrador 1');
    assert.equal(env.$('billing-parked-drafts-count').textContent, '1');

    // Discard Draft #2 offline (simulated Firestore error still discards locally)
    env.failCollections.add('futunet_billing_drafts');
    const discarded = await env.win.ERPBillingWorkflows.discardParkedDraft(parked2.draftId);
    assert.equal(discarded, true);
    assert.equal(env.$('billing-parked-drafts-panel').hidden, true);
    assert.equal(env.win.ERPBillingWorkflows.getParkedDrafts().length, 0);
  } finally {
    env.close();
  }

  // Tenant & User Isolation check
  const tenantA = await createM3Env({ companyCode: 'CREATICOS', user: { uid: 'uid-a', roles: ['erp_admin'], companyCode: 'CREATICOS' } });
  try {
    tenantA.win.ERPBilling.openNewInvoiceForm();
    tenantA.$('form-invoice-client-name').value = 'Solo Creaticos';
    tenantA.$('invoice-form-items-body').querySelector('.row-product-search').value = 'Item C';
    tenantA.$('invoice-form-items-body').querySelector('.row-price').value = '100';
    await tenantA.win.ERPBillingWorkflows.parkCurrentDraft();
    const localSnapshot = {
      'erp_billing_parked_drafts_CREATICOS_uid-a': tenantA.win.localStorage.getItem('erp_billing_parked_drafts_CREATICOS_uid-a')
    };

    const tenantB = await createM3Env({
      companyCode: 'FUTUNETSRL',
      user: { uid: 'uid-a', roles: ['erp_admin'], companyCode: 'FUTUNETSRL' },
      initialLocalStorage: localSnapshot
    });
    try {
      assert.equal(tenantB.win.ERPBillingWorkflows.getParkedDrafts().length, 0, 'CREATICOS parked drafts must never leak into FUTUNETSRL');
    } finally {
      tenantB.close();
    }

    const userB = await createM3Env({
      companyCode: 'CREATICOS',
      user: { uid: 'uid-b', roles: ['erp_admin'], companyCode: 'CREATICOS' },
      initialLocalStorage: localSnapshot
    });
    try {
      assert.equal(userB.win.ERPBillingWorkflows.getParkedDrafts().length, 0, 'uid-a parked drafts must never leak into uid-b');
    } finally {
      userB.close();
    }
  } finally {
    tenantA.close();
  }
});

// ============================================================================
// 4. M2 MINOR POLISH ITEMS (ALL 5)
// ============================================================================

test('M3A-M2P: all 5 M2 minor polish fixes behave accurately', async () => {
  // (1) Settings invalid listener switches only to FIRST invalid tab per submit frame
  const env = await createM3Env({ companyCode: 'FUTUNETSRL' });
  try {
    env.win.ERPBilling.loadSettingsForm();
    env.win.ERPBilling.switchSettingsTab('integrations');
    const rncInput = env.$('set-company-rnc'); // in 'company' tab (tab 1)
    const invPrefixInput = env.$('set-invoice-prefix'); // in 'ncf' tab (tab 2)
    rncInput.value = '';
    invPrefixInput.value = '';
    rncInput.dispatchEvent(new env.win.Event('invalid', { bubbles: false, cancelable: true }));
    invPrefixInput.dispatchEvent(new env.win.Event('invalid', { bubbles: false, cancelable: true }));
    assert.equal(env.$('settings-panel-company').hidden, false, 'Must stop on first invalid tab (company), not last (ncf)');
    assert.equal(env.$('settings-panel-ncf').hidden, true);
    await Promise.resolve(); // microtask resets lock

    // (5) Stacked openDialog Escape closes ONLY topmost dialog and stops immediate propagation
    const d1 = env.win.ERPBillingWorkflows.openDialog('Dialogo Fondo', 'Contenido 1');
    const d2 = env.win.ERPBillingWorkflows.openDialog('Dialogo Superior', 'Contenido 2');
    let extraDocListenerCalls = 0;
    env.win.document.addEventListener('keydown', () => { extraDocListenerCalls += 1; }, true);
    env.win.document.dispatchEvent(new env.win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    assert.equal(env.$$('.erp-action-dialog.is-open').length, 1, 'Topmost dialog closed, bottom dialog remains');
    assert.equal(env.win.document.querySelector('.erp-action-dialog.is-open .erp-action-dialog-title').textContent, 'Dialogo Fondo');
    assert.equal(extraDocListenerCalls, 0, 'Escape on topmost dialog must call stopImmediatePropagation');
    d1.close();
    d2.close();
  } finally {
    env.close();
  }

  // (2) & (4) Bootstrap: #sidebar-nav-admin-label keeps #sidebar-nav-settings-label hidden for non-admin, and POS nav calls switchPanel('invoices')
  const bootEnv = await createM3Env({
    companyCode: 'FUTUNETSRL',
    skipInit: true,
    user: { uid: 'op-boot', role: 'erp_operator', roles: ['erp_operator'], companyCode: undefined }
  });
  try {
    const switchCalls = [];
    const origSwitchPanel = bootEnv.win.ERPBilling.switchPanel;
    bootEnv.win.ERPBilling.switchPanel = (p) => {
      switchCalls.push(p);
      return origSwitchPanel(p);
    };
    bootEnv.win.eval(fs.readFileSync(path.join(projectRoot, 'js', 'billing-bootstrap.js'), 'utf8'));
    bootEnv.win.document.dispatchEvent(new bootEnv.win.Event('DOMContentLoaded'));
    await new Promise(r => setTimeout(r, 30));

    assert.equal(bootEnv.$('sidebar-nav-settings-label').style.display, 'none', 'Settings group label must stay hidden for non-admin');
    assert.equal(bootEnv.$('sidebar-nav-admin-label').style.display, 'block', 'Admin group label must display above Volver a Admin');

    const posNavBtn = bootEnv.win.document.querySelector('.admin-nav-item[data-nav="pos"]');
    posNavBtn.click();
    assert.equal(switchCalls.includes('invoices'), true, 'POS sidebar click must route through ERPBilling.switchPanel("invoices")');
  } finally {
    bootEnv.close();
  }

  // (3) POS cart panel overflow-y: auto & <=630px height media query
  const css = fs.readFileSync(path.join(projectRoot, 'css', 'facturacion.css'), 'utf8');
  assert.match(css, /\.pos-cart-panel\s*\{[\s\S]*?overflow-y:\s*auto;/);
  assert.match(css, /@media\s*\(min-width:\s*768px\)\s*and\s*\(max-height:\s*630px\)/);
});

// ============================================================================
// 5. FEATURE #20a — STRICT CSP, PRINT BLOCKS & TABLE-BTN-LABEL CONTRACTS
// ============================================================================

test('M3A-CSP: strict CSP, print blocks, and .table-btn-label contracts preserved', () => {
  const html = fs.readFileSync(path.join(projectRoot, 'facturacion.html'), 'utf8');
  const css = fs.readFileSync(path.join(projectRoot, 'css', 'facturacion.css'), 'utf8');
  const billingJs = fs.readFileSync(path.join(projectRoot, 'js', 'facturacion.js'), 'utf8');
  const workflowsJs = fs.readFileSync(path.join(projectRoot, 'js', 'billing-workflows.js'), 'utf8');

  assert.equal((html.match(/\bstyle\s*=/gi) || []).length, 0);
  assert.equal((html.match(/\son(?:click|change|input|submit|keyup|keydown|load|error|mouseover|mouseout)\s*=/gi) || []).length, 0);
  assert.equal((html.match(/<script\b(?![^>]*\bsrc=)/gi) || []).length, 0);
  assert.equal((css.match(/^@media print/gm) || []).length, 2);

  // New labeled .table-btn controls in M3A include .table-btn-label
  assert.match(billingJs, /class="table-btn table-btn-label table-btn-primary"[^>]*>Nueva Factura<\/button>/);
  assert.match(billingJs, /class="table-btn table-btn-label table-btn-secondary"[^>]*>Nueva Cotización<\/button>/);
  assert.match(workflowsJs, /class="table-btn table-btn-label table-btn-primary"[^>]*>Reanudar<\/button>/);
  assert.match(workflowsJs, /class="table-btn table-btn-label table-btn-danger"[^>]*>Descartar<\/button>/);
});

// ============================================================================
// 6. M3A ITERATION 2 REGRESSION TESTS (CHALLENGER BUGS #1-#5)
// ============================================================================

test('M3A-REG-1: manual RD$ ITBIS override preserves custom selector across save/edit/duplicate/convert/park-resume', async () => {
  const env = await createM3Env({ companyCode: 'FUTUNETSRL' });
  try {
    env.win.ERPBilling.openNewInvoiceForm();
    env.$('form-invoice-client-name').value = 'Cliente Custom ITBIS';
    env.$('form-invoice-client-rnc').value = '132702077';
    env.$('form-invoice-doc-type').value = 'quote';
    env.win.ERPBilling.handleDocTypeChange('quote');

    // Row 1: starts at 18%, manual RD$ 45.00 override on RD$ 1000
    const tbody = env.$('invoice-form-items-body');
    const row1 = tbody.querySelector('tr');
    row1.querySelector('.row-product-search').value = 'Servicio Override 45';
    row1.querySelector('.row-price').value = '1000';
    row1.querySelector('.row-qty').value = '1';
    const tax1 = row1.querySelector('.row-tax');
    tax1.value = '45.00';
    env.win.ERPBilling.handleRowTaxChange(tax1);
    assert.equal(row1.querySelector('.row-tax-rate').value, 'custom');
    assert.equal(tax1.dataset.override, 'true');
    assert.equal(tax1.dataset.percent, '4.5');

    // Row 2: starts at 0% Exento, manual RD$ 0.00 override on RD$ 1000
    env.win.ERPBilling.addInvoiceFormItemRow();
    const row2 = tbody.querySelectorAll('tr')[1];
    row2.querySelector('.row-product-search').value = 'Servicio Override 0';
    row2.querySelector('.row-price').value = '1000';
    row2.querySelector('.row-qty').value = '1';
    const sel2 = row2.querySelector('.row-tax-rate');
    sel2.value = '0';
    env.win.ERPBilling.handleRowTaxRateChange(sel2);
    const tax2 = row2.querySelector('.row-tax');
    tax2.value = '0.00';
    env.win.ERPBilling.handleRowTaxChange(tax2);
    assert.equal(sel2.value, 'custom');
    assert.equal(tax2.dataset.override, 'true');
    assert.equal(tax2.dataset.percent, '0');

    // Row 3: true 0% Exento preset (NOT manual override)
    env.win.ERPBilling.addInvoiceFormItemRow();
    const row3 = tbody.querySelectorAll('tr')[2];
    row3.querySelector('.row-product-search').value = 'Servicio Exento Preset';
    row3.querySelector('.row-price').value = '500';
    row3.querySelector('.row-qty').value = '1';
    const sel3 = row3.querySelector('.row-tax-rate');
    sel3.value = '0';
    env.win.ERPBilling.handleRowTaxRateChange(sel3);
    assert.equal(sel3.value, '0');
    assert.equal(row3.querySelector('.row-tax').dataset.override, 'false');

    // Park & Resume preserves 'custom' on rows 1 & 2 and '0' on row 3
    const parked = await env.win.ERPBillingWorkflows.parkCurrentDraft();
    assert.ok(parked);
    await env.win.ERPBillingWorkflows.resumeParkedDraft(parked.draftId);
    const resumedRows = env.$('invoice-form-items-body').querySelectorAll('tr');
    assert.equal(resumedRows[0].querySelector('.row-tax-rate').value, 'custom');
    assert.equal(resumedRows[0].querySelector('.row-tax').value, '45.00');
    assert.equal(resumedRows[1].querySelector('.row-tax-rate').value, 'custom');
    assert.equal(resumedRows[1].querySelector('.row-tax').value, '0.00');
    assert.equal(resumedRows[2].querySelector('.row-tax-rate').value, '0');

    // Save quote & reload via editQuote, duplicateDocument, convertQuoteFromList
    await env.win.ERPBilling.saveInvoice({ preventDefault: () => {} });
    const savedEntry = Array.from(env.mockDatabase.entries()).find(([k, v]) => k.startsWith('futunet_invoices/') && v.docType === 'quote');
    assert.ok(savedEntry);
    const quoteId = savedEntry[0].split('/')[1];
    assert.equal(savedEntry[1].items[0].taxMode, 'amount');
    assert.equal(savedEntry[1].items[0].tax, 45);
    assert.equal(savedEntry[1].items[1].taxMode, 'amount');
    assert.equal(savedEntry[1].items[2].taxMode, 'rate');

    for (const action of ['editQuote', 'duplicateDocument', 'convertQuoteFromList']) {
      env.win.ERPBilling[action](quoteId);
      const rows = env.$('invoice-form-items-body').querySelectorAll('tr');
      assert.equal(rows[0].querySelector('.row-tax-rate').value, 'custom', `${action} must preserve custom on row 1`);
      assert.equal(rows[0].querySelector('.row-tax').value, '45.00');
      assert.equal(rows[1].querySelector('.row-tax-rate').value, 'custom', `${action} must preserve custom on row 2`);
      assert.equal(rows[2].querySelector('.row-tax-rate').value, '0', `${action} must preserve 0% Exento on row 3`);
    }

    // Legacy item without taxMode and tax=0 still renders as '0' (0% Exento)
    env.win.ERPBilling.addInvoiceFormItemRow({
      description: 'Legacy Exento',
      price: 1000,
      qty: 1,
      tax: 0,
      total: 1000
    });
    const allRows = env.$('invoice-form-items-body').querySelectorAll('tr');
    assert.equal(allRows[allRows.length - 1].querySelector('.row-tax-rate').value, '0');
  } finally {
    env.close();
  }
});

test('M3A-REG-2: debounced client/product/invoice search timers do not yank user back after navigating away', async () => {
  const env = await createM3Env({
    companyCode: 'FUTUNETSRL',
    seedData: {
      'futunet_clients/c_nav': { name: 'Cliente Navegacion', rnc: '131000011', phone: '809-555-1111' },
      'products/p_nav': { title: 'Producto Navegacion', price: 500, tax: 18, stock: 5, isActive: true },
      'futunet_invoices/inv_nav': { invoiceNumber: 'FUT-500', docType: 'invoice', clientName: 'Cliente Nav', total: 590, status: 'pending', date: '2026-11-01' }
    }
  });
  try {
    // 1. Client debounce + openNewInvoiceForClient
    env.win.ERPBilling.renderClientsTable();
    env.$('clients-search').value = 'Navegacion';
    env.win.ERPBilling.applyClientFilters('debounce');
    env.win.ERPBilling.openNewInvoiceForClient('c_nav', 'invoice');
    assert.equal(env.$('panel-invoices').classList.contains('is-active'), true);
    await new Promise(r => setTimeout(r, 250));
    assert.equal(env.$('panel-invoices').classList.contains('is-active'), true, 'Client debounce must not yank back from panel-invoices');
    assert.equal(env.$('panel-clients').classList.contains('is-active'), false);

    // 2. Product debounce + switchPanel('dashboard')
    env.win.ERPBilling.renderProductsTable();
    env.$('products-search').value = 'Navegacion';
    env.win.ERPBilling.applyProductFilters('debounce');
    env.win.ERPBilling.switchPanel('dashboard');
    await new Promise(r => setTimeout(r, 250));
    assert.equal(env.$('panel-dashboard').classList.contains('is-active'), true, 'Product debounce must not yank back from panel-dashboard');
    assert.equal(env.$('panel-products').classList.contains('is-active'), false);

    // 3. Invoice debounce + switchPanel('dashboard') and switchSubTab('invoices', 'form')
    env.win.ERPBilling.renderInvoicesTable();
    env.$('invoice-search').value = 'FUT-500';
    env.win.ERPBilling.applyInvoiceFilters('debounce');
    env.win.ERPBilling.switchPanel('dashboard');
    await new Promise(r => setTimeout(r, 250));
    assert.equal(env.$('panel-dashboard').classList.contains('is-active'), true, 'Invoice debounce must not yank back from panel-dashboard');

    env.win.ERPBilling.renderInvoicesTable();
    env.$('invoice-search').value = 'FUT-500';
    env.win.ERPBilling.applyInvoiceFilters('debounce');
    env.win.ERPBilling.switchSubTab('invoices', 'form');
    await new Promise(r => setTimeout(r, 250));
    assert.equal(env.$('subtab-invoices-form').classList.contains('is-active'), true, 'Invoice debounce must not yank back from form subtab');
  } finally {
    env.close();
  }
});

test('M3A-REG-3: removeAllRowTaxes + manual rate or tax change + restoreAllRowTaxes does not clobber new rate', async () => {
  const env = await createM3Env({ companyCode: 'FUTUNETSRL' });
  try {
    env.win.ERPBilling.openNewInvoiceForm();
    const row = env.$('invoice-form-items-body').querySelector('tr');
    row.querySelector('.row-price').value = '1000';
    row.querySelector('.row-qty').value = '1';
    const rateSel = row.querySelector('.row-tax-rate');
    const taxInput = row.querySelector('.row-tax');

    rateSel.value = '16';
    env.win.ERPBilling.handleRowTaxRateChange(rateSel);
    assert.equal(taxInput.value, '160.00');

    env.win.ERPBilling.removeAllRowTaxes();
    assert.equal(rateSel.value, '0');
    assert.equal(taxInput.value, '0.00');

    // Manual rate change to 18% after removeAllRowTaxes must not be clobbered by restoreAllRowTaxes
    rateSel.value = '18';
    env.win.ERPBilling.handleRowTaxRateChange(rateSel);
    assert.equal(taxInput.value, '180.00');

    env.win.ERPBilling.restoreAllRowTaxes();
    assert.equal(rateSel.value, '18');
    assert.equal(taxInput.value, '180.00');
  } finally {
    env.close();
  }
});

test('M3A-REG-4: uncached Firestore invoice PDF download exports target invoice & legacy docType undefined includes balance', async () => {
  const env = await createM3Env({
    companyCode: 'FUTUNETSRL',
    seedData: {
      'futunet_clients/c_un': { name: 'Cliente Uncached', phone: '809-555-7777', email: 'un@test.do' },
      'futunet_invoices/inv_cached': {
        invoiceNumber: 'FUT-111',
        docType: 'invoice',
        clientId: 'c_un',
        clientName: 'Cliente Cached',
        date: '2026-11-01',
        dueDate: '2026-11-15',
        subtotal: 100,
        itbis: 18,
        total: 118,
        paidAmount: 0,
        status: 'pending',
        items: [{ description: 'Item Cached', price: 100, qty: 1, tax: 18, taxMode: 'rate', taxRate: 18, total: 118 }]
      }
    }
  });
  try {
    // Load inv_cached first so #invoice-print-area holds FUT-111
    await env.win.ERPBilling.viewInvoice('inv_cached');
    assert.equal(env.$('view-invoice-number').textContent, 'FUT-111');

    // Insert inv_uncached directly into Firestore after init so it is NOT in memory invoices[]
    // and has docType: undefined (legacy)
    env.mockDatabase.set('futunet_invoices/inv_uncached', {
      invoiceNumber: 'FUT-999',
      clientId: 'c_un',
      clientName: 'Cliente Uncached',
      date: '2026-10-01',
      dueDate: '2026-10-16',
      paymentTerms: '15 días',
      subtotal: 1000,
      itbis: 180,
      total: 1180,
      paidAmount: 200,
      status: 'partial',
      items: [{ description: 'Item Legacy', price: 1000, qty: 1, tax: 180, total: 1180 }]
    });

    await env.win.ERPBillingWorkflows.openShareDialog('inv_uncached');
    const summaryText = env.$('commercial-share-summary').textContent;
    assert.match(summaryText, /Factura\s+FUT-999/);
    assert.match(summaryText, /Fecha de vencimiento:/);
    assert.match(summaryText, /Balance pendiente:\s*RD\$\s*980\.00/);
    assert.match(summaryText, /Condiciones:\s*15 días/);

    env.win.document.querySelector('.erp-action-dialog.is-open [data-share-channel="pdf"]').click();
    await new Promise(r => setTimeout(r, 40));
    assert.equal(env.$('view-invoice-number').textContent, 'FUT-999');
    assert.equal(env.pdfCalls[env.pdfCalls.length - 1].filename, 'Factura_FUT-999.pdf');
  } finally {
    env.close();
  }
});

test('M3A-REG-5: loadSettingsForm and openNewProductForm handle undefined settings.defaultTax safely', async () => {
  const env = await createM3Env({
    companyCode: 'FUTUNETSRL',
    initialSettings: { defaultTax: undefined }
  });
  try {
    assert.doesNotThrow(() => env.win.ERPBilling.loadSettingsForm());
    assert.equal(env.$('set-default-tax').value, '18');

    assert.doesNotThrow(() => env.win.ERPBilling.openNewProductForm());
    assert.equal(env.$('form-product-tax').value, '18');
  } finally {
    env.close();
  }
});
