'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { JSDOM, VirtualConsole } = require('jsdom');
const { FakeClock } = require('./fake-clock.cjs');
const { createFirestoreDouble } = require('./firestore-double.cjs');
const { createBrowserDoubles } = require('./browser-doubles.cjs');

const PROJECT_ROOT = path.resolve(__dirname, '..', '..', '..');

function buildDefaultSettings(companyCode) {
  const isCreaticos = companyCode === 'CREATICOS';
  return {
    name: isCreaticos ? 'Creaticos Group' : 'Futunet',
    rnc: isCreaticos ? '133-73669-1' : '132-70207-7',
    phone: '809-555-0100',
    email: isCreaticos ? 'facturacion@creaticos.do' : 'facturacion@futunet.com.do',
    address: 'Santo Domingo, RD',
    invoicePrefix: isCreaticos ? 'CRE-' : 'FUT-',
    nextInvoiceNum: 1001,
    quotePrefix: 'COT-',
    nextQuoteNum: 1001,
    proformaPrefix: 'PROF-',
    nextProformaNum: 1001,
    defaultTax: 18,
    ncfB01Prefix: 'B01',
    ncfB01Seq: 1,
    ncfB01Start: 1,
    ncfB01End: 99999999,
    ncfB01Expiry: '2028-12-31',
    ncfB02Prefix: 'B02',
    ncfB02Seq: 1,
    ncfB02Start: 1,
    ncfB02End: 99999999,
    ncfB02Expiry: '2028-12-31',
    ncfB03Prefix: 'B03',
    ncfB03Seq: 1,
    ncfB03Start: 1,
    ncfB03End: 99999999,
    ncfB03Expiry: '2028-12-31',
    ncfB04Prefix: 'B04',
    ncfB04Seq: 1,
    ncfB04Start: 1,
    ncfB04End: 99999999,
    ncfB04Expiry: '2028-12-31',
    ncfB12Prefix: 'B12',
    ncfB12Seq: 1,
    ncfB12Start: 1,
    ncfB12End: 99999999,
    ncfB12Expiry: '2028-12-31',
    ncfB14Prefix: 'B14',
    ncfB14Seq: 1,
    ncfB14Start: 1,
    ncfB14End: 99999999,
    ncfB14Expiry: '2028-12-31',
    ncfB15Prefix: 'B15',
    ncfB15Seq: 1,
    ncfB15Start: 1,
    ncfB15End: 99999999,
    ncfB15Expiry: '2028-12-31',
    ncfLowStockWarning: 25,
    quoteValidityDays: 15,
    minimumMarginPct: 15,
    minimumCostCoveragePct: 80,
    maxOperatorDiscountPct: 10,
    collectionReminderDays: 3,
    commercialApprovalEnabled: false,
    ticketSlogan: isCreaticos ? '' : 'La Tecnología del Futuro',
    ticketInstagram: '',
    ticketFooter: 'Gracias por su preferencia'
  };
}

function extractInlineBootstrap(htmlContent) {
  const matches = Array.from(htmlContent.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi));
  for (let i = matches.length - 1; i >= 0; i -= 1) {
    const attrs = matches[i][1] || '';
    const body = (matches[i][2] || '').trim();
    if (!/\bsrc\s*=/i.test(attrs) && body.includes('initFacturacionLayout')) {
      return body;
    }
  }
  return '';
}

function createAuthMock(authState) {
  return {
    get authReady() {
      return Promise.resolve(authState.user);
    },
    isLoggedIn() {
      return Boolean(authState.loggedIn && authState.user);
    },
    getCurrentUser() {
      return authState.user;
    },
    getUserData() {
      return authState.userData;
    },
    hasRole(minRole) {
      const u = authState.userData || {};
      const roles = Array.from(new Set([u.role || 'user', ...(Array.isArray(u.roles) ? u.roles : [])]));
      if (roles.includes('superadmin')) return true;
      if (minRole === 'admin') return roles.includes('admin');
      if (minRole === 'editor') return roles.includes('admin') || roles.includes('editor');
      return roles.includes(minRole);
    },
    async signOut() {
      authState.signOutCalls += 1;
      authState.loggedIn = false;
      authState.user = null;
    }
  };
}

