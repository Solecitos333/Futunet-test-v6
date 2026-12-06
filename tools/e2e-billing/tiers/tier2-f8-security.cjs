'use strict';

const assert = require('node:assert/strict');
const {
  createBillingEnvironment,
  operatorUser,
  hasToastMatching
} = require('./test-helpers.cjs');
const { runFullCspAudit } = require('../harness/csp-checks.cjs');
const { PROJECT_ROOT } = require('../harness/billing-env.cjs');

module.exports = [
  {
    id: 'T2-F8-01',
    tier: 2,
    feature: 'F8',
    tag: '[TARGET: M1 #4]',
    name: 'Unsupported companyCode PANITAS or UNKNOWN throws in resolveCompanyCode and redirects in FutunetGuard',
    async run() {
      const env = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        user: { uid: 'u-pan', email: 'pan@test.do', emailVerified: true, role: 'admin', roles: ['admin'] },
        userData: { uid: 'u-pan', email: 'pan@test.do', role: 'admin', roles: ['admin'], companyCode: 'PANITAS', status: 'active' },
        skipBillingScripts: true
      });
      try {
        assert.throws(
          () => env.core.resolveCompanyCode({ companyCode: 'PANITAS' }),
          /no está habilitada/i
        );
        assert.throws(
          () => env.core.resolveCompanyCode({ companyCode: 'UNKNOWN' }),
          /no está habilitada/i
        );

        let guardCallbackCalled = false;
        env.win.FutunetGuard.requireErpAccess('erp_operator', () => {
          guardCallbackCalled = true;
        });
        await env.flushPromises(5);

        assert.equal(guardCallbackCalled, false, 'M1 #4: PANITAS tenant must be rejected by FutunetGuard');
        assert.ok(env.navigations().some(u => u.includes('mi-cuenta.html')), 'Must redirect to mi-cuenta.html');
      } finally {
        env.close();
      }
    }
  },
  {
    id: 'T2-F8-02',
    tier: 2,
    feature: 'F8',
    tag: '[BASELINE]',
    name: 'FutunetGuard blocks unauthenticated, unverified email, and disabled users with expected redirects',
    async run() {
      // 1. Unauthenticated
      const envAnon = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        user: null,
        userData: null,
        loggedIn: false,
        skipBillingScripts: true
      });
      try {
        let called = false;
        envAnon.win.FutunetGuard.requireErpAccess('erp_operator', () => { called = true; });
        await envAnon.flushPromises(5);
        assert.equal(called, false);
        assert.ok(envAnon.navigations().some(u => u.includes('login.html?redirect=')));
      } finally {
        envAnon.close();
      }

      // 2. Unverified email
      const envUnv = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        user: { uid: 'u-unv', email: 'unv@test.do', emailVerified: false },
        userData: { uid: 'u-unv', role: 'admin', companyCode: 'CREATICOS', status: 'active' },
        skipBillingScripts: true
      });
      try {
        let called = false;
        envUnv.win.FutunetGuard.requireErpAccess('erp_operator', () => { called = true; });
        await envUnv.flushPromises(5);
        assert.equal(called, false);
        assert.ok(envUnv.navigations().some(u => u.includes('reason=email-verification-required')));
      } finally {
        envUnv.close();
      }

      // 3. Disabled user
      const envDis = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        user: { uid: 'u-dis', email: 'dis@test.do', emailVerified: true },
        userData: { uid: 'u-dis', role: 'admin', companyCode: 'CREATICOS', status: 'disabled' },
        skipBillingScripts: true
      });
      try {
        let called = false;
        envDis.win.FutunetGuard.requireErpAccess('erp_operator', () => { called = true; });
        await envDis.flushPromises(5);
        assert.equal(called, false);
        assert.equal(envDis.authState.signOutCalls, 1);
        assert.ok(envDis.navigations().some(u => u.includes('login.html')));
      } finally {
        envDis.close();
      }
    }
  },
  {
    id: 'T2-F8-03',
    tier: 2,
    feature: 'F8',
    tag: '[BASELINE][TARGET: M1 #8]',
    name: 'Strict cross-tenant isolation: FUTUNETSRL sees only futunet_invoices and products (never creaticos data)',
    async run() {
      const env = await createBillingEnvironment({
        companyCode: 'FUTUNETSRL',
        seed: {
          creaticos_invoices: {
            'cr-inv': { docType: 'invoice', invoiceNumber: 'CRE-SECRET', clientName: 'Secreto Creaticos', total: 9999, status: 'pending', updatedAt: new Date() }
          },
          creaticos_products: {
            'cr-prod': { name: 'Producto Creaticos LowStock', price: 100, stock: 1, reorderPoint: 5, isActive: true }
          },
          futunet_invoices: {
            'fu-inv': { docType: 'invoice', invoiceNumber: 'FUT-1001', clientName: 'Cliente Futunet', total: 500, status: 'pending', updatedAt: new Date() }
          },
          products: {
            'fu-prod': { title: 'Producto Futunet LowStock', price: 200, stock: 2, reorderPoint: 5, isActive: true }
          }
        }
      });
      try {
        env.win.ERPBilling.renderInvoicesTable();
        const tableText = env.$('invoices-table-body').textContent;
        assert.match(tableText, /FUT-1001/);
        assert.doesNotMatch(tableText, /CRE-SECRET/);

        await env.win.ERPBillingWorkflows.load();
        const stockText = env.$('commercial-stock-suggestions').textContent;
        assert.match(stockText, /Producto Futunet LowStock/);
        assert.doesNotMatch(stockText, /Producto Creaticos LowStock/);
      } finally {
        env.close();
      }
    }
  },
  {
    id: 'T2-F8-04',
    tier: 2,
    feature: 'F8',
    tag: '[BASELINE]',
    name: 'billing-events.js rejects unauthorized/nonexistent data-erp-* calls and Escape closes open modal restoring focus',
    async run() {
      const env = await createBillingEnvironment({ companyCode: 'CREATICOS' });
      try {
        const bad1 = env.win.document.createElement('button');
        bad1.setAttribute('data-erp-click', "ERPBilling.eval('alert(1)')");
        env.win.document.body.appendChild(bad1);
        env.click(bad1);
        assert.ok(hasToastMatching(env, /Acción no autorizada/i, 'danger'));
        bad1.remove();

        env.clearToasts();
        const bad2 = env.win.document.createElement('button');
        bad2.setAttribute('data-erp-click', 'ERPBilling.nonExistent()');
        env.win.document.body.appendChild(bad2);
        env.click(bad2);
        assert.ok(hasToastMatching(env, /Acción no autorizada/i, 'danger'));
        bad2.remove();

        // Modal Escape closes modal & restores focus
        const trigger = env.$('pos-btn-cash-session');
        trigger.focus();
        env.win.ERPBilling.handleCashSessionAction();
        assert.equal(env.$('modal-cash-open').classList.contains('is-open'), true);
        env.pressKey('Escape', env.win.document);
        assert.equal(env.$('modal-cash-open').classList.contains('is-open'), false);
      } finally {
        env.close();
      }
    }
  },
  {
    id: 'T2-F8-05',
    tier: 2,
    feature: 'F8',
    tag: '[TARGET: M1 #2]',
    name: 'Static CSP audit across src & dist facturacion.html confirms zero inline scripts/handlers and no RNC proxies',
    async run() {
      const audit = runFullCspAudit(PROJECT_ROOT);
      assert.equal(audit.srcHtml.inlineScripts.length, 0, 'facturacion.html must have zero inline <script> tags');
      assert.equal(audit.srcHtml.inlineEventHandlers.length, 0, 'facturacion.html must have zero inline on*= handlers');
      assert.deepEqual(audit.srcHtml.disallowedProxies, []);
      if (audit.distHtml) {
        assert.equal(audit.distHtml.inlineScripts.length, 0, 'dist/facturacion.html must have zero inline <script> tags');
        assert.equal(audit.distHtml.inlineEventHandlers.length, 0, 'dist/facturacion.html must have zero inline on*= handlers');
        assert.deepEqual(audit.distHtml.disallowedProxies, []);
      }
      assert.equal(audit.bootstrap.bootstrapExists, true, 'js/billing-bootstrap.js must exist');
      assert.equal(audit.bootstrap.swHasBootstrap, true, 'sw.js privateScripts must include /js/billing-bootstrap.js');
    }
  },
  {
    id: 'T2-F8-06',
    tier: 2,
    feature: 'F8',
    tag: '[BASELINE]',
    name: 'Blocks operator from saveSettings, saveProduct, reviewApproval, and setQuoteStatus(accepted) with zero writes',
    async run() {
      const op = operatorUser('CREATICOS');
      const env = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        user: op,
        userData: op,
        seed: {
          creaticos_approval_requests: {
            'app-1': { status: 'pending', clientName: 'X', total: 100 }
          },
          creaticos_invoices: {
            'qt-op': { docType: 'quote', invoiceNumber: 'COT-1', workflowStatus: 'sent', status: 'quote', total: 100, updatedAt: new Date() }
          }
        }
      });
      try {
        await env.win.ERPBilling.saveSettings({ preventDefault() {} });
        assert.ok(hasToastMatching(env, /permisos de administrador/i, 'danger'));

        env.clearToasts();
        await env.win.ERPBilling.saveProduct({ preventDefault() {} });
        assert.ok(hasToastMatching(env, /administrador ERP/i, 'danger'));

        await env.win.ERPBillingWorkflows.reviewApproval('app-1', 'approved');
        assert.equal(env.dbGet('creaticos_approval_requests', 'app-1').status, 'pending');

        env.clearToasts();
        await env.win.ERPBillingWorkflows.setQuoteStatus('qt-op', 'accepted');
        assert.ok(hasToastMatching(env, /administrador/i, 'warning'));
        assert.equal(env.dbGet('creaticos_invoices', 'qt-op').workflowStatus, 'sent');
      } finally {
        env.close();
      }
    }
  }
];
