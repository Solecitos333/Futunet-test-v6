/**
 * M1 Regression & Integration Test Suite (Features #2-#8)
 * Covers CSP extraction, RNC lookup parity/resilience, PANITAS cleanup,
 * payment/statement/receivables math, dashboard reconciliation/sorting,
 * POS NCF/client/credit/lockout fixes, state leaks, navigation & toast unification.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const projectRoot = path.resolve(__dirname, '..');
const core = require('../js/billing-core.js');

async function createM1Env(options = {}) {
  const companyCode = options.companyCode || 'FUTUNETSRL';
  const user = Object.assign({
    uid: 'm1-user-1',
    email: 'operador@futunet.com.do',
    role: 'erp_operator',
    roles: ['erp_operator'],
    companyCode,
    displayName: 'Operador M1'
  }, options.user || {});

  const htmlContent = fs.readFileSync(path.join(projectRoot, 'facturacion.html'), 'utf8');
  const dom = new JSDOM(htmlContent, {
    url: 'https://futunet.test/facturacion.html',
    runScripts: 'outside-only'
  });
  const win = dom.window;

  const chartConfigs = [];
  win.scrollTo = () => {};
  win.Chart = function (_ctx, config) {
    chartConfigs.push(config);
    return { destroy: () => {}, update: () => {} };
  };
  win.URL.createObjectURL = () => 'blob:m1-test';
  win.URL.revokeObjectURL = () => {};
  if (win.HTMLElement && win.HTMLElement.prototype) {
    win.HTMLElement.prototype.scrollIntoView = () => {};
  }
  win.requestAnimationFrame = (cb) => setTimeout(cb, 0);
  win.confirm = () => true;

  const mockDatabase = new Map();
  const collectionCalls = [];
  const recordedSaves = [];

  if (options.seedData && typeof options.seedData === 'object') {
    for (const [key, val] of Object.entries(options.seedData)) {
      mockDatabase.set(key, val);
    }
  }

  const settingsColl = companyCode === 'FUTUNETSRL' ? 'futunet_settings' : 'creaticos_settings';
  if (!mockDatabase.has(`${settingsColl}/general`)) {
    mockDatabase.set(`${settingsColl}/general`, Object.assign({
      name: companyCode === 'CREATICOS' ? 'Creaticos Group' : 'Futunet',
      rnc: '132-70207-7',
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
      ncfB02End: 99999999
    }, options.initialSettings || {}));
  } else if (options.initialSettings) {
    mockDatabase.set(
      `${settingsColl}/general`,
      Object.assign({}, mockDatabase.get(`${settingsColl}/general`), options.initialSettings)
    );
  }

  const createMockDocRef = (collName, docId) => ({
    id: docId,
    get: async () => {
      const key = `${collName}/${docId}`;
      const exists = mockDatabase.has(key);
      return { id: docId, exists, data: () => (exists ? mockDatabase.get(key) : {}) };
    },
    set: async (data, setOpts) => {
      const key = `${collName}/${docId}`;
      const existing = (setOpts && setOpts.merge && mockDatabase.has(key)) ? mockDatabase.get(key) : {};
      const merged = Object.assign({}, existing, data);
      mockDatabase.set(key, merged);
      recordedSaves.push({ action: 'set', collection: collName, id: docId, data: merged });
    },
    delete: async () => {
      mockDatabase.delete(`${collName}/${docId}`);
    },
    update: async (data) => {
      const key = `${collName}/${docId}`;
      const existing = mockDatabase.get(key) || {};
      const merged = Object.assign({}, existing, data);
      mockDatabase.set(key, merged);
      recordedSaves.push({ action: 'update', collection: collName, id: docId, data: merged });
    }
  });

  const createMockCollectionRef = (name) => {
    const coll = {
      doc: (id) => createMockDocRef(name, id || 'doc_' + Math.random().toString(36).slice(2)),
      where: (field, op, val) => ({
        ...coll,
        get: async () => {
          const prefix = `${name}/`;
          const docs = [];
          for (const [key, itemVal] of mockDatabase.entries()) {
            if (key.startsWith(prefix) && op === '==' && itemVal && itemVal[field] === val) {
              docs.push({ id: key.slice(prefix.length), data: () => itemVal });
            }
          }
          return { docs, empty: docs.length === 0, size: docs.length, forEach: (cb) => docs.forEach(cb) };
        }
      }),
      orderBy: () => coll,
      limit: () => coll,
      startAfter: () => coll,
      add: async (data) => {
        const id = 'auto_' + Math.random().toString(36).slice(2);
        mockDatabase.set(`${name}/${id}`, data);
        recordedSaves.push({ action: 'add', collection: name, id, data });
        return createMockDocRef(name, id);
      },
      get: async () => {
        if (options.onCollectionGet) {
          options.onCollectionGet(name);
        }
        const prefix = `${name}/`;
        const docs = [];
        for (const [key, val] of mockDatabase.entries()) {
          if (key.startsWith(prefix)) {
            docs.push({ id: key.slice(prefix.length), data: () => val });
          }
        }
        return { docs, empty: docs.length === 0, size: docs.length, forEach: (cb) => docs.forEach(cb) };
      },
      onSnapshot: (cb) => { cb({ docs: [] }); return () => {}; }
    };
    return coll;
  };

  win.FutunetFirebase = {
    db: {
      collection: (name) => {
        collectionCalls.push(name);
        return createMockCollectionRef(name);
      },
      runTransaction: async (callback) => {
        if (options.beforeTransaction) {
          await options.beforeTransaction(mockDatabase);
        }
        const tx = {
          get: async (docRef) => docRef.get(),
          set: (docRef, data, opts) => docRef.set(data, opts),
          update: (docRef, data) => docRef.update(data),
          delete: (docRef) => docRef.delete()
        };
        return callback(tx);
      }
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
      currentUser: options.noAuthUser ? null : {
        uid: user.uid,
        email: user.email,
        displayName: user.displayName,
        emailVerified: true,
        getIdToken: async () => 'test-auth-token'
      }
    })
  };

  if (options.fetchImpl) {
    win.fetch = options.fetchImpl;
    global.fetch = options.fetchImpl;
  }

  win.ERPBillingCore = core;
  win.localStorage.setItem('active_company_code', companyCode);
  win.sessionStorage.setItem('active_company_code', companyCode);

  if (options.loadBootstrap) {
    win.FutunetGuard = {
      requireErpAccess: (_role, cb) => cb(win.firebase.auth().currentUser, user)
    };
  }

  win.eval(fs.readFileSync(path.join(projectRoot, 'js', 'facturacion.js'), 'utf8'));
  win.ERPBilling.confirmAction = async () => true;
  win.eval(fs.readFileSync(path.join(projectRoot, 'js', 'erp-extensions.js'), 'utf8'));
  win.eval(fs.readFileSync(path.join(projectRoot, 'js', 'billing-workflows.js'), 'utf8'));
  win.eval(fs.readFileSync(path.join(projectRoot, 'js', 'billing-events.js'), 'utf8'));

  if (!options.skipInit) {
    await win.ERPBilling.init(user);
    win.ERPExtensions.init(user);
    await win.ERPBillingWorkflows.init(user);
  }

  if (options.loadBootstrap) {
    win.eval(fs.readFileSync(path.join(projectRoot, 'js', 'billing-bootstrap.js'), 'utf8'));
  }

  const getToasts = () => Array.from(win.document.querySelectorAll('#toast-container .erp-toast')).map(el => ({
    type: el.classList.contains('toast-danger') ? 'danger'
      : (el.classList.contains('toast-warning') ? 'warning'
        : (el.classList.contains('toast-success') ? 'success' : 'info')),
    message: el.textContent.trim(),
    className: el.className
  }));

  return {
    dom,
    win,
    $: (id) => win.document.getElementById(id),
    $$: (sel) => Array.from(win.document.querySelectorAll(sel)),
    mockDatabase,
    collectionCalls,
    recordedSaves,
    chartConfigs,
    getToasts,
    clearToasts: () => {
      const container = win.document.getElementById('toast-container');
      if (container) container.innerHTML = '';
    },
    close: () => dom.window.close()
  };
}

// ─── Feature #2: CSP Inline Script Extraction & Bootstrap ───

test('M1-F2: facturacion.html has zero inline scripts/handlers and bootstrap resets Facturas sidebar to list', async () => {
  const html = fs.readFileSync(path.join(projectRoot, 'facturacion.html'), 'utf8');
  const sw = fs.readFileSync(path.join(projectRoot, 'sw.js'), 'utf8');

  assert.doesNotMatch(html, /<script\b(?![^>]*\bsrc=)/i, 'facturacion.html must have zero inline <script> tags');
  assert.doesNotMatch(html, /\son(?:click|change|input|submit|keyup|keydown|load|error)=/i, 'facturacion.html must have zero inline on* handlers');
  assert.match(html, /js\/billing-bootstrap\.js/);
  assert.match(sw, /'\/js\/billing-bootstrap\.js'/);

  const env = await createM1Env({ loadBootstrap: true, skipInit: true });
  try {
    await new Promise(r => setTimeout(r, 120));
    env.win.ERPBilling.switchSubTab('invoices', 'form');
    assert.equal(env.$('subtab-invoices-form').classList.contains('is-active'), true);

    const invoicesNav = env.win.document.querySelector('[data-nav="invoices"]');
    invoicesNav.click();

    assert.equal(env.$('panel-invoices').classList.contains('is-active'), true);
    assert.equal(env.$('subtab-invoices-list').classList.contains('is-active'), true);
    assert.equal(env.$('subtab-invoices-form').classList.contains('is-active'), false);
  } finally {
    env.close();
  }
});

// ─── Feature #3: RNC Lookup Operator Parity & Resilience ───

test('M1-F3: Operators see [data-rnc-lookup], delegated clicks pass triggerEl without global event, and lookupRncSecure handles timeouts/HTTP errors', async () => {
  const fetchCalls = [];
  let nextResponse = async () => ({
    ok: true,
    status: 200,
    json: async () => ({ cedula_rnc: '132702077', nombre_razon_social: 'FUTUNET SRL' })
  });

  const env = await createM1Env({
    companyCode: 'CREATICOS',
    user: { uid: 'op-1', role: 'erp_operator', roles: ['erp_operator'], companyCode: 'CREATICOS' },
    fetchImpl: async (url, opts) => {
      fetchCalls.push({ url, opts });
      return nextResponse(url, opts);
    }
  });

  try {
    const buttons = env.$$('[data-rnc-lookup]');
    assert.ok(buttons.length >= 2);
    buttons.forEach(btn => assert.equal(btn.hidden, false, 'Operators must see RNC lookup buttons'));

    // Test delegated click on invoice form RNC lookup (without window.event)
    env.$('form-invoice-client-rnc').value = '132702077';
    buttons[0].click();
    await new Promise(r => setTimeout(r, 30));

    assert.equal(fetchCalls.length, 1);
    assert.match(fetchCalls[0].url, /\/api\/rnc\/consulta\?rnc=132702077/);
    assert.equal(fetchCalls[0].opts.headers['X-Company-Code'], 'CREATICOS');
    assert.ok(fetchCalls[0].opts.signal, 'fetch must attach AbortController signal');
    assert.equal(env.$('form-invoice-client-name').value, 'FUTUNET SRL');

    // Test client form RNC lookup button
    env.$('form-client-rnc').value = '132-70207-7';
    buttons[1].click();
    await new Promise(r => setTimeout(r, 30));
    assert.equal(env.$('form-client-name').value, 'FUTUNET SRL');

    // Error state: AbortError (cold start timeout)
    env.clearToasts();
    nextResponse = async () => {
      const err = new Error('The operation was aborted');
      err.name = 'AbortError';
      throw err;
    };
    await env.win.ERPBilling.searchClientByRnc('132702077', 'invoice-form', buttons[0]);
    const abortToast = env.getToasts().pop();
    assert.equal(abortToast.type, 'danger');
    assert.match(abortToast.message, /tardó demasiado/i);

    // Error state: HTTP 429 rate limit
    env.clearToasts();
    nextResponse = async () => ({ ok: false, status: 429, json: async () => ({}) });
    await env.win.ERPBilling.searchClientByRnc('132702077', 'invoice-form', buttons[0]);
    const rateToast = env.getToasts().pop();
    assert.equal(rateToast.type, 'danger');
    assert.match(rateToast.message, /límite/i);

    // Error state: HTTP 403
    env.clearToasts();
    nextResponse = async () => ({ ok: false, status: 403, json: async () => ({}) });
    await env.win.ERPBilling.searchClientByRnc('132702077', 'invoice-form', buttons[0]);
    assert.match(env.getToasts().pop().message, /permisos/i);

    // Error state: upstream JSON { error: true, mensaje: '...' }
    env.clearToasts();
    nextResponse = async () => ({ ok: true, status: 200, json: async () => ({ error: true, mensaje: 'RNC no registrado en DGII' }) });
    await env.win.ERPBilling.searchClientByRnc('132702077', 'invoice-form', buttons[0]);
    assert.match(env.getToasts().pop().message, /RNC no registrado en DGII/);
  } finally {
    env.close();
  }
});

// ─── Feature #4: PANITAS Drift Cleanup ───

test('M1-F4: PANITAS drift removed from auth-guard, auth, HTML placeholders, and unsupported PANITAS falls back to CREATICOS', async () => {
  const authGuard = fs.readFileSync(path.join(projectRoot, 'js', 'auth-guard.js'), 'utf8');
  const authJs = fs.readFileSync(path.join(projectRoot, 'js', 'auth.js'), 'utf8');
  const html = fs.readFileSync(path.join(projectRoot, 'facturacion.html'), 'utf8');

  assert.doesNotMatch(authGuard, /panitas/i);
  assert.doesNotMatch(authJs, /PANITAS/);
  assert.doesNotMatch(html, /lospanitas_rd|comida de Santiago/i);

  assert.throws(
    () => core.resolveCompanyCode({ companyCode: 'PANITAS' }, 'CREATICOS'),
    /no está habilitada/i
  );

  const env = await createM1Env({
    companyCode: 'PANITAS',
    user: { uid: 'super-u', role: 'superadmin', roles: ['superadmin'], companyCode: '', displayName: 'Superadmin' }
  });
  try {
    const snap = env.win.ERPBilling.getBillingSnapshot();
    assert.equal(snap.companyCode, 'CREATICOS');
    assert.equal(snap.prefix, 'creaticos');
    assert.equal(env.collectionCalls.some(c => c.startsWith('panitas_')), false);
  } finally {
    env.close();
  }
});

// ─── Feature #5: Payment, Statement & Receivables Math ───

test('M1-F5: BillingCore.invoiceEffectivePaid and invoiceBalance handle adjustments, refunds, and refund > paid clamping', () => {
  assert.equal(core.invoiceEffectivePaid({ paidAmount: 500, refundedAmount: 150 }), 350);
  assert.equal(core.invoiceEffectivePaid({ paidAmount: 100, refundedAmount: 250 }), 0);
  assert.equal(core.invoiceNetTotal({ total: 1000, debitedAmount: 200, creditedAmount: 100 }), 1100);
  assert.equal(core.invoiceBalance({ docType: 'invoice', total: 1000, debitedAmount: 200, creditedAmount: 100, paidAmount: 500, refundedAmount: 150 }), 750);
  assert.equal(core.invoiceBalance({ docType: 'invoice', total: 1000, paidAmount: 100, refundedAmount: 250 }), 1000);
});

test('M1-F5: openRegisterPaymentFromList, viewInvoice, viewClientProfile, downloadStatement, and loadReceivables reconcile net total & net paid', async () => {
  let capturedStatementHtml = '';
  const env = await createM1Env({
    companyCode: 'FUTUNETSRL',
    user: { uid: 'adm-1', role: 'admin', roles: ['admin'], companyCode: 'FUTUNETSRL' },
    seedData: {
      'futunet_clients/cli-1': { name: 'Cliente Ajustado SRL', rnc: '132702077', phone: '809-555-1234' },
      'futunet_invoices/inv-adj': {
        docType: 'invoice',
        invoiceNumber: 'FUT-1001',
        clientId: 'cli-1',
        clientName: 'Cliente Ajustado SRL',
        clientRnc: '132702077',
        date: '2026-11-05',
        dueDate: '2026-11-30',
        subtotal: 847.46,
        itbis: 152.54,
        total: 1000,
        debitedAmount: 200,
        creditedAmount: 100,
        paidAmount: 500,
        refundedAmount: 150,
        status: 'partial',
        ncf: 'B0100000001',
        items: [{ description: 'Servicio', price: 847.46, qty: 1, tax: 152.54, total: 1000 }]
      },
      'futunet_payments/pay-1': {
        invoiceId: 'inv-adj',
        amount: 500,
        method: 'Efectivo',
        timestamp: '2026-11-06T12:00:00Z'
      }
    }
  });

  try {
    // 1. openRegisterPaymentFromList
    env.win.ERPBilling.openRegisterPaymentFromList('inv-adj');
    assert.match(env.$('payment-info-total').textContent, /1,100\.00/);
    assert.match(env.$('payment-info-paid').textContent, /350\.00/);
    assert.match(env.$('payment-info-balance').textContent, /750\.00/);
    env.win.ERPBilling.closeModal('modal-payment');

    // 2. viewInvoice data attributes
    await env.win.ERPBilling.viewInvoice('inv-adj');
    const payBtn = env.$('btn-view-register-payment');
    assert.equal(payBtn.getAttribute('data-inv-total'), '1100');
    assert.equal(payBtn.getAttribute('data-inv-paid'), '350');
    assert.equal(payBtn.getAttribute('data-inv-balance'), '750');

    // 3. viewClientProfile row cells
    await env.win.ERPBilling.viewClientProfile('cli-1');
    const profileCells = Array.from(env.$('profile-invoices-body').querySelectorAll('tr td')).map(td => td.textContent);
    assert.ok(profileCells[3].includes('1,100.00'), `Expected netTotal 1,100.00, got ${profileCells[3]}`);
    assert.ok(profileCells[4].includes('350.00'), `Expected effectivePaid 350.00, got ${profileCells[4]}`);
    assert.ok(profileCells[5].includes('750.00'), `Expected balance 750.00, got ${profileCells[5]}`);

    // 4. downloadStatement
    env.win.html2pdf = () => ({
      set: () => ({
        from: (el) => {
          capturedStatementHtml = el.innerHTML;
          return { save: async () => {} };
        }
      })
    });
    await env.win.ERPBillingWorkflows.downloadStatement('cli-1');
    assert.match(capturedStatementHtml, /1,100\.00/);
    assert.match(capturedStatementHtml, /350\.00/);
    assert.match(capturedStatementHtml, /750\.00/);

    // 5. loadReceivables
    await env.win.ERPExtensions.load('receivables');
    const recText = env.$('erp-receivables-body').textContent;
    assert.match(recText, /1,100\.00/);
    assert.match(recText, /350\.00/);
    assert.match(recText, /750\.00/);
  } finally {
    env.close();
  }
});

// ─── Feature #6: Dashboard Reconciliation & Sorting ───

test('M1-F6: Dashboard reconciles payment breakdown with stat-total-paid, filters chart by period, and sorts recent by date desc', async () => {
  const now = new Date();
  const ym = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const prev = new Date(now.getFullYear(), now.getMonth() - 1, 15);
  const prevYm = `${prev.getFullYear()}-${String(prev.getMonth() + 1).padStart(2, '0')}`;

  const env = await createM1Env({
    companyCode: 'FUTUNETSRL',
    seedData: {
      'futunet_invoices/inv-old-modified-late': {
        docType: 'invoice',
        invoiceNumber: 'FUT-0999',
        clientName: 'Cliente Anterior',
        date: `${prevYm}-15`,
        dueDate: `${ym}-25`,
        total: 1000,
        paidAmount: 500,
        status: 'partial',
        updatedAt: '2026-11-28T23:00:00Z',
        items: [{ description: 'Equipo', price: 1000, qty: 1, total: 1000 }]
      },
      'futunet_invoices/inv-curr-early': {
        docType: 'invoice',
        invoiceNumber: 'FUT-1001',
        clientName: 'Cliente Primero',
        date: `${ym}-02`,
        dueDate: `${ym}-25`,
        total: 800,
        paidAmount: 300,
        status: 'partial',
        updatedAt: '2026-11-20T10:00:00Z',
        items: [{ description: 'Router', price: 800, qty: 1, total: 800 }]
      },
      'futunet_invoices/inv-curr-late': {
        docType: 'invoice',
        invoiceNumber: 'FUT-1002',
        clientName: 'Cliente Reciente',
        date: `${ym}-18`,
        dueDate: `${ym}-28`,
        total: 600,
        paidAmount: 0,
        status: 'pending',
        updatedAt: '2026-11-18T10:00:00Z',
        items: [{ description: 'Switch', price: 600, qty: 1, total: 600 }]
      },
      // Payment collected THIS month on the PREVIOUS month's invoice
      'futunet_payments/pay-prev-inv': {
        invoiceId: 'inv-old-modified-late',
        amount: 500,
        method: 'Efectivo',
        timestamp: `${ym}-10T12:00:00`
      },
      // Payment collected THIS month on current invoice
      'futunet_payments/pay-curr-inv': {
        invoiceId: 'inv-curr-early',
        amount: 300,
        method: 'Tarjeta',
        timestamp: `${ym}-11T12:00:00`
      },
      // Refund issued THIS month via Tarjeta
      'futunet_refunds/ref-curr': {
        invoiceId: 'inv-curr-early',
        amount: 100,
        method: 'Tarjeta',
        timestamp: `${ym}-12T12:00:00`
      }
    }
  });

  try {
    env.$('dashboard-period-filter').value = 'month';
    env.win.ERPBilling.initDashboard();

    // stat-total-paid = 500 + 300 - 100 = 700.00
    assert.match(env.$('stat-total-paid').textContent, /700\.00/);
    assert.match(env.$('db-ops-cash').textContent, /500\.00/);
    assert.match(env.$('db-ops-card').textContent, /200\.00/);
    assert.match(env.$('db-ops-transfer').textContent, /0\.00/);
    assert.match(env.$('db-ops-other').textContent, /0\.00/);

    // Recent invoices sorted by date desc (FUT-1002 on ym-18 before FUT-1001 on ym-02)
    const recentRows = Array.from(env.$('db-recent-invoices-body').querySelectorAll('tr'));
    assert.equal(recentRows.length, 2);
    assert.match(recentRows[0].textContent, /FUT-1002/);
    assert.match(recentRows[1].textContent, /FUT-1001/);

    // Chart in 'month' mode has 1 bar totaling 1400 (800 + 600)
    const monthChart = env.chartConfigs.filter(c => c.type === 'bar').pop();
    assert.equal(monthChart.data.labels.length, 1);
    assert.equal(monthChart.data.datasets[0].data[0], 1400);

    // Chart in 'all' mode covers prevYm and ym totaling 2400
    env.$('dashboard-period-filter').value = 'all';
    env.win.ERPBilling.initDashboard();
    const allChart = env.chartConfigs.filter(c => c.type === 'bar').pop();
    assert.ok(allChart.data.labels.length >= 2);
    const allSum = allChart.data.datasets[0].data.reduce((a, b) => a + b, 0);
    assert.equal(allSum, 2400);
  } finally {
    env.close();
  }
});

// ─── Feature #7: POS NCF/Client/Credit/Lockout & Transaction Sync ───

test('M1-F7: POS validates NCF RNC & free-text client BEFORE opening cash/NFC modals, sets sensible credit dueDate, and syncs invoiceData.number', async () => {
  const env = await createM1Env({
    companyCode: 'FUTUNETSRL',
    seedData: {
      'futunet_clients/cli-rnc': { name: 'Empresa SRL', rnc: '132-70207-7', creditDays: 45 },
      'products/prod-1': { title: 'Router Pro', price: 1000, stock: 20, tax: 18, isActive: true }
    },
    beforeTransaction: async (dbMap) => {
      // Simulate concurrent transaction bumping nextInvoiceNum from 1001 -> 1055
      const s = dbMap.get('futunet_settings/general');
      if (s && s.nextInvoiceNum === 1001) {
        dbMap.set('futunet_settings/general', Object.assign({}, s, { nextInvoiceNum: 1055 }));
      }
    }
  });

  try {
    // Open cash session first
    env.$('form-cash-open-amount').value = '1000';
    await env.win.ERPBilling.openCashSession({ preventDefault: () => {} });

    env.win.ERPBilling.switchSubTab('invoices', 'pos');
    const card = env.win.document.querySelector('.pos-product-card');
    assert.ok(card);
    card.click();

    // 1. Pre-modal NCF B01 check without RNC -> blocks cash & NFC modal before opening
    env.$('pos-ncf-type').value = 'B01';
    env.win.ERPBilling.handlePosNcfTypeChange('B01');
    env.clearToasts();
    await env.win.ERPBilling.checkoutPos('cash');
    assert.equal(env.$('modal-pos-cash-payment').classList.contains('is-open'), false);
    assert.equal(env.getToasts().pop().type, 'danger');

    await env.win.ERPBilling.checkoutPos('nfc');
    assert.equal(env.$('modal-nfc-payment').classList.contains('is-open'), false);

    // 2. Free-text POS client guard & "+ Crear cliente" dropdown item
    env.$('pos-ncf-type').value = 'B02';
    env.win.ERPBilling.handlePosNcfTypeChange('B02');
    env.$('pos-client-search').value = 'Nuevo Prospecto';
    env.win.ERPBilling.searchPosClient('Nuevo Prospecto');
    assert.match(env.$('pos-client-status').textContent, /Cliente no seleccionado/i);
    assert.ok(env.$('pos-client-autocomplete-list').querySelector('.pos-create-client-option'));

    env.clearToasts();
    await env.win.ERPBilling.checkoutPos('cash');
    assert.equal(env.$('modal-pos-cash-payment').classList.contains('is-open'), false);
    assert.match(env.getToasts().pop().message, /Selecciona un cliente/i);

    // Clicking "+ Crear cliente" navigates to client form with prefilled name
    env.$('pos-client-autocomplete-list').querySelector('.pos-create-client-option').click();
    assert.equal(env.$('panel-clients').classList.contains('is-active'), true);
    assert.equal(env.$('form-client-name').value, 'Nuevo Prospecto');

    // Cancel clears returnToPos cleanly
    env.win.ERPBilling.switchSubTab('clients', 'list');
    env.win.ERPBilling.switchPanel('invoices');
    env.win.ERPBilling.switchSubTab('invoices', 'pos');

    // 3. Select registered client and complete credit sale -> dueDate = date + 45 days, number synced to FUT-1055
    env.$('pos-client-search').value = 'Empresa';
    env.win.ERPBilling.searchPosClient('Empresa');
    const matchItem = env.$('pos-client-autocomplete-list').querySelector('.autocomplete-item:not(.pos-create-client-option)');
    assert.ok(matchItem);
    matchItem.click();
    assert.match(env.$('pos-client-status').textContent, /Cliente seleccionado: Empresa SRL/);

    const creditPromise = env.win.ERPBilling.checkoutPos('credit');
    await new Promise(r => setTimeout(r, 10));
    const confirmBtn = env.win.document.querySelector('[data-dialog-confirm]');
    assert.ok(confirmBtn, 'Credit checkout should open confirmation dialog');
    confirmBtn.click();
    await creditPromise;
    const savedPos = env.recordedSaves.find(s => s.collection === 'futunet_invoices' && s.action === 'set');
    assert.ok(savedPos, 'Credit POS invoice should be saved');
    assert.equal(savedPos.data.invoiceNumber, 'FUT-1055');
    assert.equal(savedPos.data.number, 'FUT-1055');
    assert.equal(savedPos.data.paymentTerms, '45 días');
    assert.ok(savedPos.data.dueDate > savedPos.data.date, `Expected dueDate (${savedPos.data.dueDate}) > date (${savedPos.data.date})`);
  } finally {
    env.close();
  }
});

test('M1-F7: Custom non-stock invoice is editable despite inventoryPostedAt, while stock-deducted invoice is locked; saveInvoice syncs number', async () => {
  const env = await createM1Env({
    companyCode: 'FUTUNETSRL',
    seedData: {
      'futunet_invoices/inv-custom': {
        docType: 'invoice',
        invoiceNumber: 'FUT-1001',
        number: 'FUT-1001',
        clientId: 'custom',
        clientName: 'Cliente Servicio',
        clientRnc: '',
        date: '2026-11-10',
        dueDate: '2026-11-25',
        ncf: '',
        ncfType: 'none',
        subtotal: 500,
        itbis: 90,
        total: 590,
        paidAmount: 0,
        status: 'pending',
        inventoryEffects: [],
        inventoryPostedAt: '2026-11-10T10:00:00Z',
        items: [{ productId: 'custom', description: 'Consultoría TI', price: 500, qty: 1, tax: 90, total: 590 }]
      },
      'futunet_invoices/inv-stock': {
        docType: 'invoice',
        invoiceNumber: 'FUT-1002',
        number: 'FUT-1002',
        clientId: 'custom',
        clientName: 'Cliente Stock',
        clientRnc: '',
        date: '2026-11-10',
        dueDate: '2026-11-25',
        ncf: '',
        ncfType: 'none',
        subtotal: 500,
        itbis: 90,
        total: 590,
        paidAmount: 0,
        status: 'pending',
        inventoryEffects: [{ productId: 'futunet_p1', documentId: 'p1', collection: 'products', quantity: 1 }],
        inventoryPostedAt: '2026-11-10T10:00:00Z',
        items: [{ productId: 'futunet_p1', description: 'Cable', price: 500, qty: 1, tax: 90, total: 590 }]
      }
    },
    beforeTransaction: async (dbMap) => {
      const s = dbMap.get('futunet_settings/general');
      if (s && s.nextInvoiceNum === 1001) {
        dbMap.set('futunet_settings/general', Object.assign({}, s, { nextInvoiceNum: 1088 }));
      }
    }
  });

  try {
    env.win.ERPBilling.renderInvoicesTable();
    const rows = Array.from(env.$('invoices-table-body').querySelectorAll('tr'));
    const customRow = rows.find(r => r.textContent.includes('FUT-1001'));
    const stockRow = rows.find(r => r.textContent.includes('FUT-1002'));
    assert.ok(customRow.querySelector('button[title="Editar"]'), 'Custom non-stock invoice must be editable');
    assert.equal(stockRow.querySelector('button[title="Editar"]'), null, 'Stock-deducted invoice must remain locked');

    // Editing stock-deducted invoice directly is blocked
    env.clearToasts();
    env.win.ERPBilling.editQuote('inv-stock');
    assert.equal(env.getToasts().pop().type, 'danger');

    // Editing custom non-stock invoice succeeds
    env.win.ERPBilling.editQuote('inv-custom');
    assert.equal(env.$('form-invoice-id').value, 'inv-custom');
    env.$('form-invoice-client-name').value = 'Cliente Servicio Editado';
    await env.win.ERPBilling.saveInvoice({ preventDefault: () => {} });
    const updated = env.mockDatabase.get('futunet_invoices/inv-custom');
    assert.equal(updated.clientName, 'Cliente Servicio Editado');

    // Creating new invoice syncs invoiceData.number with freshInvoiceNum from transaction
    env.win.ERPBilling.openNewInvoiceForm();
    env.$('form-invoice-client-name').value = 'Cliente Nuevo';
    const firstRow = env.$('invoice-form-items-body').querySelector('tr');
    firstRow.querySelector('.row-product-search').value = 'Soporte';
    firstRow.querySelector('.row-price').value = '1000';
    env.win.ERPBilling.handleRowPriceQtyChange(firstRow.querySelector('.row-price'));
    await env.win.ERPBilling.saveInvoice({ preventDefault: () => {} });
    const created = env.recordedSaves.find(s => s.collection === 'futunet_invoices' && s.action === 'set');
    assert.ok(created);
    assert.equal(created.data.invoiceNumber, 'FUT-1088');
    assert.equal(created.data.number, 'FUT-1088');
  } finally {
    env.close();
  }
});

// ─── Feature #8: State Leaks, Double-Init, Toasts, Notes View/PDF & Audit ───

test('M1-F8: Single-init openNewInvoiceForm, toast unification, NC/ND view & PDF prefix, delete toasts, null-safe filters, stock scoping & audit names', async () => {
  let savedPdfOpts = null;
  const env = await createM1Env({
    companyCode: 'FUTUNETSRL',
    user: { uid: 'op-1', role: 'erp_operator', roles: ['erp_operator'], companyCode: 'FUTUNETSRL', displayName: 'Cajero Uno' },
    seedData: {
      'futunet_clients/cli-null': { name: null, rnc: null, email: null },
      'products/p-low': { title: 'Cable UTP Cat6', price: 250, stock: 2, reorderPoint: 5, isActive: true },
      'creaticos_products/c-leak': { name: 'Taza Creaticos', price: 100, stock: 1, reorderPoint: 5, isActive: true },
      'futunet_inventory_movements/mov-1': {
        timestamp: '2026-11-15T10:00:00Z',
        invoiceNumber: 'FUT-1001',
        invoiceId: 'inv-1',
        productId: 'futunet_p-low',
        type: 'sale',
        quantity: -2,
        createdBy: 'op-2'
      },
      'futunet_document_events/ev-1': {
        documentId: 'inv-1',
        userId: 'op-2',
        userEmail: 'ana.diaz@futunet.com.do',
        action: 'created'
      },
      'futunet_invoices/nc-1': {
        docType: 'credit_note',
        invoiceNumber: 'NC-1001',
        ncf: 'B0400000001',
        modifiedNcf: 'B0100000001',
        clientName: 'Cliente Fiscal',
        date: '2026-11-15',
        dueDate: '2026-11-15',
        subtotal: 100,
        itbis: 18,
        total: 118,
        status: 'issued',
        items: [{ description: 'Devolución', price: 100, qty: 1, tax: 18, total: 118 }]
      },
      'futunet_invoices/inv-adj': {
        docType: 'invoice',
        invoiceNumber: 'FUT-1002',
        clientName: 'Cliente Fiscal',
        date: '2026-11-15',
        dueDate: '2026-11-30',
        subtotal: 1000,
        itbis: 180,
        total: 1180,
        debitedAmount: 100,
        creditedAmount: 50,
        paidAmount: 0,
        status: 'pending',
        items: [{ description: 'Equipo', price: 1000, qty: 1, tax: 180, total: 1180 }]
      }
    }
  });

  try {
    // 1. openNewInvoiceForm calls checkDraftBanner exactly once
    let bannerCalls = 0;
    const origCheckBanner = env.win.ERPBillingWorkflows.checkDraftBanner;
    env.win.ERPBillingWorkflows.checkDraftBanner = () => {
      bannerCalls += 1;
      return origCheckBanner();
    };
    env.win.ERPBilling.openNewInvoiceForm();
    assert.equal(bannerCalls, 1, 'openNewInvoiceForm must not double-initialize');

    // 2. Unified toast ('error' -> 'toast-danger') across ERPBilling and ERPExtensions
    env.clearToasts();
    env.win.ERPBilling.showToast('Error directo', 'error');
    await env.win.ERPExtensions.savePurchase({ preventDefault: () => {} });
    const toasts = env.getToasts();
    assert.equal(toasts.length, 2);
    assert.equal(toasts[0].type, 'danger');
    assert.equal(toasts[1].type, 'danger');

    // 3. viewInvoice shows modifiedNcf on Credit Note & Nota_Credito PDF prefix
    await env.win.ERPBilling.viewInvoice('nc-1');
    assert.equal(env.$('view-invoice-modified-ncf-row').hidden, false);
    assert.equal(env.$('view-invoice-modified-ncf').textContent, 'B0100000001');

    env.win.html2pdf = () => ({
      set: (opts) => {
        savedPdfOpts = opts;
        return { from: () => ({ save: async () => {} }) };
      }
    });
    await env.win.ERPBilling.downloadInvoicePDF();
    assert.equal(savedPdfOpts.filename, 'Nota_Credito_NC-1001.pdf');

    // 4. viewInvoice shows debit/credit/net rows on adjusted invoice
    await env.win.ERPBilling.viewInvoice('inv-adj');
    assert.equal(env.$('view-invoice-modified-ncf-row').hidden, true);
    assert.equal(env.$('view-summary-debit-row').hidden, false);
    assert.equal(env.$('view-summary-credit-row').hidden, false);
    assert.equal(env.$('view-summary-net-row').hidden, false);
    assert.match(env.$('view-summary-net').textContent, /1,230\.00/);

    // 5. Null-safe client & POS filtering (no TypeError on null c.name)
    env.$('clients-search').value = 'test';
    env.win.ERPBilling.renderClientsTable();
    env.win.ERPBilling.searchPosClient('test');

    // 6. Stock suggestions strictly scoped to FUTUNETSRL (never leaks creaticos_products)
    await env.win.ERPBillingWorkflows.load();
    const stockHtml = env.$('commercial-stock-suggestions').textContent;
    assert.match(stockHtml, /Cable UTP Cat6/);
    assert.doesNotMatch(stockHtml, /Taza Creaticos/);

    // 7. loadInventoryAudit shows readable product & user names without reading /users collection
    const callsBeforeAudit = env.collectionCalls.length;
    await env.win.ERPExtensions.load('inventory-audit');
    const callsDuringAudit = env.collectionCalls.slice(callsBeforeAudit);
    assert.equal(callsDuringAudit.includes('users'), false, 'Tenant operators must not read /users collection');
    const auditText = env.$('erp-inventory-audit-body').textContent;
    assert.match(auditText, /Cable UTP Cat6/);
    assert.match(auditText, /ana\.diaz@futunet\.com\.do/);

    // 8. Admin deleteClient & deleteProduct emit success toasts
    const adminEnv = await createM1Env({
      companyCode: 'FUTUNETSRL',
      user: { uid: 'adm-1', role: 'admin', roles: ['admin'], companyCode: 'FUTUNETSRL' },
      seedData: {
        'futunet_clients/cli-del': { name: 'Cliente Borrar' },
        'products/prod-del': { title: 'Producto Archivar', price: 100, stock: 1, isActive: true }
      }
    });
    try {
      adminEnv.clearToasts();
      const delClientPromise = adminEnv.win.ERPBilling.deleteClient('cli-del');
      await new Promise(r => setTimeout(r, 10));
      adminEnv.win.document.querySelector('[data-dialog-confirm]')?.click();
      await delClientPromise;
      assert.equal(adminEnv.getToasts().pop().type, 'success');

      adminEnv.clearToasts();
      const delProdPromise = adminEnv.win.ERPBilling.deleteProduct('prod-del', 'Producto Archivar', false);
      await new Promise(r => setTimeout(r, 10));
      adminEnv.win.document.querySelector('[data-dialog-confirm]')?.click();
      await delProdPromise;
      assert.equal(adminEnv.getToasts().pop().type, 'success');
    } finally {
      adminEnv.close();
    }
  } finally {
    env.close();
  }
});

test('M1-F7-IT2: Unposted invoice edit locks NCF assignment, blocks legacy invoices without inventoryPostedAt/inventoryEffects, and preserves unpaid credit status', async () => {
  const env = await createM1Env({
    companyCode: 'FUTUNETSRL',
    seedData: {
      'futunet_invoices/inv-custom-edit': {
        docType: 'invoice',
        invoiceNumber: 'FUT-2001',
        number: 'FUT-2001',
        clientId: 'custom',
        clientName: 'Empresa Editable SRL',
        clientRnc: '132702077',
        date: '2026-11-10',
        dueDate: '2026-11-25',
        ncf: '',
        ncfType: 'none',
        subtotal: 500,
        itbis: 90,
        total: 590,
        paidAmount: 0,
        status: 'pending',
        paymentTerms: 'Contado',
        inventoryEffects: [],
        inventoryPostedAt: '2026-11-10T10:00:00Z',
        items: [{ productId: 'custom', description: 'Consultoría TI', price: 500, qty: 1, tax: 90, total: 590 }]
      },
      'futunet_invoices/inv-legacy-no-effects': {
        docType: 'invoice',
        invoiceNumber: 'FUT-2002',
        number: 'FUT-2002',
        clientId: 'custom',
        clientName: 'Cliente Legacy 1',
        clientRnc: '',
        date: '2026-11-10',
        dueDate: '2026-11-25',
        ncf: '',
        ncfType: 'none',
        subtotal: 400,
        itbis: 72,
        total: 472,
        paidAmount: 0,
        status: 'pending',
        items: [{ productId: 'custom', description: 'Servicio Legacy', price: 400, qty: 1, tax: 72, total: 472 }]
      },
      'futunet_invoices/inv-legacy-no-posted-at': {
        docType: 'invoice',
        invoiceNumber: 'FUT-2003',
        number: 'FUT-2003',
        clientId: 'custom',
        clientName: 'Cliente Legacy 2',
        clientRnc: '',
        date: '2026-11-10',
        dueDate: '2026-11-25',
        ncf: '',
        ncfType: 'none',
        subtotal: 400,
        itbis: 72,
        total: 472,
        paidAmount: 0,
        status: 'pending',
        inventoryEffects: [],
        items: [{ productId: 'custom', description: 'Servicio Legacy 2', price: 400, qty: 1, tax: 72, total: 472 }]
      },
      'futunet_invoices/inv-credit-unposted': {
        docType: 'invoice',
        invoiceNumber: 'FUT-2004',
        number: 'FUT-2004',
        clientId: 'custom',
        clientName: 'Cliente Crédito SRL',
        clientRnc: '132702077',
        date: '2026-11-10',
        dueDate: '2026-12-10',
        ncf: '',
        ncfType: 'none',
        subtotal: 800,
        itbis: 144,
        total: 944,
        paidAmount: 0,
        status: 'unpaid',
        paymentTerms: '30 días',
        inventoryEffects: [],
        inventoryPostedAt: '2026-11-10T10:00:00Z',
        items: [{ productId: 'custom', description: 'Soporte Mensual', price: 800, qty: 1, tax: 144, total: 944 }]
      },
      'futunet_invoices/cot-convertible': {
        docType: 'quote',
        invoiceNumber: 'COT-2001',
        number: 'COT-2001',
        clientId: 'custom',
        clientName: 'Cliente Cotización',
        clientRnc: '132702077',
        date: '2026-11-10',
        dueDate: '2026-11-25',
        ncf: '',
        ncfType: 'none',
        subtotal: 300,
        itbis: 54,
        total: 354,
        paidAmount: 0,
        status: 'quote',
        items: [{ productId: 'custom', description: 'Instalación', price: 300, qty: 1, tax: 54, total: 354 }]
      }
    }
  });

  try {
    // 1. Legacy invoices missing inventoryEffects or inventoryPostedAt are NOT editable
    env.win.ERPBilling.renderInvoicesTable();
    const rows = Array.from(env.$('invoices-table-body').querySelectorAll('tr'));
    const legacyRow1 = rows.find(r => r.textContent.includes('FUT-2002'));
    const legacyRow2 = rows.find(r => r.textContent.includes('FUT-2003'));
    const creditRow = rows.find(r => r.textContent.includes('FUT-2004'));
    assert.equal(legacyRow1.querySelector('button[title="Editar"]'), null, 'Legacy invoice without inventoryEffects must not be editable');
    assert.equal(legacyRow2.querySelector('button[title="Editar"]'), null, 'Legacy invoice without inventoryPostedAt must not be editable');
    assert.ok(creditRow.querySelector('button[title="Editar"]'), 'Unposted credit invoice must be editable');

    env.clearToasts();
    env.win.ERPBilling.editQuote('inv-legacy-no-effects');
    assert.equal(env.getToasts().pop().type, 'danger');

    env.clearToasts();
    env.win.ERPBilling.editQuote('inv-legacy-no-posted-at');
    assert.equal(env.getToasts().pop().type, 'danger');

    // Also verify saveInvoice blocks a legacy invoice even if populated programmatically
    env.win.ERPBilling.populateInvoiceForm(
      Object.assign({ id: 'inv-legacy-no-posted-at' }, env.mockDatabase.get('futunet_invoices/inv-legacy-no-posted-at'))
    );
    env.clearToasts();
    await env.win.ERPBilling.saveInvoice({ preventDefault: () => {} });
    assert.equal(env.getToasts().pop().type, 'danger');
    assert.equal(env.recordedSaves.filter(s => s.id === 'inv-legacy-no-posted-at').length, 0);

    // 2. Editing an unposted custom invoice locks NCF controls and rejects NCF assignment in saveInvoice
    env.win.ERPBilling.editQuote('inv-custom-edit');
    const ncfTypeSelect = env.$('form-invoice-ncf-type');
    const ncfInput = env.$('form-invoice-ncf');
    assert.equal(ncfTypeSelect.disabled, true, 'NCF type selector must be disabled when editing an existing invoice');
    assert.equal(ncfTypeSelect.value, 'none');
    assert.equal(ncfInput.readOnly, true);
    assert.equal(ncfInput.value, '');

    // Programmatic handleNcfTypeChange or handleDocTypeChange('invoice') must keep NCF locked
    env.win.ERPBilling.handleDocTypeChange('invoice');
    assert.equal(ncfTypeSelect.disabled, true);
    ncfTypeSelect.value = 'B01';
    env.win.ERPBilling.handleNcfTypeChange('B01');
    assert.equal(ncfTypeSelect.value, 'none');
    assert.equal(ncfInput.value, '');

    // Force-assigning values in DOM and calling saveInvoice must be rejected cleanly
    ncfTypeSelect.value = 'B01';
    ncfInput.value = 'B0100000001';
    env.clearToasts();
    await env.win.ERPBilling.saveInvoice({ preventDefault: () => {} });
    const ncfBlockToast = env.getToasts().pop();
    assert.equal(ncfBlockToast.type, 'danger');
    assert.match(ncfBlockToast.message, /No se puede asignar NCF/);
    assert.equal(env.mockDatabase.get('futunet_invoices/inv-custom-edit').ncf, '');
    assert.equal(env.mockDatabase.get('futunet_settings/general').ncfB01Seq, 1);
    assert.equal(env.mockDatabase.has('futunet_ncf_registry/B0100000001'), false);

    // 3. New invoice and quote-to-invoice conversion still keep #form-invoice-ncf-type enabled
    env.win.ERPBilling.openNewInvoiceForm();
    assert.equal(env.$('form-invoice-ncf-type').disabled, false, 'New invoice must allow NCF selection');

    env.win.ERPBilling.convertQuoteFromList('cot-convertible');
    assert.equal(env.$('form-invoice-ncf-type').disabled, false, 'Quote conversion to invoice must allow NCF selection');

    // 4. Editing an unposted credit invoice preserves status 'unpaid'
    env.win.ERPBilling.editQuote('inv-credit-unposted');
    assert.equal(env.$('form-invoice-ncf-type').disabled, true);
    env.$('form-invoice-client-name').value = 'Cliente Crédito Editado SRL';
    await env.win.ERPBilling.saveInvoice({ preventDefault: () => {} });
    const updatedCredit = env.mockDatabase.get('futunet_invoices/inv-credit-unposted');
    assert.equal(updatedCredit.clientName, 'Cliente Crédito Editado SRL');
    assert.equal(updatedCredit.status, 'unpaid', 'Credit invoice must preserve unpaid status on edit');
    assert.equal(updatedCredit.ncf, '');
  } finally {
    env.close();
  }
});
