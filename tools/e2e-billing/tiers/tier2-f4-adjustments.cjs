'use strict';

const assert = require('node:assert/strict');
const {
  createBillingEnvironment,
  operatorUser,
  hasToastMatching
} = require('./test-helpers.cjs');

module.exports = [
  {
    id: 'T2-F4-01',
    tier: 2,
    feature: 'F4',
    tag: '[BASELINE]',
    name: 'Blocks credit note exceeding remaining credit and refund exceeding effectivePaid',
    async run() {
      const env = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        seed: {
          creaticos_invoices: {
            'inv-lim': {
              docType: 'invoice',
              type: 'invoice',
              companyCode: 'CREATICOS',
              invoiceNumber: 'CRE-1001',
              ncfType: 'B01',
              ncf: 'B0100000001',
              clientName: 'Cliente Limite NC',
              date: '2026-11-10',
              dueDate: '2026-11-25',
              total: 1000,
              paidAmount: 200,
              status: 'partial',
              items: [{ description: 'Item', price: 1000, qty: 1, tax: 0, total: 1000 }],
              updatedAt: new Date('2026-11-10T10:00:00.000Z')
            }
          }
        }
      });
      try {
        // 1. Credit note > 1000
        env.win.ERPBilling.openFiscalAdjustment('inv-lim');
        env.select('fiscal-adjustment-type', 'credit_note');
        env.fill('fiscal-adjustment-amount', '1200');
        env.fill('fiscal-adjustment-reason', 'Exceso');
        env.submit('fiscal-adjustment-form');
        await env.flushPromises(8);
        assert.ok(hasToastMatching(env, /supera el crédito disponible/i, 'danger'));

        // 2. Refund > 200 effectivePaid
        env.clearToasts();
        env.fill('fiscal-adjustment-amount', '500');
        env.select('fiscal-adjustment-resolution', 'refund');
        env.fill('fiscal-adjustment-reason', 'Reembolso excesivo');
        env.submit('fiscal-adjustment-form');
        await env.flushPromises(8);
        assert.ok(hasToastMatching(env, /Solo se pueden devolver/i, 'danger'));
        assert.equal(env.dbDump('creaticos_refunds').length, 0);
      } finally {
        env.close();
      }
    }
  },
  {
    id: 'T2-F4-02',
    tier: 2,
    feature: 'F4',
    tag: '[BASELINE]',
    name: 'Partial credit note does NOT restock; final completing credit note restocks exactly once',
    async run() {
      const env = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        seed: {
          products: {
            'fut-rst': { title: 'Cámara IP', price: 500, stock: 5, isActive: true }
          },
          creaticos_invoices: {
            'inv-rst': {
              docType: 'invoice',
              type: 'invoice',
              companyCode: 'CREATICOS',
              invoiceNumber: 'CRE-1010',
              ncfType: 'B01',
              ncf: 'B0100000010',
              clientName: 'Cliente Restock',
              date: '2026-11-10',
              dueDate: '2026-11-25',
              total: 1000,
              paidAmount: 0,
              status: 'pending',
              inventoryEffects: [{ productId: 'futunet_fut-rst', documentId: 'fut-rst', collection: 'products', quantity: 2 }],
              items: [{ productId: 'futunet_fut-rst', description: 'Cámara IP', price: 500, qty: 2, tax: 0, total: 1000 }],
              updatedAt: new Date('2026-11-10T10:00:00.000Z')
            }
          }
        }
      });
      try {
        // Partial B04 (400 of 1000) with restock checked -> must NOT restock
        env.win.ERPBilling.openFiscalAdjustment('inv-rst');
        env.fill('fiscal-adjustment-amount', '400');
        env.check('fiscal-adjustment-restock', true);
        env.fill('fiscal-adjustment-reason', 'Parcial');
        env.submit('fiscal-adjustment-form');
        await env.flushPromises(8);

        assert.equal(env.dbGet('products', 'fut-rst').stock, 5, 'Partial credit note must not restock');

        // Completing B04 (600) with restock checked -> restocks once (+2 -> 7)
        env.win.ERPBilling.openFiscalAdjustment('inv-rst');
        env.fill('fiscal-adjustment-amount', '600');
        env.check('fiscal-adjustment-restock', true);
        env.fill('fiscal-adjustment-reason', 'Saldo total');
        env.submit('fiscal-adjustment-form');
        await env.flushPromises(8);

        assert.equal(env.dbGet('products', 'fut-rst').stock, 7);
        assert.ok(env.dbGet('creaticos_invoices', 'inv-rst').creditRestockedAt);
      } finally {
        env.close();
      }
    }
  },
  {
    id: 'T2-F4-03',
    tier: 2,
    feature: 'F4',
    tag: '[BASELINE]',
    name: 'Blocks fiscal adjustment on NCF-less invoice, e-NCF E31 invoice, and cancelled invoice',
    async run() {
      const env = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        seed: {
          creaticos_invoices: {
            'inv-noncf': { docType: 'invoice', invoiceNumber: 'CRE-1', ncf: '', status: 'pending', total: 100, updatedAt: new Date() },
            'inv-ecf': { docType: 'invoice', invoiceNumber: 'CRE-2', ncf: 'E310000000001', status: 'pending', total: 100, updatedAt: new Date() },
            'inv-canc': { docType: 'invoice', invoiceNumber: 'CRE-3', ncf: 'B0100000001', status: 'cancelled', total: 100, updatedAt: new Date() }
          }
        }
      });
      try {
        env.win.ERPBilling.openFiscalAdjustment('inv-noncf');
        assert.ok(hasToastMatching(env, /NCF físico válido/i, 'warning'));

        env.clearToasts();
        env.win.ERPBilling.openFiscalAdjustment('inv-ecf');
        assert.ok(hasToastMatching(env, /NCF físico válido/i, 'warning'));

        env.clearToasts();
        env.win.ERPBilling.openFiscalAdjustment('inv-canc');
        assert.ok(hasToastMatching(env, /factura fiscal activa/i, 'warning'));
        assert.equal(env.$('modal-fiscal-adjustment').classList.contains('is-open'), false);
      } finally {
        env.close();
      }
    }
  },
  {
    id: 'T2-F4-04',
    tier: 2,
    feature: 'F4',
    tag: '[BASELINE]',
    name: 'Blocks cancellation on paid invoice, credited invoice, and invalid 608 code 11',
    async run() {
      const env = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        seed: {
          creaticos_invoices: {
            'inv-p': { docType: 'invoice', invoiceNumber: 'CRE-1', ncf: 'B0100000001', paidAmount: 50, total: 100, status: 'partial', updatedAt: new Date() },
            'inv-c': { docType: 'invoice', invoiceNumber: 'CRE-2', ncf: 'B0100000002', paidAmount: 0, creditedAmount: 50, total: 100, status: 'pending', updatedAt: new Date() },
            'inv-ok': { docType: 'invoice', invoiceNumber: 'CRE-3', ncf: 'B0100000003', paidAmount: 0, total: 100, status: 'pending', updatedAt: new Date() }
          }
        }
      });
      try {
        await env.win.ERPBilling.cancelInvoice('inv-p', 'CRE-1');
        assert.ok(hasToastMatching(env, /con cobros/i, 'danger'));

        env.clearToasts();
        await env.win.ERPBilling.cancelInvoice('inv-c', 'CRE-2');
        assert.ok(hasToastMatching(env, /notas de crédito o débito/i, 'danger'));

        env.clearToasts();
        const cancelPromise = env.win.ERPBilling.cancelInvoice('inv-ok', 'CRE-3');
        await env.clickDialogConfirm();
        await env.clickDialogConfirm('11');
        await cancelPromise;
        assert.ok(hasToastMatching(env, /válido del 01 al 10/i, 'danger'));
        assert.equal(env.dbGet('creaticos_invoices', 'inv-ok').status, 'pending');
      } finally {
        env.close();
      }
    }
  },
  {
    id: 'T2-F4-05',
    tier: 2,
    feature: 'F4',
    tag: '[BASELINE]',
    name: 'Denies cancelInvoice and openFiscalAdjustment to non-admin operator with zero writes',
    async run() {
      const user = operatorUser('CREATICOS');
      const env = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        user,
        userData: user,
        seed: {
          creaticos_invoices: {
            'inv-rb': { docType: 'invoice', invoiceNumber: 'CRE-1', ncf: 'B0100000001', paidAmount: 0, total: 100, status: 'pending', updatedAt: new Date() }
          }
        }
      });
      try {
        await env.win.ERPBilling.cancelInvoice('inv-rb', 'CRE-1');
        assert.ok(hasToastMatching(env, /permisos de administrador/i, 'danger'));

        env.clearToasts();
        env.win.ERPBilling.openFiscalAdjustment('inv-rb');
        assert.ok(hasToastMatching(env, /Solo un administrador/i, 'danger'));
        assert.equal(env.dbGet('creaticos_invoices', 'inv-rb').status, 'pending');
      } finally {
        env.close();
      }
    }
  },
  {
    id: 'T2-F4-06',
    tier: 2,
    feature: 'F4',
    tag: '[BASELINE]',
    name: 'Reporte 608 rejects malformed fiscal period and invalid company RNC without downloading',
    async run() {
      const env = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        settings: { rnc: '123' }
      });
      try {
        env.$('fiscal-report-period').type = 'text';
        env.fill('fiscal-report-period', 'invalid');
        await env.win.ERPBilling.exportDGII608();
        assert.ok(hasToastMatching(env, /formato AAAA-MM/i, 'danger'));

        env.clearToasts();
        env.$('fiscal-report-period').type = 'month';
        env.fill('fiscal-report-period', '2026-11');
        await env.win.ERPBilling.exportDGII608();
        assert.ok(hasToastMatching(env, /RNC empresarial válido/i, 'danger'));
        assert.equal(env.downloads().length, 0);
      } finally {
        env.close();
      }
    }
  }
];
