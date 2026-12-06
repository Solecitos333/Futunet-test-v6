'use strict';

const assert = require('node:assert/strict');
const {
  createBillingEnvironment,
  assertMoneyEqual,
  hasToastMatching,
  findButtonByText,
  findInputByLabel
} = require('./test-helpers.cjs');

module.exports = [
  {
    id: 'T1-F3-01',
    tier: 1,
    feature: 'F3',
    tag: '[BASELINE]',
    name: 'Partial payment via Transferencia creates payment record, updates status to partial, and leaves RD$ 600.00 balance',
    async run() {
      const env = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        seed: {
          creaticos_cash_sessions: {
            'sess-1': { openedBy: 'admin@futunet.com.do', openedByUid: 'e2e-admin-1', status: 'open', initialCash: 1000, salesCash: 0, salesTransfer: 0, transactionsCount: 0 }
          },
          creaticos_invoices: {
            'inv-p1': {
              docType: 'invoice',
              type: 'invoice',
              companyCode: 'CREATICOS',
              invoiceNumber: 'CRE-1001',
              clientId: 'cli-1',
              clientName: 'Cliente Pagos',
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
        await env.win.ERPBilling.viewInvoice('inv-p1');
        env.click('btn-view-register-payment');
        assert.equal(env.$('modal-payment').classList.contains('is-open'), true);

        env.fill('form-payment-amount', '400');
        env.select('form-payment-method', 'Transferencia');
        env.fill('form-payment-notes', 'TRF-9001');
        env.submit('payment-register-form');
        await env.flushPromises(8);

        const payments = env.dbDump('creaticos_payments');
        assert.equal(payments.length, 1);
        assert.equal(payments[0].amount, 400);
        assert.equal(payments[0].method, 'Transferencia');

        const inv = env.dbGet('creaticos_invoices', 'inv-p1');
        assert.equal(inv.paidAmount, 400);
        assert.equal(inv.status, 'partial');
        assertMoneyEqual(env.$('view-summary-balance').textContent, 600, 'Remaining balance');
      } finally {
        env.close();
      }
    }
  },
  {
    id: 'T1-F3-02',
    tier: 1,
    feature: 'F3',
    tag: '[TARGET: M1 #5]',
    name: 'openRegisterPaymentFromList uses invoiceNetTotal (with credit note) and net paid (paid - refunded)',
    async run() {
      const env = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        seed: {
          creaticos_invoices: {
            'inv-net': {
              docType: 'invoice',
              type: 'invoice',
              companyCode: 'CREATICOS',
              invoiceNumber: 'CRE-1002',
              clientId: 'cli-1',
              clientName: 'Cliente Nota Crédito',
              date: '2026-11-10',
              dueDate: '2026-11-25',
              total: 1000,
              creditedAmount: 300,
              paidAmount: 200,
              refundedAmount: 0,
              status: 'partial',
              items: [{ description: 'Servicio', price: 1000, qty: 1, tax: 0, total: 1000 }],
              updatedAt: new Date('2026-11-10T10:00:00.000Z')
            }
          }
        }
      });
      try {
        env.win.ERPBilling.renderInvoicesTable();
        await env.flushPromises();

        const payBtn = env.$('#invoices-table-body [data-erp-click*="openRegisterPaymentFromList"]');
        assert.ok(payBtn);
        env.click(payBtn);
        await env.flushPromises();

        assertMoneyEqual(env.$('payment-info-total').textContent, 700, 'Net total after credit note');
        assertMoneyEqual(env.$('payment-info-paid').textContent, 200, 'Net paid');
        assertMoneyEqual(env.$('payment-info-balance').textContent, 500, 'Pending balance');
        assert.equal(env.$('form-payment-amount').value, '500.00');

        env.submit('payment-register-form');
        await env.flushPromises(8);

        assert.equal(env.dbGet('creaticos_invoices', 'inv-net').status, 'paid');
      } finally {
        env.close();
      }
    }
  },
  {
    id: 'T1-F3-03',
    tier: 1,
    feature: 'F3',
    tag: '[BASELINE]',
    name: 'General abono allocates oldest-first across client invoices atomically',
    async run() {
      const env = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        seed: {
          creaticos_clients: {
            'cli-ab': { name: 'Cliente Abonos', rnc: '131789452' }
          },
          creaticos_invoices: {
            'inv-old': {
              docType: 'invoice',
              type: 'invoice',
              companyCode: 'CREATICOS',
              invoiceNumber: 'CRE-1001',
              clientId: 'cli-ab',
              clientName: 'Cliente Abonos',
              date: '2026-10-01',
              dueDate: '2026-10-15',
              total: 300,
              paidAmount: 0,
              status: 'unpaid',
              items: [{ description: 'Item 1', price: 300, qty: 1, tax: 0, total: 300 }],
              updatedAt: new Date('2026-10-01T10:00:00.000Z')
            },
            'inv-new': {
              docType: 'invoice',
              type: 'invoice',
              companyCode: 'CREATICOS',
              invoiceNumber: 'CRE-1002',
              clientId: 'cli-ab',
              clientName: 'Cliente Abonos',
              date: '2026-10-15',
              dueDate: '2026-10-30',
              total: 500,
              paidAmount: 0,
              status: 'unpaid',
              items: [{ description: 'Item 2', price: 500, qty: 1, tax: 0, total: 500 }],
              updatedAt: new Date('2026-10-15T10:00:00.000Z')
            }
          }
        }
      });
      try {
        await env.win.ERPBilling.viewClientProfile('cli-ab');
        env.click('btn-profile-general-abono');
        assert.equal(env.$('modal-general-abono').classList.contains('is-open'), true);

        env.fill('form-abono-amount', '450');
        env.select('form-abono-method', 'Efectivo');
        env.submit('general-abono-form');
        await env.flushPromises(8);

        const oldInv = env.dbGet('creaticos_invoices', 'inv-old');
        const newInv = env.dbGet('creaticos_invoices', 'inv-new');
        assert.equal(oldInv.status, 'paid');
        assert.equal(oldInv.paidAmount, 300);
        assert.equal(newInv.status, 'partial');
        assert.equal(newInv.paidAmount, 150);
        assert.equal(env.dbDump('creaticos_payments').length, 2);
      } finally {
        env.close();
      }
    }
  },
  {
    id: 'T1-F3-04',
    tier: 1,
    feature: 'F3',
    tag: '[TARGET: M1 #5]',
    name: 'Account statement PDF and Receivables table display net total (800) and effective paid (paid - refunded = 300)',
    async run() {
      const env = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        seed: {
          creaticos_clients: {
            'cli-st': { name: 'Cliente Estado Neto', rnc: '131789452' }
          },
          creaticos_invoices: {
            'inv-st': {
              docType: 'invoice',
              type: 'invoice',
              companyCode: 'CREATICOS',
              invoiceNumber: 'CRE-1010',
              clientId: 'cli-st',
              clientName: 'Cliente Estado Neto',
              date: '2026-11-01',
              dueDate: '2026-11-10',
              total: 1000,
              creditedAmount: 200,
              paidAmount: 500,
              refundedAmount: 200,
              status: 'partial',
              items: [{ description: 'Servicio', price: 1000, qty: 1, tax: 0, total: 1000 }],
              createdAt: new Date('2026-11-01T10:00:00.000Z'),
              updatedAt: new Date('2026-11-01T10:00:00.000Z')
            }
          },
          creaticos_payments: {
            'pay-st': { invoiceId: 'inv-st', amount: 500, method: 'Efectivo', timestamp: new Date('2026-11-02T10:00:00.000Z') }
          }
        }
      });
      try {
        await env.win.ERPExtensions.loadReceivables();
        await env.flushPromises(5);
        const recRowText = env.$('erp-receivables-body').textContent;
        assert.match(recRowText, /800\.00/, 'Receivables must show net total 800.00 (not 1,000.00)');
        assert.match(recRowText, /300\.00/, 'Receivables must show effective paid 300.00 (not 500.00)');
        assert.match(recRowText, /500\.00/, 'Receivables must show balance 500.00');

        env.win.ERPBillingWorkflows.openStatementDialog();
        await env.flushPromises();
        const form = env.$('.erp-action-dialog form');
        assert.ok(form, 'Statement dialog form must open');
        env.select(form.querySelector('#statement-client'), 'cli-st');
        env.submit(form);
        await env.flushPromises(8);

        assert.equal(env.pdfs().length, 1);
        const pdfText = env.pdfs()[0].text;
        assert.match(pdfText, /800\.00/, 'Statement must show net total 800.00');
        assert.match(pdfText, /300\.00/, 'Statement must show effective paid 300.00');
        assert.match(pdfText, /500\.00/, 'Statement must show balance 500.00');
      } finally {
        env.close();
      }
    }
  },
  {
    id: 'T1-F3-05',
    tier: 1,
    feature: 'F3',
    tag: '[TARGET: M3 #17]',
    name: 'Payment modal supports split/mixed payment (Efectivo + Transferencia) updating cash drawer by method',
    async run() {
      const env = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        seed: {
          creaticos_cash_sessions: {
            'sess-sp': { openedBy: 'admin@futunet.com.do', openedByUid: 'e2e-admin-1', status: 'open', initialCash: 500, salesCash: 0, salesTransfer: 0, transactionsCount: 0 }
          },
          creaticos_invoices: {
            'inv-sp': {
              docType: 'invoice',
              type: 'invoice',
              companyCode: 'CREATICOS',
              invoiceNumber: 'CRE-1003',
              clientId: 'cli-1',
              clientName: 'Cliente Mixto',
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
        await env.win.ERPBilling.viewInvoice('inv-sp');
        env.click('btn-view-register-payment');
        await env.flushPromises();

        const methodSelect = env.$('form-payment-method');
        const hasSplitOption = Array.from(methodSelect.options).some(o => /mixto|dividido|combinado|split/i.test(o.value) || /mixto|dividido|combinado|split/i.test(o.textContent));
        const splitToggle = env.$('#modal-payment [data-payment-split], #modal-payment [id*="split"], #modal-payment [name*="split"]') ||
          findButtonByText(env, '#modal-payment', /mixto|dividido|combinado|split/i);
        assert.ok(hasSplitOption || splitToggle, 'Payment modal must expose a split/mixed payment option');

        if (hasSplitOption) {
          const opt = Array.from(methodSelect.options).find(o => /mixto|dividido|combinado|split/i.test(o.value) || /mixto|dividido|combinado|split/i.test(o.textContent));
          env.select(methodSelect, opt.value);
        } else if (splitToggle.type === 'checkbox') {
          env.check(splitToggle, true);
        } else {
          env.click(splitToggle);
        }
        await env.flushPromises();

        const cashInput = env.$('#modal-payment [data-split-method="Efectivo" i], #modal-payment input[id*="split-cash"], #modal-payment input[id*="efectivo"]') ||
          findInputByLabel(env, '#modal-payment', /efectivo/i, 'input[type="number"]');
        const trfInput = env.$('#modal-payment [data-split-method="Transferencia" i], #modal-payment input[id*="split-transfer"], #modal-payment input[id*="transferencia"]') ||
          findInputByLabel(env, '#modal-payment', /transferencia/i, 'input[type="number"]');

        if (cashInput && trfInput) {
          env.fill(cashInput, '400');
          env.fill(trfInput, '600');
        } else {
          const addRowBtn = findButtonByText(env, '#modal-payment', /agregar|añadir|\+/i);
          let splitSelects = env.$$('#modal-payment [data-split-row] select, #modal-payment .split-payment-row select');
          if (splitSelects.length < 2 && addRowBtn) {
            env.click(addRowBtn);
            await env.flushPromises();
            splitSelects = env.$$('#modal-payment [data-split-row] select, #modal-payment .split-payment-row select');
          }
          const splitAmounts = env.$$('#modal-payment [data-split-row] input[type="number"], #modal-payment .split-payment-row input[type="number"]');
          assert.ok(splitSelects.length >= 2 && splitAmounts.length >= 2, 'Split payment inputs for Efectivo and Transferencia must be rendered');
          const cashOpt = Array.from(splitSelects[0].options).find(o => /efectivo/i.test(o.value) || /efectivo/i.test(o.textContent));
          const trfOpt = Array.from(splitSelects[1].options).find(o => /transfer/i.test(o.value) || /transfer/i.test(o.textContent));
          if (cashOpt) env.select(splitSelects[0], cashOpt.value);
          if (trfOpt) env.select(splitSelects[1], trfOpt.value);
          env.fill(splitAmounts[0], '400');
          env.fill(splitAmounts[1], '600');
        }
        env.submit('payment-register-form');
        await env.flushPromises(8);

        const inv = env.dbGet('creaticos_invoices', 'inv-sp');
        assert.equal(inv.status, 'paid');
        assert.equal(inv.paidAmount, 1000);
        const sess = env.dbGet('creaticos_cash_sessions', 'sess-sp');
        assert.equal(sess.salesCash, 400);
        assert.equal(sess.salesTransfer, 600);
      } finally {
        env.close();
      }
    }
  },
  {
    id: 'T1-F3-06',
    tier: 1,
    feature: 'F3',
    tag: '[BASELINE]',
    name: 'Overdue invoice appears in 31-60 days Receivables bucket and collection reminder transitions scheduled -> prepared -> completed',
    async run() {
      const env = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        clockTime: '2026-11-15T12:00:00.000Z',
        seed: {
          creaticos_clients: {
            'cli-ov': { name: 'Cliente Vencido', rnc: '131789452', phone: '8095550111', email: 'ov@test.do' }
          },
          creaticos_invoices: {
            'inv-ov': {
              docType: 'invoice',
              type: 'invoice',
              companyCode: 'CREATICOS',
              invoiceNumber: 'CRE-1099',
              clientId: 'cli-ov',
              clientName: 'Cliente Vencido',
              date: '2026-09-15',
              dueDate: '2026-10-01',
              total: 1200,
              paidAmount: 0,
              status: 'unpaid',
              items: [{ description: 'Equipo', price: 1200, qty: 1, tax: 0, total: 1200 }],
              createdAt: new Date('2026-09-15T10:00:00.000Z'),
              updatedAt: new Date('2026-09-15T10:00:00.000Z')
            }
          }
        }
      });
      try {
        await env.win.ERPExtensions.loadReceivables();
        await env.flushPromises();
        const recText = env.$('erp-receivables-body').textContent;
        assert.match(recText, /31-60 días/);
        assert.match(recText, /1,200\.00/);

        env.win.ERPBillingWorkflows.openReminderDialog('inv-ov');
        await env.flushPromises();
        const remForm = env.$('#commercial-reminder-form');
        assert.ok(remForm);
        env.select('commercial-reminder-channel', 'whatsapp');
        env.fill('commercial-reminder-note', 'Llamar el lunes');
        env.submit(remForm);
        await env.flushPromises(6);

        let reminders = env.dbDump('creaticos_collection_reminders');
        assert.equal(reminders.length, 1);
        assert.equal(reminders[0].status, 'scheduled');

        const prepBtn = env.$('#commercial-reminders-list [data-erp-click*="prepareReminder"]');
        assert.ok(prepBtn);
        env.click(prepBtn);
        await env.flushPromises(6);
        assert.equal(env.dbGet('creaticos_collection_reminders', reminders[0].id).status, 'prepared');

        const compBtn = env.$('#commercial-reminders-list [data-erp-click*="completeReminder"]');
        assert.ok(compBtn);
        env.click(compBtn);
        await env.flushPromises(6);
        assert.equal(env.dbGet('creaticos_collection_reminders', reminders[0].id).status, 'completed');

        const events = env.dbDump('creaticos_document_events').filter(e => e.documentId === 'inv-ov');
        assert.ok(events.length >= 3);
      } finally {
        env.close();
      }
    }
  }
];
