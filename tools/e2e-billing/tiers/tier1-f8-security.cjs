'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {
  createBillingEnvironment,
  assertMoneyEqual,
  fillInvoiceRow,
  operatorUser,
  hasToastMatching,
  assertElementHidden,
  assertElementVisible
} = require('./test-helpers.cjs');
const { runFullCspAudit } = require('../harness/csp-checks.cjs');
const { PROJECT_ROOT } = require('../harness/billing-env.cjs');

module.exports = [
  {
    id: 'T1-F8-01',
    tier: 1,
    feature: 'F8',
    tag: '[BASELINE]',
    name: 'Superadmin switches between CREATICOS and FUTUNETSRL isolating collections, branding, and product catalog',
    async run() {
      const superadmin = {
        uid: 'sa-1',
        email: 'sa@futunet.com.do',
        displayName: 'Super Admin',
        emailVerified: true,
        role: 'superadmin',
        roles: ['superadmin'],
        getIdToken: async () => 'sa-token'
      };
      const envCr = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        user: superadmin,
        userData: superadmin,
        withBootstrap: true
      });
      try {
        assert.equal(envCr.win.ERPBilling.getBillingSnapshot().prefix, 'creaticos');
        assertElementVisible(envCr, 'form-product-source-group', 'CREATICOS product form must show source group');
        assertElementVisible(envCr, 'superadmin-company-switcher', 'Superadmin without companyCode must see company switcher');

        envCr.select('superadmin-company-select', 'FUTUNETSRL');
        assert.ok(envCr.reloads().length >= 1, 'Company switcher must trigger reload');
        assert.equal(envCr.win.localStorage.getItem('active_company_code'), 'FUTUNETSRL');
      } finally {
        envCr.close();
      }

      const envFut = await createBillingEnvironment({
        companyCode: 'FUTUNETSRL',
        user: superadmin,
        userData: superadmin,
        seed: {
          futunet_invoices: {
            'f-1': {
              docType: 'invoice',
              type: 'invoice',
              companyCode: 'FUTUNETSRL',
              invoiceNumber: 'FUT-1001',
              clientName: 'Cliente Futunet',
              date: '2026-11-12',
              dueDate: '2026-11-27',
              total: 500,
              status: 'pending',
              items: [{ description: 'Router', price: 500, qty: 1, tax: 0, total: 500 }],
              updatedAt: new Date('2026-11-12T10:00:00.000Z')
            }
          }
        }
      });
      try {
        await envFut.win.ERPBilling.viewInvoice('f-1');
        assert.equal(envFut.$('view-company-name').textContent.trim(), 'Futunet');
        assert.equal(envFut.$('view-company-slogan').textContent.trim(), 'La Tecnología del Futuro');
      } finally {
        envFut.close();
      }
    }
  },
  {
    id: 'T1-F8-02',
    tier: 1,
    feature: 'F8',
    tag: '[TARGET: M1 #2 & #4]',
    name: 'CSP & PANITAS cleanup: zero inline <script> or on*= handlers, billing-bootstrap.js registered, zero PANITAS drift',
    async run() {
      const audit = runFullCspAudit(PROJECT_ROOT);
      assert.equal(audit.srcHtml.inlineScripts.length, 0, 'facturacion.html must have zero inline <script> blocks');
      assert.equal(audit.srcHtml.inlineEventHandlers.length, 0, 'facturacion.html must have zero inline on*= handlers');
      assert.equal(audit.srcHtml.panitasReferences.length, 0, 'facturacion.html must have zero PANITAS references');
      if (audit.distHtml) {
        assert.equal(audit.distHtml.inlineScripts.length, 0, 'dist/facturacion.html must have zero inline <script> blocks');
        assert.equal(audit.distHtml.inlineEventHandlers.length, 0, 'dist/facturacion.html must have zero inline on*= handlers');
      }
      assert.equal(audit.bootstrap.bootstrapExists, true, 'js/billing-bootstrap.js must exist');
      assert.equal(audit.bootstrap.swHasBootstrap, true, 'sw.js privateScripts must include /js/billing-bootstrap.js');
      assert.deepEqual(audit.panitasDrift['js/auth-guard.js'], [], 'auth-guard.js must have zero PANITAS drift');
      assert.deepEqual(audit.panitasDrift['js/facturacion.js'], [], 'facturacion.js must have zero PANITAS drift');
      assert.deepEqual(audit.panitasDrift['facturacion.html'], [], 'facturacion.html must have zero PANITAS drift');
    }
  },
  {
    id: 'T1-F8-03',
    tier: 1,
    feature: 'F8',
    tag: '[BASELINE]',
    name: 'Every data-erp-* attribute in facturacion.html is registered in billing-events.js allowlist and routes cleanly',
    async run() {
      const html = fs.readFileSync(path.join(PROJECT_ROOT, 'facturacion.html'), 'utf8');
      const eventsJs = fs.readFileSync(path.join(PROJECT_ROOT, 'js', 'billing-events.js'), 'utf8');
      const re = /data-erp-(?:click|change|input|submit)="(ERPBilling|ERPExtensions|ERPBillingWorkflows)\.([A-Za-z0-9_]+)\(/g;
      const missing = [];
      let m;
      while ((m = re.exec(html)) !== null) {
        const [, ns, method] = m;
        const block = eventsJs.match(new RegExp(`${ns}:\\s*new Set\\(\\[([\\s\\S]*?)\\]\\)`));
        if (!block || !new RegExp(`['"]${method}['"]`).test(block[1])) {
          missing.push(`${ns}.${method}`);
        }
      }
      assert.deepEqual(missing, [], `Unregistered data-erp-* methods: ${missing.join(', ')}`);

      const env = await createBillingEnvironment({ companyCode: 'CREATICOS' });
      try {
        env.click('[data-erp-click="ERPBilling.switchSubTab(\'invoices\', \'list\')"]');
        env.click('[data-erp-click="ERPBilling.openNewInvoiceForm()"]');
        assert.equal(env.$('subtab-invoices-form').classList.contains('is-active'), true);
        assert.equal(hasToastMatching(env, /Acción no autorizada/i), false);
      } finally {
        env.close();
      }
    }
  },
  {
    id: 'T1-F8-04',
    tier: 1,
    feature: 'F8',
    tag: '[BASELINE]',
    name: 'ERP operator login via FutunetGuard hides Settings, Product Form tab, Approvals card, and Superadmin switcher (visible for superadmin)',
    async run() {
      const user = operatorUser('CREATICOS');
      const env = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        user,
        userData: user,
        withBootstrap: true
      });
      try {
        assert.equal(env.$('billing-layout').classList.contains('is-loaded'), true);
        assertElementHidden(env, 'sidebar-nav-settings', 'Settings nav must be hidden for ERP operator');
        assertElementHidden(env, 'subtab-btn-products-form', 'Product Form tab must be hidden for ERP operator');
        assertElementHidden(env, 'superadmin-company-switcher', 'Superadmin company switcher must be hidden for ERP operator');

        await env.win.ERPBillingWorkflows.load();
        assertElementHidden(env, 'commercial-approvals-card', 'Commercial approvals card must be hidden for ERP operator');
      } finally {
        env.close();
      }

      const superadmin = {
        uid: 'sa-f8-04',
        email: 'sa@futunet.com.do',
        displayName: 'Super Admin',
        emailVerified: true,
        role: 'superadmin',
        roles: ['superadmin'],
        getIdToken: async () => 'sa-token'
      };
      const envSa = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        user: superadmin,
        userData: superadmin,
        withBootstrap: true
      });
      try {
        assert.equal(envSa.$('billing-layout').classList.contains('is-loaded'), true);
        assertElementVisible(envSa, 'superadmin-company-switcher', 'Superadmin company switcher must be visible for superadmin');
        assertElementVisible(envSa, 'sidebar-nav-settings', 'Settings nav must be visible for superadmin');
      } finally {
        envSa.close();
      }
    }
  },
  {
    id: 'T1-F8-05',
    tier: 1,
    feature: 'F8',
    tag: '[BASELINE]',
    name: 'Operator quote exceeding maxOperatorDiscountPct creates pending approval; Admin approves and operator resubmit succeeds',
    async run() {
      const opUser = operatorUser('CREATICOS');
      const envOp = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        user: opUser,
        userData: opUser,
        settings: { commercialApprovalEnabled: true, maxOperatorDiscountPct: 10 }
      });
      let sharedDb;
      try {
        envOp.click('[data-erp-click*="openNewInvoiceForm"]');
        await envOp.flushPromises();

        envOp.select('form-invoice-doc-type', 'quote');
        envOp.fill('form-invoice-client-name', 'Cliente Excepción');
        fillInvoiceRow(envOp, 0, { description: 'Servicio', price: 1000, qty: 1, taxPercent: 18, discount: 15 });
        envOp.submit('invoice-editor-form');
        await envOp.flushPromises(8);

        const requests = envOp.dbDump('creaticos_approval_requests');
        assert.equal(requests.length, 1);
        assert.equal(requests[0].status, 'pending');
        assert.equal(envOp.dbDump('creaticos_invoices').length, 0);
        sharedDb = envOp.firestore.dumpAll();
      } finally {
        envOp.close();
      }

      const envAdmin = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        seedSettings: false,
        seed: sharedDb
      });
      try {
        await envAdmin.win.ERPBillingWorkflows.load();
        const approveBtn = envAdmin.$('#commercial-approvals-body [data-erp-click*="approved"]');
        assert.ok(approveBtn, 'Admin must see Approve button');

        const revPromise = envAdmin.win.ERPBillingWorkflows.reviewApproval(sharedDb.creaticos_approval_requests[0].id, 'approved');
        await envAdmin.clickDialogConfirm('Aprobado por gerencia');
        await revPromise;
        await envAdmin.flushPromises(6);

        assert.equal(envAdmin.dbGet('creaticos_approval_requests', sharedDb.creaticos_approval_requests[0].id).status, 'approved');
        sharedDb = envAdmin.firestore.dumpAll();
      } finally {
        envAdmin.close();
      }

      const envOp2 = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        user: opUser,
        userData: opUser,
        seedSettings: false,
        seed: sharedDb
      });
      try {
        envOp2.click('[data-erp-click*="openNewInvoiceForm"]');
        await envOp2.flushPromises();
        envOp2.select('form-invoice-doc-type', 'quote');
        envOp2.fill('form-invoice-client-name', 'Cliente Excepción');
        fillInvoiceRow(envOp2, 0, { description: 'Servicio', price: 1000, qty: 1, taxPercent: 18, discount: 15 });
        envOp2.submit('invoice-editor-form');
        await envOp2.flushPromises(8);

        const quotes = envOp2.dbDump('creaticos_invoices');
        assert.equal(quotes.length, 1);
        assert.equal(quotes[0].commercialApprovalId, sharedDb.creaticos_approval_requests[0].id);
      } finally {
        envOp2.close();
      }
    }
  },
  {
    id: 'T1-F8-06',
    tier: 1,
    feature: 'F8',
    tag: '[BASELINE][TARGET: M1 #8]',
    name: 'Banking movement reconciles book balance and Inventory Audit displays readable product name and user email',
    async run() {
      const env = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        seed: {
          products: {
            'prod-aud': { title: 'Switch Gigabit 24P', price: 3000, stock: 4, isActive: true }
          },
          users: {
            'e2e-admin-1': { email: 'admin@futunet.com.do', displayName: 'Admin E2E' }
          },
          creaticos_inventory_movements: {
            'mov-1': {
              type: 'sale',
              invoiceId: 'inv-aud-1',
              invoiceNumber: 'CRE-1001',
              productId: 'futunet_prod-aud',
              productDocumentId: 'prod-aud',
              productCollection: 'products',
              quantity: -2,
              createdBy: 'e2e-admin-1',
              timestamp: new Date('2026-11-14T12:00:00.000Z')
            }
          }
        }
      });
      try {
        env.win.ERPBilling.switchPanel('banking');
        await env.win.ERPExtensions.loadBanking();

        env.fill('bank-date', '2026-11-15');
        env.fill('bank-account', 'Banco Popular 7890');
        env.select('bank-type', 'deposit');
        env.fill('bank-reference', 'DEP-100');
        env.fill('bank-amount', '1500');
        env.fill('bank-description', 'Depósito ventas');
        env.submit('erp-bank-form');
        await env.flushPromises(8);

        const movs = env.dbDump('creaticos_bank_movements');
        assert.equal(movs.length, 1);
        assert.equal(movs[0].status, 'pending');
        assert.match(env.$('erp-bank-stats').textContent, /1,500\.00/);

        const recPromise = env.win.ERPExtensions.reconcileBankMovement(movs[0].id);
        await env.clickDialogConfirm();
        await recPromise;
        await env.flushPromises(6);
        assert.equal(env.dbGet('creaticos_bank_movements', movs[0].id).status, 'reconciled');

        // Inventory Audit readability check [TARGET: M1 #8]
        await env.win.ERPExtensions.loadInventoryAudit();
        await env.flushPromises(5);
        const auditText = env.$('erp-inventory-audit-body').textContent;
        assert.match(auditText, /Switch Gigabit 24P/, 'Inventory audit must display readable product name instead of raw productId');
        assert.match(auditText, /admin@futunet\.com\.do|Admin E2E/, 'Inventory audit must display readable user email/name instead of raw UID');
      } finally {
        env.close();
      }
    }
  }
];
