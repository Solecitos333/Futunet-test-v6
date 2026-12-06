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
    id: 'T4-01',
    tier: 4,
    feature: 'F1',
    features: ['F1', 'F2', 'F3', 'F6', 'F7'],
    tag: '[TARGET: M2 #12][TARGET: M3 #17]',
    name: 'CREATICOS B2B lifecycle: quote -> public share/accept -> B01 invoice -> partial & split payments -> statement PDF & 607',
    async run() {
      const env = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        clockTime: '2026-11-15T12:00:00.000Z',
        seed: {
          creaticos_clients: {
            'cli-b2b': { name: 'Constructora Caribe SRL', rnc: '131789452', phone: '809-555-2020', email: 'pagos@caribe.do', address: 'Av. Winston Churchill' }
          },
          creaticos_products: {
            'srv-arq': { name: 'Diseño Arquitectónico', price: 10000, cost: 4000, tax: 18, isActive: true }
          },
          creaticos_cash_sessions: {
            'sess-b2b': { openedBy: 'admin@futunet.com.do', openedByUid: 'e2e-admin-1', status: 'open', initialCash: 1000, salesCash: 0, salesTransfer: 0, transactionsCount: 0 }
          }
        }
      });
      try {
        // 1. Create Quote with auto-calculated dueDate from payment terms (M2 #12)
        env.click('[data-erp-click*="openNewInvoiceForm"]');
        await env.flushPromises();

        env.select('form-invoice-doc-type', 'quote');
        env.fill('form-invoice-client-name', 'Constructora Caribe');
        const cliItem = env.$('#client-autocomplete-dropdown .autocomplete-item:last-child');
        assert.ok(cliItem, 'Client autocomplete item must render');
        env.click(cliItem);

        env.fill('form-invoice-date', '2026-11-15');
        env.select('form-invoice-payment-terms', '30 días');
        await env.flushPromises();
        assert.equal(env.$('form-invoice-due-date').value, '2026-12-15', 'M2 #12: dueDate must auto-calculate to 2026-12-15');

        const prodSearch = env.$('#invoice-form-items-body tr .row-product-search');
        env.fill(prodSearch, 'Diseño Arquitectónico');
        const prodItem = env.$('#invoice-form-items-body tr .row-autocomplete-list .autocomplete-item');
        assert.ok(prodItem, 'Product autocomplete item must render');
        env.click(prodItem);
        env.fill(env.$('#invoice-form-items-body tr .row-qty'), '2');

        assertMoneyEqual(env.$('form-summary-subtotal').textContent, 20000, 'Quote subtotal');
        assertMoneyEqual(env.$('form-summary-itbis').textContent, 3600, 'Quote ITBIS');
        assertMoneyEqual(env.$('form-summary-total').textContent, 23600, 'Quote total');

        env.submit('invoice-editor-form');
        await env.flushPromises(8);

        const quote = env.dbDump('creaticos_invoices').find(d => d.invoiceNumber === 'COT-1001');
        assert.ok(quote, 'Quote COT-1001 must exist');

        // 2. Share public quote link and sync customer acceptance
        await env.win.ERPBillingWorkflows.load();
        await env.win.ERPBillingWorkflows.openShareDialog(quote.id);
        await env.flushPromises(5);

        const links = env.dbDump('public_quote_links');
        assert.equal(links.length, 1);
        assert.match(links[0].id, /^[a-f0-9]{48}$/);
        assert.equal(env.dbGet('creaticos_invoices', quote.id).workflowStatus, 'sent');

        const dlgClose = env.$('.erp-action-dialog [data-close-dialog]');
        if (dlgClose) env.click(dlgClose);

        await env.firestore.db.collection('public_quote_links').doc(links[0].id).update({
          responseStatus: 'accepted',
          signerName: 'Ing. Morales',
          responseNote: 'Aprobado'
        });
        await env.win.ERPBillingWorkflows.load();
        await env.flushPromises(5);

        assert.equal(env.dbGet('creaticos_invoices', quote.id).workflowStatus, 'accepted');
        assert.ok(env.dbDump('creaticos_document_events').some(e => e.documentId === quote.id && e.action === 'quote_accepted'));

        // 3. Convert quote to fiscal B01 invoice CRE-1001
        env.win.ERPBilling.convertQuoteFromList(quote.id);
        await env.flushPromises();
        env.select('form-invoice-ncf-type', 'B01');
        env.submit('invoice-editor-form');
        await env.flushPromises(8);

        const convertedQuote = env.dbGet('creaticos_invoices', quote.id);
        assert.equal(convertedQuote.status, 'converted');
        const inv = env.dbGet('creaticos_invoices', convertedQuote.convertedTo);
        assert.ok(inv, 'Converted invoice CRE-1001 must exist');
        assert.equal(inv.invoiceNumber, 'CRE-1001');
        assert.equal(inv.ncf, 'B0100000001');
        assert.equal(inv.sourceDocumentId, quote.id);

        // 4. Partial Transferencia payment (10,000)
        await env.win.ERPBilling.viewInvoice(inv.id);
        env.click('btn-view-register-payment');
        env.fill('form-payment-amount', '10000');
        env.select('form-payment-method', 'Transferencia');
        env.fill('form-payment-notes', 'REF-B2B-1');
        env.submit('payment-register-form');
        await env.flushPromises(8);

        assert.equal(env.dbGet('creaticos_invoices', inv.id).status, 'partial');
        assertMoneyEqual(env.$('view-summary-balance').textContent, 13600, 'Remaining balance after partial transfer');

        // 5. Split payment for remaining 13,600 (Efectivo 3,600 + Transferencia 10,000) [TARGET: M3 #17]
        env.click('btn-view-register-payment');
        await env.flushPromises();
        const methodSelect = env.$('form-payment-method');
        const splitOpt = Array.from(methodSelect.options).find(o => /mixto|dividido|combinado|split/i.test(o.value) || /mixto|dividido|combinado|split/i.test(o.textContent));
        const splitToggle = env.$('#modal-payment [data-payment-split], #modal-payment [id*="split"], #modal-payment [name*="split"]') ||
          findButtonByText(env, '#modal-payment', /mixto|dividido|combinado|split/i);
        assert.ok(splitOpt || splitToggle, 'M3 #17: Payment modal must expose split/mixed payment');

        if (splitOpt) env.select(methodSelect, splitOpt.value);
        else if (splitToggle.type === 'checkbox') env.check(splitToggle, true);
        else env.click(splitToggle);
        await env.flushPromises();

        const cashInput = env.$('#modal-payment [data-split-method="Efectivo" i], #modal-payment input[id*="split-cash"], #modal-payment input[id*="efectivo"]') ||
          findInputByLabel(env, '#modal-payment', /efectivo/i, 'input[type="number"]');
        const trfInput = env.$('#modal-payment [data-split-method="Transferencia" i], #modal-payment input[id*="split-transfer"], #modal-payment input[id*="transferencia"]') ||
          findInputByLabel(env, '#modal-payment', /transferencia/i, 'input[type="number"]');
        if (cashInput && trfInput) {
          env.fill(cashInput, '3600');
          env.fill(trfInput, '10000');
        } else {
          const splitSelects = env.$$('#modal-payment [data-split-row] select, #modal-payment .split-payment-row select');
          const splitAmounts = env.$$('#modal-payment [data-split-row] input[type="number"], #modal-payment .split-payment-row input[type="number"]');
          assert.ok(splitSelects.length >= 2 && splitAmounts.length >= 2, 'Split payment inputs must render');
          const cashOption = Array.from(splitSelects[0].options).find(o => /efectivo/i.test(o.value) || /efectivo/i.test(o.textContent));
          const trfOption = Array.from(splitSelects[1].options).find(o => /transfer/i.test(o.value) || /transfer/i.test(o.textContent));
          if (cashOption) env.select(splitSelects[0], cashOption.value);
          if (trfOption) env.select(splitSelects[1], trfOption.value);
          env.fill(splitAmounts[0], '3600');
          env.fill(splitAmounts[1], '10000');
        }
        env.submit('payment-register-form');
        await env.flushPromises(8);

        assert.equal(env.dbGet('creaticos_invoices', inv.id).status, 'paid');
        assert.equal(env.dbDump('creaticos_payments').length, 3);
        const sess = env.dbGet('creaticos_cash_sessions', 'sess-b2b');
        assert.equal(sess.salesCash, 3600);
        assert.equal(sess.salesTransfer, 20000);
        assert.ok(env.dbGet('creaticos_ncf_registry', 'B0100000001'));

        // 6. Client statement PDF & DGII 607
        env.win.ERPBillingWorkflows.openStatementDialog();
        await env.flushPromises();
        const stForm = env.$('.erp-action-dialog form');
        env.select(stForm.querySelector('#statement-client'), 'cli-b2b');
        env.submit(stForm);
        await env.flushPromises(8);

        const stPdf = env.pdfs().find(p => /Estado_de_cuenta_Constructora_Caribe_SRL/.test(p.filename));
        assert.ok(stPdf, 'Client statement PDF must be generated');
        assert.match(stPdf.text, /23,600\.00/);
        assert.match(stPdf.text, /0\.00/);

        env.fill('fiscal-report-period', '2026-11');
        env.click('[data-erp-click*="exportDGII607ToCSV"]');
        await env.flushPromises(8);
        const dl607 = env.downloads().find(d => d.filename === 'DGII_F_607_133736691_202611.TXT');
        assert.ok(dl607, '607 TXT must download');
        const lines = dl607.text.trim().split(/\r?\n/);
        assert.equal(lines[0], '607|133736691|202611|1');
        assert.match(lines[1], /^131789452\|1\|B0100000001\|/);
        assert.match(lines[1], /3600\.00/);
        assert.match(lines[1], /20000\.00/);
      } finally {
        env.close();
      }
    }
  },
  {
    id: 'T4-02',
    tier: 4,
    feature: 'F5',
    features: ['F2', 'F3', 'F5', 'F7'],
    tag: '[TARGET: M3 #17 & #18]',
    name: 'CREATICOS POS shift: open cash, cash in/out, cash/transfer/NFC/credit sales, Z-Report close & dashboard reconciliation',
    async run() {
      const env = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        clockTime: '2026-11-15T12:00:00.000Z',
        seed: {
          creaticos_clients: {
            'cli-pos': { name: 'Taller Méndez SRL', rnc: '131789452', creditDays: 30 }
          },
          creaticos_products: {
            'p-cab': { name: 'Cable Cat6', price: 500, tax: 18, isActive: true }
          }
        }
      });
      try {
        await openPosTab(env);

        // 1. Open cash session with 2000
        env.click('pos-btn-cash-session');
        env.fill('form-cash-open-amount', '2000');
        env.submit('cash-open-form');
        await env.flushPromises(8);
        assert.match(env.$('pos-cash-session-status').textContent, /Caja abierta/i);

        // 2. Cash In 500 & Cash Out 200 (M3 #18)
        const moveBtn = env.$('#subtab-invoices-pos [data-erp-click*="CashMovement" i], #subtab-invoices-pos [id*="cash-movement"], #modal-cash-movement') ||
          findButtonByText(env, '#subtab-invoices-pos', /ingreso.*retiro|movimiento.*caja|entrada.*salida/i);
        const inBtn = !moveBtn ? findButtonByText(env, '#subtab-invoices-pos', /^(ingreso|entrada)/i) : null;
        const outBtn = !moveBtn ? findButtonByText(env, '#subtab-invoices-pos', /^(retiro|salida)/i) : null;
        assert.ok(moveBtn || (inBtn && outBtn), 'M3 #18: POS must expose Cash In/Out control');

        const submitMove = async (kind, amount, reason) => {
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

        await submitMove('in', 500, 'Fondo adicional');
        await submitMove('out', 200, 'Mensajería');

        const card = findPosProductCard(env, 'Cable Cat6');
        assert.ok(card);

        // 3. Sale 1: Cash + direct qty (2) + POS discount (10%) -> 900 + 162 = 1062
        env.click(card);
        const qtyInput = env.$('#pos-cart-items-list input[type="number"]');
        assert.ok(qtyInput, 'M3 #17: POS cart must support direct qty input');
        env.fill(qtyInput, '2');
        const discInput = env.$('#pos-discount-pct, #subtab-invoices-pos [id*="pos-discount"]') ||
          findInputByLabel(env, '#subtab-invoices-pos', /descuento/i, 'input[type="number"]');
        assert.ok(discInput, 'M3 #17: POS must expose discount control');
        env.fill(discInput, '10');
        assertMoneyEqual(env.$('pos-total-grand').textContent, 1062, 'Sale 1 discounted total');

        await env.win.ERPBilling.checkoutPos('cash');
        env.fill('pos-cash-amount-received', '1500');
        assertMoneyEqual(env.$('pos-cash-change-due').textContent, 438, 'Sale 1 change');
        env.submit('pos-cash-payment-form');
        await env.flushPromises(8);
        await waitForPrints(env, 1, 20);

        // 4. Sale 2: Transferencia (590, B02)
        env.click(card);
        env.select('pos-ncf-type', 'B02');
        const trfBtn = env.$('#subtab-invoices-pos [data-erp-click*="checkoutPos(\'transfer\')"]') ||
          findButtonByText(env, '#subtab-invoices-pos', /transferencia/i);
        assert.ok(trfBtn, 'M3 #17: POS must expose Transferencia button');
        env.click(trfBtn);
        await env.flushPromises(8);

        // 5. Sale 3: NFC (590)
        env.click(card);
        await env.win.ERPBilling.checkoutPos('nfc');
        env.fill('nfc-manual-reference', 'VERIFONE-8812');
        env.click('btn-nfc-tap-action');
        await env.flushPromises(8);

        // 6. Sale 4: POS Credit with Taller Méndez (B01, 30 días -> 2026-12-15)
        env.click(card);
        env.fill('pos-client-search', 'Taller Méndez');
        env.click('#pos-client-autocomplete-list .autocomplete-item');
        env.select('pos-ncf-type', 'B01');
        const creditPromise = env.win.ERPBilling.checkoutPos('credit');
        await env.clickDialogConfirm();
        await creditPromise;
        await env.flushPromises(8);

        // 7. Close cash session & Z-Report
        const printsBeforeClose = env.prints().length;
        env.click('pos-btn-cash-session');
        await env.flushPromises();
        assertMoneyEqual(env.$('cash-close-expected-cash').textContent, 3362, 'Expected cash (2000+1062+500-200)');
        env.fill('form-cash-close-real', '3362');
        env.submit('cash-close-form');
        await env.flushPromises(8);

        if (env.prints().length <= printsBeforeClose) {
          const zBtn = env.$('#modal-cash-close [data-erp-click*="ZReport" i], #subtab-invoices-sessions [data-erp-click*="ZReport" i], [data-erp-click*="printCashClose" i], [data-erp-click*="Corte" i]') ||
            findButtonByText(env, '#modal-cash-close, #subtab-invoices-sessions', /reporte z|corte de caja|imprimir cierre/i);
          assert.ok(zBtn, 'Z-Report print trigger must exist');
          env.click(zBtn);
          await waitForPrints(env, printsBeforeClose + 1, 10);
        }

        const sess = env.dbDump('creaticos_cash_sessions')[0];
        assert.equal(sess.status, 'closed');
        assert.equal(sess.difference, 0);
        assert.equal(sess.salesCash, 1062);
        assert.equal(sess.salesTransfer, 590);
        assert.equal(sess.salesNfc, 590);
        assert.equal(sess.salesCredit, 590);
        assert.ok(env.dbGet('creaticos_ncf_registry', 'B0100000001'));
        assert.ok(env.dbGet('creaticos_ncf_registry', 'B0200000001'));

        const zPrint = env.prints()[env.prints().length - 1];
        const zText = [zPrint.zReportText, zPrint.invoiceText, zPrint.kitchenHtml, zPrint.bodyText].filter(Boolean).join('\n');
        assert.match(zText, /3,362\.00/);
        assert.match(zText, /590\.00/);

        // 8. Dashboard reconciliation
        env.select('dashboard-period-filter', 'month');
        env.win.ERPBilling.initDashboard();
        await env.flushPromises();
        assertMoneyEqual(env.$('stat-total-billed').textContent, 2832, 'Dashboard total billed');
        assertMoneyEqual(env.$('stat-total-paid').textContent, 2242, 'Dashboard total paid');
        assertMoneyEqual(env.$('db-ops-cash').textContent, 1062, 'Dashboard cash');
        assertMoneyEqual(env.$('db-ops-card').textContent, 590, 'Dashboard card/NFC');
        assertMoneyEqual(env.$('db-ops-transfer').textContent, 590, 'Dashboard transfer');
        assertMoneyEqual(env.$('db-ops-credit').textContent, 590, 'Dashboard credit');
      } finally {
        env.close();
      }
    }
  },
  {
    id: 'T4-03',
    tier: 4,
    feature: 'F4',
    features: ['F1', 'F2', 'F4', 'F6', 'F7'],
    tag: '[TARGET: M3 #15]',
    name: 'FUTUNETSRL multi-rate ITBIS (18%/16%/0%) catalog creation, billing, credit note B04 restock, and 608 cancellation',
    async run() {
      const env = await createBillingEnvironment({
        companyCode: 'FUTUNETSRL',
        clockTime: '2026-11-15T12:00:00.000Z',
        seed: {
          futunet_clients: {
            'cli-f1': { name: 'Distribuidora Cibao SRL', rnc: '101010101' }
          }
        }
      });
      try {
        // 1. Create 3 Futunet products with 18%, 16%, and 0% ITBIS
        env.win.ERPBilling.switchPanel('products');
        env.click('subtab-btn-products-form');
        await env.flushPromises();
        const taxGroupF = env.$('form-product-tax-group');
        assert.ok(taxGroupF && !taxGroupF.hidden && taxGroupF.style.display !== 'none' && !taxGroupF.classList.contains('u-hidden'), 'M3 #15: form-product-tax-group must be visible for Futunet');

        const createProd = async (name, price, cost, stock, tax) => {
          env.click('subtab-btn-products-form');
          await env.flushPromises();
          env.fill('form-product-name', name);
          env.fill('form-product-price', String(price));
          env.fill('form-product-cost', String(cost));
          env.fill('form-product-stock', String(stock));
          env.select('form-product-tax', String(tax));
          env.submit('product-editor-form');
          await env.flushPromises(8);
        };

        await createProd('Router Fibra', 2000, 1200, 10, 18);
        await createProd('Café Corporativo', 500, 300, 20, 16);
        await createProd('Manual Técnico Exento', 300, 100, 15, 0);

        const prods = env.dbDump('products');
        assert.equal(prods.length, 3);
        const pRouter = prods.find(p => (p.title || p.name) === 'Router Fibra');
        const pCafe = prods.find(p => (p.title || p.name) === 'Café Corporativo');
        const pManual = prods.find(p => (p.title || p.name) === 'Manual Técnico Exento');

        // 2. Invoice FUT-1001 with mixed 18%, 16%, 0% rows
        env.click('[data-erp-click*="openNewInvoiceForm"]');
        await env.flushPromises();
        env.fill('form-invoice-client-name', 'Distribuidora Cibao');
        env.click('#client-autocomplete-dropdown .autocomplete-item:last-child');
        env.select('form-invoice-ncf-type', 'B01');
        env.click('[data-erp-click*="addInvoiceFormItemRow"]');
        env.click('[data-erp-click*="addInvoiceFormItemRow"]');

        const rows = env.$$('#invoice-form-items-body tr');
        const itemsSpec = [
          { prod: pRouter, title: 'Router Fibra', price: 2000, rate: '18' },
          { prod: pCafe, title: 'Café Corporativo', price: 500, rate: '16' },
          { prod: pManual, title: 'Manual Técnico Exento', price: 300, rate: '0' }
        ];
        itemsSpec.forEach((spec, idx) => {
          const row = rows[idx];
          const rateSelect = row.querySelector('select.row-tax-rate, select[data-tax-rate], select[aria-label*="ITBIS"]');
          assert.ok(rateSelect, `Row ${idx + 1} must expose per-row ITBIS selector`);
          env.select(rateSelect, spec.rate);
          fillInvoiceRow(env, idx, {
            productId: `futunet_${spec.prod.id}`,
            description: spec.title,
            price: spec.price,
            qty: 1,
            taxPercent: Number(spec.rate)
          });
        });

        assertMoneyEqual(env.$('form-summary-subtotal').textContent, 2800, 'Mixed ITBIS subtotal');
        assertMoneyEqual(env.$('form-summary-itbis').textContent, 440, 'Mixed ITBIS (360+80+0)');
        assertMoneyEqual(env.$('form-summary-total').textContent, 3240, 'Mixed ITBIS total');

        env.submit('invoice-editor-form');
        await env.flushPromises(8);

        assert.equal(env.dbGet('products', pRouter.id).stock, 9);
        assert.equal(env.dbGet('products', pCafe.id).stock, 19);
        assert.equal(env.dbGet('products', pManual.id).stock, 14);

        // 3. Create FUT-1002 (B02) and cancel it (code 02) -> restocks Router Fibra 7 -> 9
        env.click('[data-erp-click*="openNewInvoiceForm"]');
        await env.flushPromises();
        env.fill('form-invoice-client-name', 'Consumidor');
        env.select('form-invoice-ncf-type', 'B02');
        fillInvoiceRow(env, 0, {
          productId: `futunet_${pRouter.id}`,
          description: 'Router Fibra',
          price: 2000,
          qty: 2,
          taxPercent: 18
        });
        env.submit('invoice-editor-form');
        await env.flushPromises(8);
        assert.equal(env.dbGet('products', pRouter.id).stock, 7);

        const inv1002 = env.dbDump('futunet_invoices').find(i => i.invoiceNumber === 'FUT-1002');
        const cancelPromise = env.win.ERPBilling.cancelInvoice(inv1002.id, 'FUT-1002');
        await env.clickDialogConfirm();
        await env.clickDialogConfirm('02');
        await cancelPromise;
        await env.flushPromises(6);
        assert.equal(env.dbGet('products', pRouter.id).stock, 9);
        assert.equal(env.dbGet('futunet_invoices', inv1002.id).status, 'cancelled');

        // 4. Pay FUT-1001 in full, then issue full B04 Credit Note with refund + restock
        const inv1001 = env.dbDump('futunet_invoices').find(i => i.invoiceNumber === 'FUT-1001');
        env.win.ERPBilling.openRegisterPaymentFromList(inv1001.id);
        env.fill('form-payment-amount', '3240');
        env.select('form-payment-method', 'Transferencia');
        env.submit('payment-register-form');
        await env.flushPromises(8);

        env.win.ERPBilling.openFiscalAdjustment(inv1001.id);
        env.select('fiscal-adjustment-type', 'credit_note');
        env.fill('fiscal-adjustment-amount', '3240');
        env.select('fiscal-adjustment-resolution', 'refund');
        env.select('fiscal-refund-method', 'Transferencia');
        env.check('fiscal-adjustment-restock', true);
        env.fill('fiscal-adjustment-reason', 'Devolución de pedido');
        env.submit('fiscal-adjustment-form');
        await env.flushPromises(8);

        assert.equal(env.dbGet('products', pRouter.id).stock, 10);
        assert.equal(env.dbGet('products', pCafe.id).stock, 20);
        assert.equal(env.dbGet('products', pManual.id).stock, 15);
        assert.equal(env.dbGet('futunet_invoices', inv1001.id).status, 'credited');
        assert.equal(env.dbDump('futunet_refunds')[0].amount, 3240);

        const nc = env.dbDump('futunet_invoices').find(d => d.docType === 'credit_note');
        await env.win.ERPBilling.viewInvoice(nc.id);
        assert.equal(env.$('view-invoice-modified-ncf').textContent.trim(), 'B0100000001');
        await env.win.ERPBilling.downloadInvoicePDF();
        await env.flushPromises(5);
        assert.equal(env.pdfs()[0].filename, 'Nota_Credito_NC-B0400000001.pdf');

        env.fill('fiscal-report-period', '2026-11');
        await env.win.ERPBilling.exportDGII608();
        await env.flushPromises(8);
        const dl608 = env.downloads().find(d => d.filename === 'DGII_F_608_132702077_202611.TXT');
        assert.ok(dl608, '608 file must download');
        assert.match(dl608.text, /^608\|132702077\|202611\|1/);
        assert.match(dl608.text, /B0200000001\|20261115\|02/);
        assert.equal(env.dbDump('creaticos_invoices').length, 0);
      } finally {
        env.close();
      }
    }
  },
  {
    id: 'T4-04',
    tier: 4,
    feature: 'F6',
    features: ['F1', 'F2', 'F6', 'F7'],
    tag: '[TARGET: M3 #16 & #19]',
    name: 'CREATICOS operator: RNC lookup autofill -> client quick-action invoice -> park/resume 2 drafts -> finalized share',
    async run() {
      const op = operatorUser('CREATICOS');
      const env = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        user: op,
        userData: op,
        clockTime: '2026-11-15T12:00:00.000Z'
      });
      try {
        env.doubles.setFetchRoute('/api/rnc/consulta', {
          status: 200,
          json: {
            nombre_razon_social: 'INVERSIONES DEL SUR SRL',
            nombre_comercial: 'SUR',
            cedula_rnc: '132702077'
          }
        });

        // 1. Operator RNC lookup on client form & save client
        env.win.ERPBilling.switchPanel('clients');
        env.click('subtab-btn-clients-form');
        await env.flushPromises();

        env.fill('form-client-rnc', '132702077');
        env.click('#panel-clients [data-rnc-lookup]');
        await env.flushPromises(6);

        assert.equal(env.fetchCalls().length, 1);
        assert.equal(env.fetchCalls()[0].headers.Authorization, 'Bearer e2e-operator-token');
        assert.equal(env.fetchCalls()[0].headers['X-Company-Code'], 'CREATICOS');
        assert.equal(env.$('form-client-name').value, 'INVERSIONES DEL SUR SRL (SUR)');

        env.fill('form-client-phone', '809-555-7788');
        env.fill('form-client-email', 'compras@sur.do');
        env.submit('client-editor-form');
        await env.flushPromises(8);

        const cli = env.dbDump('creaticos_clients')[0];
        assert.ok(cli, 'Client must be saved');

        // 2. Quick action Nueva Factura -> park Draft 1
        let quickBtn = env.$('#clients-table-body [data-erp-click*="Invoice"], #clients-table-body [data-erp-click*="Factura"], #clients-table-body button[title*="Factura"]');
        if (!quickBtn) {
          await env.win.ERPBilling.viewClientProfile(cli.id);
          quickBtn = env.$('#panel-client-profile [data-erp-click*="Invoice"], #panel-client-profile [data-erp-click*="Factura"], #panel-client-profile button[title*="Factura"]') ||
            findButtonByText(env, '#panel-client-profile', /nueva factura/i);
        }
        assert.ok(quickBtn, 'M3 #19: Quick action Nueva Factura must exist');
        env.click(quickBtn);
        await env.flushPromises();
        assert.equal(env.$('form-invoice-client-id').value, cli.id);

        const wf = env.win.ERPBillingWorkflows;
        const parkUiBtn = env.$('#invoice-form-buttons [data-erp-click*="parkDraft" i], #billing-draft-banner [data-erp-click*="parkDraft" i]') ||
          findButtonByText(env, '#invoice-form-buttons, #billing-draft-banner', /aparcar|nuevo borrador|lista.*borradores/i);
        const multiApi = wf.listDrafts || wf.parkDraft || wf.getDrafts;
        assert.ok(parkUiBtn || typeof multiApi === 'function', 'M3 #19: Multi-draft support required');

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

        fillInvoiceRow(env, 0, { description: 'Diseño Branding', price: 5000, qty: 1, taxPercent: 18 });
        await parkDraft('Borrador Sur');

        // 3. Park Draft 2
        env.win.ERPBilling.openNewInvoiceForm();
        await env.flushPromises();
        env.fill('form-invoice-client-name', 'Cliente Temporal B');
        fillInvoiceRow(env, 0, { description: 'Consultoría', price: 2500, qty: 1, taxPercent: 0 });
        await parkDraft('Borrador Temporal');

        // 4. Restore Draft 1, select B01, submit CRE-1001
        if (typeof wf.listDrafts === 'function' || typeof wf.getDrafts === 'function') {
          const drafts = await (wf.listDrafts ? wf.listDrafts() : wf.getDrafts());
          const d1 = drafts.find(d => d.data && /INVERSIONES DEL SUR/.test(d.data.clientName || ''));
          assert.ok(d1, 'Draft 1 must be listed');
          if (typeof wf.restoreDraft === 'function') await wf.restoreDraft(d1.id);
          else await wf.restoreLatestDraft(d1.id);
        } else {
          const listBtn = findButtonByText(env, '#invoice-form-buttons, #billing-draft-banner', /lista.*borradores|borradores/i);
          if (listBtn) env.click(listBtn);
          await env.flushPromises();
          const container = findActiveDialogOrModal(env) || env.$('billing-draft-banner');
          const row1 = Array.from(container.querySelectorAll('tr, li, div')).find(el => (el.textContent || '').includes('INVERSIONES DEL SUR'));
          const restoreBtn = row1 && row1.querySelector('button');
          assert.ok(restoreBtn, 'Draft 1 restore button must exist');
          env.click(restoreBtn);
        }
        await env.flushPromises();
        env.select('form-invoice-ncf-type', 'B01');
        env.submit('invoice-editor-form');
        await env.flushPromises(8);

        const inv = env.dbDump('creaticos_invoices').find(i => i.invoiceNumber === 'CRE-1001');
        assert.ok(inv, 'CRE-1001 must be saved');
        assert.equal(inv.total, 5900);

        if (typeof wf.listDrafts === 'function' || typeof wf.getDrafts === 'function') {
          const draftsAfter = await (wf.listDrafts ? wf.listDrafts() : wf.getDrafts());
          assert.ok(draftsAfter.some(d => d.data && d.data.clientName === 'Cliente Temporal B'), 'Draft 2 must survive Draft 1 submission');
        }

        // 5. Finalized invoice share (WhatsApp, Email, Copy) [TARGET: M3 #16]
        await env.win.ERPBillingWorkflows.openShareDialog(inv.id);
        await env.flushPromises(5);
        env.click('.erp-action-dialog [data-share-channel="whatsapp"]');
        env.click('.erp-action-dialog [data-share-channel="email"]');
        env.click('.erp-action-dialog [data-share-channel="copy"]');
        await env.flushPromises(5);

        assert.ok(env.openedUrls().some(u => u.url.includes('wa.me') && u.url.includes('8095557788')));
        assert.ok(env.openedUrls().some(u => u.url.startsWith('mailto:compras%40sur.do')));
        assert.ok(env.copiedTexts().length >= 1);
        assert.ok(env.dbDump('creaticos_document_events').some(e => e.documentId === inv.id && e.action === 'delivery_prepared'));
      } finally {
        env.close();
      }
    }
  },
  {
    id: 'T4-05',
    tier: 4,
    feature: 'F8',
    features: ['F2', 'F3', 'F5', 'F7', 'F8'],
    tag: '[TARGET: M3 #18]',
    name: 'FUTUNETSRL operator RBAC + tenant isolation + cash-guard enforcement + admin receivables/606/607 + superadmin switch',
    async run() {
      const op = operatorUser('FUTUNETSRL');
      const envOp = await createBillingEnvironment({
        companyCode: 'FUTUNETSRL',
        clockTime: '2026-11-15T12:00:00.000Z',
        user: op,
        userData: op,
        withBootstrap: true,
        seedOtherTenantSettings: true,
        seed: {
          creaticos_invoices: {
            'cr-sec': { docType: 'invoice', companyCode: 'CREATICOS', invoiceNumber: 'CRE-SECRET', clientName: 'Secreto', total: 9999, status: 'pending', date: '2026-11-10', updatedAt: new Date() }
          },
          futunet_invoices: {
            'inv-fut-ov': {
              docType: 'invoice',
              type: 'invoice',
              companyCode: 'FUTUNETSRL',
              invoiceNumber: 'FUT-0901',
              clientId: 'cli-ov',
              clientName: 'Cliente Vencido Futunet',
              date: '2026-09-15',
              dueDate: '2026-10-01',
              total: 5000,
              paidAmount: 0,
              status: 'unpaid',
              items: [{ description: 'Enlace', price: 5000, qty: 1, tax: 0, total: 5000 }],
              createdAt: new Date('2026-09-15T10:00:00.000Z'),
              updatedAt: new Date('2026-09-15T10:00:00.000Z')
            },
            'inv-fut-cur': {
              docType: 'invoice',
              type: 'invoice',
              companyCode: 'FUTUNETSRL',
              invoiceNumber: 'FUT-1001',
              ncfType: 'B01',
              ncf: 'B0100000001',
              clientId: 'cli-cur',
              clientName: 'Cliente Activo Futunet',
              clientRnc: '131789452',
              date: '2026-11-10',
              dueDate: '2026-11-25',
              subtotal: 1000,
              taxableAmount: 1000,
              itbis: 180,
              total: 1180,
              paidAmount: 0,
              status: 'pending',
              items: [{ description: 'Switch', price: 1000, qty: 1, tax: 180, total: 1180 }],
              createdAt: new Date('2026-11-10T10:00:00.000Z'),
              updatedAt: new Date('2026-11-10T10:00:00.000Z')
            }
          }
        }
      });
      let sharedDb;
      try {
        await envOp.flushPromises(12);
        envOp.win.ERPBilling.renderInvoicesTable();
        await envOp.flushPromises();

        // Phase 1: Operator RBAC + isolation + cash guard
        const settingsNav = envOp.$('sidebar-nav-settings');
        const switcherEl = envOp.$('superadmin-company-switcher');
        assert.ok(settingsNav && (settingsNav.hidden || settingsNav.style.display === 'none' || settingsNav.classList.contains('u-hidden')), 'Settings nav must be hidden for operators');
        assert.equal(envOp.$('subtab-btn-products-form').hidden, true);
        assert.ok(switcherEl && (switcherEl.hidden || switcherEl.style.display === 'none' || switcherEl.classList.contains('u-hidden')), 'Superadmin switcher must be hidden for operators');

        const tableText = envOp.$('invoices-table-body').textContent;
        assert.match(tableText, /FUT-0901/);
        assert.match(tableText, /FUT-1001/);
        assert.doesNotMatch(tableText, /CRE-SECRET/);

        await envOp.win.ERPBilling.saveSettings({ preventDefault() {} });
        await envOp.win.ERPBilling.cancelInvoice('inv-fut-cur', 'FUT-1001');
        assert.equal(envOp.dbGet('futunet_invoices', 'inv-fut-cur').status, 'pending');

        // Cash guard when no open session (M3 #18)
        envOp.clearToasts();
        envOp.win.ERPBilling.openRegisterPaymentFromList('inv-fut-cur');
        await envOp.flushPromises();
        envOp.select('form-payment-method', 'Efectivo');
        envOp.fill('form-payment-amount', '1180');
        envOp.submit('payment-register-form');
        await envOp.flushPromises(6);

        const guardDlg = await envOp.waitForDialog(200);
        if (guardDlg) await envOp.clickDialogCancel();
        assert.equal(envOp.dbGet('futunet_invoices', 'inv-fut-cur').paidAmount, 0, 'M3 #18: Cash payment without open session must be blocked');
        assert.equal(envOp.dbDump('futunet_payments').length, 0);

        // Switch to Transferencia -> succeeds
        if (!envOp.$('modal-payment').classList.contains('is-open')) {
          envOp.win.ERPBilling.openRegisterPaymentFromList('inv-fut-cur');
          await envOp.flushPromises();
        }
        envOp.select('form-payment-method', 'Transferencia');
        envOp.fill('form-payment-amount', '1180');
        envOp.submit('payment-register-form');
        await envOp.flushPromises(8);
        assert.equal(envOp.dbGet('futunet_invoices', 'inv-fut-cur').status, 'paid');
        sharedDb = envOp.firestore.dumpAll();
      } finally {
        envOp.close();
      }

      // Phase 2: Admin Receivables + Reminder + 606 + 607
      const envAdmin = await createBillingEnvironment({
        companyCode: 'FUTUNETSRL',
        clockTime: '2026-11-15T12:00:00.000Z',
        seedSettings: false,
        seed: sharedDb
      });
      try {
        await envAdmin.win.ERPExtensions.loadReceivables();
        await envAdmin.flushPromises(5);
        const recText = envAdmin.$('erp-receivables-body').textContent;
        assert.match(recText, /FUT-0901/);
        assert.match(recText, /31-60 días/);
        assert.match(recText, /5,000\.00/);
        assert.doesNotMatch(recText, /CRE-SECRET/);

        envAdmin.win.ERPBillingWorkflows.openReminderDialog('inv-fut-ov');
        await envAdmin.flushPromises();
        envAdmin.select('commercial-reminder-channel', 'whatsapp');
        envAdmin.fill('commercial-reminder-note', 'Seguimiento vencida');
        envAdmin.submit('commercial-reminder-form');
        await envAdmin.flushPromises(6);
        const remId = envAdmin.dbDump('futunet_collection_reminders')[0].id;
        await envAdmin.win.ERPBillingWorkflows.prepareReminder(remId);
        assert.equal(envAdmin.dbGet('futunet_collection_reminders', remId).status, 'prepared');

        envAdmin.win.ERPBilling.switchPanel('purchases');
        await envAdmin.win.ERPExtensions.loadPurchases();
        envAdmin.fill('purchase-fiscal-period', '2026-11');
        envAdmin.fill('purchase-supplier-rnc', '131789452');
        envAdmin.fill('purchase-supplier-name', 'Suplidor Nacional');
        envAdmin.fill('purchase-ncf', 'B0100000200');
        envAdmin.fill('purchase-date', '2026-11-12');
        envAdmin.fill('purchase-due-date', '2026-11-27');
        envAdmin.fill('purchase-goods-amount', '4000');
        envAdmin.fill('purchase-itbis', '720');
        envAdmin.fill('purchase-itbis-cost', '120');
        assert.equal(envAdmin.$('purchase-itbis-advance').value, '600.00');
        envAdmin.submit('erp-purchase-form');
        await envAdmin.flushPromises(8);

        await envAdmin.win.ERPExtensions.export606();
        envAdmin.fill('fiscal-report-period', '2026-11');
        await envAdmin.win.ERPBilling.exportDGII607ToCSV();
        await envAdmin.flushPromises(8);

        const dl606 = envAdmin.downloads().find(d => d.filename === 'DGII_F_606_132702077_202611.TXT');
        const dl607 = envAdmin.downloads().find(d => d.filename === 'DGII_F_607_132702077_202611.TXT');
        assert.ok(dl606 && dl607, 'Both 606 and 607 TXT files must download');
        assert.match(dl606.text, /^606\|132702077\|202611\|1/);
        assert.match(dl607.text, /^607\|132702077\|202611\|1/);
        assert.match(dl607.text, /1180\.00/);
      } finally {
        envAdmin.close();
      }

      // Phase 3: Superadmin tenant switch CREATICOS -> FUTUNETSRL
      const superadmin = {
        uid: 'sa-1',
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
        envSa.select('superadmin-company-select', 'FUTUNETSRL');
        assert.equal(envSa.win.localStorage.getItem('active_company_code'), 'FUTUNETSRL');
        assert.ok(envSa.reloads().length >= 1);
      } finally {
        envSa.close();
      }
    }
  },
  {
    id: 'T4-06',
    tier: 4,
    feature: 'F7',
    features: ['F1', 'F4', 'F6', 'F7', 'F8'],
    tag: '[BASELINE][TARGET: M1 #6 & #8]',
    name: 'Dual-tenant end-of-month audit: B03 debit note, kardex readability, PDF, UTF-8 BOM CSV escaping & CSP check',
    async run() {
      // 1. Static CSP & PANITAS verification
      const audit = runFullCspAudit(PROJECT_ROOT);
      assert.equal(audit.srcHtml.inlineScripts.length, 0);
      assert.equal(audit.srcHtml.inlineEventHandlers.length, 0);
      assert.equal(audit.srcHtml.panitasReferences.length, 0);
      if (audit.distHtml) {
        assert.equal(audit.distHtml.inlineScripts.length, 0);
        assert.equal(audit.distHtml.inlineEventHandlers.length, 0);
      }
      assert.equal(audit.bootstrap.bootstrapExists, true);
      assert.equal(audit.bootstrap.swHasBootstrap, true);
      assert.deepEqual(audit.panitasDrift['js/auth-guard.js'], []);
      assert.deepEqual(audit.panitasDrift['js/facturacion.js'], []);
      assert.deepEqual(audit.panitasDrift['facturacion.html'], []);

      // 2. CREATICOS audit flow
      const envCr = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        clockTime: '2026-11-15T12:00:00.000Z',
        seed: {
          products: {
            'p-fw': { title: 'Firewall Appliance', price: 10000, stock: 6, isActive: true }
          },
          users: {
            'e2e-admin-1': { email: 'admin@futunet.com.do', displayName: 'Admin E2E' }
          },
          creaticos_invoices: {
            'inv-dn': {
              docType: 'invoice',
              type: 'invoice',
              companyCode: 'CREATICOS',
              invoiceNumber: 'CRE-1010',
              ncfType: 'B01',
              ncf: 'B0100000001',
              clientId: 'cli-audit',
              clientName: '=CMD|Audit',
              clientRnc: '131789452',
              date: '2026-11-05',
              dueDate: '2026-11-20',
              subtotal: 10000,
              taxableAmount: 10000,
              itbis: 0,
              total: 10000,
              paidAmount: 4000,
              status: 'partial',
              items: [{ description: 'Implementación', price: 10000, qty: 1, tax: 0, total: 10000 }],
              updatedAt: new Date('2026-11-05T10:00:00.000Z')
            }
          }
        }
      });
      try {
        // Debit note B03 (2,000) -> net total 12,000, balance 8,000
        envCr.win.ERPBilling.openFiscalAdjustment('inv-dn');
        envCr.select('fiscal-adjustment-type', 'debit_note');
        envCr.fill('fiscal-adjustment-amount', '2000');
        envCr.fill('fiscal-adjustment-reason', 'Instalación fuera de horario');
        envCr.submit('fiscal-adjustment-form');
        await envCr.flushPromises(8);

        const origDn = envCr.dbGet('creaticos_invoices', 'inv-dn');
        assert.equal(origDn.debitedAmount, 2000);
        assert.equal(envCr.core.invoiceNetTotal(origDn), 12000);
        assert.equal(envCr.core.invoiceBalance(origDn), 8000);

        const nd = envCr.dbDump('creaticos_invoices').find(d => d.docType === 'debit_note');
        assert.ok(nd && nd.invoiceNumber === 'ND-B0300000001');
        await envCr.win.ERPBilling.viewInvoice(nd.id);
        assert.equal(envCr.$('view-invoice-modified-ncf').textContent.trim(), 'B0100000001');
        await envCr.win.ERPBilling.downloadInvoicePDF();
        await envCr.flushPromises(5);
        assert.equal(envCr.pdfs()[0].filename, 'Nota_Debito_ND-B0300000001.pdf');

        // Sell 2x Firewall Appliance -> stock 6 -> 4 -> readable kardex
        envCr.click('[data-erp-click*="openNewInvoiceForm"]');
        await envCr.flushPromises();
        envCr.fill('form-invoice-client-name', 'Cliente Kardex');
        fillInvoiceRow(envCr, 0, {
          productId: 'futunet_p-fw',
          description: 'Firewall Appliance',
          price: 10000,
          qty: 2,
          taxPercent: 0
        });
        envCr.submit('invoice-editor-form');
        await envCr.flushPromises(8);

        assert.equal(envCr.dbGet('products', 'p-fw').stock, 4);
        await envCr.win.ERPExtensions.loadInventoryAudit();
        await envCr.flushPromises(5);
        const auditText = envCr.$('erp-inventory-audit-body').textContent;
        assert.match(auditText, /Firewall Appliance/);
        assert.match(auditText, /admin@futunet\.com\.do|Admin E2E/);

        envCr.win.ERPBilling.exportInvoicesToCSV();
        const csvCr = envCr.downloads()[0];
        assert.ok(csvCr, 'Creaticos CSV must download');
        assert.equal(csvCr.rawBuffer[0], 0xEF);
        assert.equal(csvCr.rawBuffer[1], 0xBB);
        assert.equal(csvCr.rawBuffer[2], 0xBF);
        assert.match(csvCr.text, /'=CMD\|Audit/);
        assert.match(csvCr.text, /12000\.00/);
      } finally {
        envCr.close();
      }

      // 3. FUTUNETSRL audit flow
      const envFut = await createBillingEnvironment({
        companyCode: 'FUTUNETSRL',
        clockTime: '2026-11-15T12:00:00.000Z',
        seed: {
          futunet_invoices: {
            'f-1': {
              docType: 'invoice',
              type: 'invoice',
              companyCode: 'FUTUNETSRL',
              invoiceNumber: 'FUT-1001',
              clientName: 'Cliente Futunet',
              date: '2026-11-08',
              dueDate: '2026-11-23',
              total: 2000,
              paidAmount: 2000,
              refundedAmount: 500,
              status: 'paid',
              items: [{ description: 'Servicio Red', price: 2000, qty: 1, tax: 0, total: 2000 }],
              updatedAt: new Date('2026-11-08T10:00:00.000Z')
            }
          },
          futunet_payments: {
            'p-1': { invoiceId: 'f-1', amount: 2000, method: 'Efectivo', timestamp: new Date('2026-11-08T12:00:00.000Z') }
          },
          futunet_refunds: {
            'r-1': { invoiceId: 'f-1', amount: 500, method: 'Efectivo', timestamp: new Date('2026-11-09T12:00:00.000Z') }
          }
        }
      });
      try {
        envFut.select('dashboard-period-filter', 'month');
        envFut.win.ERPBilling.initDashboard();
        await envFut.flushPromises();
        assertMoneyEqual(envFut.$('stat-total-paid').textContent, 1500, 'Futunet net paid (2000 - 500)');
        assertMoneyEqual(envFut.$('db-ops-cash').textContent, 1500, 'Futunet net cash (2000 - 500)');

        envFut.win.ERPBilling.exportInvoicesToCSV();
        const csvFut = envFut.downloads()[0];
        assert.ok(csvFut, 'Futunet CSV must download');
        assert.equal(csvFut.rawBuffer[0], 0xEF);
        assert.equal(csvFut.rawBuffer[1], 0xBB);
        assert.equal(csvFut.rawBuffer[2], 0xBF);
        assert.match(csvFut.text, /FUT-1001/);
        assert.doesNotMatch(csvFut.text, /CRE-/);
      } finally {
        envFut.close();
      }
    }
  },
  {
    id: 'T4-07',
    tier: 4,
    feature: 'F3',
    features: ['F1', 'F2', 'F3', 'F7', 'F8'],
    tag: '[BASELINE][TARGET: M1 #8]',
    name: 'CREATICOS approval exception -> quote share/accept -> B01 conversion -> oldest-first abono & bank reconciliation',
    async run() {
      const op = operatorUser('CREATICOS');
      const policySettings = { commercialApprovalEnabled: true, maxOperatorDiscountPct: 10 };
      const initialSeed = {
        creaticos_clients: {
          'cli-corp': { name: 'Grupo Empresarial Oeste', rnc: '131789452', email: 'oeste@test.do', phone: '8095550909' }
        },
        creaticos_invoices: {
          'inv-old': {
            docType: 'invoice',
            type: 'invoice',
            companyCode: 'CREATICOS',
            invoiceNumber: 'CRE-1000',
            clientId: 'cli-corp',
            clientName: 'Grupo Empresarial Oeste',
            clientRnc: '131789452',
            date: '2026-10-15',
            dueDate: '2026-10-30',
            total: 500,
            paidAmount: 0,
            status: 'unpaid',
            items: [{ description: 'Mantenimiento Oct', price: 500, qty: 1, tax: 0, total: 500 }],
            updatedAt: new Date('2026-10-15T10:00:00.000Z')
          }
        }
      };

      // 1. Operator Env 1: 15% discount quote blocked & draft preserved
      const envOp1 = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        clockTime: '2026-11-15T12:00:00.000Z',
        user: op,
        userData: op,
        settings: policySettings,
        seed: initialSeed
      });
      let sharedDb;
      try {
        envOp1.click('[data-erp-click*="openNewInvoiceForm"]');
        await envOp1.flushPromises();
        envOp1.select('form-invoice-doc-type', 'quote');
        envOp1.fill('form-invoice-client-name', 'Grupo Empresarial');
        envOp1.click('#client-autocomplete-dropdown .autocomplete-item:last-child');
        fillInvoiceRow(envOp1, 0, { description: 'Proyecto Corporativo', price: 1000, qty: 1, taxPercent: 18, discount: 15 });
        envOp1.submit('invoice-editor-form');
        await envOp1.flushPromises(8);

        const reqs = envOp1.dbDump('creaticos_approval_requests');
        assert.equal(reqs.length, 1);
        assert.equal(reqs[0].status, 'pending');
        assert.equal(envOp1.dbDump('creaticos_billing_drafts').length, 1);
        assert.equal(envOp1.dbDump('creaticos_invoices').length, 1);
        sharedDb = envOp1.firestore.dumpAll();
      } finally {
        envOp1.close();
      }

      // 2. Admin Env 2: Approve exception
      const envAdmin1 = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        clockTime: '2026-11-15T12:05:00.000Z',
        seedSettings: false,
        seed: sharedDb
      });
      try {
        await envAdmin1.win.ERPBillingWorkflows.load();
        const revPromise = envAdmin1.win.ERPBillingWorkflows.reviewApproval(sharedDb.creaticos_approval_requests[0].id, 'approved');
        await envAdmin1.clickDialogConfirm('Margen aprobado por gerencia');
        await revPromise;
        await envAdmin1.flushPromises(6);
        assert.equal(envAdmin1.dbGet('creaticos_approval_requests', sharedDb.creaticos_approval_requests[0].id).status, 'approved');
        sharedDb = envAdmin1.firestore.dumpAll();
      } finally {
        envAdmin1.close();
      }

      // 3. Operator Env 3: Resubmit -> COT-1001 (1,003.00), share & accept via public link
      const envOp2 = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        clockTime: '2026-11-15T12:10:00.000Z',
        user: op,
        userData: op,
        seedSettings: false,
        seed: sharedDb
      });
      try {
        envOp2.click('[data-erp-click*="openNewInvoiceForm"]');
        await envOp2.flushPromises();
        envOp2.select('form-invoice-doc-type', 'quote');
        envOp2.fill('form-invoice-client-name', 'Grupo Empresarial');
        envOp2.click('#client-autocomplete-dropdown .autocomplete-item:last-child');
        fillInvoiceRow(envOp2, 0, { description: 'Proyecto Corporativo', price: 1000, qty: 1, taxPercent: 18, discount: 15 });
        envOp2.submit('invoice-editor-form');
        await envOp2.flushPromises(8);

        const cot = envOp2.dbDump('creaticos_invoices').find(i => i.invoiceNumber === 'COT-1001');
        assert.ok(cot, 'COT-1001 must save after approval');
        assert.equal(cot.total, 1003);
        assert.equal(cot.commercialApprovalId, sharedDb.creaticos_approval_requests[0].id);

        await envOp2.win.ERPBillingWorkflows.openShareDialog(cot.id);
        await envOp2.flushPromises(5);
        const link = envOp2.dbDump('public_quote_links')[0];
        await envOp2.firestore.db.collection('public_quote_links').doc(link.id).update({
          responseStatus: 'accepted',
          signerName: 'Dir. Compras'
        });
        await envOp2.win.ERPBillingWorkflows.load();
        await envOp2.flushPromises(5);
        assert.equal(envOp2.dbGet('creaticos_invoices', cot.id).workflowStatus, 'accepted');
        sharedDb = envOp2.firestore.dumpAll();
      } finally {
        envOp2.close();
      }

      // 4. Admin Env 4: Convert COT-1001 -> B01 CRE-1001, General Abono RD$ 800, Bank deposit & reconcile
      const envAdmin2 = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        clockTime: '2026-11-15T12:15:00.000Z',
        seedSettings: false,
        seed: sharedDb
      });
      try {
        const cot = envAdmin2.dbDump('creaticos_invoices').find(i => i.invoiceNumber === 'COT-1001');
        envAdmin2.win.ERPBilling.convertQuoteFromList(cot.id);
        await envAdmin2.flushPromises();
        envAdmin2.select('form-invoice-ncf-type', 'B01');
        envAdmin2.submit('invoice-editor-form');
        await envAdmin2.flushPromises(8);

        const cre1001 = envAdmin2.dbDump('creaticos_invoices').find(i => i.invoiceNumber === 'CRE-1001');
        assert.ok(cre1001 && cre1001.ncf === 'B0100000001' && cre1001.total === 1003);

        await envAdmin2.win.ERPBilling.viewClientProfile('cli-corp');
        envAdmin2.click('btn-profile-general-abono');
        envAdmin2.fill('form-abono-amount', '800');
        envAdmin2.select('form-abono-method', 'Transferencia');
        envAdmin2.submit('general-abono-form');
        await envAdmin2.flushPromises(8);

        assert.equal(envAdmin2.dbGet('creaticos_invoices', 'inv-old').status, 'paid');
        assert.equal(envAdmin2.dbGet('creaticos_invoices', 'inv-old').paidAmount, 500);
        assert.equal(envAdmin2.dbGet('creaticos_invoices', cre1001.id).status, 'partial');
        assert.equal(envAdmin2.dbGet('creaticos_invoices', cre1001.id).paidAmount, 300);
        assert.equal(envAdmin2.dbDump('creaticos_payments').length, 2);

        envAdmin2.win.ERPBilling.switchPanel('banking');
        await envAdmin2.win.ERPExtensions.loadBanking();
        envAdmin2.fill('bank-date', '2026-11-15');
        envAdmin2.fill('bank-account', 'Banreservas Corp');
        envAdmin2.select('bank-type', 'deposit');
        envAdmin2.fill('bank-reference', 'DEP-OESTE-800');
        envAdmin2.fill('bank-amount', '800');
        envAdmin2.fill('bank-description', 'Abono Grupo Oeste');
        envAdmin2.submit('erp-bank-form');
        await envAdmin2.flushPromises(8);

        const mov = envAdmin2.dbDump('creaticos_bank_movements')[0];
        assert.ok(mov, 'Bank movement must exist');
        const recPromise = envAdmin2.win.ERPExtensions.reconcileBankMovement(mov.id);
        await envAdmin2.clickDialogConfirm();
        await recPromise;
        await envAdmin2.flushPromises(6);

        assert.equal(envAdmin2.dbGet('creaticos_bank_movements', mov.id).status, 'reconciled');
        assert.ok(envAdmin2.dbDump('creaticos_document_events').length >= 3);
      } finally {
        envAdmin2.close();
      }
    }
  },
  {
    id: 'T4-08',
    tier: 4,
    feature: 'F2',
    features: ['F2', 'F3', 'F5', 'F6', 'F7'],
    tag: '[TARGET: M3 #17]',
    name: 'FUTUNETSRL: RNC timeout resilience & retry + POS barcode + ad-hoc item + cart reload persistence + Letter print fit',
    async run() {
      const seedData = {
        products: {
          'p-ups': { title: 'UPS 1500VA', price: 4500, tax: 18, stock: 5, barcode: '7429990001', isActive: true }
        },
        futunet_cash_sessions: {
          'sess-fpos': { openedBy: 'admin@futunet.com.do', openedByUid: 'e2e-admin-1', status: 'open', initialCash: 1000, salesCash: 0, salesTransfer: 0, transactionsCount: 0 }
        }
      };

      const env = await createBillingEnvironment({
        companyCode: 'FUTUNETSRL',
        clockTime: '2026-11-15T12:00:00.000Z',
        seed: seedData
      });
      let savedStorage;
      try {
        // 1. RNC Timeout resilience & recovery
        env.click('[data-erp-click*="openNewInvoiceForm"]');
        await env.flushPromises();

        const origSetTimeout = env.win.setTimeout;
        env.win.setTimeout = function (fn, delay, ...args) {
          const eff = delay >= 5000 ? 15 : delay;
          return origSetTimeout(fn, eff, ...args);
        };

        let sawSignal = false;
        env.doubles.setFetchHandler((url, init) => {
          sawSignal = Boolean(init && init.signal && typeof init.signal.aborted === 'boolean');
          return { hang: true };
        });

        const lookupBtn = env.$('#invoice-editor-form [data-rnc-lookup]');
        assert.ok(lookupBtn);
        env.fill('form-invoice-client-rnc', '101999888');
        await env.win.ERPBilling.searchClientByRnc('101999888', 'invoice-form', lookupBtn);

        assert.equal(sawSignal, true, 'AbortSignal must be passed to fetch');
        assert.ok(hasToastMatching(env, /Error en consulta RNC/i, 'danger'));
        assert.equal(lookupBtn.disabled, false, 'Lookup button must re-enable after timeout');

        env.doubles.setFetchHandler(() => ({
          status: 200,
          json: { nombre_razon_social: 'HOTEL ATLÁNTICO SRL', cedula_rnc: '101999888' }
        }));
        await env.win.ERPBilling.searchClientByRnc('101999888', 'invoice-form', lookupBtn);
        assert.equal(env.$('form-invoice-client-name').value, 'HOTEL ATLÁNTICO SRL');

        // 2. POS Barcode scan + Ad-hoc custom item + snapshot localStorage
        await openPosTab(env);
        env.click('[data-erp-click="ERPBilling.openSimulatedBarcodeModal()"]');
        env.fill('barcode-simulator-manual', '7429990001');
        env.click('[data-erp-click="ERPBilling.triggerSimulatedScan()"]');
        await env.flushPromises();
        assert.match(env.$('pos-cart-items-list').textContent, /UPS 1500VA/);

        const adHocBtn = env.$('#subtab-invoices-pos [data-erp-click*="Custom" i], #subtab-invoices-pos [data-erp-click*="AdHoc" i], #subtab-invoices-pos [id*="pos-custom-item"]') ||
          findButtonByText(env, '#subtab-invoices-pos', /personalizado|adicional|ítem libre|concepto libre|manual/i);
        assert.ok(adHocBtn, 'M3 #17: POS must expose ad-hoc custom item trigger');
        env.click(adHocBtn);
        await env.flushPromises();

        const adHocContainer = findActiveDialogOrModal(env) || env.$('#subtab-invoices-pos');
        const adHocRootSel = adHocContainer.id ? `#${adHocContainer.id}` : '.erp-action-dialog.is-open, .admin-modal.is-open';
        const adHocDesc = adHocContainer.querySelector('input[id*="custom-desc"], input[id*="adhoc-desc"], input[name*="desc"]') ||
          findInputByLabel(env, adHocRootSel, /descrip|concepto|nombre|detalle/i, 'input[type="text"], input:not([type]), textarea');
        const adHocPrice = adHocContainer.querySelector('input[id*="custom-price"], input[id*="adhoc-price"], input[name*="price"]') ||
          findInputByLabel(env, adHocRootSel, /precio|monto|valor|importe/i, 'input[type="number"]');
        assert.ok(adHocDesc && adHocPrice, 'Ad-hoc custom item inputs must exist');
        env.fill(adHocDesc, 'Configuración Red');
        env.fill(adHocPrice, '1500');
        const adHocForm = adHocContainer.querySelector('form');
        const adHocConfirm = adHocContainer.querySelector('[data-dialog-confirm]') ||
          findButtonByText(env, adHocRootSel, /agregar|añadir|confirmar|guardar|aceptar/i);
        if (adHocForm) env.submit(adHocForm);
        else env.click(adHocConfirm);
        await env.flushPromises();

        assert.match(env.$('pos-cart-items-list').textContent, /Configuración Red/);

        savedStorage = {};
        for (let i = 0; i < env.win.localStorage.length; i += 1) {
          const k = env.win.localStorage.key(i);
          savedStorage[k] = env.win.localStorage.getItem(k);
        }
      } finally {
        env.close();
      }

      // 3. Reloaded Session -> verify cart restored -> Transferencia checkout -> Letter print fit
      const envReloaded = await createBillingEnvironment({
        companyCode: 'FUTUNETSRL',
        clockTime: '2026-11-15T12:00:00.000Z',
        localStorageData: savedStorage,
        seed: seedData
      });
      try {
        await openPosTab(envReloaded);
        const cartText = envReloaded.$('pos-cart-items-list').textContent;
        assert.match(cartText, /UPS 1500VA/, 'UPS 1500VA must restore after reload');
        assert.match(cartText, /Configuración Red/, 'Configuración Red must restore after reload');

        const trfBtn = envReloaded.$('#subtab-invoices-pos [data-erp-click*="checkoutPos(\'transfer\')"]') ||
          findButtonByText(envReloaded, '#subtab-invoices-pos', /transferencia/i);
        assert.ok(trfBtn, 'M3 #17: POS Transferencia checkout button must exist');
        envReloaded.click(trfBtn);
        await envReloaded.flushPromises(8);

        assert.equal(envReloaded.dbGet('products', 'p-ups').stock, 4);
        const posInv = envReloaded.dbDump('futunet_invoices')[0];
        assert.ok(posInv, 'POS Transferencia invoice must persist');

        await envReloaded.win.ERPBilling.viewInvoice(posInv.id);
        envReloaded.select('print-format-select', 'letter');
        await envReloaded.win.ERPBilling.applyAdaptivePrintLayout();
        envReloaded.click('[data-erp-click="ERPBilling.printCurrentInvoice()"]');
        await envReloaded.flushPromises();

        assert.ok(envReloaded.prints().length >= 1, 'Letter invoice print must fire');
        const lastPrint = envReloaded.prints()[envReloaded.prints().length - 1];
        assert.equal(lastPrint.printAreaClasses.includes('print-format-ticket'), false);

        envReloaded.win.dispatchEvent(new envReloaded.win.Event('afterprint'));
        assert.equal(envReloaded.win.document.body.classList.contains('invoice-printing'), false);
      } finally {
        envReloaded.close();
      }
    }
  }
];
