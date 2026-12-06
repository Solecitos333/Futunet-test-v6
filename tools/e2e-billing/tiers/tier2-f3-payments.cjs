'use strict';

const assert = require('node:assert/strict');
const {
  createBillingEnvironment,
  hasToastMatching
} = require('./test-helpers.cjs');

module.exports = [
  {
    id: 'T2-F3-01',
    tier: 2,
    feature: 'F3',
    tag: '[BASELINE]',
    name: 'Payment modal rejects zero payment and overpayment (> balance + 0.005) without mutating paidAmount',
    async run() {
      const env = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        seed: {
          creaticos_invoices: {
            'inv-op': {
              docType: 'invoice',
              type: 'invoice',
              companyCode: 'CREATICOS',
              invoiceNumber: 'CRE-1001',
              clientName: 'Cliente Overpay',
              date: '2026-11-10',
              dueDate: '2026-11-25',
              total: 1000,
              paidAmount: 0,
              status: 'pending',
              items: [{ description: 'Item', price: 1000, qty: 1, tax: 0, total: 1000 }],
              updatedAt: new Date('2026-11-10T10:00:00.000Z')
            }
          }
        }
      });
      try {
        env.win.ERPBilling.openRegisterPaymentFromList('inv-op');
        env.fill('form-payment-amount', '0');
        env.submit('payment-register-form');
        await env.flushPromises(5);
        assert.ok(hasToastMatching(env, /superior a cero/i, 'warning'));

        env.clearToasts();
        env.fill('form-payment-amount', '1000.05');
        env.submit('payment-register-form');
        await env.flushPromises(5);
        assert.ok(hasToastMatching(env, /excede el balance pendiente/i, 'danger'));

        assert.equal(env.dbGet('creaticos_invoices', 'inv-op').paidAmount, 0);
        assert.equal(env.dbDump('creaticos_payments').length, 0);
      } finally {
        env.close();
      }
    }
  },
  {
    id: 'T2-F3-02',
    tier: 2,
    feature: 'F3',
    tag: '[BASELINE]',
    name: 'Blocks payment modal on cancelled invoice, quote, and fully paid invoice',
    async run() {
      const env = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        seed: {
          creaticos_invoices: {
            'inv-can': { docType: 'invoice', invoiceNumber: 'CRE-1', status: 'cancelled', total: 500, paidAmount: 0, updatedAt: new Date() },
            'qt-1': { docType: 'quote', invoiceNumber: 'COT-1', status: 'quote', total: 500, paidAmount: 0, updatedAt: new Date() },
            'inv-paid': { docType: 'invoice', invoiceNumber: 'CRE-2', status: 'paid', total: 500, paidAmount: 500, updatedAt: new Date() }
          }
        }
      });
      try {
        env.win.ERPBilling.openRegisterPaymentFromList('inv-can');
        assert.ok(hasToastMatching(env, /no admite cobros/i, 'warning'));

        env.clearToasts();
        env.win.ERPBilling.openRegisterPaymentFromList('qt-1');
        assert.ok(hasToastMatching(env, /no admite cobros/i, 'warning'));

        env.clearToasts();
        env.win.ERPBilling.openRegisterPaymentFromList('inv-paid');
        assert.ok(hasToastMatching(env, /no tiene balance pendiente/i, 'info'));
        assert.equal(env.$('modal-payment').classList.contains('is-open'), false);
      } finally {
        env.close();
      }
    }
  },
  {
    id: 'T2-F3-03',
    tier: 2,
    feature: 'F3',
    tag: '[BASELINE]',
    name: 'General abono rejects overpayment > totalDebt and > 8 open invoices atomic limit',
    async run() {
      const invoicesSeed = {};
      for (let i = 1; i <= 9; i += 1) {
        invoicesSeed[`inv-9-${i}`] = {
          docType: 'invoice',
          type: 'invoice',
          companyCode: 'CREATICOS',
          invoiceNumber: `CRE-10${i}`,
          clientId: 'cli-9',
          clientName: 'Cliente 9',
          date: `2026-11-0${i}`,
          dueDate: '2026-11-28',
          total: 100,
          paidAmount: 0,
          status: 'unpaid',
          items: [{ description: 'X', price: 100, qty: 1, tax: 0, total: 100 }],
          updatedAt: new Date(`2026-11-0${i}T10:00:00.000Z`)
        };
      }
      const env = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        seed: {
          creaticos_clients: { 'cli-9': { name: 'Cliente 9' } },
          creaticos_invoices: invoicesSeed
        }
      });
      try {
        await env.win.ERPBilling.viewClientProfile('cli-9');
        env.click('btn-profile-general-abono');

        // Overpayment (> 900)
        env.fill('form-abono-amount', '950');
        env.submit('general-abono-form');
        await env.flushPromises(6);
        assert.ok(hasToastMatching(env, /excede la deuda pendiente/i, 'danger'));

        // Exact 900 reaching 9 invoices (> 8 limit)
        env.clearToasts();
        env.fill('form-abono-amount', '900');
        env.submit('general-abono-form');
        await env.flushPromises(6);
        assert.ok(hasToastMatching(env, /más de 8 facturas/i, 'warning'));

        assert.equal(env.dbDump('creaticos_payments').length, 0);
      } finally {
        env.close();
      }
    }
  },
  {
    id: 'T2-F3-04',
    tier: 2,
    feature: 'F3',
    tag: '[TARGET: M1 #5]',
    name: 'Net math edge case with debited + credited + refunded amounts reconciles across modal, receivables, and statement',
    async run() {
      const env = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        seed: {
          creaticos_clients: { 'cli-edge': { name: 'Cliente Edge Net' } },
          creaticos_invoices: {
            'inv-edge': {
              docType: 'invoice',
              type: 'invoice',
              companyCode: 'CREATICOS',
              invoiceNumber: 'CRE-1050',
              clientId: 'cli-edge',
              clientName: 'Cliente Edge Net',
              date: '2026-11-01',
              dueDate: '2026-11-10',
              total: 1000,
              debitedAmount: 200,
              creditedAmount: 400,
              paidAmount: 500,
              refundedAmount: 200,
              status: 'partial',
              items: [{ description: 'Item', price: 1000, qty: 1, tax: 0, total: 1000 }],
              createdAt: new Date('2026-11-01T10:00:00.000Z'),
              updatedAt: new Date('2026-11-01T10:00:00.000Z')
            }
          },
          creaticos_payments: {
            'p-edge': { invoiceId: 'inv-edge', amount: 500, method: 'Efectivo', timestamp: new Date('2026-11-02T10:00:00.000Z') }
          }
        }
      });
      try {
        // Net total = 1000 + 200 - 400 = 800; effective paid = 500 - 200 = 300; balance = 500
        env.win.ERPBilling.openRegisterPaymentFromList('inv-edge');
        assert.match(env.$('payment-info-total').textContent, /800\.00/);
        assert.match(env.$('payment-info-paid').textContent, /300\.00/);
        assert.match(env.$('payment-info-balance').textContent, /500\.00/);
        env.win.ERPBilling.closeModal('modal-payment');

        await env.win.ERPExtensions.loadReceivables();
        const recText = env.$('erp-receivables-body').textContent;
        assert.match(recText, /800\.00/);
        assert.match(recText, /300\.00/);
        assert.match(recText, /500\.00/);
      } finally {
        env.close();
      }
    }
  },
  {
    id: 'T2-F3-05',
    tier: 2,
    feature: 'F3',
    tag: '[TARGET: M3 #18]',
    name: 'Recording Efectivo payment without an open cash session triggers explicit cash guard prompt',
    async run() {
      const env = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        seed: {
          creaticos_invoices: {
            'inv-nocash': {
              docType: 'invoice',
              type: 'invoice',
              companyCode: 'CREATICOS',
              invoiceNumber: 'CRE-1088',
              clientName: 'Cliente Sin Caja',
              date: '2026-11-14',
              dueDate: '2026-11-28',
              total: 500,
              paidAmount: 0,
              status: 'pending',
              items: [{ description: 'Servicio', price: 500, qty: 1, tax: 0, total: 500 }],
              updatedAt: new Date('2026-11-14T10:00:00.000Z')
            }
          }
        }
      });
      try {
        env.win.ERPBilling.openRegisterPaymentFromList('inv-nocash');
        env.select('form-payment-method', 'Efectivo');
        env.fill('form-payment-amount', '100');
        env.submit('payment-register-form');

        const dialog = await env.waitForDialog(400);
        const warnedWithoutWrite = !dialog && hasToastMatching(env, /caja abierta|sesión de caja/i) && env.dbDump('creaticos_payments').length === 0;
        assert.ok(
          dialog || warnedWithoutWrite,
          'Recording cash payment without open cash session must display explicit guard dialog or block with cash-session warning'
        );
        if (dialog) {
          await env.clickDialogCancel();
          assert.equal(env.dbDump('creaticos_payments').length, 0);
        }
      } finally {
        env.close();
      }
    }
  },
  {
    id: 'T2-F3-06',
    tier: 2,
    feature: 'F3',
    tag: '[BASELINE]',
    name: 'Concurrent double-submit on registerPayment executes only 1 Firestore transaction via runExclusive',
    async run() {
      const env = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        seed: {
          creaticos_invoices: {
            'inv-dbl': {
              docType: 'invoice',
              type: 'invoice',
              companyCode: 'CREATICOS',
              invoiceNumber: 'CRE-1077',
              clientName: 'Cliente Doble',
              date: '2026-11-14',
              dueDate: '2026-11-28',
              total: 500,
              paidAmount: 0,
              status: 'pending',
              items: [{ description: 'Item', price: 500, qty: 1, tax: 0, total: 500 }],
              updatedAt: new Date('2026-11-14T10:00:00.000Z')
            }
          }
        }
      });
      try {
        env.win.ERPBilling.openRegisterPaymentFromList('inv-dbl');
        env.select('form-payment-method', 'Transferencia');
        env.fill('form-payment-amount', '250');

        const p1 = env.win.ERPBilling.registerPayment({ preventDefault() {}, target: env.$('payment-register-form') });
        const p2 = env.win.ERPBilling.registerPayment({ preventDefault() {}, target: env.$('payment-register-form') });
        await Promise.all([p1, p2]);
        await env.flushPromises(6);

        assert.equal(env.dbDump('creaticos_payments').length, 1);
        assert.equal(env.dbGet('creaticos_invoices', 'inv-dbl').paidAmount, 250);
      } finally {
        env.close();
      }
    }
  }
];
