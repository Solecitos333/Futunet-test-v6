'use strict';

const assert = require('node:assert/strict');
const {
  createBillingEnvironment,
  assertMoneyEqual,
  fillInvoiceRow,
  hasToastMatching
} = require('./test-helpers.cjs');

module.exports = [
  {
    id: 'T2-F1-01',
    tier: 2,
    feature: 'F1',
    tag: '[BASELINE]',
    name: 'Rejects discountPct=100, qty=0, qty=1000000, and dueDate < date with danger toast and zero writes',
    async run() {
      const env = await createBillingEnvironment({ companyCode: 'CREATICOS' });
      try {
        env.click('[data-erp-click*="openNewInvoiceForm"]');
        await env.flushPromises();

        // 1. discountPct = 100 -> total <= 0
        env.fill('form-invoice-client-name', 'Cliente Límite');
        fillInvoiceRow(env, 0, { description: 'Servicio', price: 100, qty: 1, taxPercent: 0 });
        env.fill('form-invoice-discount-pct', '100');
        env.submit('invoice-editor-form');
        await env.flushPromises(5);
        assert.ok(hasToastMatching(env, /mayor que cero/i, 'danger'));

        // 2. qty = 0
        env.clearToasts();
        env.fill('form-invoice-discount-pct', '0');
        fillInvoiceRow(env, 0, { description: 'Servicio', price: 100, qty: 0, taxPercent: 0 });
        env.submit('invoice-editor-form');
        await env.flushPromises(5);
        assert.ok(hasToastMatching(env, /Revisa precio, cantidad/i, 'danger'));

        // 3. qty = 1000000 (> 999999)
        env.clearToasts();
        fillInvoiceRow(env, 0, { description: 'Servicio', price: 100, qty: 1000000, taxPercent: 0 });
        env.submit('invoice-editor-form');
        await env.flushPromises(5);
        assert.ok(hasToastMatching(env, /Revisa precio, cantidad/i, 'danger'));

        // 4. dueDate < date
        env.clearToasts();
        fillInvoiceRow(env, 0, { description: 'Servicio', price: 100, qty: 1, taxPercent: 0 });
        env.fill('form-invoice-date', '2026-11-20');
        env.fill('form-invoice-due-date', '2026-11-10');
        env.submit('invoice-editor-form');
        await env.flushPromises(5);
        assert.ok(hasToastMatching(env, /fecha de vencimiento no puede ser anterior/i, 'danger'));

        assert.equal(env.dbDump('creaticos_invoices').length, 0);
      } finally {
        env.close();
      }
    }
  },
  {
    id: 'T2-F1-02',
    tier: 2,
    feature: 'F1',
    tag: '[TARGET: M1 #7]',
    name: 'Non-stock custom invoice without NCF or payments remains editable; fiscal/paid invoice stays locked',
    async run() {
      const env = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        seed: {
          creaticos_invoices: {
            'inv-paid-lock': {
              docType: 'invoice',
              type: 'invoice',
              companyCode: 'CREATICOS',
              invoiceNumber: 'CRE-1002',
              ncfType: 'B01',
              ncf: 'B0100000001',
              clientName: 'Cliente Bloqueado',
              date: '2026-11-10',
              dueDate: '2026-11-25',
              total: 500,
              paidAmount: 100,
              status: 'partial',
              items: [{ productId: 'custom', description: 'Locked', price: 500, qty: 1, tax: 0, total: 500 }],
              updatedAt: new Date('2026-11-10T10:00:00.000Z')
            }
          }
        }
      });
      try {
        // Create a real custom/non-stock invoice without NCF
        env.click('[data-erp-click*="openNewInvoiceForm"]');
        await env.flushPromises();
        env.fill('form-invoice-client-name', 'Cliente Editable');
        fillInvoiceRow(env, 0, { productId: 'custom', description: 'Asesoría Custom', price: 400, qty: 1, taxPercent: 0 });
        env.submit('invoice-editor-form');
        await env.flushPromises(8);

        const customInv = env.dbDump('creaticos_invoices').find(i => i.clientName === 'Cliente Editable');
        assert.ok(customInv);

        // M1 #7: Must be editable because inventoryEffects is empty, no NCF, no paidAmount
        env.clearToasts();
        env.win.ERPBilling.editQuote(customInv.id);
        await env.flushPromises();
        assert.equal(env.$('form-invoice-id').value, customInv.id, 'Non-stock NCF-less unpaid invoice must open for editing');

        fillInvoiceRow(env, 0, { productId: 'custom', description: 'Asesoría Editada', price: 650, qty: 1, taxPercent: 0 });
        env.submit('invoice-editor-form');
        await env.flushPromises(8);
        assert.equal(env.dbGet('creaticos_invoices', customInv.id).total, 650);

        // Paid / fiscal invoice must remain locked
        env.clearToasts();
        env.win.ERPBilling.editQuote('inv-paid-lock');
        assert.ok(hasToastMatching(env, /no puede editarse/i, 'danger'));
      } finally {
        env.close();
      }
    }
  },
  {
    id: 'T2-F1-03',
    tier: 2,
    feature: 'F1',
    tag: '[BASELINE]',
    name: 'Blocks editing accepted/converted quotes and blocks mutating docType on existing draft quote',
    async run() {
      const env = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        seed: {
          creaticos_invoices: {
            'qt-acc': {
              docType: 'quote',
              type: 'quote',
              companyCode: 'CREATICOS',
              invoiceNumber: 'COT-1001',
              clientName: 'Cliente Aceptada',
              date: '2026-11-10',
              dueDate: '2026-11-25',
              total: 500,
              status: 'quote',
              workflowStatus: 'accepted',
              items: [{ description: 'Item', price: 500, qty: 1, tax: 0, total: 500 }],
              updatedAt: new Date('2026-11-10T10:00:00.000Z')
            },
            'qt-draft': {
              docType: 'quote',
              type: 'quote',
              companyCode: 'CREATICOS',
              invoiceNumber: 'COT-1002',
              clientName: 'Cliente Draft',
              date: '2026-11-10',
              dueDate: '2026-11-25',
              total: 500,
              status: 'quote',
              workflowStatus: 'draft',
              items: [{ description: 'Item', price: 500, qty: 1, tax: 0, total: 500 }],
              updatedAt: new Date('2026-11-11T10:00:00.000Z')
            }
          }
        }
      });
      try {
        env.win.ERPBilling.editQuote('qt-acc');
        assert.ok(hasToastMatching(env, /bloqueado/i, 'warning'));

        env.clearToasts();
        env.win.ERPBilling.editQuote('qt-draft');
        await env.flushPromises();
        env.select('form-invoice-doc-type', 'invoice');
        env.submit('invoice-editor-form');
        await env.flushPromises(6);

        assert.ok(hasToastMatching(env, /tipo de un documento existente no puede cambiarse/i, 'danger'));
        assert.equal(env.dbGet('creaticos_invoices', 'qt-draft').docType, 'quote');
      } finally {
        env.close();
      }
    }
  },
  {
    id: 'T2-F1-04',
    tier: 2,
    feature: 'F1',
    tag: '[TARGET: M1 #8]',
    name: 'Clicking Facturas sidebar resets subtab to list while preserving unsaved form inputs when returning to form',
    async run() {
      const env = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        withBootstrap: true
      });
      try {
        env.click('[data-erp-click*="openNewInvoiceForm"]');
        await env.flushPromises();

        env.fill('form-invoice-client-name', 'Cliente Sin Guardar');
        env.click('[data-nav="invoices"]');
        await env.flushPromises();

        assert.equal(env.$('subtab-invoices-list').classList.contains('is-active'), true, 'Sidebar Facturas click must reset subtab to list');

        env.click('subtab-btn-invoices-form');
        await env.flushPromises();
        assert.equal(env.$('form-invoice-client-name').value, 'Cliente Sin Guardar', 'Unsaved form inputs must not be wiped on switch back');

        env.click('[data-erp-click*="openNewInvoiceForm"]');
        await env.flushPromises();
        assert.equal(env.$('form-invoice-client-name').value, '');
      } finally {
        env.close();
      }
    }
  },
  {
    id: 'T2-F1-05',
    tier: 2,
    feature: 'F1',
    tag: '[BASELINE]',
    name: 'Rejects empty items table and strips/escapes XSS + NUL control characters from client name',
    async run() {
      const env = await createBillingEnvironment({ companyCode: 'CREATICOS' });
      try {
        env.click('[data-erp-click*="openNewInvoiceForm"]');
        await env.flushPromises();

        env.fill('form-invoice-client-name', '<script>alert(1)</script>\x00Juan');
        const delBtn = env.$('#invoice-form-items-body tr [data-erp-click*="deleteInvoiceFormItemRow"]');
        assert.ok(delBtn);
        env.click(delBtn);
        assert.equal(env.$$('#invoice-form-items-body tr').length, 0);

        env.submit('invoice-editor-form');
        await env.flushPromises(5);
        assert.ok(hasToastMatching(env, /al menos un ítem/i, 'warning'));

        env.click('[data-erp-click*="addInvoiceFormItemRow"]');
        fillInvoiceRow(env, 0, { description: 'Servicio Seguro', price: 200, qty: 1, taxPercent: 0 });
        env.submit('invoice-editor-form');
        await env.flushPromises(8);

        const saved = env.dbDump('creaticos_invoices')[0];
        assert.ok(!saved.clientName.includes('<script>'));
        assert.ok(!saved.clientName.includes('\x00'));
        assert.equal(saved.clientName, 'alert(1)Juan');
        assert.equal(env.$$('#invoices-table-body script').length, 0);
      } finally {
        env.close();
      }
    }
  },
  {
    id: 'T2-F1-06',
    tier: 2,
    feature: 'F1',
    tag: '[TARGET: M3 #15]',
    name: 'Exempt 0% row ITBIS rate remains RD$ 0.00 across price/qty edits without falling back to default 18%',
    async run() {
      const env = await createBillingEnvironment({ companyCode: 'CREATICOS' });
      try {
        env.click('[data-erp-click*="openNewInvoiceForm"]');
        await env.flushPromises();
        env.fill('form-invoice-client-name', 'Cliente Exento');

        const row = env.$('#invoice-form-items-body tr');
        const rateSelect = row.querySelector('select.row-tax-rate, select[data-tax-rate], select[aria-label*="ITBIS"]');
        assert.ok(rateSelect, 'Per-row ITBIS rate selector must exist');

        env.fill(row.querySelector('.row-product-search'), 'Producto Exento');
        env.select(rateSelect, '0');
        env.fill(row.querySelector('.row-price'), '100');
        env.fill(row.querySelector('.row-qty'), '1');

        env.fill(row.querySelector('.row-price'), '250');
        env.fill(row.querySelector('.row-qty'), '2');

        assert.equal(Number(row.querySelector('.row-tax').value), 0);
        assertMoneyEqual(env.$('form-summary-itbis').textContent, 0, 'Exempt ITBIS must stay 0');
        assertMoneyEqual(env.$('form-summary-total').textContent, 500, 'Exempt total must stay 500');
      } finally {
        env.close();
      }
    }
  }
];