async function createBillingEnvironment(options = {}) {
  const clock = options.clock || new FakeClock(options.clockTime || '2026-11-15T12:00:00.000Z');
  const rawCompany = String(options.companyCode || 'CREATICOS').toUpperCase();
  const companyCode = rawCompany === 'FUTUNET' ? 'FUTUNETSRL' : rawCompany;
  const prefix = companyCode === 'CREATICOS' ? 'creaticos' : 'futunet';

  const user = options.user === null
    ? null
    : Object.assign(
      {
        uid: 'e2e-admin-1',
        email: 'admin@futunet.com.do',
        displayName: 'Admin E2E',
        emailVerified: true,
        role: 'admin',
        roles: ['admin'],
        getIdToken: async () => 'e2e-firebase-id-token'
      },
      options.user || {}
    );

  const userData = options.userData === null
    ? null
    : Object.assign(
      {
        uid: user ? user.uid : 'e2e-admin-1',
        email: user ? user.email : 'admin@futunet.com.do',
        displayName: user ? user.displayName : 'Admin E2E',
        role: (user && user.role) || 'admin',
        roles: (user && Array.isArray(user.roles)) ? user.roles : [(user && user.role) || 'admin'],
        status: 'active'
      },
      options.userData || {}
    );

  const firestore = createFirestoreDouble({
    clock,
    authUser: user
  });

  if (options.seedSettings !== false) {
    firestore.seed(`${prefix}_settings`, 'general', Object.assign(buildDefaultSettings(companyCode), options.settings || {}));
    if (options.seedOtherTenantSettings) {
      const otherPrefix = prefix === 'creaticos' ? 'futunet' : 'creaticos';
      const otherCode = prefix === 'creaticos' ? 'FUTUNETSRL' : 'CREATICOS';
      firestore.seed(`${otherPrefix}_settings`, 'general', buildDefaultSettings(otherCode));
    }
  }
  if (options.seed) {
    firestore.seedMany(options.seed);
  }

  const htmlContent = fs.readFileSync(path.join(PROJECT_ROOT, 'facturacion.html'), 'utf8');
  const virtualConsole = new VirtualConsole();
  const dom = new JSDOM(htmlContent, {
    url: options.url || 'https://futunet.test/facturacion.html',
    runScripts: 'outside-only',
    storageQuota: 10000000,
    virtualConsole
  });
  const win = dom.window;

  const doubles = createBrowserDoubles({
    win,
    clock,
    virtualConsole,
    fetchHandler: options.fetchHandler,
    confirmResponse: options.confirmResponse,
    promptResponse: options.promptResponse
  });

  const authState = {
    loggedIn: options.loggedIn !== undefined ? Boolean(options.loggedIn) : Boolean(user),
    user,
    userData,
    signOutCalls: 0
  };

  win.FutunetFirebase = {
    app: {},
    auth: firestore.firebase.auth(),
    db: firestore.db,
    storage: {},
    config: {}
  };
  win.firebase = firestore.firebase;
  win.FutunetAuth = createAuthMock(authState);

  if (options.localStorageData) {
    for (const [k, v] of Object.entries(options.localStorageData)) {
      win.localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
    }
  }
  if (options.sessionStorageData) {
    for (const [k, v] of Object.entries(options.sessionStorageData)) {
      win.sessionStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
    }
  }
  if (options.setActiveCompanyStorage !== false) {
    win.localStorage.setItem('active_company_code', companyCode);
    win.sessionStorage.setItem('active_company_code', companyCode);
  }

  function evalScriptWithProxy(scriptCode, filename) {
    const wrapped = `(function(window, location) {\n${scriptCode}\n})`;
    const fn = win.eval(wrapped + `\n//# sourceURL=${filename}`);
    return fn.call(doubles.windowProxy, doubles.windowProxy, doubles.locationSpy);
  }

  function evalFile(relPath) {
    const fullPath = path.join(PROJECT_ROOT, relPath);
    const code = fs.readFileSync(fullPath, 'utf8');
    return evalScriptWithProxy(code, relPath);
  }

  if (options.withAuthGuard !== false) {
    evalFile('js/auth-guard.js');
  }

  // Ensure UMD module.exports branch is NOT taken in JSDOM so globalThis.ERPBillingCore binds cleanly
  if (win.module !== undefined) delete win.module;
  if (win.exports !== undefined) delete win.exports;
  evalFile('js/billing-core.js');
  const core = win.ERPBillingCore;
  if (!core) {
    throw new Error('ERPBillingCore failed to attach to JSDOM window');
  }

  if (options.skipBillingScripts !== true) {
    evalFile('js/facturacion.js');
    evalFile('js/erp-extensions.js');
    evalFile('js/billing-workflows.js');
    evalFile('js/billing-events.js');

    if (options.withBootstrap) {
      const bootstrapPath = path.join(PROJECT_ROOT, 'js', 'billing-bootstrap.js');
      if (fs.existsSync(bootstrapPath)) {
        evalFile('js/billing-bootstrap.js');
      } else if (options.allowInlineBootstrapFallback !== false) {
        const inlineBody = extractInlineBootstrap(htmlContent);
        if (inlineBody) {
          evalScriptWithProxy(inlineBody, 'facturacion-inline-bootstrap.js');
        }
      }
      await flushPromises(6);
    } else if (options.autoInit !== false) {
      const billingUser = Object.assign({}, userData || {}, {
        uid: (user && user.uid) || (userData && userData.uid) || 'e2e-admin-1',
        email: (user && user.email) || (userData && userData.email) || 'admin@futunet.com.do'
      });
      await win.ERPBilling.init(billingUser);
      win.ERPExtensions.init(billingUser);
      await win.ERPBillingWorkflows.init(billingUser);
    }
  }

  function resolveElement(target) {
    if (!target) return null;
    if (typeof target !== 'string') return target;
    if (target.startsWith('#') || target.startsWith('.') || target.includes('[') || target.includes(' ')) {
      return win.document.querySelector(target);
    }
    return win.document.getElementById(target) || win.document.querySelector(target);
  }

  async function flushPromises(ticks = 5) {
    for (let i = 0; i < ticks; i += 1) {
      await new Promise(resolve => setTimeout(resolve, 0));
    }
  }

  function $(target) {
    return resolveElement(target);
  }

  function $$(selector) {
    return Array.from(win.document.querySelectorAll(selector));
  }

  function click(target) {
    const el = resolveElement(target);
    if (!el) throw new Error(`Element not found for click: ${String(target)}`);
    el.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true }));
    return el;
  }

  function fill(target, value) {
    const el = resolveElement(target);
    if (!el) throw new Error(`Element not found for fill: ${String(target)}`);
    el.value = String(value);
    el.dispatchEvent(new win.Event('input', { bubbles: true, cancelable: true }));
    el.dispatchEvent(new win.Event('change', { bubbles: true, cancelable: true }));
    return el;
  }

  function select(target, value) {
    const el = resolveElement(target);
    if (!el) throw new Error(`Element not found for select: ${String(target)}`);
    el.value = String(value);
    el.dispatchEvent(new win.Event('change', { bubbles: true, cancelable: true }));
    return el;
  }

  function check(target, checked = true) {
    const el = resolveElement(target);
    if (!el) throw new Error(`Element not found for check: ${String(target)}`);
    el.checked = Boolean(checked);
    el.dispatchEvent(new win.Event('change', { bubbles: true, cancelable: true }));
    return el;
  }

  function submit(formTarget) {
    const form = resolveElement(formTarget);
    if (!form) throw new Error(`Form not found for submit: ${String(formTarget)}`);
    form.dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true }));
    return form;
  }

  function pressKey(key, target = win.document) {
    const el = target === win.document || target === win ? target : resolveElement(target);
    if (!el) throw new Error(`Target not found for keydown: ${String(target)}`);
    el.dispatchEvent(new win.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  }

  async function waitForDialog(timeoutMs = 500) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const dialog = win.document.querySelector('.erp-action-dialog.is-open');
      if (dialog) return dialog;
      await flushPromises(1);
    }
    return null;
  }

  async function clickDialogConfirm(inputValue) {
    const dialog = await waitForDialog();
    if (!dialog) throw new Error('Expected .erp-action-dialog to be open');
    if (inputValue !== undefined) {
      const input = dialog.querySelector('.erp-action-dialog-input-wrap input');
      if (!input) throw new Error('Expected prompt input inside .erp-action-dialog');
      input.value = String(inputValue);
      input.dispatchEvent(new win.Event('input', { bubbles: true }));
    }
    const btn = dialog.querySelector('[data-dialog-confirm]');
    if (!btn) throw new Error('Expected [data-dialog-confirm] inside .erp-action-dialog');
    btn.click();
    await flushPromises(3);
  }

  async function clickDialogCancel() {
    const dialog = await waitForDialog();
    if (!dialog) throw new Error('Expected .erp-action-dialog to be open');
    const btn = dialog.querySelector('[data-dialog-cancel]');
    if (!btn) throw new Error('Expected [data-dialog-cancel] inside .erp-action-dialog');
    btn.click();
    await flushPromises(3);
  }

  function toasts() {
    const container = win.document.getElementById('toast-container');
    if (!container) return [];
    return Array.from(container.children).map(el => ({
      text: (el.textContent || '').trim(),
      className: el.className || ''
    }));
  }

  function lastToast() {
    const all = toasts();
    return all.length ? all[all.length - 1] : null;
  }

  function clearToasts() {
    const container = win.document.getElementById('toast-container');
    if (container) container.innerHTML = '';
  }

  function close() {
    try {
      if (win.ERPBilling && typeof win.ERPBilling.closeModal === 'function') {
        // Best-effort clear
      }
    } catch (_) {
      // Ignore
    }
    doubles.cleanup();
    dom.window.close();
  }

  return {
    dom,
    win,
    windowProxy: doubles.windowProxy,
    core,
    clock,
    firestore,
    doubles,
    authState,
    companyCode,
    prefix,
    user,
    userData,
    $,
    $$,
    click,
    fill,
    select,
    check,
    submit,
    pressKey,
    flushPromises,
    waitForDialog,
    clickDialogConfirm,
    clickDialogCancel,
    toasts,
    lastToast,
    clearToasts,
    downloads: doubles.downloads,
    clearDownloads: doubles.clearDownloads,
    prints: doubles.prints,
    pdfs: doubles.pdfs,
    fetchCalls: doubles.fetchCalls,
    clearFetchCalls: doubles.clearFetchCalls,
    charts: doubles.charts,
    openedUrls: doubles.openedUrls,
    copiedTexts: doubles.copiedTexts,
    navigations: doubles.navigations,
    reloads: doubles.reloads,
    consoleErrors: doubles.consoleErrors,
    dbSeed: firestore.seed,
    dbSeedMany: firestore.seedMany,
    dbGet: firestore.getDocSync,
    dbDump: firestore.dumpCollection,
    dbClear: firestore.clear,
    evalFile,
    close
  };
}

module.exports = {
  PROJECT_ROOT,
  buildDefaultSettings,
  createBillingEnvironment
};
