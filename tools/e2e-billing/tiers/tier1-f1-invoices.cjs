'use strict';

const assert = require('node:assert/strict');
const {
  createBillingEnvironment,
  assertMoneyEqual,
  fillInvoiceRow,
  operatorUser,
  hasToastMatching
} = require('./test-helpers.cjs');

module.exports = [
  {
    id: 'T1-F1-01',
    tier: 1,
    feature: 'F1',
    tag: '[BASELINE]',
    name: 'Creaticos admin creates invoice via UI form with product subtotal, 18% ITBIS, and sequential number CRE-1001',
    async run() {
      const env = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        seed: {
          creaticos_clients: {
            'cli-1': { name: 'Cliente Alpha SRL', rnc: '131789452', phone: '809-555-1001', email: 'alpha@test.do', address: 'SD' }
          },
          creaticos_products: {
            'prod-1': { name: 'Servicio Diseño Web', price: 1000, cost: 400, tax: 18, isActive: true }
          }
        }
      });
      try {
        env.click('[data-erp-click*="openNewInvoiceForm"]');
        await env.flushPromises();

        env.fill('form-invoice-client-name', 'Cliente Alpha');
        const clientItem = env.$('#client-autocomplete-dropdown .autocomplete-item:last-child');
        assert.ok(clientItem, 'Client autocomplete item must render');
        env.click(clientItem);
        assert.equal(env.$('form-invoice-client-id').value, 'cli-1');

        const searchInput = env.$('#invoice-form-items-body tr .row-product-search');
        env.fill(searchInput, 'Servicio Diseño');
        const prodItem = env.$('#invoice-form-items-body tr .row-autocomplete-list .autocomplete-item');
        assert.ok(prodItem, 'Product autocomplete item must render');
        env.click(prodItem);

        const qtyInput = env.$('#invoice-form-items-body tr .row-qty');
        env.fill(qtyInput, '2');

        assertMoneyEqual(env.$('form-summary-subtotal').textContent, 2000, 'Subtotal');
        assertMoneyEqual(env.$('form-summary-itbis').textContent, 360, 'ITBIS');
        assertMoneyEqual(env.$('form-summary-total').textContent, 2360, 'Total');

        env.submit('invoice-editor-form');
        await env.flushPromises(8);

        const invoices = env.dbDump('creaticos_invoices');
        assert.equal(invoices.length, 1);
        assert.equal(invoices[0].docType, 'invoice');
        assert.equal(invoices[0].invoiceNumber, 'CRE-1001');
        assert.equal(invoices[0].subtotal, 2000);
        assert.equal(invoices[0].itbis, 360);
        assert.equal(invoices[0].total, 2360);
        assert.equal(invoices[0].status, 'pending');
        assert.ok(env.$('invoices-table-body').textContent.includes('CRE-1001'));
        assert.ok(hasToastMatching(env, /guardado/i, 'success'));
      } finally {
        env.close();
      }
    }
  },
  {
    id: 'T1-F1-02',
    tier: 1,
    feature: 'F1',
    tag: '[BASELINE]',
    name: 'Operator creates quote with row + global discounts, disables NCF, and increments nextQuoteNum',
    async run() {
      const user = operatorUser('CREATICOS');
      const env = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        user,
        userData: user,
        seed: {
          creaticos_products: {
            'prod-q1': { name: 'Soporte Técnico', price: 500, cost: 300, tax: 18, isActive: true }
          }
        }
      });
      try {
        env.click('[data-erp-click*="openNewInvoiceForm"]');
        await env.flushPromises();

        env.select('form-invoice-doc-type', 'quote');
        assert.equal(env.$('form-invoice-ncf-type').disabled, true, 'NCF selector must be disabled for quotes');

        env.fill('form-invoice-client-name', 'Prospecto Comercial');
        fillInvoiceRow(env, 0, {
          productId: 'creaticos_prod-q1',
          description: 'Soporte Técnico',
          price: 500,
          qty: 1,
          taxPercent: 18,
          discount: 10,
          unitCost: 300
        });
        env.fill('form-invoice-discount-pct', '5');

        env.submit('invoice-editor-form');
        await env.flushPromises(8);

        const quotes = env.dbDump('creaticos_invoices');
        assert.equal(quotes.length, 1);
        assert.equal(quotes[0].docType, 'quote');
        assert.equal(quotes[0].invoiceNumber, 'COT-1001');
        assert.equal(quotes[0].workflowStatus, 'draft');
        assert.equal(quotes[0].subtotal, 500);
        assert.equal(quotes[0].discountAmount, 72.5);
        assert.equal(quotes[0].taxableAmount, 427.5);
        assert.equal(quotes[0].itbis, 76.95);
        assert.equal(quotes[0].total, 504.45);

        const settings = env.dbGet('creaticos_settings', 'general');
        assert.equal(settings.nextQuoteNum, 1002);
      } finally {
        env.close();
      }
    }
  },
  {
    id: 'T1-F1-03',
    tier: 1,
    feature: 'F1',
    tag: '[BASELINE]',
    name: 'Converting proforma PROF-1001 to invoice CRE-1001 assigns B02 NCF and marks source converted',
    async run() {
      const env = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        seed: {
          creaticos_invoices: {
            'prof-1': {
              docType: 'proforma',
              type: 'proforma',
              companyCode: 'CREATICOS',
              invoiceNumber: 'PROF-1001',
              number: 'PROF-1001',
              clientId: 'cli-1',
              clientName: 'Cliente Proforma',
              clientRnc: '',
              date: '2026-11-10',
              dueDate: '2026-11-25',
              ncfType: 'none',
              ncf: '',
              subtotal: 1000,
              discountPct: 0,
              discountAmount: 0,
              taxableAmount: 1000,
              itbis: 180,
              total: 1180,
              paidAmount: 0,
              status: 'proforma',
              workflowStatus: 'draft',
              items: [{ productId: 'custom', description: 'Consultoría', price: 1000, qty: 1, tax: 180, taxMode: 'rate', taxRate: 18, discount: 0, total: 1180 }],
              updatedAt: new Date('2026-11-10T10:00:00.000Z')
            }
          }
        }
      });
      try {
        env.win.ERPBilling.renderInvoicesTable();
        await env.flushPromises();

        const convertBtn = env.$('#invoices-table-body [data-erp-click*="convertQuoteFromList"]');
        assert.ok(convertBtn, 'Convert action button must render for proforma');
        env.click(convertBtn);
        await env.flushPromises();

        env.select('form-invoice-ncf-type', 'B02');
        env.submit('invoice-editor-form');
        await env.flushPromises(8);

        const source = env.dbGet('creaticos_invoices', 'prof-1');
        assert.equal(source.status, 'converted');
        assert.equal(source.workflowStatus, 'converted');
        assert.ok(source.convertedTo);

        const created = env.dbGet('creaticos_invoices', source.convertedTo);
        assert.ok(created, 'Converted invoice must exist');
        assert.equal(created.docType, 'invoice');
        assert.equal(created.invoiceNumber, 'CRE-1001');
        assert.equal(created.sourceDocumentId, 'prof-1');
        assert.equal(created.ncf, 'B0200000001');
      } finally {
        env.close();
      }
    }
  },
  {
    id: 'T1-F1-04',
    tier: 1,
    feature: 'F1',
    tag: '[BASELINE]',
    name: 'Duplicating existing paid fiscal invoice creates fresh CRE-1002 with paidAmount=0 and no copied NCF',
    async run() {
      const env = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        settings: { nextInvoiceNum: 1002, ncfB01Seq: 2 },
        seed: {
          creaticos_ncf_registry: {
            'B0100000001': { ncf: 'B0100000001', invoiceId: 'inv-orig', companyCode: 'CREATICOS' }
          },
          creaticos_invoices: {
            'inv-orig': {
              docType: 'invoice',
              type: 'invoice',
              companyCode: 'CREATICOS',
              invoiceNumber: 'CRE-1001',
              number: 'CRE-1001',
              clientId: 'cli-1',
              clientName: 'Cliente Original',
              clientRnc: '131789452',
              date: '2026-11-01',
              dueDate: '2026-11-01',
              ncfType: 'B01',
              ncf: 'B0100000001',
              subtotal: 500,
              discountPct: 0,
              discountAmount: 0,
              taxableAmount: 500,
              itbis: 90,
              total: 590,
              paidAmount: 590,
              status: 'paid',
              items: [{ productId: 'custom', description: 'Diseño', price: 500, qty: 1, tax: 90, taxMode: 'rate', taxRate: 18, discount: 0, total: 590 }],
              updatedAt: new Date('2026-11-01T10:00:00.000Z')
            }
          }
        }
      });
      try {
        env.win.ERPBilling.renderInvoicesTable();
        await env.flushPromises();

        const dupBtn = env.$('#invoices-table-body [data-erp-click*="duplicateDocument"]');
        assert.ok(dupBtn, 'Duplicate button must render in invoices list');
        env.click(dupBtn);
        await env.flushPromises();

        assert.equal(env.$('subtab-invoices-form').classList.contains('is-active'), true);
        assert.equal(env.$('form-invoice-id').value, '');
        assert.notEqual(env.$('form-invoice-ncf').value, 'B0100000001');

        env.submit('invoice-editor-form');
        await env.flushPromises(8);

        const all = env.dbDump('creaticos_invoices');
        assert.equal(all.length, 2);
        const dup = all.find(d => d.id !== 'inv-orig');
        assert.ok(dup);
        assert.equal(dup.invoiceNumber, 'CRE-1002');
        assert.equal(dup.paidAmount, 0);
        assert.notEqual(dup.ncf, 'B0100000001');
        assert.equal(dup.status, 'pending');

        const orig = env.dbGet('creaticos_invoices', 'inv-orig');
        assert.equal(orig.paidAmount, 590);
        assert.equal(orig.ncf, 'B0100000001');
      } finally {
        env.close();
      }
    }
  },
  {
    id: 'T1-F1-05',
    tier: 1,
    feature: 'F1',
    tag: '[TARGET: M3 #15]',
    name: 'Per-row ITBIS rate selector (18%, 16%, 0%) computes exact mixed tax and persists taxRate per line',
    async run() {
      const env = await createBillingEnvironment({ companyCode: 'CREATICOS' });
      try {
        env.click('[data-erp-click*="openNewInvoiceForm"]');
        await env.flushPromises();
        env.fill('form-invoice-client-name', 'Cliente Mixto ITBIS');

        env.click('[data-erp-click*="addInvoiceFormItemRow"]');
        env.click('[data-erp-click*="addInvoiceFormItemRow"]');

        const rows = env.$$('#invoice-form-items-body tr');
        assert.equal(rows.length, 3);

        const rates = ['18', '16', '0'];
        rows.forEach((row, idx) => {
          const rateSelect = row.querySelector('select.row-tax-rate, select[data-tax-rate], select[aria-label*="ITBIS"]');
          assert.ok(rateSelect, `Row ${idx + 1} must expose a per-row ITBIS rate selector (18%/16%/0%)`);
          const desc = row.querySelector('.row-product-search');
          const price = row.querySelector('.row-price');
          const qty = row.querySelector('.row-qty');
          env.fill(desc, `Item ${rates[idx]}%`);
          env.select(rateSelect, rates[idx]);
          env.fill(price, '100');
          env.fill(qty, '1');
        });

        assertMoneyEqual(env.$('form-summary-subtotal').textContent, 300, 'Mixed ITBIS subtotal');
        assertMoneyEqual(env.$('form-summary-itbis').textContent, 34, 'Mixed ITBIS (18 + 16 + 0)');
        assertMoneyEqual(env.$('form-summary-total').textContent, 334, 'Mixed ITBIS total');

        env.submit('invoice-editor-form');
        await env.flushPromises(8);

        const inv = env.dbDump('creaticos_invoices')[0];
        assert.ok(inv, 'Invoice should be saved');
        assert.deepEqual(inv.items.map(i => Number(i.taxRate)), [18, 16, 0]);
        assert.equal(inv.itbis, 34);
        assert.equal(inv.total, 334);
      } finally {
        env.close();
      }
    }
  },
  {
    id: 'T1-F1-06',
    tier: 1,
    feature: 'F1',
    tag: '[TARGET: M2 #12]',
    name: 'Changing payment terms auto-calculates dueDate from form-invoice-date',
    async run() {
      const user = operatorUser('CREATICOS');
      const env = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        user,
        userData: user
      });
      try {
        env.click('[data-erp-click*="openNewInvoiceForm"]');
        await env.flushPromises();

        env.fill('form-invoice-date', '2026-11-01');
        env.select('form-invoice-payment-terms', '30 días');
        await env.flushPromises();
        assert.equal(env.$('form-invoice-due-date').value, '2026-12-01');

        env.select('form-invoice-payment-terms', '60 días');
        await env.flushPromises();
        assert.equal(env.$('form-invoice-due-date').value, '2026-12-31');
      } finally {
        env.close();
      }
    }
  }
];
