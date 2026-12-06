'use strict';

const assert = require('node:assert/strict');
const {
  createBillingEnvironment,
  assertMoneyEqual,
  fillInvoiceRow,
  findPosProductCard,
  operatorUser,
  hasToastMatching,
  findButtonByText,
  findInputByLabel,
  findActiveDialogOrModal,
  openPosTab,
  waitForPrints
} = require('./test-helpers.cjs');
const { runFullCspAudit } = require('../harness/csp-checks.cjs');
const { PROJECT_ROOT } = require('../harness/billing-env.cjs');

module.exports = [
  {
    id: 'T3-01',
    tier: 3,
    feature: 'F1',
    features: ['F1', 'F2'],
    pairs: ['F1-F2'],
    tag: '[BASELINE][TARGET: M1 #3]',
    name: 'F1xF2: Quote conversion + RNC lookup autofill + B01 NCF sequential allocation and registry persistence',
    async run() {
      const env = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        seed: {
          creaticos_invoices: {
            'cot-1': {
              docType: 'quote',
              type: 'quote',
              companyCode: 'CREATICOS',
              invoiceNumber: 'COT-1001',
              number: 'COT-1001',
              clientId: 'custom',
              clientName: 'Cliente Prospecto',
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
              status: 'quote',
              workflowStatus: 'accepted',
              items: [{ productId: 'custom', description: 'Consultoría', price: 1000, qty: 1, tax: 180, taxMode: 'rate', taxRate: 18, discount: 0, total: 1180 }],
              updatedAt: new Date('2026-11-10T10:00:00.000Z')
            }
          }
        }
      });
      try {
        env.doubles.setFetchRoute('/api/rnc/consulta', {
          status: 200,
          json: {
            nombre_razon_social: 'FUTUNET SRL',
            cedula_rnc: '132702077'
          }
        });

        env.win.ERPBilling.renderInvoicesTable();
        await env.flushPromises();

        const convertBtn = env.$('#invoices-table-body [data-erp-click*="convertQuoteFromList"]');
        assert.ok(convertBtn, 'Convert button must render for accepted quote');
        env.click(convertBtn);
        await env.flushPromises();

        env.fill('form-invoice-client-rnc', '132702077');
        const lookupBtn = env.$('#subtab-invoices-form [data-rnc-lookup]');
        assert.ok(lookupBtn, 'RNC lookup button must exist in invoice form');
        env.click(lookupBtn);
        await env.flushPromises(6);

        const calls = env.fetchCalls();
        assert.equal(calls.length, 1);
        assert.equal(calls[0].headers.Authorization, 'Bearer e2e-firebase-id-token');
        assert.equal(calls[0].headers['X-Company-Code'], 'CREATICOS');
        assert.equal(env.$('form-invoice-client-name').value, 'FUTUNET SRL');

        env.select('form-invoice-ncf-type', 'B01');
        assert.equal(env.$('form-invoice-ncf').value, 'B0100000001');

        env.submit('invoice-editor-form');
        await env.flushPromises(8);

        const source = env.dbGet('creaticos_invoices', 'cot-1');
        assert.equal(source.status, 'converted');
        assert.equal(source.workflowStatus, 'converted');
        assert.ok(source.convertedTo, 'Converted invoice ID must be linked on source quote');

        const created = env.dbGet('creaticos_invoices', source.convertedTo);
        assert.equal(created.docType, 'invoice');
        assert.equal(created.invoiceNumber, 'CRE-1001');
        assert.equal(created.ncf, 'B0100000001');
        assert.equal(created.clientRnc, '132702077');
        assert.equal(created.total, 1180);

        assert.ok(env.dbGet('creaticos_ncf_registry', 'B0100000001'), 'NCF registry must record B0100000001');
        const settings = env.dbGet('creaticos_settings', 'general');
        assert.equal(settings.ncfB01Seq, 2);
        assert.equal(settings.nextInvoiceNum, 1002);
      } finally {
        env.close();
      }
    }
  },
  {
    id: 'T3-02',
    tier: 3,
    feature: 'F1',
    features: ['F1', 'F3', 'F6'],
    pairs: ['F1-F3', 'F1-F6', 'F3-F6'],
    tag: '[TARGET: M2 #12 & M3 #19]',
    name: 'F1xF3xF6: Client profile quick-action invoice + auto dueDate + general abono balance sync',
    async run() {
      const env = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        clockTime: '2026-11-15T12:00:00.000Z',
        seed: {
          creaticos_clients: {
            'cli-1': { name: 'Cliente Perfil', rnc: '131789452', phone: '8095550101', email: 'perfil@test.do', address: 'Santo Domingo' }
          },
          creaticos_products: {
            'prod-1': { name: 'Soporte Anual', price: 1000, cost: 400, tax: 18, isActive: true }
          }
        }
      });
      try {
        await env.win.ERPBilling.viewClientProfile('cli-1');
        await env.flushPromises();

        let quickBtn = env.$('#panel-client-profile [data-erp-click*="Invoice"], #panel-client-profile [data-erp-click*="Factura"], #panel-client-profile button[title*="Factura"]') ||
          findButtonByText(env, '#panel-client-profile', /nueva factura/i);
        if (!quickBtn) {
          env.win.ERPBilling.renderClientsTable();
          await env.flushPromises();
          quickBtn = env.$('#clients-table-body [data-erp-click*="Invoice"], #clients-table-body [data-erp-click*="Factura"], #clients-table-body button[title*="Factura"]') ||
            findButtonByText(env, '#clients-table-body', /nueva factura/i);
        }
        assert.ok(quickBtn, 'Client profile or directory must expose quick action Nueva Factura');
        env.click(quickBtn);
        await env.flushPromises();

        assert.equal(env.$('form-invoice-client-id').value, 'cli-1');
        assert.equal(env.$('form-invoice-client-name').value, 'Cliente Perfil');
        env.fill('form-invoice-date', '2026-11-15');
        env.select('form-invoice-payment-terms', '30 días');
        await env.flushPromises();
        assert.equal(env.$('form-invoice-due-date').value, '2026-12-15', 'M2 #12: dueDate must auto-calculate 30 days ahead');

        fillInvoiceRow(env, 0, {
          productId: 'creaticos_prod-1',
          description: 'Soporte Anual',
          price: 1000,
          qty: 1,
          taxPercent: 18,
          unitCost: 400
        });
        env.submit('invoice-editor-form');
        await env.flushPromises(8);

        const inv = env.dbDump('creaticos_invoices').find(i => i.invoiceNumber === 'CRE-1001');
        assert.ok(inv, 'Invoice CRE-1001 must be persisted');
        assert.equal(inv.total, 1180);
        assert.equal(inv.dueDate, '2026-12-15');

        await env.win.ERPBilling.viewClientProfile('cli-1');
        env.click('btn-profile-general-abono');
        assert.equal(env.$('modal-general-abono').classList.contains('is-open'), true);
        env.fill('form-abono-amount', '500');
        env.select('form-abono-method', 'Transferencia');
        env.submit('general-abono-form');
        await env.flushPromises(8);

        const updatedInv = env.dbGet('creaticos_invoices', inv.id);
        assert.equal(updatedInv.paidAmount, 500);
        assert.equal(updatedInv.status, 'partial');
        assert.equal(env.dbDump('creaticos_payments').length, 1);
        assert.equal(env.dbDump('creaticos_payments')[0].amount, 500);

        assertMoneyEqual(env.$('profile-stats-purchases').textContent, 1180, 'Profile total purchases');
        assertMoneyEqual(env.$('profile-stats-paid').textContent, 500, 'Profile total paid');
        assertMoneyEqual(env.$('profile-stats-balance').textContent, 680, 'Profile total balance');
      } finally {
        env.close();
      }
    }
  },
  {
    id: 'T3-03',
    tier: 3,
    feature: 'F4',
    features: ['F1', 'F4', 'F7'],
    pairs: ['F1-F4', 'F1-F7', 'F4-F7'],
    tag: '[BASELINE][TARGET: M1 #8]',
    name: 'F1xF4xF7: Invoice + Debit Note (B03) + Credit Note (B04) -> Detail View, NC PDF, and Reporte 607',
    async run() {
      const env = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        seed: {
          creaticos_invoices: {
            'inv-adj': {
              docType: 'invoice',
              type: 'invoice',
              companyCode: 'CREATICOS',
              invoiceNumber: 'CRE-1001',
              ncfType: 'B01',
              ncf: 'B0100000001',
              clientId: 'cli-1',
              clientName: 'Cliente Fiscal SRL',
              clientRnc: '131789452',
              date: '2026-11-10',
              dueDate: '2026-11-25',
              subtotal: 1000,
              discountAmount: 0,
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
        env.win.ERPBilling.openFiscalAdjustment('inv-adj');
        env.select('fiscal-adjustment-type', 'debit_note');
        env.fill('fiscal-adjustment-amount', '236');
        env.fill('fiscal-adjustment-reason', 'Cargo flete');
        env.submit('fiscal-adjustment-form');
        await env.flushPromises(8);

        env.win.ERPBilling.openFiscalAdjustment('inv-adj');
        env.select('fiscal-adjustment-type', 'credit_note');
        env.fill('fiscal-adjustment-amount', '118');
        env.select('fiscal-adjustment-resolution', 'credit_balance');
        env.fill('fiscal-adjustment-reason', 'Ajuste precio');
        env.submit('fiscal-adjustment-form');
        await env.flushPromises(8);

        await env.win.ERPBilling.viewInvoice('inv-adj');
        await env.flushPromises();
        assertMoneyEqual(env.$('view-summary-debit').textContent, 236, 'Detail view debit');
        assertMoneyEqual(env.$('view-summary-credit').textContent, 118, 'Detail view credit');
        assertMoneyEqual(env.$('view-summary-net').textContent, 1298, 'Detail view net total');
        assertMoneyEqual(env.$('view-summary-balance').textContent, 1298, 'Detail view balance');

        const nc = env.dbDump('creaticos_invoices').find(d => d.docType === 'credit_note');
        assert.ok(nc, 'Credit note document must exist');
        await env.win.ERPBilling.viewInvoice(nc.id);
        await env.flushPromises();
        assert.equal(env.$('view-invoice-modified-ncf').textContent.trim(), 'B0100000001');

        await env.win.ERPBilling.downloadInvoicePDF();
        await env.flushPromises(5);
        assert.equal(env.pdfs().length, 1);
        assert.match(env.pdfs()[0].filename, /^Nota_Credito_NC-B04/);

        env.fill('fiscal-report-period', '2026-11');
        env.click('[data-erp-click*="exportDGII607ToCSV"]');
        await env.flushPromises(8);

        const dls = env.downloads();
        assert.equal(dls.length, 1);
        assert.equal(dls[0].filename, 'DGII_F_607_133736691_202611.TXT');
        const lines = dls[0].text.trim().split(/\r?\n/);
        assert.equal(lines[0], '607|133736691|202611|3');
        assert.ok(lines.some(l => l.includes('|B0100000001|')));
        assert.ok(lines.some(l => l.includes('|B0300000001|') && l.includes('|B0100000001|')));
        assert.ok(lines.some(l => l.includes('|B0400000001|') && l.includes('|B0100000001|')));
      } finally {
        env.close();
      }
    }
  },
  {
    id: 'T3-04',
    tier: 3,
    feature: 'F5',
    features: ['F1', 'F5', 'F8'],
    pairs: ['F1-F5', 'F1-F8', 'F5-F8'],
    tag: '[BASELINE][TARGET: M1 #7 & #8]',
    name: 'F1xF5xF8: POS credit sale by FUTUNETSRL operator syncs invoice + decrements stock + enforces settings RBAC',
    async run() {
      const op = operatorUser('FUTUNETSRL');
      const env = await createBillingEnvironment({
        companyCode: 'FUTUNETSRL',
        clockTime: '2026-11-15T12:00:00.000Z',
        user: op,
        userData: op,
        seed: {
          futunet_cash_sessions: {
            'sess-fut': { openedBy: op.email, openedByUid: op.uid, status: 'open', initialCash: 500, salesCash: 0, salesCredit: 0, transactionsCount: 0 }
          },
          futunet_clients: {
            'cli-f': { name: 'Empresa Caribe', rnc: '131789452', creditDays: 15 }
          },
          products: {
            'prod-f': { title: 'Switch PoE 8P', price: 1000, tax: 18, stock: 5, isActive: true }
          }
        }
      });
      try {
        await openPosTab(env);
        const card = findPosProductCard(env, 'Switch PoE 8P');
        assert.ok(card, 'POS product card Switch PoE 8P must render');
        env.click(card);

        env.fill('pos-client-search', 'Empresa Caribe');
        const cliItem = env.$('#pos-client-autocomplete-list .autocomplete-item');
        assert.ok(cliItem, 'POS client autocomplete item must render');
        env.click(cliItem);

        const creditPromise = env.win.ERPBilling.checkoutPos('credit');
        await env.clickDialogConfirm();
        await creditPromise;
        await env.flushPromises(8);

        const futInvoices = env.dbDump('futunet_invoices');
        assert.equal(futInvoices.length, 1);
        assert.equal(futInvoices[0].invoiceNumber, 'FUT-1001');
        assert.equal(futInvoices[0].status, 'unpaid');
        assert.equal(futInvoices[0].total, 1180);
        assert.equal(futInvoices[0].dueDate, '2026-11-30', 'M1 #7: POS credit dueDate must reflect client creditDays');
        assert.equal(env.dbDump('creaticos_invoices').length, 0);

        assert.equal(env.dbGet('products', 'prod-f').stock, 4);
        assert.equal(env.dbGet('futunet_cash_sessions', 'sess-fut').salesCredit, 1180);

        env.win.ERPBilling.renderInvoicesTable();
        await env.flushPromises();
        assert.match(env.$('invoices-table-body').textContent, /FUT-1001/);

        const settingsBefore = JSON.stringify(env.dbGet('futunet_settings', 'general'));
        env.clearToasts();
        await env.win.ERPBilling.saveSettings({ preventDefault() {} });
        assert.ok(hasToastMatching(env, /permisos de administrador/i, 'danger'));
        assert.equal(JSON.stringify(env.dbGet('futunet_settings', 'general')), settingsBefore);
      } finally {
        env.close();
      }
    }
  },
  {
    id: 'T3-05',
    tier: 3,
    feature: 'F3',
    features: ['F2', 'F3', 'F4'],
    pairs: ['F2-F3', 'F2-F4', 'F3-F4'],
    tag: '[BASELINE][TARGET: M1 #5]',
    name: 'F2xF3xF4: Partial payment + B04 credit note refund reconciles net balance across modal, receivables, and NCF registry',
    async run() {
      const env = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        seed: {
          creaticos_invoices: {
            'inv-234': {
              docType: 'invoice',
              type: 'invoice',
              companyCode: 'CREATICOS',
              invoiceNumber: 'CRE-1010',
              ncfType: 'B01',
              ncf: 'B0100000002',
              clientId: 'cli-1',
              clientName: 'Cliente Mix',
              clientRnc: '131789452',
              date: '2026-11-05',
              dueDate: '2026-11-20',
              subtotal: 1000,
              taxableAmount: 1000,
              itbis: 180,
              total: 1180,
              paidAmount: 0,
              refundedAmount: 0,
              status: 'pending',
              items: [{ description: 'Servicio', price: 1000, qty: 1, tax: 180, total: 1180 }],
              createdAt: new Date('2026-11-05T10:00:00.000Z'),
              updatedAt: new Date('2026-11-05T10:00:00.000Z')
            }
          }
        }
      });
      try {
        env.win.ERPBilling.openRegisterPaymentFromList('inv-234');
        await env.flushPromises();
        env.fill('form-payment-amount', '700');
        env.select('form-payment-method', 'Transferencia');
        env.submit('payment-register-form');
        await env.flushPromises(8);

        env.win.ERPBilling.openFiscalAdjustment('inv-234');
        env.select('fiscal-adjustment-type', 'credit_note');
        env.fill('fiscal-adjustment-amount', '300');
        env.select('fiscal-adjustment-resolution', 'refund');
        env.select('fiscal-refund-method', 'Transferencia');
        env.fill('fiscal-adjustment-reason', 'Devolución parcial');
        env.submit('fiscal-adjustment-form');
        await env.flushPromises(8);

        assert.ok(env.dbGet('creaticos_ncf_registry', 'B0400000001'), 'B04 NCF must be registered');
        assert.equal(env.dbGet('creaticos_settings', 'general').ncfB04Seq, 2);
        const refunds = env.dbDump('creaticos_refunds');
        assert.equal(refunds.length, 1);
        assert.equal(refunds[0].amount, 300);

        await env.win.ERPExtensions.loadReceivables();
        await env.flushPromises(5);
        const recText = env.$('erp-receivables-body').textContent;
        assert.match(recText, /880\.00/, 'Receivables net total 880.00');
        assert.match(recText, /400\.00/, 'Receivables effective paid 400.00');
        assert.match(recText, /480\.00/, 'Receivables balance 480.00');

        env.win.ERPBilling.openRegisterPaymentFromList('inv-234');
        await env.flushPromises();
        assertMoneyEqual(env.$('payment-info-total').textContent, 880, 'Payment modal net total');
        assertMoneyEqual(env.$('payment-info-paid').textContent, 400, 'Payment modal effective paid');
        assertMoneyEqual(env.$('payment-info-balance').textContent, 480, 'Payment modal pending balance');
      } finally {
        env.close();
      }
    }
  },
  {
    id: 'T3-06',
    tier: 3,
    feature: 'F2',
    features: ['F2', 'F5'],
    pairs: ['F2-F5'],
    tag: '[TARGET: M1 #7]',
    name: 'F2xF5: POS B01 RNC pre-validation blocks modal before opening, then emits sequential NCF on valid cash checkout',
    async run() {
      const env = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        seed: {
          creaticos_cash_sessions: {
            'sess-b01': { openedBy: 'admin@futunet.com.do', openedByUid: 'e2e-admin-1', status: 'open', initialCash: 1000, salesCash: 0, transactionsCount: 0 }
          },
          creaticos_clients: {
            'cli-nornc': { name: 'Sin RNC', rnc: '' },
            'cli-ok': { name: 'Empresa Válida', rnc: '131789452' }
          },
          creaticos_products: {
            'p-1': { name: 'Licencia Pro', price: 500, tax: 18, isActive: true }
          }
        }
      });
      try {
        await openPosTab(env);
        env.click(findPosProductCard(env, 'Licencia Pro'));
        env.select('pos-ncf-type', 'B01');

        await env.win.ERPBilling.checkoutPos('cash');
        assert.equal(env.$('modal-pos-cash-payment').classList.contains('is-open'), false, 'Cash modal must not open without client RNC');
        assert.ok(hasToastMatching(env, /RNC o cédula válido/i, 'danger'));
        assert.equal(env.dbGet('creaticos_settings', 'general').ncfB01Seq, 1);

        env.fill('pos-client-search', 'Empresa Válida');
        const okItem = env.$('#pos-client-autocomplete-list .autocomplete-item');
        assert.ok(okItem, 'Valid client autocomplete item must render');
        env.click(okItem);

        await env.win.ERPBilling.checkoutPos('cash');
        assert.equal(env.$('modal-pos-cash-payment').classList.contains('is-open'), true);
        env.fill('pos-cash-amount-received', '590');
        env.submit('pos-cash-payment-form');
        await env.flushPromises(8);

        const inv = env.dbDump('creaticos_invoices')[0];
        assert.ok(inv, 'POS B01 invoice must be created');
        assert.equal(inv.invoiceNumber, 'CRE-1001');
        assert.equal(inv.ncf, 'B0100000001');
        assert.equal(inv.total, 590);
        assert.equal(inv.status, 'paid');
        assert.ok(env.dbGet('creaticos_ncf_registry', 'B0100000001'));
        assert.equal(env.dbGet('creaticos_settings', 'general').ncfB01Seq, 2);
        assert.equal(env.dbGet('creaticos_cash_sessions', 'sess-b01').salesCash, 590);
      } finally {
        env.close();
      }
    }
  },
  {
    id: 'T3-07',
    tier: 3,
    feature: 'F6',
    features: ['F2', 'F6', 'F8'],
    pairs: ['F2-F6', 'F2-F8', 'F6-F8'],
    tag: '[TARGET: M1 #3 & M3 #15]',
    name: 'F2xF6xF8: FUTUNETSRL operator RNC lookup on client form + admin Futunet product 16% ITBIS + tenant isolation',
    async run() {
      const op = operatorUser('FUTUNETSRL');
      const envOp = await createBillingEnvironment({
        companyCode: 'FUTUNETSRL',
        user: op,
        userData: op,
        withBootstrap: true
      });
      let sharedDb;
      try {
        envOp.doubles.setFetchRoute('/api/rnc/consulta', {
          status: 200,
          json: {
            nombre_razon_social: 'COMERCIAL DEL SUR SRL',
            cedula_rnc: '131789452'
          }
        });

        envOp.win.ERPBilling.switchPanel('clients');
        envOp.click('subtab-btn-clients-form');
        await envOp.flushPromises();

        const lookupBtn = envOp.$('#panel-clients [data-rnc-lookup]');
        assert.ok(lookupBtn, 'Operator client form must have RNC lookup button');
        assert.equal(lookupBtn.hidden, false);

        envOp.fill('form-client-rnc', '131789452');
        envOp.click(lookupBtn);
        await envOp.flushPromises(6);

        assert.equal(envOp.fetchCalls().length, 1);
        assert.equal(envOp.fetchCalls()[0].headers['X-Company-Code'], 'FUTUNETSRL');
        assert.equal(envOp.$('form-client-name').value, 'COMERCIAL DEL SUR SRL');

        envOp.submit('client-editor-form');
        await envOp.flushPromises(8);

        assert.equal(envOp.dbDump('futunet_clients').length, 1);
        assert.equal(envOp.dbDump('creaticos_clients').length, 0);
        sharedDb = envOp.firestore.dumpAll();
      } finally {
        envOp.close();
      }

      const envAdmin = await createBillingEnvironment({
        companyCode: 'FUTUNETSRL',
        seedSettings: false,
        seed: sharedDb
      });
      try {
        envAdmin.win.ERPBilling.switchPanel('products');
        envAdmin.click('subtab-btn-products-form');
        await envAdmin.flushPromises();

        const taxGroup = envAdmin.$('form-product-tax-group');
        assert.ok(taxGroup, 'Product tax group must exist');
        assert.ok(!taxGroup.hidden && taxGroup.style.display !== 'none' && !taxGroup.classList.contains('u-hidden'), 'M3 #15: Futunet product form must show ITBIS rate selector');

        envAdmin.fill('form-product-name', 'Router Dual Band');
        envAdmin.fill('form-product-price', '2000');
        envAdmin.fill('form-product-cost', '1200');
        envAdmin.fill('form-product-stock', '6');
        envAdmin.select('form-product-tax', '16');
        envAdmin.submit('product-editor-form');
        await envAdmin.flushPromises(8);

        const futProds = envAdmin.dbDump('products');
        assert.equal(futProds.length, 1);
        assert.equal(futProds[0].tax, 16);
        assert.equal(envAdmin.dbDump('creaticos_products').length, 0);
      } finally {
        envAdmin.close();
      }
    }
  },
  {
    id: 'T3-08',
    tier: 3,
    feature: 'F7',
    features: ['F2', 'F7'],
    pairs: ['F2-F7'],
    tag: '[BASELINE]',
    name: 'F2xF7: Special regimes (B14 exempt & B15 governmental) NCF emission -> Reporte 607 & compliance pre-audit',
    async run() {
      const env = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        seed: {
          creaticos_clients: {
            'cli-zf': { name: 'Zona Franca Caribe', rnc: '131789452' },
            'cli-gov': { name: 'Ministerio Demo', rnc: '401000015' }
          }
        }
      });
      try {
        // 1. B14 invoice with Quitar ITBIS
        env.click('[data-erp-click*="openNewInvoiceForm"]');
        await env.flushPromises();
        env.fill('form-invoice-client-name', 'Zona Franca');
        env.click('#client-autocomplete-dropdown .autocomplete-item:last-child');
        env.select('form-invoice-ncf-type', 'B14');
        fillInvoiceRow(env, 0, { description: 'Licencia Zona Franca', price: 2000, qty: 1, taxPercent: 18 });
        env.click('[data-erp-click*="removeAllRowTaxes"]');
        env.submit('invoice-editor-form');
        await env.flushPromises(8);

        // 2. B15 invoice with 18% ITBIS
        env.click('[data-erp-click*="openNewInvoiceForm"]');
        await env.flushPromises();
        env.fill('form-invoice-client-name', 'Ministerio');
        env.click('#client-autocomplete-dropdown .autocomplete-item:last-child');
        env.select('form-invoice-ncf-type', 'B15');
        fillInvoiceRow(env, 0, { description: 'Soporte Estatal', price: 1000, qty: 1, taxPercent: 18 });
        env.submit('invoice-editor-form');
        await env.flushPromises(8);

        const invoices = env.dbDump('creaticos_invoices');
        const b14 = invoices.find(i => i.ncfType === 'B14');
        const b15 = invoices.find(i => i.ncfType === 'B15');
        assert.equal(b14.ncf, 'B1400000001');
        assert.equal(b14.itbis, 0);
        assert.equal(b14.total, 2000);
        assert.equal(b15.ncf, 'B1500000001');
        assert.equal(b15.itbis, 180);
        assert.equal(b15.total, 1180);
        assert.ok(env.dbGet('creaticos_ncf_registry', 'B1400000001'));
        assert.ok(env.dbGet('creaticos_ncf_registry', 'B1500000001'));

        await env.win.ERPBillingWorkflows.load();
        const complianceText = env.$('commercial-compliance-checks').textContent;
        assert.ok(complianceText.trim().length > 0, 'Compliance checks must render');
        assert.equal(env.$$('#commercial-compliance-checks .commercial-check.is-warning').length, 0);

        env.fill('fiscal-report-period', '2026-11');
        await env.win.ERPBilling.exportDGII607ToCSV();
        await env.flushPromises(8);

        const dl = env.downloads()[0];
        assert.ok(dl, '607 file must download');
        assert.equal(dl.filename, 'DGII_F_607_133736691_202611.TXT');
        const lines = dl.text.trim().split(/\r?\n/);
        assert.equal(lines[0], '607|133736691|202611|2');
        assert.ok(lines.some(l => l.includes('|B1400000001|') && l.includes('|2000.00|0.00|')));
        assert.ok(lines.some(l => l.includes('|B1500000001|') && l.includes('|1000.00|180.00|')));
      } finally {
        env.close();
      }
    }
  },
  {
    id: 'T3-09',
    tier: 3,
    feature: 'F3',
    features: ['F3', 'F5'],
    pairs: ['F3-F5'],
    tag: '[TARGET: M3 #17 & #18]',
    name: 'F3xF5: Cash payment guard without open session -> open session + split payment -> cash close reconciliation',
    async run() {
      const env = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        seed: {
          creaticos_invoices: {
            'inv-cg': {
              docType: 'invoice',
              type: 'invoice',
              companyCode: 'CREATICOS',
              invoiceNumber: 'CRE-1050',
              clientId: 'cli-cg',
              clientName: 'Cliente Gaveta',
              date: '2026-11-15',
              dueDate: '2026-11-30',
              total: 1000,
              paidAmount: 0,
              status: 'pending',
              items: [{ description: 'Servicio', price: 1000, qty: 1, tax: 0, total: 1000 }],
              updatedAt: new Date('2026-11-15T10:00:00.000Z')
            }
          }
        }
      });
      try {
        // 1. Attempt cash payment without open session -> must be guarded
        await env.win.ERPBilling.viewInvoice('inv-cg');
        env.click('btn-view-register-payment');
        await env.flushPromises();

        env.select('form-payment-method', 'Efectivo');
        env.fill('form-payment-amount', '1000');
        env.submit('payment-register-form');
        await env.flushPromises(6);

        const dlg = await env.waitForDialog(200);
        if (dlg) {
          await env.clickDialogCancel();
        }
        assert.equal(env.dbGet('creaticos_invoices', 'inv-cg').paidAmount, 0, 'M3 #18: Cash payment without open session must be blocked');
        assert.equal(env.dbDump('creaticos_payments').length, 0);
        assert.ok(
          dlg || hasToastMatching(env, /caja|sesión/i, 'danger') || hasToastMatching(env, /caja|sesión/i, 'warning'),
          'M3 #18: Explicit cash-session guard prompt or warning required'
        );
        if (env.$('modal-payment').classList.contains('is-open')) {
          env.win.ERPBilling.closeModal('modal-payment');
        }

        // 2. Open cash session with initialCash 500
        await openPosTab(env);
        env.click('pos-btn-cash-session');
        env.fill('form-cash-open-amount', '500');
        env.submit('cash-open-form');
        await env.flushPromises(8);

        // 3. Return to invoice and register split payment (400 Efectivo + 600 Transferencia)
        await env.win.ERPBilling.viewInvoice('inv-cg');
        env.click('btn-view-register-payment');
        await env.flushPromises();

        const methodSelect = env.$('form-payment-method');
        const splitOpt = Array.from(methodSelect.options).find(o => /mixto|dividido|combinado|split/i.test(o.value) || /mixto|dividido|combinado|split/i.test(o.textContent));
        const splitToggle = env.$('#modal-payment [data-payment-split], #modal-payment [id*="split"], #modal-payment [name*="split"]') ||
          findButtonByText(env, '#modal-payment', /mixto|dividido|combinado|split/i);
        assert.ok(splitOpt || splitToggle, 'M3 #17: Payment modal must expose split/mixed option');

        if (splitOpt) {
          env.select(methodSelect, splitOpt.value);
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
          const splitSelects = env.$$('#modal-payment [data-split-row] select, #modal-payment .split-payment-row select');
          const splitAmounts = env.$$('#modal-payment [data-split-row] input[type="number"], #modal-payment .split-payment-row input[type="number"]');
          assert.ok(splitSelects.length >= 2 && splitAmounts.length >= 2, 'Split payment inputs must render');
          const cashOption = Array.from(splitSelects[0].options).find(o => /efectivo/i.test(o.value) || /efectivo/i.test(o.textContent));
          const trfOption = Array.from(splitSelects[1].options).find(o => /transfer/i.test(o.value) || /transfer/i.test(o.textContent));
          if (cashOption) env.select(splitSelects[0], cashOption.value);
          if (trfOption) env.select(splitSelects[1], trfOption.value);
          env.fill(splitAmounts[0], '400');
          env.fill(splitAmounts[1], '600');
        }
        env.submit('payment-register-form');
        await env.flushPromises(8);

        const invAfter = env.dbGet('creaticos_invoices', 'inv-cg');
        assert.equal(invAfter.status, 'paid');
        assert.equal(invAfter.paidAmount, 1000);

        await openPosTab(env);
        env.click('pos-btn-cash-session');
        await env.flushPromises();
        assert.equal(env.$('modal-cash-close').classList.contains('is-open'), true);
        assertMoneyEqual(env.$('cash-close-expected-cash').textContent, 900, 'Expected cash (500 + 400)');
        assertMoneyEqual(env.$('cash-close-sales-transfer').textContent, 600, 'Sales transfer');
      } finally {
        env.close();
      }
    }
  },
  {
    id: 'T3-10',
    tier: 3,
    feature: 'F7',
    features: ['F3', 'F7'],
    pairs: ['F3-F7'],
    tag: '[BASELINE][TARGET: M1 #5 & #6]',
    name: 'F3xF7: General abono oldest-first allocation -> Dashboard breakdown & Account Statement PDF',
    async run() {
      const env = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        clockTime: '2026-11-15T12:00:00.000Z',
        seed: {
          creaticos_clients: {
            'cli-ab': { name: 'Cliente Abono', rnc: '131789452' }
          },
          creaticos_invoices: {
            'inv-a1': {
              docType: 'invoice',
              type: 'invoice',
              companyCode: 'CREATICOS',
              invoiceNumber: 'CRE-1001',
              clientId: 'cli-ab',
              clientName: 'Cliente Abono',
              date: '2026-11-02',
              dueDate: '2026-11-17',
              total: 1000,
              paidAmount: 0,
              status: 'unpaid',
              items: [{ description: 'Servicio 1', price: 1000, qty: 1, tax: 0, total: 1000 }],
              updatedAt: new Date('2026-11-02T10:00:00.000Z')
            },
            'inv-a2': {
              docType: 'invoice',
              type: 'invoice',
              companyCode: 'CREATICOS',
              invoiceNumber: 'CRE-1002',
              clientId: 'cli-ab',
              clientName: 'Cliente Abono',
              date: '2026-11-08',
              dueDate: '2026-11-23',
              total: 500,
              paidAmount: 0,
              status: 'unpaid',
              items: [{ description: 'Servicio 2', price: 500, qty: 1, tax: 0, total: 500 }],
              updatedAt: new Date('2026-11-08T10:00:00.000Z')
            }
          }
        }
      });
      try {
        await env.win.ERPBilling.viewClientProfile('cli-ab');
        env.click('btn-profile-general-abono');
        env.fill('form-abono-amount', '1200');
        env.select('form-abono-method', 'Transferencia');
        env.submit('general-abono-form');
        await env.flushPromises(8);

        assert.equal(env.dbGet('creaticos_invoices', 'inv-a1').status, 'paid');
        assert.equal(env.dbGet('creaticos_invoices', 'inv-a1').paidAmount, 1000);
        assert.equal(env.dbGet('creaticos_invoices', 'inv-a2').status, 'partial');
        assert.equal(env.dbGet('creaticos_invoices', 'inv-a2').paidAmount, 200);

        env.select('dashboard-period-filter', 'month');
        env.win.ERPBilling.initDashboard();
        await env.flushPromises();

        assertMoneyEqual(env.$('stat-total-billed').textContent, 1500, 'Dashboard billed');
        assertMoneyEqual(env.$('stat-total-paid').textContent, 1200, 'Dashboard paid');
        assertMoneyEqual(env.$('stat-total-pending').textContent, 300, 'Dashboard pending');
        assertMoneyEqual(env.$('db-ops-transfer').textContent, 1200, 'Dashboard transfer breakdown');

        env.win.ERPBillingWorkflows.openStatementDialog();
        await env.flushPromises();
        const form = env.$('.erp-action-dialog form');
        assert.ok(form, 'Statement dialog form must open');
        env.select(form.querySelector('#statement-client'), 'cli-ab');
        env.submit(form);
        await env.flushPromises(8);

        assert.equal(env.pdfs().length, 1);
        const pdfText = env.pdfs()[0].text;
        assert.match(pdfText, /1,000\.00/);
        assert.match(pdfText, /500\.00/);
        assert.match(pdfText, /200\.00/);
        assert.match(pdfText, /300\.00/);
      } finally {
        env.close();
      }
    }
  },
  {
    id: 'T3-11',
    tier: 3,
    feature: 'F8',
    features: ['F3', 'F8'],
    pairs: ['F3-F8'],
    tag: '[BASELINE]',
    name: 'F3xF8: Cross-tenant receivables and payment isolation (FUTUNETSRL vs CREATICOS)',
    async run() {
      const op = operatorUser('FUTUNETSRL');
      const env = await createBillingEnvironment({
        companyCode: 'FUTUNETSRL',
        user: op,
        userData: op,
        seed: {
          creaticos_invoices: {
            'cr-1': {
              docType: 'invoice',
              type: 'invoice',
              companyCode: 'CREATICOS',
              invoiceNumber: 'CRE-9999',
              clientName: 'Cliente Secreto Creaticos',
              total: 5000,
              paidAmount: 0,
              status: 'unpaid',
              date: '2026-10-01',
              dueDate: '2026-10-15',
              updatedAt: new Date('2026-10-01T10:00:00.000Z')
            }
          },
          futunet_invoices: {
            'fu-1': {
              docType: 'invoice',
              type: 'invoice',
              companyCode: 'FUTUNETSRL',
              invoiceNumber: 'FUT-1001',
              clientName: 'Cliente Futunet',
              total: 900,
              paidAmount: 0,
              status: 'unpaid',
              date: '2026-10-01',
              dueDate: '2026-10-15',
              items: [{ description: 'Item', price: 900, qty: 1, tax: 0, total: 900 }],
              updatedAt: new Date('2026-10-01T10:00:00.000Z')
            }
          }
        }
      });
      try {
        await env.win.ERPExtensions.loadReceivables();
        await env.flushPromises(5);
        const recBefore = env.$('erp-receivables-body').textContent;
        assert.match(recBefore, /FUT-1001/);
        assert.doesNotMatch(recBefore, /CRE-9999|Cliente Secreto Creaticos|5,000\.00/);

        env.win.ERPBilling.openRegisterPaymentFromList('fu-1');
        await env.flushPromises();
        env.fill('form-payment-amount', '400');
        env.select('form-payment-method', 'Transferencia');
        env.submit('payment-register-form');
        await env.flushPromises(8);

        await env.win.ERPExtensions.loadReceivables();
        await env.flushPromises(5);
        const recAfter = env.$('erp-receivables-body').textContent;
        assert.match(recAfter, /400\.00/);
        assert.match(recAfter, /500\.00/);
        assert.doesNotMatch(recAfter, /CRE-9999|Cliente Secreto Creaticos/);

        assert.equal(env.dbGet('futunet_invoices', 'fu-1').paidAmount, 400);
        assert.equal(env.dbGet('futunet_invoices', 'fu-1').status, 'partial');
        assert.equal(env.dbDump('futunet_payments').length, 1);
        assert.equal(env.dbGet('creaticos_invoices', 'cr-1').paidAmount, 0);
        assert.equal(env.dbDump('creaticos_payments').length, 0);
      } finally {
        env.close();
      }
    }
  },
  {
    id: 'T3-12',
    tier: 3,
    feature: 'F4',
    features: ['F4', 'F5', 'F6'],
    pairs: ['F4-F5', 'F4-F6', 'F5-F6'],
    tag: '[BASELINE][TARGET: M1 #8]',
    name: 'F4xF5xF6: POS cash sale stock decrement + full B04 credit note refund & inventory restock',
    async run() {
      const env = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        seed: {
          creaticos_cash_sessions: {
            'sess-rs': { openedBy: 'admin@futunet.com.do', openedByUid: 'e2e-admin-1', status: 'open', initialCash: 1000, salesCash: 0, transactionsCount: 0 }
          },
          products: {
            'fut-rt': { title: 'Router Mesh', price: 500, tax: 0, stock: 10, isActive: true }
          }
        }
      });
      try {
        await openPosTab(env);
        const card = findPosProductCard(env, 'Router Mesh');
        assert.ok(card, 'Router Mesh POS card must render');
        env.click(card);
        env.click(card);
        env.select('pos-ncf-type', 'B02');

        await env.win.ERPBilling.checkoutPos('cash');
        env.fill('pos-cash-amount-received', '1000');
        env.submit('pos-cash-payment-form');
        await env.flushPromises(8);

        assert.equal(env.dbGet('products', 'fut-rt').stock, 8);
        const posInv = env.dbDump('creaticos_invoices')[0];
        assert.ok(posInv && posInv.ncf === 'B0200000001');
        assert.ok(env.dbDump('creaticos_inventory_movements').some(m => m.type === 'sale' && m.quantity === -2));

        env.win.ERPBilling.openFiscalAdjustment(posInv.id);
        env.select('fiscal-adjustment-type', 'credit_note');
        env.fill('fiscal-adjustment-amount', '1000');
        env.select('fiscal-adjustment-resolution', 'refund');
        env.select('fiscal-refund-method', 'Efectivo');
        env.check('fiscal-adjustment-restock', true);
        env.fill('fiscal-adjustment-reason', 'Devolución completa POS');
        env.submit('fiscal-adjustment-form');
        await env.flushPromises(8);

        assert.equal(env.dbGet('products', 'fut-rt').stock, 10);
        const refunds = env.dbDump('creaticos_refunds');
        assert.equal(refunds.length, 1);
        assert.equal(refunds[0].amount, 1000);
        assert.equal(refunds[0].method, 'Efectivo');
        assert.equal(env.dbGet('creaticos_invoices', posInv.id).status, 'credited');

        const movements = env.dbDump('creaticos_inventory_movements');
        assert.ok(movements.some(m => m.type === 'sale' && m.quantity === -2));
        assert.ok(movements.some(m => m.type === 'credit_note_return' && m.quantity === 2));
      } finally {
        env.close();
      }
    }
  },
  {
    id: 'T3-13',
    tier: 3,
    feature: 'F8',
    features: ['F4', 'F8'],
    pairs: ['F4-F8'],
    tag: '[BASELINE]',
    name: 'F4xF8: Operator cancellation RBAC denial vs admin cancellation + tenant-scoped Reporte 608',
    async run() {
      const op = operatorUser('CREATICOS');
      const seedData = {
        creaticos_invoices: {
          'cr-can': {
            docType: 'invoice',
            type: 'invoice',
            companyCode: 'CREATICOS',
            invoiceNumber: 'CRE-1001',
            ncfType: 'B02',
            ncf: 'B0200000001',
            clientName: 'Cliente Creaticos',
            date: '2026-11-10',
            total: 500,
            paidAmount: 0,
            status: 'pending',
            items: [{ description: 'Item', price: 500, qty: 1, tax: 0, total: 500 }],
            updatedAt: new Date('2026-11-10T10:00:00.000Z')
          }
        },
        futunet_invoices: {
          'fu-keep': {
            docType: 'invoice',
            type: 'invoice',
            companyCode: 'FUTUNETSRL',
            invoiceNumber: 'FUT-1001',
            ncfType: 'B02',
            ncf: 'B0200000009',
            clientName: 'Cliente Futunet',
            date: '2026-11-10',
            cancellationDate: '2026-11-10',
            cancellationType: '02',
            total: 500,
            paidAmount: 0,
            status: 'pending',
            items: [{ description: 'Item', price: 500, qty: 1, tax: 0, total: 500 }],
            updatedAt: new Date('2026-11-10T10:00:00.000Z')
          }
        }
      };

      const envOp = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        user: op,
        userData: op,
        seedOtherTenantSettings: true,
        seed: seedData
      });
      let sharedDb;
      try {
        await envOp.win.ERPBilling.cancelInvoice('cr-can', 'CRE-1001');
        assert.ok(hasToastMatching(envOp, /permisos de administrador/i, 'danger'));
        assert.equal(envOp.dbGet('creaticos_invoices', 'cr-can').status, 'pending');
        assert.equal(envOp.dbDump('audit_logs').length, 0);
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
        const cancelPromise = envAdmin.win.ERPBilling.cancelInvoice('cr-can', 'CRE-1001');
        await envAdmin.clickDialogConfirm();
        await envAdmin.clickDialogConfirm('03');
        await cancelPromise;
        await envAdmin.flushPromises(6);

        const cancelled = envAdmin.dbGet('creaticos_invoices', 'cr-can');
        assert.equal(cancelled.status, 'cancelled');
        assert.equal(cancelled.cancellationType, '03');
        assert.equal(envAdmin.dbGet('futunet_invoices', 'fu-keep').status, 'pending');
        assert.ok(envAdmin.dbDump('audit_logs').some(a => /Anulación Factura/i.test(a.action)));

        envAdmin.fill('fiscal-report-period', '2026-11');
        await envAdmin.win.ERPBilling.exportDGII608();
        await envAdmin.flushPromises(8);

        const dl = envAdmin.downloads()[0];
        assert.ok(dl, '608 TXT must download');
        assert.equal(dl.filename, 'DGII_F_608_133736691_202611.TXT');
        assert.match(dl.text, /B0200000001\|20261110\|03/);
        assert.doesNotMatch(dl.text, /B0200000009/);
      } finally {
        envAdmin.close();
      }
    }
  },
  {
    id: 'T3-14',
    tier: 3,
    feature: 'F7',
    features: ['F5', 'F7'],
    pairs: ['F5-F7'],
    tag: '[TARGET: M3 #18]',
    name: 'F5xF7: POS shift cash/NFC/credit + Cash In/Out -> Z-Report print & Dashboard reconciliation',
    async run() {
      const env = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        clockTime: '2026-11-15T12:00:00.000Z',
        seed: {
          creaticos_cash_sessions: {
            'sess-eod': { openedBy: 'admin@futunet.com.do', openedByUid: 'e2e-admin-1', status: 'open', initialCash: 500, salesCash: 0, salesCard: 0, salesNfc: 0, salesTransfer: 0, salesCredit: 0, transactionsCount: 0 }
          },
          creaticos_clients: {
            'cli-cr': { name: 'Cliente Turno', rnc: '131789452', creditDays: 15 }
          },
          creaticos_products: {
            'p-1': { name: 'Mouse Óptico', price: 100, tax: 18, isActive: true }
          }
        }
      });
      try {
        await openPosTab(env);
        const card = findPosProductCard(env, 'Mouse Óptico');
        assert.ok(card);

        // Cash sale: 2 units = 236
        env.click(card);
        env.click(card);
        await env.win.ERPBilling.checkoutPos('cash');
        env.fill('pos-cash-amount-received', '236');
        env.submit('pos-cash-payment-form');
        await env.flushPromises(8);

        // NFC sale: 1 unit = 118
        env.click(card);
        await env.win.ERPBilling.checkoutPos('nfc');
        env.fill('nfc-manual-reference', 'VERIFONE-1234');
        env.click('btn-nfc-tap-action');
        await env.flushPromises(8);

        // Credit sale: 3 units = 354
        env.click(card);
        env.click(card);
        env.click(card);
        env.fill('pos-client-search', 'Cliente Turno');
        env.click('#pos-client-autocomplete-list .autocomplete-item');
        const creditPromise = env.win.ERPBilling.checkoutPos('credit');
        await env.clickDialogConfirm();
        await creditPromise;
        await env.flushPromises(8);

        // Cash In 100 & Cash Out 50 (M3 #18)
        const moveBtn = env.$('#subtab-invoices-pos [data-erp-click*="CashMovement" i], #subtab-invoices-pos [id*="cash-movement"], #modal-cash-movement') ||
          findButtonByText(env, '#subtab-invoices-pos', /ingreso.*retiro|movimiento.*caja|entrada.*salida/i);
        const inBtn = !moveBtn ? findButtonByText(env, '#subtab-invoices-pos', /^(ingreso|entrada)/i) : null;
        const outBtn = !moveBtn ? findButtonByText(env, '#subtab-invoices-pos', /^(retiro|salida)/i) : null;
        assert.ok(moveBtn || (inBtn && outBtn), 'M3 #18: Cash In/Out movement control must exist in POS');

        const submitMovement = async (kind, amount, reason) => {
          const trigger = kind === 'in' ? (moveBtn || inBtn) : (moveBtn || outBtn);
          if (trigger && trigger.tagName === 'BUTTON') {
            env.click(trigger);
            await env.flushPromises();
          }
          const container = findActiveDialogOrModal(env) || env.$('#modal-cash-movement') || env.$('#subtab-invoices-pos');
          const rootSel = container.id ? `#${container.id}` : '.erp-action-dialog.is-open, .admin-modal.is-open';
          const typeSel = container.querySelector('#form-cash-movement-type, [name="cashMovementType"], select') ||
            findInputByLabel(env, rootSel, /tipo/i, 'select');
          const amtInput = container.querySelector('#form-cash-movement-amount, [name="cashMovementAmount"], input[type="number"]') ||
            findInputByLabel(env, rootSel, /monto|cantidad|importe/i, 'input[type="number"]');
          const reasonInput = container.querySelector('#form-cash-movement-reason, [name="cashMovementReason"]') ||
            findInputByLabel(env, rootSel, /motivo|razón|concepto|descrip/i, 'input[type="text"], input:not([type]), textarea');
          const moveForm = container.querySelector('#cash-movement-form, form');
          assert.ok(amtInput && (moveForm || container.querySelector('[data-dialog-confirm]')), 'Cash movement form inputs must exist');
          if (typeSel) {
            const pattern = kind === 'in' ? /^(in|ingreso|entrada)$/i : /^(out|retiro|salida)$/i;
            const opt = Array.from(typeSel.options || []).find(o => pattern.test(o.value.trim()) || pattern.test(o.textContent.trim()));
            env.select(typeSel, opt ? opt.value : kind);
          }
          env.fill(amtInput, String(amount));
          if (reasonInput) env.fill(reasonInput, reason);
          if (moveForm) env.submit(moveForm);
          else env.click(container.querySelector('[data-dialog-confirm]'));
          await env.flushPromises(6);
        };

        await submitMovement('in', 100, 'Sencillo');
        await submitMovement('out', 50, 'Mensajería');

        const printsBeforeClose = env.prints().length;
        env.click('pos-btn-cash-session');
        await env.flushPromises();
        assertMoneyEqual(env.$('cash-close-expected-cash').textContent, 786, 'Expected cash after In/Out');
        env.fill('form-cash-close-real', '786');
        env.submit('cash-close-form');
        await env.flushPromises(8);

        if (env.prints().length <= printsBeforeClose) {
          const zBtn = env.$('#modal-cash-close [data-erp-click*="ZReport" i], #subtab-invoices-sessions [data-erp-click*="ZReport" i], [data-erp-click*="printCashClose" i], [data-erp-click*="Corte" i]') ||
            findButtonByText(env, '#modal-cash-close, #subtab-invoices-sessions', /reporte z|corte de caja|imprimir cierre/i);
          assert.ok(zBtn, 'Z-Report print trigger must exist');
          env.click(zBtn);
          await waitForPrints(env, printsBeforeClose + 1, 10);
        }

        const lastPrint = env.prints()[env.prints().length - 1];
        const printText = [lastPrint.zReportText, lastPrint.invoiceText, lastPrint.kitchenHtml, lastPrint.bodyText].filter(Boolean).join('\n');
        assert.match(printText, /786\.00/, 'Z-Report must include 786.00 expected/counted cash');
        assert.match(printText, /354\.00/, 'Z-Report must include 354.00 salesCredit');

        env.select('dashboard-period-filter', 'month');
        env.win.ERPBilling.initDashboard();
        await env.flushPromises();
        assertMoneyEqual(env.$('stat-total-billed').textContent, 708, 'Dashboard billed');
        assertMoneyEqual(env.$('stat-total-paid').textContent, 354, 'Dashboard paid');
        assertMoneyEqual(env.$('stat-total-pending').textContent, 354, 'Dashboard pending');
        assertMoneyEqual(env.$('db-ops-cash').textContent, 236, 'Dashboard cash');
        assertMoneyEqual(env.$('db-ops-credit').textContent, 354, 'Dashboard credit');
      } finally {
        env.close();
      }
    }
  },
  {
    id: 'T3-15',
    tier: 3,
    feature: 'F6',
    features: ['F6', 'F7'],
    pairs: ['F6-F7'],
    tag: '[TARGET: M3 #16 & #19]',
    name: 'F6xF7: Multi-draft park & resume -> finalized invoice WhatsApp share & delivery_prepared log',
    async run() {
      const env = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        seed: {
          creaticos_clients: {
            'cli-a': { name: 'Cliente Alpha', rnc: '131789452', phone: '8095550199', email: 'alpha@test.do' },
            'cli-b': { name: 'Cliente Beta', rnc: '101010101', phone: '8095550200', email: 'beta@test.do' }
          }
        }
      });
      try {
        env.click('[data-erp-click*="openNewInvoiceForm"]');
        await env.flushPromises();

        const wf = env.win.ERPBillingWorkflows;
        const parkUiBtn = env.$('#invoice-form-buttons [data-erp-click*="parkDraft" i], #billing-draft-banner [data-erp-click*="parkDraft" i]') ||
          findButtonByText(env, '#invoice-form-buttons, #billing-draft-banner', /aparcar|nuevo borrador|lista.*borradores/i);
        const multiApi = wf.listDrafts || wf.parkDraft || wf.getDrafts;
        assert.ok(parkUiBtn || typeof multiApi === 'function', 'M3 #19: Multi-draft park/resume API or UI required');

        const parkDraft = async (label) => {
          const btn = env.$('#invoice-form-buttons [data-erp-click*="parkDraft" i], #billing-draft-banner [data-erp-click*="parkDraft" i]') ||
            findButtonByText(env, '#invoice-form-buttons, #billing-draft-banner', /aparcar|nuevo borrador/i);
          if (btn) {
            env.click(btn);
            await env.flushPromises();
            const dlg = findActiveDialogOrModal(env);
            if (dlg) {
              const inp = dlg.querySelector('input');
              if (inp) env.fill(inp, label);
              const confirm = dlg.querySelector('[data-dialog-confirm]');
              if (confirm) env.click(confirm);
            }
          } else if (typeof wf.parkDraft === 'function') {
            await wf.parkDraft(label);
          } else {
            await wf.saveDraftNow({ label, newSlot: true });
          }
          await env.flushPromises(5);
        };

        // Draft 1: Cliente Alpha (1000 + 18% = 1180)
        env.fill('form-invoice-client-name', 'Cliente Alpha');
        env.click('#client-autocomplete-dropdown .autocomplete-item:last-child');
        fillInvoiceRow(env, 0, { description: 'Servicio Alpha', price: 1000, qty: 1, taxPercent: 18 });
        await parkDraft('Draft Alpha');

        // Draft 2: Cliente Beta (500)
        env.win.ERPBilling.openNewInvoiceForm();
        await env.flushPromises();
        env.fill('form-invoice-client-name', 'Cliente Beta');
        env.click('#client-autocomplete-dropdown .autocomplete-item:last-child');
        fillInvoiceRow(env, 0, { description: 'Servicio Beta', price: 500, qty: 1, taxPercent: 0 });
        await parkDraft('Draft Beta');

        // Resume Draft 1
        if (typeof wf.listDrafts === 'function' || typeof wf.getDrafts === 'function') {
          const drafts = await (wf.listDrafts ? wf.listDrafts() : wf.getDrafts());
          assert.ok(drafts.length >= 2, 'Two independent drafts must exist');
          const d1 = drafts.find(d => d.data && d.data.clientName === 'Cliente Alpha');
          assert.ok(d1, 'Draft Alpha must exist');
          if (typeof wf.restoreDraft === 'function') await wf.restoreDraft(d1.id);
          else await wf.restoreLatestDraft(d1.id);
        } else {
          const listBtn = findButtonByText(env, '#invoice-form-buttons, #billing-draft-banner', /lista.*borradores|borradores/i);
          if (listBtn) env.click(listBtn);
          await env.flushPromises();
          const container = findActiveDialogOrModal(env) || env.$('billing-draft-banner');
          const rowA = Array.from(container.querySelectorAll('tr, li, div')).find(el => (el.textContent || '').includes('Cliente Alpha'));
          const restoreBtn = rowA && rowA.querySelector('button');
          assert.ok(restoreBtn, 'Draft Alpha restore trigger must exist');
          env.click(restoreBtn);
        }
        await env.flushPromises();
        assert.equal(env.$('form-invoice-client-name').value, 'Cliente Alpha');
        assertMoneyEqual(env.$('form-summary-total').textContent, 1180, 'Restored Draft 1 total');

        env.submit('invoice-editor-form');
        await env.flushPromises(8);

        const inv = env.dbDump('creaticos_invoices').find(i => i.invoiceNumber === 'CRE-1001');
        assert.ok(inv, 'CRE-1001 must be finalized');

        // Verify Draft 2 survived Draft 1 finalization
        if (typeof wf.listDrafts === 'function' || typeof wf.getDrafts === 'function') {
          const remaining = await (wf.listDrafts ? wf.listDrafts() : wf.getDrafts());
          assert.ok(remaining.some(d => d.data && d.data.clientName === 'Cliente Beta'), 'Draft 2 must survive Draft 1 finalization');
        }

        await env.win.ERPBilling.viewInvoice(inv.id);
        await env.win.ERPBillingWorkflows.openShareDialog(inv.id);
        await env.flushPromises(5);

        const waBtn = env.$('.erp-action-dialog [data-share-channel="whatsapp"]');
        assert.ok(waBtn, 'M3 #16: WhatsApp share button must open for finalized invoice');
        env.click(waBtn);
        await env.flushPromises(5);

        const waCall = env.openedUrls().find(u => u.url.includes('wa.me'));
        assert.ok(waCall, 'WhatsApp URL must open');
        assert.match(waCall.url, /8095550199/, 'WhatsApp URL must prefill client phone');
        assert.match(decodeURIComponent(waCall.url), /CRE-1001/, 'WhatsApp message must mention CRE-1001');

        const events = env.dbDump('creaticos_document_events');
        assert.ok(events.some(e => e.documentId === inv.id && e.action === 'delivery_prepared'));
      } finally {
        env.close();
      }
    }
  },
  {
    id: 'T3-16',
    tier: 3,
    feature: 'F7',
    features: ['F7', 'F8'],
    pairs: ['F7-F8'],
    tag: '[BASELINE][TARGET: M1 #2 & #4 & #6]',
    name: 'F7xF8: Superadmin tenant-scoped dashboard, 606/607, Futunet PDF branding, and static CSP audit',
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
      const env = await createBillingEnvironment({
        companyCode: 'FUTUNETSRL',
        clockTime: '2026-11-15T12:00:00.000Z',
        user: superadmin,
        userData: superadmin,
        withBootstrap: true,
        seedOtherTenantSettings: true,
        seed: {
          creaticos_invoices: {
            'cr-inv': {
              docType: 'invoice',
              type: 'invoice',
              companyCode: 'CREATICOS',
              invoiceNumber: 'CRE-1001',
              ncfType: 'B01',
              ncf: 'B0100000001',
              clientRnc: '131789452',
              clientName: 'Cliente Creaticos',
              date: '2026-11-10',
              total: 1180,
              paidAmount: 1180,
              status: 'paid',
              items: [{ description: 'X', price: 1180, qty: 1, tax: 0, total: 1180 }],
              updatedAt: new Date('2026-11-10T10:00:00.000Z')
            }
          },
          futunet_invoices: {
            'fu-inv': {
              docType: 'invoice',
              type: 'invoice',
              companyCode: 'FUTUNETSRL',
              invoiceNumber: 'FUT-2001',
              ncfType: 'B01',
              ncf: 'B0100000002',
              clientRnc: '131789452',
              clientName: 'Cliente Futunet',
              date: '2026-11-12',
              subtotal: 2000,
              taxableAmount: 2000,
              itbis: 360,
              total: 2360,
              paidAmount: 2360,
              status: 'paid',
              items: [{ description: 'Equipo Red', price: 2000, qty: 1, tax: 360, total: 2360 }],
              updatedAt: new Date('2026-11-12T10:00:00.000Z')
            }
          },
          creaticos_purchases: {
            'cr-p': {
              companyCode: 'CREATICOS',
              supplierRnc: '131789452',
              ncf: 'B0100000080',
              date: '2026-11-10',
              dueDate: '2026-11-25',
              expenseType: '02',
              goodsAmount: 500,
              servicesAmount: 0,
              subtotal: 500,
              itbis: 90,
              total: 590,
              paymentMethod: '04'
            }
          },
          futunet_purchases: {
            'fu-p': {
              companyCode: 'FUTUNETSRL',
              supplierRnc: '131789452',
              ncf: 'B0100000090',
              date: '2026-11-11',
              dueDate: '2026-11-26',
              expenseType: '02',
              goodsAmount: 1000,
              servicesAmount: 0,
              subtotal: 1000,
              itbis: 180,
              total: 1180,
              paymentMethod: '04'
            }
          }
        }
      });
      try {
        env.select('dashboard-period-filter', 'month');
        env.win.ERPBilling.initDashboard();
        await env.flushPromises();
        assertMoneyEqual(env.$('stat-total-billed').textContent, 2360, 'Futunet dashboard billed must exclude Creaticos');

        env.fill('fiscal-report-period', '2026-11');
        await env.win.ERPBilling.exportDGII607ToCSV();
        await env.flushPromises(8);

        env.win.ERPBilling.switchPanel('purchases');
        env.fill('purchase-fiscal-period', '2026-11');
        await env.win.ERPExtensions.export606();
        await env.flushPromises(8);

        const dls = env.downloads();
        const dl607 = dls.find(d => d.filename === 'DGII_F_607_132702077_202611.TXT');
        const dl606 = dls.find(d => d.filename === 'DGII_F_606_132702077_202611.TXT');
        assert.ok(dl607, '607 file for Futunet RNC 132702077 must download');
        assert.ok(dl606, '606 file for Futunet RNC 132702077 must download');
        assert.match(dl607.text, /B0100000002/);
        assert.doesNotMatch(dl607.text, /B0100000001/);
        assert.match(dl606.text, /B0100000090/);
        assert.doesNotMatch(dl606.text, /B0100000080/);

        await env.win.ERPBilling.viewInvoice('fu-inv');
        await env.flushPromises();
        assert.equal(env.$('view-company-name').textContent.trim(), 'Futunet');
        assert.equal(env.$('view-company-slogan').textContent.trim(), 'La Tecnología del Futuro');
        await env.win.ERPBilling.downloadInvoicePDF();
        await env.flushPromises(5);
        assert.equal(env.pdfs()[0].filename, 'Factura_FUT-2001.pdf');

        const audit = runFullCspAudit(PROJECT_ROOT);
        assert.equal(audit.srcHtml.inlineScripts.length, 0);
        assert.equal(audit.srcHtml.inlineEventHandlers.length, 0);
        assert.equal(audit.srcHtml.panitasReferences.length, 0);
        assert.deepEqual(audit.panitasDrift['js/auth-guard.js'], []);
        assert.deepEqual(audit.panitasDrift['js/facturacion.js'], []);
        assert.deepEqual(audit.panitasDrift['facturacion.html'], []);
      } finally {
        env.close();
      }
    }
  }
];
