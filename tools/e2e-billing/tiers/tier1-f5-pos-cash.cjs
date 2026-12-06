'use strict';

const assert = require('node:assert/strict');
const {
  createBillingEnvironment,
  assertMoneyEqual,
  findPosProductCard,
  hasToastMatching,
  findButtonByText,
  findInputByLabel,
  findActiveDialogOrModal
} = require('./test-helpers.cjs');

module.exports = [
  {
    id: 'T1-F5-01',
    tier: 1,
    feature: 'F5',
    tag: '[BASELINE]',
    name: 'Opening cash session with RD$ 2,000 creates open session and updates POS cash status badge',
    async run() {
      const env = await createBillingEnvironment({ companyCode: 'CREATICOS' });
      try {
        env.win.ERPBilling.switchPanel('invoices');
        env.win.ERPBilling.switchSubTab('invoices', 'pos');
        await env.flushPromises();

        env.click('pos-btn-cash-session');
        assert.equal(env.$('modal-cash-open').classList.contains('is-open'), true);

        env.fill('form-cash-open-amount', '2000');
        env.submit('cash-open-form');
        await env.flushPromises(8);

        const sessions = env.dbDump('creaticos_cash_sessions');
        assert.equal(sessions.length, 1);
        assert.equal(sessions[0].status, 'open');
        assert.equal(sessions[0].initialCash, 2000);
        assert.match(env.$('pos-cash-session-status').textContent, /Caja abierta/i);
        assert.ok(hasToastMatching(env, /Caja abierta/i, 'success'));
      } finally {
        env.close();
      }
    }
  },
  {
    id: 'T1-F5-02',
    tier: 1,
    feature: 'F5',
    tag: '[BASELINE]',
    name: 'POS cash checkout computes change (500 - 236 = 264), creates paid invoice + payment, updates salesCash, and prints ticket',
    async run() {
      const env = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        seed: {
          creaticos_cash_sessions: {
            'sess-pos1': { openedBy: 'admin@futunet.com.do', openedByUid: 'e2e-admin-1', status: 'open', initialCash: 2000, salesCash: 0, salesCard: 0, salesNfc: 0, salesTransfer: 0, salesCredit: 0, transactionsCount: 0 }
          },
          creaticos_products: {
            'p-pos1': { name: 'Cable HDMI 2m', price: 100, tax: 18, isActive: true }
          }
        }
      });
      try {
        env.win.ERPBilling.switchPanel('invoices');
        env.win.ERPBilling.switchSubTab('invoices', 'pos');
        await env.flushPromises();

        const card = findPosProductCard(env, 'Cable HDMI 2m');
        assert.ok(card, 'POS product card must render');
        env.click(card);
        env.click(card);
        assertMoneyEqual(env.$('pos-total-grand').textContent, 236, 'POS grand total');

        env.click('[data-erp-click="ERPBilling.checkoutPos(\'cash\')"]');
        assert.equal(env.$('modal-pos-cash-payment').classList.contains('is-open'), true);

        const btn500 = env.$('#modal-pos-cash-payment [data-erp-click*="500"]');
        if (btn500) {
          env.click(btn500);
        } else {
          env.fill('pos-cash-amount-received', '500');
        }
        assertMoneyEqual(env.$('pos-cash-change-due').textContent, 264, 'POS cash change');

        env.submit('pos-cash-payment-form');
        await env.flushPromises(8);

        // Wait for the 500ms setTimeout(() => window.print(), 500) in processPosSale
        for (let i = 0; i < 15 && env.prints().length === 0; i += 1) {
          await new Promise(resolve => setTimeout(resolve, 60));
        }

        const inv = env.dbDump('creaticos_invoices')[0];
        assert.equal(inv.status, 'paid');
        assert.equal(inv.total, 236);
        assert.equal(inv.paymentMethod, 'cash');

        const pays = env.dbDump('creaticos_payments');
        assert.equal(pays.length, 1);
        assert.equal(pays[0].method, 'Efectivo');
        assert.equal(pays[0].amount, 236);

        const sess = env.dbGet('creaticos_cash_sessions', 'sess-pos1');
        assert.equal(sess.salesCash, 236);

        assert.ok(env.prints().length >= 1, 'Ticket print must be triggered');
        assert.ok(env.prints()[0].printAreaClasses.includes('print-format-ticket'));
      } finally {
        env.close();
      }
    }
  },
  {
    id: 'T1-F5-03',
    tier: 1,
    feature: 'F5',
    tag: '[BASELINE]',
    name: 'POS NFC checkout requires terminal voucher reference and records salesNfc and verified payment note',
    async run() {
      const env = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        seed: {
          creaticos_cash_sessions: {
            'sess-nfc': { openedBy: 'admin@futunet.com.do', openedByUid: 'e2e-admin-1', status: 'open', initialCash: 1000, salesCash: 0, salesNfc: 0, transactionsCount: 0 }
          },
          creaticos_products: {
            'p-nfc': { name: 'Adaptador USB-C', price: 100, tax: 18, isActive: true }
          }
        }
      });
      try {
        env.win.ERPBilling.switchPanel('invoices');
        env.win.ERPBilling.switchSubTab('invoices', 'pos');
        await env.flushPromises();

        env.click(findPosProductCard(env, 'Adaptador USB-C'));
        env.click('[data-erp-click="ERPBilling.checkoutPos(\'nfc\')"]');
        assert.equal(env.$('modal-nfc-payment').classList.contains('is-open'), true);

        env.fill('nfc-manual-reference', 'VERIFONE-004582');
        env.click('btn-nfc-tap-action');
        await env.flushPromises(8);

        const inv = env.dbDump('creaticos_invoices')[0];
        assert.equal(inv.status, 'paid');
        assert.equal(inv.paymentMethod, 'nfc');

        const pay = env.dbDump('creaticos_payments')[0];
        assert.match(pay.notes, /VERIFONE-004582/);

        assert.equal(env.dbGet('creaticos_cash_sessions', 'sess-nfc').salesNfc, 118);
      } finally {
        env.close();
      }
    }
  },
  {
    id: 'T1-F5-04',
    tier: 1,
    feature: 'F5',
    tag: '[TARGET: M3 #17]',
    name: 'POS supports Transferencia checkout, POS discount, direct qty input, ad-hoc item, and credit dueDate from terms',
    async run() {
      const env = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        clockTime: '2026-11-15T12:00:00.000Z',
        seed: {
          creaticos_clients: {
            'cli-pos': { name: 'Cliente Crédito POS', rnc: '131789452' }
          },
          creaticos_cash_sessions: {
            'sess-m3': { openedBy: 'admin@futunet.com.do', openedByUid: 'e2e-admin-1', status: 'open', initialCash: 1000, salesCash: 0, salesTransfer: 0, salesCredit: 0, transactionsCount: 0 }
          },
          creaticos_products: {
            'p-m3': { name: 'Teclado Mecánico', price: 500, tax: 0, isActive: true }
          }
        }
      });
      try {
        env.win.ERPBilling.switchPanel('invoices');
        env.win.ERPBilling.switchSubTab('invoices', 'pos');
        await env.flushPromises();

        // Transferencia button must exist in POS checkout actions
        const trfBtn = env.$('#subtab-invoices-pos [data-erp-click*="checkoutPos(\'transfer\')"]') ||
          findButtonByText(env, '#subtab-invoices-pos', /transferencia/i);
        assert.ok(trfBtn, 'POS must provide Transferencia checkout button');

        // Direct qty input + POS discount control + ad-hoc custom item must exist
        env.click(findPosProductCard(env, 'Teclado Mecánico'));
        const qtyInput = env.$('#pos-cart-items-list input[type="number"]');
        assert.ok(qtyInput, 'POS cart row must support direct quantity input');
        env.fill(qtyInput, '3');

        const discInput = env.$('#pos-discount-pct, #subtab-invoices-pos [id*="pos-discount"]') ||
          findInputByLabel(env, '#subtab-invoices-pos', /descuento/i, 'input[type="number"]');
        assert.ok(discInput, 'POS must expose discount control');
        env.fill(discInput, '10');
        assertMoneyEqual(env.$('pos-total-grand').textContent, 1350, 'POS 3 * 500 - 10% = 1350');

        // Checkout via Transferencia
        env.click(trfBtn);
        await env.flushPromises(8);
        assert.equal(env.dbGet('creaticos_cash_sessions', 'sess-m3').salesTransfer, 1350);

        // Exercise ad-hoc custom item trigger end-to-end
        const adHocBtn = env.$('#subtab-invoices-pos [data-erp-click*="Custom" i], #subtab-invoices-pos [data-erp-click*="AdHoc" i], #subtab-invoices-pos [id*="pos-custom-item"]') ||
          findButtonByText(env, '#subtab-invoices-pos', /personalizado|adicional|ítem libre|concepto libre|manual/i);
        assert.ok(adHocBtn, 'POS must expose ad-hoc custom item trigger');
        env.click(adHocBtn);
        await env.flushPromises();

        const adHocContainer = findActiveDialogOrModal(env) || env.$('#subtab-invoices-pos');
        const adHocRootSel = adHocContainer.id ? `#${adHocContainer.id}` : '.erp-action-dialog.is-open, .admin-modal.is-open';
        const adHocDesc = adHocContainer.querySelector('input[id*="custom-desc"], input[id*="adhoc-desc"], input[name*="desc"]') ||
          findInputByLabel(env, adHocRootSel, /descrip|concepto|nombre|detalle/i, 'input[type="text"], input:not([type]), textarea');
        const adHocPrice = adHocContainer.querySelector('input[id*="custom-price"], input[id*="adhoc-price"], input[name*="price"]') ||
          findInputByLabel(env, adHocRootSel, /precio|monto|valor|importe/i, 'input[type="number"]');
        const adHocQty = adHocContainer.querySelector('input[id*="custom-qty"], input[id*="adhoc-qty"], input[name*="qty"]') ||
          findInputByLabel(env, adHocRootSel, /cant|qty/i, 'input[type="number"]');
        assert.ok(adHocDesc && adHocPrice, 'Ad-hoc custom item UI must expose description and price inputs');
        env.fill(adHocDesc, 'Instalación Express');
        env.fill(adHocPrice, '250');
        if (adHocQty) env.fill(adHocQty, '1');

        const adHocForm = adHocContainer.querySelector('form');
        const adHocConfirm = adHocContainer.querySelector('[data-dialog-confirm]') ||
          findButtonByText(env, adHocRootSel, /agregar|añadir|confirmar|guardar|aceptar/i);
        if (adHocForm) {
          env.submit(adHocForm);
        } else if (adHocConfirm) {
          env.click(adHocConfirm);
        } else {
          throw new Error('Ad-hoc custom item UI must have a submit form or confirm button');
        }
        await env.flushPromises();

        assert.match(env.$('pos-cart-items-list').textContent, /Instalación Express/, 'Ad-hoc custom item must appear in POS cart');
        assertMoneyEqual(env.$('pos-total-grand').textContent, 250, 'Ad-hoc custom item grand total must equal 250.00');

        // Clear cart if clear control exists, or combine with Teclado Mecánico for credit terms check
        const clearCartBtn = env.$('#subtab-invoices-pos [data-erp-click*="clearPosCart"]') ||
          findButtonByText(env, '#subtab-invoices-pos', /vaciar|limpiar/i);
        if (clearCartBtn) {
          env.click(clearCartBtn);
          await env.flushPromises();
        }

        // Now test POS credit terms -> dueDate != localDate (M1 #7 + M3 #17)
        env.click(findPosProductCard(env, 'Teclado Mecánico'));
        env.fill('pos-client-search', 'Cliente Crédito');
        const cliItem = env.$('#pos-client-autocomplete-list .autocomplete-item');
        assert.ok(cliItem);
        env.click(cliItem);

        const inlineTermsEl = env.$('#pos-payment-terms, #subtab-invoices-pos [id*="credit-terms"]') ||
          findInputByLabel(env, '#subtab-invoices-pos', /plazo|términos|condiciones/i, 'select');
        if (inlineTermsEl) {
          const opt30 = Array.from(inlineTermsEl.options || []).find(o => /30/.test(o.value) || /30/.test(o.textContent));
          env.select(inlineTermsEl, opt30 ? opt30.value : '30 días');
          const creditPromise = env.win.ERPBilling.checkoutPos('credit');
          await env.clickDialogConfirm();
          await creditPromise;
        } else {
          const creditPromise = env.win.ERPBilling.checkoutPos('credit');
          const dlg = await env.waitForDialog() || findActiveDialogOrModal(env);
          assert.ok(dlg, 'Credit checkout confirmation dialog must open');
          const modalTermsEl = dlg.querySelector('#pos-payment-terms, [id*="credit-terms"], select') ||
            findInputByLabel(env, '.erp-action-dialog.is-open, .admin-modal.is-open', /plazo|términos|condiciones/i, 'select');
          assert.ok(modalTermsEl, 'POS must expose credit payment terms selector (inline or in credit dialog)');
          const opt30 = Array.from(modalTermsEl.options || []).find(o => /30/.test(o.value) || /30/.test(o.textContent));
          env.select(modalTermsEl, opt30 ? opt30.value : '30 días');
          const confirmBtn = dlg.querySelector('[data-dialog-confirm]') ||
            findButtonByText(env, '.erp-action-dialog.is-open, .admin-modal.is-open', /confirmar|aceptar|facturar/i);
          assert.ok(confirmBtn, 'Credit dialog must have confirm button');
          env.click(confirmBtn);
          await creditPromise;
        }
        await env.flushPromises(8);

        const creditInv = env.dbDump('creaticos_invoices').find(i => i.paymentMethod === 'credit');
        assert.ok(creditInv, 'POS credit invoice must be created');
        assert.equal(creditInv.dueDate, '2026-12-15', 'POS credit dueDate must reflect 30 días (not localDate)');
      } finally {
        env.close();
      }
    }
  },
  {
    id: 'T1-F5-05',
    tier: 1,
    feature: 'F5',
    tag: '[TARGET: M3 #18]',
    name: 'Cash In/Out drawer movements adjust expected cash (1000+500+200-100 = 1600) and close produces Z-Report with salesCredit',
    async run() {
      const env = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        seed: {
          creaticos_cash_sessions: {
            'sess-z': { openedBy: 'admin@futunet.com.do', openedByUid: 'e2e-admin-1', status: 'open', initialCash: 1000, salesCash: 500, salesCard: 0, salesNfc: 0, salesTransfer: 0, salesCredit: 300, transactionsCount: 3 }
          }
        }
      });
      try {
        env.win.ERPBilling.switchPanel('invoices');
        env.win.ERPBilling.switchSubTab('invoices', 'pos');
        await env.flushPromises();

        const moveBtn = env.$('#subtab-invoices-pos [data-erp-click*="CashMovement" i], #subtab-invoices-pos [id*="cash-movement"], #modal-cash-movement') ||
          findButtonByText(env, '#subtab-invoices-pos', /ingreso.*retiro|movimiento.*caja|entrada.*salida/i);
        const inBtn = !moveBtn ? findButtonByText(env, '#subtab-invoices-pos', /^(ingreso|entrada)/i) : null;
        const outBtn = !moveBtn ? findButtonByText(env, '#subtab-invoices-pos', /^(retiro|salida)/i) : null;
        assert.ok(moveBtn || (inBtn && outBtn), 'Cash In/Out movement control must exist in POS');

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
          if (moveForm) {
            env.submit(moveForm);
          } else {
            env.click(container.querySelector('[data-dialog-confirm]'));
          }
          await env.flushPromises(6);
        };

        await submitMovement('in', 200, 'Fondo cambio');
        await submitMovement('out', 100, 'Compra agua');

        const movements = env.dbDump('creaticos_cash_movements');
        const sessMid = env.dbGet('creaticos_cash_sessions', 'sess-z');
        assert.ok(
          movements.length === 2 ||
          (Array.isArray(sessMid.movements) && sessMid.movements.length === 2) ||
          (Number(sessMid.cashInTotal || 0) === 200 && Number(sessMid.cashOutTotal || 0) === 100),
          'Cash In/Out movements must persist to Firestore'
        );

        env.click('pos-btn-cash-session');
        await env.flushPromises();
        assert.equal(env.$('modal-cash-close').classList.contains('is-open'), true);
        assertMoneyEqual(env.$('cash-close-expected-cash').textContent, 1600, 'Expected cash after In/Out');

        const creditDisplay = env.$('#cash-close-sales-credit, #modal-cash-close [id*="credit"]') ||
          Array.from(env.$$('#modal-cash-close tr, #modal-cash-close div, #modal-cash-close p')).find(el => /crédito/i.test(el.textContent || '') && /\d/.test(el.textContent || ''));
        assert.ok(creditDisplay, 'Cash close modal must display salesCredit');
        assertMoneyEqual(creditDisplay.textContent, 300, 'Cash close salesCredit');

        env.fill('form-cash-close-real', '1600');
        env.submit('cash-close-form');
        await env.flushPromises(8);

        assert.equal(env.dbGet('creaticos_cash_sessions', 'sess-z').status, 'closed');
        if (typeof env.win.ERPBilling.renderSessionsHistoryTable === 'function') {
          env.win.ERPBilling.renderSessionsHistoryTable();
          await env.flushPromises();
        }
        if (env.prints().length === 0) {
          const zReportBtn = env.$('#modal-cash-close [data-erp-click*="ZReport" i], #subtab-invoices-sessions [data-erp-click*="ZReport" i], [data-erp-click*="printCashClose" i], [data-erp-click*="Corte" i]') ||
            findButtonByText(env, '#modal-cash-close, #subtab-invoices-sessions', /reporte z|corte de caja|imprimir cierre/i);
          assert.ok(zReportBtn, 'Printable Z-Report / Corte de Caja trigger must be available');
          env.click(zReportBtn);
          await env.flushPromises(5);
        }
        assert.ok(env.prints().length >= 1, 'Z-Report print must be triggered');
        const lastPrint = env.prints()[env.prints().length - 1];
        const printText = [lastPrint.zReportText, lastPrint.invoiceText, lastPrint.kitchenHtml, lastPrint.bodyText].filter(Boolean).join('\n');
        assert.match(printText, /1,?600\.00/, 'Z-Report print output must include expected/counted cash 1,600.00');
        assert.match(printText, /300\.00/, 'Z-Report print output must include salesCredit 300.00');
      } finally {
        env.close();
      }
    }
  },
  {
    id: 'T1-F5-06',
    tier: 1,
    feature: 'F5',
    tag: '[BASELINE]',
    name: 'Simulated barcode scanner adds matching product to POS cart and updates grand total',
    async run() {
      const env = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        seed: {
          creaticos_cash_sessions: {
            'sess-bc': { openedBy: 'admin@futunet.com.do', openedByUid: 'e2e-admin-1', status: 'open', initialCash: 500, salesCash: 0, transactionsCount: 0 }
          },
          products: {
            'p-bc': { title: 'Lector Código', price: 250, tax: 0, stock: 5, barcode: '7421110001', isActive: true }
          }
        }
      });
      try {
        env.win.ERPBilling.switchPanel('invoices');
        env.win.ERPBilling.switchSubTab('invoices', 'pos');
        await env.flushPromises();

        env.click('[data-erp-click="ERPBilling.openSimulatedBarcodeModal()"]');
        assert.equal(env.$('modal-barcode-scan').classList.contains('is-open'), true);

        env.fill('barcode-simulator-manual', '7421110001');
        env.click('[data-erp-click="ERPBilling.triggerSimulatedScan()"]');
        await env.flushPromises();

        assert.match(env.$('pos-cart-items-list').textContent, /Lector Código/);
        assertMoneyEqual(env.$('pos-total-grand').textContent, 250, 'Barcode scanned total');
      } finally {
        env.close();
      }
    }
  }
];
