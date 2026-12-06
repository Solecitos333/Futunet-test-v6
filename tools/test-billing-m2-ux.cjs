/**
 * M2 UX/UI Visual Overhaul, Tokenization, Accessibility & Responsive Layout Test Suite
 * Covers Features #10-#14:
 * - M2-NAV (skip-link, single back link, logout, sidebar search + role gating, POS/Caja direct nav)
 * - M2-FILTERS (status pills, docType filter, overdue quote exclusion, filter reset, pre-pagination totals)
 * - M2-DUEDATE (auto-calculation from paymentTerms & issueDate across month/year boundaries)
 * - M2-DETAIL (#panel-invoice-view contextual buttons, edit/duplicate/client/cancel/adjust, POS return)
 * - M2-SETTINGS (5-tab settings UI, form persistence across tabs, invalid hidden required field tab auto-switch)
 * - M2-POS-A11Y (<button> product cards, aria-disabled out-of-stock toast, accessible openDialog Escape/Tab trap/focus restore)
 * - M2-TABLE-BTN & Static CSS/CSP Contracts (0 inline style=, 0 on*=, 0 inline <script>, 2 @media print, tokens, .table-btn-label)
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const projectRoot = path.resolve(__dirname, '..');
const core = require('../js/billing-core.js');

async function createM2Env(options = {}) {
  const companyCode = options.companyCode || 'FUTUNETSRL';
  const user = Object.assign({
    uid: 'm2-user-1',
    email: 'admin@futunet.com.do',
    role: 'erp_admin',
    roles: ['erp_admin'],
    companyCode,
    displayName: 'Admin M2'
  }, options.user || {});

  const htmlContent = fs.readFileSync(path.join(projectRoot, 'facturacion.html'), 'utf8');
  const dom = new JSDOM(htmlContent, {
    url: 'https://futunet.test/facturacion.html',
    runScripts: 'outside-only'
  });
  const win = dom.window;

  win.scrollTo = () => {};
  win.Chart = function () { return { destroy: () => {}, update: () => {} }; };
  win.URL.createObjectURL = () => 'blob:m2-test';
  win.URL.revokeObjectURL = () => {};
  win.print = () => {};
  if (win.HTMLElement && win.HTMLElement.prototype) {
    win.HTMLElement.prototype.scrollIntoView = () => {};
  }
  win.requestAnimationFrame = (cb) => setTimeout(cb, 0);
  win.confirm = () => true;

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
      mockDatabase.set(key, Object.assign({}, existing, data));
    },
    delete: async () => {
      mockDatabase.delete(`${collName}/${docId}`);
    },
    update: async (data) => {
      const key = `${collName}/${docId}`;
      const existing = mockDatabase.get(key) || {};
      mockDatabase.set(key, Object.assign({}, existing, data));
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
        return createMockDocRef(name, id);
      },
      get: async () => {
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

  let signOutCalls = 0;
  win.FutunetFirebase = {
    db: {
      collection: (name) => createMockCollectionRef(name),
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
    auth: {
      signOut: async () => { signOutCalls += 1; }
    }
  };
  win.FutunetAuth = {
    signOut: async () => { signOutCalls += 1; }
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
        getIdToken: async () => 'test-token'
      }
    })
  };

  win.ERPBillingCore = core;
  win.localStorage.setItem('active_company_code', companyCode);
  win.sessionStorage.setItem('active_company_code', companyCode);

  if (options.loadBootstrap) {
    win.FutunetGuard = {
      requireErpAccess: (_role, cb) => cb(win.firebase.auth().currentUser, user)
    };
  }

  win.eval(fs.readFileSync(path.join(projectRoot, 'js', 'facturacion.js'), 'utf8'));
  if (!options.keepConfirmAction) {
    win.ERPBilling.confirmAction = async () => (options.confirmResult !== undefined ? options.confirmResult : true);
  }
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
    getSignOutCalls: () => signOutCalls,
    getToasts,
    clearToasts: () => {
      const container = win.document.getElementById('toast-container');
      if (container) container.innerHTML = '';
    },
    close: () => dom.window.close()
  };
}

// ─── M2-NAV: Sidebar, Logout, Search & Direct POS/Caja Navigation ───

test('M2-NAV: skip-link, single back link, logout flow, role-safe search and POS/Caja direct nav', async () => {
  const env = await createM2Env({
    loadBootstrap: true,
    skipInit: true,
    user: { uid: 'op-nav', role: 'erp_operator', roles: ['erp_operator'], companyCode: 'FUTUNETSRL' }
  });
  try {
    await new Promise(r => setTimeout(r, 120));

    // Skip link & single back link
    const skipLink = env.win.document.querySelector('a.admin-skip-link[href="#billing-main-content"]');
    assert.ok(skipLink, 'Skip link must point to #billing-main-content');
    assert.equal(env.$('billing-main-content').getAttribute('tabindex'), '-1');
    assert.equal(env.$('sidebar-top-back-admin'), null, 'Duplicate #sidebar-top-back-admin must be removed');

    // Role-safe sidebar search: operator must NEVER see settings or KDS
    const navSearch = env.$('admin-nav-search');
    assert.ok(navSearch, '#admin-nav-search must exist');
    assert.equal(env.$('sidebar-nav-settings').dataset.accessAllowed, 'false');
    assert.equal(env.$('sidebar-nav-kds').dataset.accessAllowed, 'false');

    navSearch.value = 'config';
    navSearch.dispatchEvent(new env.win.Event('input', { bubbles: true }));
    assert.equal(env.$('sidebar-nav-settings').style.display, 'none', 'Search must not reveal settings to non-admin');
    assert.equal(env.$('admin-nav-empty').hidden, false, 'Empty search state must appear when 0 visible modules match');

    navSearch.value = 'cocina';
    navSearch.dispatchEvent(new env.win.Event('input', { bubbles: true }));
    assert.equal(env.$('sidebar-nav-kds').style.display, 'none', 'Search must not reveal KDS');

    navSearch.value = 'venta';
    navSearch.dispatchEvent(new env.win.Event('input', { bubbles: true }));
    assert.equal(env.$('admin-nav-empty').hidden, true);
    assert.equal(env.win.document.querySelector('[data-nav="pos"]').style.display, 'flex');

    navSearch.value = '';
    navSearch.dispatchEvent(new env.win.Event('input', { bubbles: true }));

    // Direct POS & Sessions sidebar navigation + Facturas reset
    const posNav = env.win.document.querySelector('[data-nav="pos"]');
    posNav.click();
    assert.equal(env.$('panel-invoices').classList.contains('is-active'), true);
    assert.equal(env.$('subtab-invoices-pos').classList.contains('is-active'), true);
    assert.equal(posNav.getAttribute('aria-current'), 'page');

    const sessionsNav = env.win.document.querySelector('[data-nav="sessions"]');
    sessionsNav.click();
    assert.equal(env.$('subtab-invoices-sessions').classList.contains('is-active'), true);
    assert.equal(sessionsNav.getAttribute('aria-current'), 'page');

    const invoicesNav = env.win.document.querySelector('[data-nav="invoices"]');
    invoicesNav.click();
    assert.equal(env.$('subtab-invoices-list').classList.contains('is-active'), true);
    assert.equal(invoicesNav.getAttribute('aria-current'), 'page');

    // Logout button: cancel does NOT signOut; confirm calls signOut + toast
    const logoutBtn = env.$('btn-logout');
    assert.ok(logoutBtn, '#btn-logout must exist');
    env.win.ERPBilling.confirmAction = async () => false;
    logoutBtn.click();
    await new Promise(r => setTimeout(r, 30));
    assert.equal(env.getSignOutCalls(), 0);

    env.clearToasts();
    env.win.ERPBilling.confirmAction = async () => true;
    logoutBtn.click();
    await new Promise(r => setTimeout(r, 30));
    assert.equal(env.getSignOutCalls(), 1);
    assert.ok(env.getToasts().some(t => /sesión cerrada/i.test(t.message)));
  } finally {
    env.close();
  }
});

// ─── M2-FILTERS: Quick Pills, docType Filter, Reset & Pre-Pagination Summary ───

test('M2-FILTERS: status pills, independent docType filter, overdue exclusion, reset & pre-pagination totals', async () => {
  const seedData = {};
  // 11 pending invoices (forces 2 pages at pageSize=10), plus 1 overdue quote, 1 paid invoice, 1 cancelled invoice
  for (let i = 1; i <= 11; i++) {
    const id = `inv_${i}`;
    seedData[`futunet_invoices/${id}`] = {
      docType: 'invoice',
      companyCode: 'FUTUNETSRL',
      invoiceNumber: `FUT-${1000 + i}`,
      clientName: `Cliente ${i}`,
      date: '2026-10-01',
      dueDate: i === 1 ? '2026-10-05' : '2099-12-31',
      total: 100,
      paidAmount: i === 1 ? 20 : 0,
      status: i === 1 ? 'partial' : 'pending'
    };
  }
  seedData['futunet_invoices/quote_old'] = {
    docType: 'quote',
    companyCode: 'FUTUNETSRL',
    invoiceNumber: 'COT-500',
    clientName: 'Cliente Cotización',
    date: '2026-01-01',
    dueDate: '2026-01-15',
    total: 999,
    paidAmount: 0,
    status: 'quote'
  };
  seedData['futunet_invoices/inv_paid'] = {
    docType: 'invoice',
    companyCode: 'FUTUNETSRL',
    invoiceNumber: 'FUT-2001',
    clientName: 'Cliente Pagado',
    date: '2026-10-10',
    dueDate: '2026-10-25',
    total: 500,
    paidAmount: 500,
    status: 'paid'
  };
  seedData['futunet_invoices/inv_cancelled'] = {
    docType: 'invoice',
    companyCode: 'FUTUNETSRL',
    invoiceNumber: 'FUT-2002',
    clientName: 'Cliente Anulado',
    date: '2026-10-10',
    dueDate: '2026-10-11',
    total: 300,
    paidAmount: 0,
    status: 'cancelled'
  };

  const env = await createM2Env({ seedData });
  try {
    env.win.ERPBilling.renderInvoicesTable();

    // All 14 docs: 11*100 + 999 + 500 = 2599 (cancelled excluded from non-cancelled total), balance: 11*100 - 20 + 999 = 2079
    assert.equal(env.$('invoices-summary-count').textContent, '14');
    assert.match(env.$('invoices-summary-total').textContent, /2,599\.00/);
    assert.match(env.$('invoices-summary-balance').textContent, /2,079\.00/);

    // Click "Pendientes" pill -> 11 pending invoices (paginated to 10 rows in tbody, but summary aggregates ALL 11!)
    const pendingPill = env.win.document.querySelector('.erp-status-pill[data-status-pill="pending"]');
    pendingPill.click();
    assert.equal(env.$('invoice-status-filter').value, 'pending');
    assert.equal(pendingPill.classList.contains('is-active'), true);
    assert.equal(pendingPill.getAttribute('aria-pressed'), 'true');
    assert.equal(env.$$('#invoices-table-body tr').length, 10, 'Page 1 renders 10 rows');
    assert.equal(env.$('invoices-summary-count').textContent, '11', 'Pre-pagination count must include all 11 pending invoices');
    assert.match(env.$('invoices-summary-total').textContent, /1,100\.00/);
    assert.match(env.$('invoices-summary-balance').textContent, /1,080\.00/);

    // Click "Vencidas" pill -> must exclude quote_old and inv_cancelled! Only inv_1 matches.
    const overduePill = env.win.document.querySelector('.erp-status-pill[data-status-pill="overdue"]');
    overduePill.click();
    assert.equal(env.$('invoices-summary-count').textContent, '1');
    assert.match(env.$('invoices-table-body').textContent, /FUT-1001/);
    assert.doesNotMatch(env.$('invoices-table-body').textContent, /COT-500/);
    assert.doesNotMatch(env.$('invoices-table-body').textContent, /FUT-2002/);

    // Independent docType filter: reset status to All, filter docType = quote
    env.win.document.querySelector('.erp-status-pill[data-status-pill="all"]').click();
    env.$('invoice-doctype-filter').value = 'quote';
    env.$('invoice-doctype-filter').dispatchEvent(new env.win.Event('change', { bubbles: true }));
    assert.equal(env.$('invoices-summary-count').textContent, '1');
    assert.match(env.$('invoices-table-body').textContent, /COT-500/);

    // Empty match updates summary to 0
    env.$('invoice-search').value = 'ZZZ_NO_MATCH_999';
    env.win.ERPBilling.applyInvoiceFilters();
    assert.equal(env.$('invoices-summary-count').textContent, '0');
    assert.match(env.$('invoices-summary-total').textContent, /0\.00/);

    // Reset button restores all filters & summary
    env.$('btn-reset-invoice-filters').click();
    assert.equal(env.$('invoice-status-filter').value, 'all');
    assert.equal(env.$('invoice-doctype-filter').value, 'all');
    assert.equal(env.$('invoice-ncf-filter').value, 'all');
    assert.equal(env.$('invoice-sort-order').value, 'updated-desc');
    assert.equal(env.$('invoice-search').value, '');
    assert.equal(env.$('invoices-summary-count').textContent, '14');
  } finally {
    env.close();
  }
});

// ─── M2-DUEDATE: Auto-Calculate Due Date Across Month/Year Boundaries ───

test('M2-DUEDATE: changing paymentTerms or issueDate updates dueDate accurately without UTC drift', async () => {
  const env = await createM2Env();
  try {
    env.win.ERPBilling.openNewInvoiceForm();
    const issueInput = env.$('form-invoice-date');
    const dueInput = env.$('form-invoice-due-date');
    const termsSelect = env.$('form-invoice-payment-terms');

    issueInput.value = '2026-12-20';
    termsSelect.value = '30 días';
    termsSelect.dispatchEvent(new env.win.Event('change', { bubbles: true }));
    assert.equal(dueInput.value, '2027-01-19');

    termsSelect.value = 'Contado';
    termsSelect.dispatchEvent(new env.win.Event('change', { bubbles: true }));
    assert.equal(dueInput.value, '2026-12-20');

    termsSelect.value = '15 días';
    termsSelect.dispatchEvent(new env.win.Event('change', { bubbles: true }));
    assert.equal(dueInput.value, '2027-01-04');

    // Changing issue date recalculates using active payment terms (15 días)
    issueInput.value = '2026-02-20';
    issueInput.dispatchEvent(new env.win.Event('change', { bubbles: true }));
    assert.equal(dueInput.value, '2026-03-07');

    termsSelect.value = '60 días';
    termsSelect.dispatchEvent(new env.win.Event('change', { bubbles: true }));
    assert.equal(dueInput.value, '2026-04-21');
  } finally {
    env.close();
  }
});

// ─── M2-DETAIL: #panel-invoice-view Contextual Action Bar & POS Return ───

test('M2-DETAIL: contextual detail view actions obey role/status/client rules and POS return works', async () => {
  const seedData = {
    'futunet_clients/cli_1': { name: 'Empresa Alpha', rnc: '132702077', phone: '809-555-1234', email: 'a@alpha.do' },
    'futunet_invoices/inv_unposted': {
      docType: 'invoice',
      companyCode: 'FUTUNETSRL',
      invoiceNumber: 'FUT-101',
      clientId: 'cli_1',
      clientName: 'Empresa Alpha',
      date: '2026-11-01',
      dueDate: '2026-11-15',
      items: [{ description: 'Servicio', price: 1000, qty: 1, tax: 180, total: 1180 }],
      subtotal: 1000,
      itbis: 180,
      total: 1180,
      paidAmount: 0,
      status: 'pending',
      inventoryEffects: [],
      inventoryPostedAt: '2026-11-01T10:00:00Z'
    },
    'futunet_invoices/inv_posted': {
      docType: 'invoice',
      companyCode: 'FUTUNETSRL',
      invoiceNumber: 'FUT-102',
      clientId: 'custom',
      clientName: 'Cliente Eventual',
      ncf: 'B0100000001',
      date: '2026-11-01',
      dueDate: '2026-11-15',
      items: [{ description: 'Router', price: 2000, qty: 1, tax: 360, total: 2360 }],
      subtotal: 2000,
      itbis: 360,
      total: 2360,
      paidAmount: 0,
      status: 'pending',
      inventoryEffects: [{ productId: 'futunet_p1', quantity: 1 }],
      inventoryPostedAt: '2026-11-01T10:00:00Z'
    },
    'futunet_invoices/inv_cancelled': {
      docType: 'invoice',
      companyCode: 'FUTUNETSRL',
      invoiceNumber: 'FUT-103',
      clientId: 'cli_1',
      clientName: 'Empresa Alpha',
      date: '2026-11-01',
      dueDate: '2026-11-15',
      items: [{ description: 'Servicio', price: 500, qty: 1, tax: 90, total: 590 }],
      subtotal: 500,
      itbis: 90,
      total: 590,
      paidAmount: 0,
      status: 'cancelled'
    },
    'products/p_pos': {
      name: 'Cable UTP',
      price: 250,
      stock: 10,
      tax: 18,
      isActive: true
    }
  };

  // 1. Admin view checks
  const adminEnv = await createM2Env({ seedData });
  try {
    await adminEnv.win.ERPBilling.viewInvoice('inv_unposted');
    assert.equal(adminEnv.$('btn-view-edit-invoice').style.display, 'inline-flex');
    assert.equal(adminEnv.$('btn-view-duplicate-invoice').style.display, 'inline-flex');
    assert.equal(adminEnv.$('btn-view-fiscal-adjustment').style.display, 'inline-flex');
    assert.equal(adminEnv.$('btn-view-cancel-invoice').style.display, 'inline-flex');
    assert.equal(adminEnv.$('btn-view-history-invoice').style.display, 'inline-flex');
    assert.equal(adminEnv.$('btn-view-client-profile').style.display, 'inline-flex');
    assert.equal(adminEnv.$('btn-view-new-pos-sale').style.display, 'none');

    // Posted fiscal invoice hides Editar & Ver Cliente (custom)
    await adminEnv.win.ERPBilling.viewInvoice('inv_posted');
    assert.equal(adminEnv.$('btn-view-edit-invoice').style.display, 'none');
    assert.equal(adminEnv.$('btn-view-client-profile').style.display, 'none');

    // Cancelled invoice hides Anular & Nota Crédito/Débito
    await adminEnv.win.ERPBilling.viewInvoice('inv_cancelled');
    assert.equal(adminEnv.$('btn-view-fiscal-adjustment').style.display, 'none');
    assert.equal(adminEnv.$('btn-view-cancel-invoice').style.display, 'none');
    assert.equal(adminEnv.$('btn-view-edit-invoice').style.display, 'none');

    // Clicking Ver Cliente navigates to client profile
    adminEnv.$('btn-view-client-profile').click();
    assert.equal(adminEnv.$('panel-client-profile').classList.contains('is-active'), true);
    assert.equal(adminEnv.$('profile-client-name').textContent, 'Empresa Alpha');

    // Clicking Duplicar on unposted invoice clones as new form
    await adminEnv.win.ERPBilling.viewInvoice('inv_unposted');
    adminEnv.$('btn-view-duplicate-invoice').click();
    assert.equal(adminEnv.$('subtab-invoices-form').classList.contains('is-active'), true);
    assert.equal(adminEnv.$('form-invoice-id').value, '');

    // Clicking Editar on unposted invoice loads edit mode
    await adminEnv.win.ERPBilling.viewInvoice('inv_unposted');
    adminEnv.$('btn-view-edit-invoice').click();
    assert.equal(adminEnv.$('subtab-invoices-form').classList.contains('is-active'), true);
    assert.equal(adminEnv.$('form-invoice-id').value, 'inv_unposted');

    // POS checkout sets fromPos=true and reveals Nueva Venta POS
    adminEnv.win.ERPBilling.switchSubTab('invoices', 'pos');
    adminEnv.$('form-cash-open-amount').value = '500';
    await adminEnv.win.ERPBilling.openCashSession({ preventDefault: () => {} });
    adminEnv.win.ERPBilling.addPosCartItem({ id: 'p_pos', name: 'Cable UTP', price: 250, stock: 10, tax: 18, _isCreaticos: false });
    adminEnv.$('pos-cash-amount-received').value = '300';
    await adminEnv.win.ERPBilling.confirmPosCashPayment({ preventDefault: () => {} });

    assert.equal(adminEnv.$('panel-invoice-view').classList.contains('is-active'), true);
    assert.equal(adminEnv.$('btn-view-new-pos-sale').style.display, 'inline-flex');
    adminEnv.$('btn-view-new-pos-sale').click();
    assert.equal(adminEnv.$('panel-invoices').classList.contains('is-active'), true);
    assert.equal(adminEnv.$('subtab-invoices-pos').classList.contains('is-active'), true);
  } finally {
    adminEnv.close();
  }

  // 2. Operator view checks: hides Nota Crédito/Débito and Anular
  const opEnv = await createM2Env({
    seedData,
    user: { uid: 'op-detail', role: 'erp_operator', roles: ['erp_operator'], companyCode: 'FUTUNETSRL' }
  });
  try {
    await opEnv.win.ERPBilling.viewInvoice('inv_unposted');
    assert.equal(opEnv.$('btn-view-fiscal-adjustment').style.display, 'none');
    assert.equal(opEnv.$('btn-view-cancel-invoice').style.display, 'none');
    assert.equal(opEnv.$('btn-view-duplicate-invoice').style.display, 'inline-flex');
  } finally {
    opEnv.close();
  }
});

// ─── M2-SETTINGS: Tabbed Settings, Full Persistence & Hidden Invalid Field Switch ───

test('M2-SETTINGS: 5-tab settings UI persists across all tabs and auto-switches on hidden invalid field', async () => {
  const env = await createM2Env();
  try {
    env.win.ERPBilling.loadSettingsForm();

    // Verify all 5 tabs switch cleanly
    const tabIds = ['company', 'ncf', 'commercial', 'ticket', 'integrations'];
    for (const tabId of tabIds) {
      env.win.ERPBilling.switchSettingsTab(tabId);
      const btn = env.win.document.querySelector(`[data-settings-tab="${tabId}"]`);
      const panel = env.win.document.querySelector(`[data-settings-panel="${tabId}"]`);
      assert.equal(btn.classList.contains('is-active'), true);
      assert.equal(btn.getAttribute('aria-selected'), 'true');
      assert.equal(panel.hidden, false);
    }

    // Modify fields across multiple tabs while on 'ticket' tab and save
    env.win.ERPBilling.switchSettingsTab('ticket');
    env.$('set-company-name').value = 'Futunet Renovada';
    env.$('set-quote-validity-days').value = '21';
    env.$('set-ticket-slogan').value = 'Slogan M2';
    await env.win.ERPBilling.saveSettings({ preventDefault: () => {} });

    const saved = env.mockDatabase.get('futunet_settings/general');
    assert.equal(saved.name, 'Futunet Renovada');
    assert.equal(saved.quoteValidityDays, 21);
    assert.equal(saved.ticketSlogan, 'Slogan M2');

    // Invalid required field inside hidden 'company' tab auto-switches back to 'company'
    env.win.ERPBilling.switchSettingsTab('ticket');
    assert.equal(env.$('settings-panel-company').hidden, true);
    const rncInput = env.$('set-company-rnc');
    rncInput.value = '';
    rncInput.dispatchEvent(new env.win.Event('invalid', { bubbles: false, cancelable: true }));
    assert.equal(env.$('settings-panel-company').hidden, false);
    assert.equal(env.$('settings-tab-btn-company').getAttribute('aria-selected'), 'true');
  } finally {
    env.close();
  }
});

// ─── M2-POS-A11Y: POS <button> Product Cards & Accessible openDialog ───

test('M2-POS-A11Y: POS uses <button> cards with aria-disabled out-of-stock toast and openDialog traps focus/Escape', async () => {
  const env = await createM2Env({
    seedData: {
      'products/p_in': { name: 'Switch 8P', price: 1500, stock: 4, isActive: true },
      'products/p_out': { name: 'Router Agotado', price: 3000, stock: 0, isActive: true }
    }
  });
  try {
    env.win.ERPBilling.switchSubTab('invoices', 'pos');
    // Open cash session so addPosCartItem checks stock instead of cash session prompt
    env.$('form-cash-open-amount').value = '100';
    await env.win.ERPBilling.openCashSession({ preventDefault: () => {} });
    env.win.ERPBilling.searchPosProducts('');

    const cards = env.$$('.pos-product-card');
    assert.equal(cards.length, 2);
    cards.forEach(card => {
      assert.equal(card.tagName, 'BUTTON');
      assert.equal(card.getAttribute('type'), 'button');
    });

    const outCard = cards.find(c => /Router Agotado/.test(c.textContent));
    assert.ok(outCard);
    assert.equal(outCard.classList.contains('is-out-of-stock'), true);
    assert.equal(outCard.getAttribute('aria-disabled'), 'true');
    assert.equal(outCard.disabled, false, 'Out-of-stock card must remain clickable to show warning toast');

    env.clearToasts();
    outCard.click();
    assert.ok(env.getToasts().some(t => t.type === 'warning' && /agotado/i.test(t.message)));

    // Accessible openDialog
    const triggerBtn = env.win.document.createElement('button');
    triggerBtn.textContent = 'Trigger';
    env.win.document.body.appendChild(triggerBtn);
    triggerBtn.focus();

    const bodyNode = env.win.document.createElement('div');
    bodyNode.innerHTML = '<input id="dlg-input-1" type="text" /><button id="dlg-btn-1" type="button">Acción</button>';
    const dialog = env.win.ERPBillingWorkflows.openDialog('Título Accesible', bodyNode);

    assert.equal(env.win.document.body.classList.contains('erp-modal-open'), true);
    const section = dialog.overlay.querySelector('section[role="dialog"]');
    const labelledBy = section.getAttribute('aria-labelledby');
    assert.ok(labelledBy);
    assert.equal(env.win.document.getElementById(labelledBy).textContent, 'Título Accesible');

    // Focus trap: Tab on last focusable wraps to first, Shift+Tab on first wraps to last
    const closeBtn = dialog.overlay.querySelector('[data-close-dialog]');
    const lastBtn = dialog.overlay.querySelector('#dlg-btn-1');
    lastBtn.focus();
    const tabForward = new env.win.KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    env.win.document.dispatchEvent(tabForward);
    assert.equal(tabForward.defaultPrevented, true);
    assert.equal(env.win.document.activeElement, closeBtn);

    closeBtn.focus();
    const tabBackward = new env.win.KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true });
    env.win.document.dispatchEvent(tabBackward);
    assert.equal(tabBackward.defaultPrevented, true);
    assert.equal(env.win.document.activeElement, lastBtn);

    // Escape closes dialog, removes body.erp-modal-open, and restores focus
    env.win.document.dispatchEvent(new env.win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    assert.equal(env.win.document.querySelector('.erp-action-dialog.is-open'), null);
    assert.equal(env.win.document.body.classList.contains('erp-modal-open'), false);
    assert.equal(env.win.document.activeElement, triggerBtn);
  } finally {
    env.close();
  }
});

// ─── M2-TABLE-BTN & Static CSS/CSP Contracts ───

test('M2-TABLE-BTN: dynamic multi-word table buttons use .table-btn-label and static CSS/HTML contracts hold', async () => {
  const html = fs.readFileSync(path.join(projectRoot, 'facturacion.html'), 'utf8');
  const css = fs.readFileSync(path.join(projectRoot, 'css', 'facturacion.css'), 'utf8');

  // Static CSP & Zero inline style checks
  assert.equal((html.match(/\bstyle\s*=/gi) || []).length, 0, 'facturacion.html must have 0 inline style="" attributes');
  assert.equal((html.match(/\son(?:click|change|input|submit|keyup|keydown|load|error|mouseover|mouseout)\s*=/gi) || []).length, 0);
  assert.equal((html.match(/<script\b(?![^>]*\bsrc=)/gi) || []).length, 0);

  // CSS tokens, classes & print contracts
  assert.match(css, /--bg-light:\s*#f8fafc/);
  assert.match(css, /\.table-btn\.table-btn-label/);
  assert.match(css, /\.admin-btn-sm\b/);
  assert.match(css, /\.printable-kitchen-ticket\b/);
  assert.match(css, /body\.printing-kitchen-ticket\b/);
  assert.match(css, /body\.invoice-printing\b/);
  assert.match(css, /\.erp-toast\.toast-error/);
  assert.match(css, /\.u-hidden\s*\{\s*display:\s*none;\s*\}/);
  assert.equal((css.match(/^@media print/gm) || []).length, 2, 'css/facturacion.css must retain exact 2 @media print blocks');

  // Dynamic .table-btn-label checks across ERPBillingWorkflows & ERPExtensions
  const env = await createM2Env({
    seedData: {
      'futunet_invoices/q1': {
        docType: 'quote', companyCode: 'FUTUNETSRL', invoiceNumber: 'COT-10',
        clientName: 'Cliente Q', date: '2026-11-01', dueDate: '2026-11-20', total: 500, workflowStatus: 'sent'
      },
      'futunet_invoices/inv_due': {
        docType: 'invoice', companyCode: 'FUTUNETSRL', invoiceNumber: 'FUT-90',
        clientName: 'Cliente R', date: '2026-10-01', dueDate: '2026-10-15', total: 800, paidAmount: 0, status: 'pending'
      },
      'futunet_approval_requests/app_1': {
        companyCode: 'FUTUNETSRL', requestedByEmail: 'op@futunet.do', clientName: 'Cliente A',
        reasons: ['Margen bajo'], total: 1000, status: 'pending', requestedAt: '2026-11-10T10:00:00Z'
      },
      'futunet_collection_reminders/rem_1': {
        companyCode: 'FUTUNETSRL', invoiceId: 'inv_due', invoiceNumber: 'FUT-90',
        clientName: 'Cliente R', scheduledFor: '2026-11-12', channel: 'whatsapp', status: 'scheduled'
      },
      'futunet_billing_templates/tpl_1': {
        companyCode: 'FUTUNETSRL', name: 'Mensualidad', frequency: 'monthly',
        nextRunDate: '2026-11-01', active: true, snapshot: { items: [] }
      },
      'products/low_1': {
        name: 'Producto Bajo', price: 100, stock: 2, reorderPoint: 5, isActive: true
      },
      'futunet_purchases/pur_1': {
        companyCode: 'FUTUNETSRL', supplierName: 'Proveedor 1', supplierRnc: '131000001',
        ncf: 'B0100000001', date: '2026-11-01', dueDate: '2026-11-30', total: 400, status: 'pending'
      },
      'futunet_bank_movements/bnk_1': {
        companyCode: 'FUTUNETSRL', date: '2026-11-05', account: 'Popular',
        reference: 'DEP-1', type: 'deposit', amount: 1200, description: 'Cobro', status: 'pending'
      }
    }
  });
  try {
    await env.win.ERPBillingWorkflows.load();
    await env.win.ERPExtensions.load('receivables');
    await env.win.ERPExtensions.load('purchases');
    await env.win.ERPExtensions.load('banking');

    const containers = [
      '#commercial-quotes-body',
      '#commercial-approvals-body',
      '#commercial-reminders-list',
      '#commercial-templates-list',
      '#commercial-stock-suggestions',
      '#erp-receivables-body',
      '#erp-purchases-body',
      '#erp-bank-body'
    ];
    for (const sel of containers) {
      const btns = env.$$(`${sel} .table-btn`);
      assert.ok(btns.length > 0, `Expected rendered .table-btn elements inside ${sel}`);
      btns.forEach(btn => {
        assert.equal(btn.classList.contains('table-btn-label'), true, `Button "${btn.textContent}" in ${sel} must include .table-btn-label`);
      });
    }
  } finally {
    env.close();
  }
});
