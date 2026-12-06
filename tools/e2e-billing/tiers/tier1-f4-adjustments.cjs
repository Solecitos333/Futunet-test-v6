'use strict';

const assert = require('node:assert/strict');
const {
  createBillingEnvironment,
  hasToastMatching
} = require('./test-helpers.cjs');

module.exports = [
  {
    id: 'T1-F4-01',
    tier: 1,
    feature: 'F4',
    tag: '[BASELINE]',
    name: 'Issuing partial credit note B04 creates NC-B0400000001 with modifiedNcf and reduces invoice net total',
    async run() {
      const env = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        seed: {
          creaticos_invoices: {
            'inv-nc1': {
              docType: 'invoice',
              type: 'invoice',
              companyCode: 'CREATICOS',
              invoiceNumber: 'CRE-1001',
              ncfType: 'B01',
              ncf: 'B0100000001',
              clientId: 'cli-1',
              clientName: 'Cliente NC',
              clientRnc: '131789452',
              date: '2026-11-10',
              dueDate: '2026-11-25',
              subtotal: 1000,
              taxableAmount: 1000,
              itbis: 180,
              total: 1180,
              paidAmount: 0,
              status: 'pending',
              items: [{ description: 'Servicio', price: 1000, qty: 1, tax: 180, total: 1180 }],
              updatedAt: new Date('2026-11-10T10:00:00.000Z')
            }
          }
        }
      });
      try {
        env.win.ERPBilling.openFiscalAdjustment('inv-nc1');
        assert.equal(env.$('modal-fiscal-adjustment').classList.contains('is-open'), true);

        env.select('fiscal-adjustment-type', 'credit_note');
        env.fill('fiscal-adjustment-amount', '590');
        env.select('fiscal-adjustment-resolution', 'credit_balance');
        env.fill('fiscal-adjustment-reason', 'Descuento acordado');
        env.submit('fiscal-adjustment-form');
        await env.flushPromises(8);

        const nc = env.dbDump('creaticos_invoices').find(d => d.docType === 'credit_note');
        assert.ok(nc, 'Credit note document must be created');
        assert.equal(nc.invoiceNumber, 'NC-B0400000001');
        assert.equal(nc.ncf, 'B0400000001');
        assert.equal(nc.modifiedNcf, 'B0100000001');

        const orig = env.dbGet('creaticos_invoices', 'inv-nc1');
        assert.equal(orig.creditedAmount, 590);
        assert.equal(env.core.invoiceNetTotal(orig), 590);
      } finally {
        env.close();
      }
    }
  },
  {
    id: 'T1-F4-02',
    tier: 1,
    feature: 'F4',
    tag: '[BASELINE]',
    name: 'Full credit note with refund and restock logs refund, marks invoice credited, and restores Futunet stock',
    async run() {
      const env = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        seed: {
          products: {
            'fut-p1': { title: 'Router Pro', price: 500, stock: 8, isActive: true }
          },
          creaticos_invoices: {
            'inv-ref1': {
              docType: 'invoice',
              type: 'invoice',
              companyCode: 'CREATICOS',
              invoiceNumber: 'CRE-1002',
              ncfType: 'B01',
              ncf: 'B0100000002',
              clientId: 'cli-1',
              clientName: 'Cliente Devolución',
              clientRnc: '131789452',
              date: '2026-11-10',
              dueDate: '2026-11-10',
              subtotal: 1000,
              taxableAmount: 1000,
              itbis: 0,
              total: 1000,
              paidAmount: 1000,
              status: 'paid',
              inventoryEffects: [{ productId: 'futunet_fut-p1', documentId: 'fut-p1', collection: 'products', quantity: 2 }],
              items: [{ productId: 'futunet_fut-p1', description: 'Router Pro', price: 500, qty: 2, tax: 0, total: 1000 }],
              updatedAt: new Date('2026-11-10T10:00:00.000Z')
            }
          }
        }
      });
      try {
        env.win.ERPBilling.openFiscalAdjustment('inv-ref1');
        env.select('fiscal-adjustment-type', 'credit_note');
        env.fill('fiscal-adjustment-amount', '1000');
        env.select('fiscal-adjustment-resolution', 'refund');
        env.select('fiscal-refund-method', 'Efectivo');
        env.check('fiscal-adjustment-restock', true);
        env.fill('fiscal-adjustment-reason', 'Devolución total');
        env.submit('fiscal-adjustment-form');
        await env.flushPromises(8);

        const refunds = env.dbDump('creaticos_refunds');
        assert.equal(refunds.length, 1);
        assert.equal(refunds[0].amount, 1000);
        assert.equal(refunds[0].method, 'Efectivo');

        const orig = env.dbGet('creaticos_invoices', 'inv-ref1');
        assert.equal(orig.status, 'credited');
        assert.equal(orig.refundedAmount, 1000);

        const prod = env.dbGet('products', 'fut-p1');
        assert.equal(prod.stock, 10);

        const movements = env.dbDump('creaticos_inventory_movements');
        assert.ok(movements.some(m => m.type === 'credit_note_return' && m.quantity === 2));
      } finally {
        env.close();
      }
    }
  },
  {
    id: 'T1-F4-03',
    tier: 1,
    feature: 'F4',
    tag: '[BASELINE]',
    name: 'Debit note B03 creates ND-B0300000001 and increases net total and pending balance',
    async run() {
      const env = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        seed: {
          creaticos_invoices: {
            'inv-nd1': {
              docType: 'invoice',
              type: 'invoice',
              companyCode: 'CREATICOS',
              invoiceNumber: 'CRE-1003',
              ncfType: 'B01',
              ncf: 'B0100000003',
              clientId: 'cli-1',
              clientName: 'Cliente ND',
              clientRnc: '131789452',
              date: '2026-11-10',
              dueDate: '2026-11-25',
              subtotal: 1000,
              taxableAmount: 1000,
              itbis: 0,
              total: 1000,
              paidAmount: 500,
              status: 'partial',
              items: [{ description: 'Producto', price: 1000, qty: 1, tax: 0, total: 1000 }],
              updatedAt: new Date('2026-11-10T10:00:00.000Z')
            }
          }
        }
      });
      try {
        env.win.ERPBilling.openFiscalAdjustment('inv-nd1');
        env.select('fiscal-adjustment-type', 'debit_note');
        env.fill('fiscal-adjustment-amount', '250');
        env.fill('fiscal-adjustment-reason', 'Flete adicional');
        env.submit('fiscal-adjustment-form');
        await env.flushPromises(8);

        const nd = env.dbDump('creaticos_invoices').find(d => d.docType === 'debit_note');
        assert.ok(nd);
        assert.equal(nd.invoiceNumber, 'ND-B0300000001');
        assert.equal(nd.ncf, 'B0300000001');

        const orig = env.dbGet('creaticos_invoices', 'inv-nd1');
        assert.equal(orig.debitedAmount, 250);
        assert.equal(env.core.invoiceNetTotal(orig), 1250);
        assert.equal(env.core.invoiceBalance(orig), 750);
      } finally {
        env.close();
      }
    }
  },
  {
    id: 'T1-F4-04',
    tier: 1,
    feature: 'F4',
    tag: '[BASELINE]',
    name: 'Cancelling unpaid invoice records 608 code 03, reverses Futunet stock, and writes audit_logs',
    async run() {
      const env = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        seed: {
          products: {
            'fut-p2': { title: 'Switch 8P', price: 1000, stock: 5, isActive: true }
          },
          creaticos_invoices: {
            'inv-can': {
              docType: 'invoice',
              type: 'invoice',
              companyCode: 'CREATICOS',
              invoiceNumber: 'CRE-1004',
              ncfType: 'B02',
              ncf: 'B0200000004',
              clientId: 'cli-1',
              clientName: 'Cliente Anulación',
              date: '2026-11-12',
              dueDate: '2026-11-27',
              total: 2000,
              paidAmount: 0,
              status: 'pending',
              inventoryEffects: [{ productId: 'futunet_fut-p2', documentId: 'fut-p2', collection: 'products', quantity: 2 }],
              items: [{ productId: 'futunet_fut-p2', description: 'Switch 8P', price: 1000, qty: 2, tax: 0, total: 2000 }],
              updatedAt: new Date('2026-11-12T10:00:00.000Z')
            }
          }
        }
      });
      try {
        const cancelPromise = env.win.ERPBilling.cancelInvoice('inv-can', 'CRE-1004');
        await env.clickDialogConfirm();
        await env.clickDialogConfirm('03');
        await cancelPromise;
        await env.flushPromises(6);

        const inv = env.dbGet('creaticos_invoices', 'inv-can');
        assert.equal(inv.status, 'cancelled');
        assert.equal(inv.cancellationType, '03');

        const prod = env.dbGet('products', 'fut-p2');
        assert.equal(prod.stock, 7);

        const movements = env.dbDump('creaticos_inventory_movements');
        assert.ok(movements.some(m => m.type === 'sale_reversal' && m.quantity === 2));

        const audits = env.dbDump('audit_logs');
        assert.ok(audits.some(a => /Anulación Factura/i.test(a.action)));
        assert.ok(hasToastMatching(env, /anulada/i, 'success'));
      } finally {
        env.close();
      }
    }
  },
  {
    id: 'T1-F4-05',
    tier: 1,
    feature: 'F4',
    tag: '[TARGET: M1 #8]',
    name: 'Viewing credit note displays modifiedNcf and exports PDF with Nota_Credito_ filename prefix',
    async run() {
      const env = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        seed: {
          creaticos_invoices: {
            'nc-view': {
              docType: 'credit_note',
              type: 'credit_note',
              companyCode: 'CREATICOS',
              invoiceNumber: 'NC-B0400000001',
              ncfType: 'B04',
              ncf: 'B0400000001',
              modifiedNcf: 'B0100000001',
              clientId: 'cli-1',
              clientName: 'Cliente NC PDF',
              date: '2026-11-14',
              dueDate: '2026-11-14',
              subtotal: 500,
              itbis: 90,
              total: 590,
              paidAmount: 0,
              status: 'issued',
              items: [{ description: 'Nota de crédito', price: 500, qty: 1, tax: 90, total: 590 }],
              updatedAt: new Date('2026-11-14T10:00:00.000Z')
            }
          }
        }
      });
      try {
        await env.win.ERPBilling.viewInvoice('nc-view');
        await env.flushPromises();

        const modRow = env.$('view-invoice-modified-ncf-row');
        const modVal = env.$('view-invoice-modified-ncf');
        assert.ok(modRow && modVal, 'Modified NCF row must exist in invoice view');
        assert.equal(modRow.hidden, false, 'Modified NCF row must be unhidden for credit note');
        assert.equal(modVal.textContent.trim(), 'B0100000001');

        await env.win.ERPBilling.downloadInvoicePDF();
        await env.flushPromises(5);
        assert.equal(env.pdfs().length, 1);
        assert.match(env.pdfs()[0].filename, /^Nota_Credito_NC-B0400000001\.pdf$/);
      } finally {
        env.close();
      }
    }
  },
  {
    id: 'T1-F4-06',
    tier: 1,
    feature: 'F4',
    tag: '[BASELINE]',
    name: 'Reporte 608 exports DGII_F_608 TXT containing cancelled B02 NCF and cancellation code 03',
    async run() {
      const env = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        seed: {
          creaticos_invoices: {
            'inv-608': {
              docType: 'invoice',
              type: 'invoice',
              companyCode: 'CREATICOS',
              invoiceNumber: 'CRE-1004',
              ncfType: 'B02',
              ncf: 'B0200000004',
              clientName: 'Cliente 608',
              date: '2026-11-12',
              cancellationDate: '2026-11-15',
              cancellationType: '03',
              status: 'cancelled',
              total: 1000,
              items: [{ description: 'Item', price: 1000, qty: 1, tax: 0, total: 1000 }],
              updatedAt: new Date('2026-11-15T10:00:00.000Z')
            }
          }
        }
      });
      try {
        env.fill('fiscal-report-period', '2026-11');
        env.click('[data-erp-click*="exportDGII608"]');
        await env.flushPromises(8);

        const dls = env.downloads();
        assert.equal(dls.length, 1);
        assert.equal(dls[0].filename, 'DGII_F_608_133736691_202611.TXT');
        const lines = dls[0].text.trim().split(/\r?\n/);
        assert.equal(lines[0], '608|133736691|202611|1');
        assert.equal(lines[1], 'B0200000004|20261112|03');
      } finally {
        env.close();
      }
    }
  }
];
