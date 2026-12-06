'use strict';

const assert = require('node:assert/strict');
const {
  createBillingEnvironment,
  assertMoneyEqual,
  hasToastMatching
} = require('./test-helpers.cjs');

module.exports = [
  {
    id: 'T2-F7-01',
    tier: 2,
    feature: 'F7',
    tag: '[BASELINE]',
    name: 'Reporte 607 aborts on invalid B02 >= 250k without RNC and CSV prefixes =CMD formula injection with apostrophe',
    async run() {
      const env = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        seed: {
          creaticos_clients: {
            'cli-inj': { name: '=CMD|calc', rnc: '131789452' }
          },
          creaticos_invoices: {
            'inv-bad607': {
              docType: 'invoice',
              type: 'invoice',
              companyCode: 'CREATICOS',
              invoiceNumber: 'CRE-1001',
              ncfType: 'B02',
              ncf: 'B0200000001',
              clientName: 'Sin RNC Grande',
              clientRnc: '',
              date: '2026-11-10',
              total: 250000,
              status: 'paid',
              items: [{ description: 'Equipo', price: 250000, qty: 1, tax: 0, total: 250000 }],
              updatedAt: new Date('2026-11-10T10:00:00.000Z')
            }
          }
        }
      });
      try {
        env.fill('fiscal-report-period', '2026-11');
        await env.win.ERPBilling.exportDGII607ToCSV();
        assert.ok(hasToastMatching(env, /comprobante\(s\) con NCF o identificación inválida/i, 'danger'));
        assert.equal(env.downloads().length, 0);

        env.win.ERPBilling.exportClientsToCSV();
        const dls = env.downloads();
        assert.equal(dls.length, 1);
        assert.match(dls[0].text, /'=CMD\|calc/);
      } finally {
        env.close();
      }
    }
  },
  {
    id: 'T2-F7-02',
    tier: 2,
    feature: 'F7',
    tag: '[BASELINE]',
    name: '606 purchase form rejects duplicate supplier+NCF, retention without paymentDate, dueDate < date, and bad modifiedNcf',
    async run() {
      const env = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        seed: {
          creaticos_purchase_ncf_registry: {
            '131789452_B0100000099': { supplierRnc: '131789452', ncf: 'B0100000099' }
          }
        }
      });
      try {
        env.win.ERPBilling.switchPanel('purchases');
        await env.win.ERPExtensions.loadPurchases();

        // 1. dueDate < date
        env.fill('purchase-supplier-rnc', '131789452');
        env.fill('purchase-supplier-name', 'Suplidor X');
        env.fill('purchase-ncf', 'B0100000098');
        env.fill('purchase-date', '2026-11-20');
        env.fill('purchase-due-date', '2026-11-10');
        env.fill('purchase-goods-amount', '100');
        env.submit('erp-purchase-form');
        await env.flushPromises(5);
        assert.ok(hasToastMatching(env, /Revisa las fechas/i));

        // 2. Retention without paymentDate (credit method '04')
        env.clearToasts();
        env.fill('purchase-due-date', '2026-11-30');
        env.select('purchase-payment-method', '04');
        env.fill('purchase-payment-date', '');
        env.fill('purchase-itbis-withheld', '50');
        env.submit('erp-purchase-form');
        await env.flushPromises(5);
        assert.ok(hasToastMatching(env, /retenciones requieren indicar la fecha de pago/i));

        // 3. Bad modifiedNcf
        env.clearToasts();
        env.fill('purchase-itbis-withheld', '0');
        env.fill('purchase-modified-ncf', 'BAD123');
        env.submit('erp-purchase-form');
        await env.flushPromises(5);
        assert.ok(hasToastMatching(env, /NCF modificado no tiene un formato válido/i));

        // 4. Duplicate supplier+NCF in transaction
        env.clearToasts();
        env.fill('purchase-modified-ncf', '');
        env.fill('purchase-ncf', 'B0100000099');
        env.submit('erp-purchase-form');
        await env.flushPromises(8);
        assert.ok(hasToastMatching(env, /NCF ya fue registrado para el mismo proveedor/i));
        assert.equal(env.dbDump('creaticos_purchases').length, 0);
      } finally {
        env.close();
      }
    }
  },
  {
    id: 'T2-F7-03',
    tier: 2,
    feature: 'F7',
    tag: '[BASELINE]',
    name: 'Handles missing html2pdf gracefully with danger toast and safely ignores missing invoice ID in viewInvoice',
    async run() {
      const env = await createBillingEnvironment({ companyCode: 'CREATICOS' });
      try {
        env.win.html2pdf = undefined;
        await env.win.ERPBilling.downloadInvoicePDF();
        assert.ok(hasToastMatching(env, /generador de PDF no está disponible/i, 'danger'));

        await assert.doesNotReject(() => env.win.ERPBilling.viewInvoice('missing-invoice-id'));
      } finally {
        env.close();
      }
    }
  },
  {
    id: 'T2-F7-04',
    tier: 2,
    feature: 'F7',
    tag: '[TARGET: M3 #16]',
    name: 'Finalized invoice sharing handles missing client phone and email safely without mailto:undefined',
    async run() {
      const env = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        seed: {
          creaticos_invoices: {
            'inv-nocontact': {
              docType: 'invoice',
              type: 'invoice',
              companyCode: 'CREATICOS',
              invoiceNumber: 'CRE-1090',
              clientName: 'Sin Contacto',
              date: '2026-11-12',
              dueDate: '2026-11-27',
              total: 500,
              status: 'pending',
              items: [{ description: 'Item', price: 500, qty: 1, tax: 0, total: 500 }],
              updatedAt: new Date('2026-11-12T10:00:00.000Z')
            }
          }
        }
      });
      try {
        await env.win.ERPBillingWorkflows.openShareDialog('inv-nocontact');
        await env.flushPromises(5);

        const waBtn = env.$('.erp-action-dialog [data-share-channel="whatsapp"]');
        const mailBtn = env.$('.erp-action-dialog [data-share-channel="email"]');
        assert.ok(waBtn && mailBtn, 'Finalized invoice share dialog must open cleanly');

        env.click(waBtn);
        env.click(mailBtn);
        await env.flushPromises(5);

        assert.equal(env.openedUrls().some(u => /undefined|null/.test(u.url)), false);
      } finally {
        env.close();
      }
    }
  },
  {
    id: 'T2-F7-05',
    tier: 2,
    feature: 'F7',
    tag: '[TARGET: M1 #6 & #8]',
    name: 'Null-safe invoice filters never throw on malformed legacy doc and dashboard with 0 active invoices shows RD$ 0.00 without NaN',
    async run() {
      const env = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        seed: {
          creaticos_invoices: {
            'inv-legacy-null': {
              docType: 'invoice',
              type: 'invoice',
              companyCode: 'CREATICOS',
              invoiceNumber: 'CRE-LEG',
              clientName: undefined,
              clientRnc: null,
              ncf: null,
              date: null,
              dueDate: null,
              total: 100,
              status: 'cancelled',
              items: [],
              updatedAt: new Date('2026-11-10T10:00:00.000Z')
            }
          }
        }
      });
      try {
        env.fill('invoice-search', 'leg');
        env.fill('filter-invoice-start-date', '2026-11-01');
        env.fill('filter-invoice-end-date', '2026-11-30');
        assert.doesNotThrow(() => env.win.ERPBilling.applyInvoiceFilters());

        env.win.ERPBilling.initDashboard();
        assertMoneyEqual(env.$('stat-total-billed').textContent, 0, 'Zero active billed');
        assertMoneyEqual(env.$('stat-average-ticket').textContent, 0, 'Zero average ticket');
        assert.ok(!env.$('panel-dashboard').textContent.includes('NaN'));
      } finally {
        env.close();
      }
    }
  },
  {
    id: 'T2-F7-06',
    tier: 2,
    feature: 'F7',
    tag: '[TARGET: M1 #8]',
    name: 'ERPBillingWorkflows and ERPExtensions error notifications render unified visible toast-danger in toast-container',
    async run() {
      const env = await createBillingEnvironment({ companyCode: 'CREATICOS' });
      try {
        env.clearToasts();
        env.win.ERPBilling.showToast('Error de flujo', 'error');
        const t1 = env.lastToast();
        assert.ok(t1, 'Toast must render in #toast-container');
        assert.match(t1.className, /toast-danger|toast-error/, 'M1 #8: error tone must map to styled error/danger toast');

        env.clearToasts();
        await env.win.ERPExtensions.saveBankMovement({ preventDefault() {}, target: env.$('erp-bank-form') });
        const t2 = env.lastToast();
        assert.ok(t2, 'ERPExtensions error toast must render in #toast-container');
        assert.match(t2.className, /toast-danger|toast-error/, 'M1 #8: ERPExtensions must use unified ERPBilling.showToast');
      } finally {
        env.close();
      }
    }
  }
];
