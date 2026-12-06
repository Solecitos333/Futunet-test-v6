'use strict';

const assert = require('node:assert/strict');
const {
  createBillingEnvironment,
  findPosProductCard,
  hasToastMatching,
  findButtonByText,
  findInputByLabel,
  findActiveDialogOrModal
} = require('./test-helpers.cjs');

module.exports = [
  {
    id: 'T2-F5-01',
    tier: 2,
    feature: 'F5',
    tag: '[BASELINE]',
    name: 'POS without open cash session prompts cash open modal; duplicate openCashSession adopts existing session',
    async run() {
      const env = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        seed: {
          creaticos_products: {
            'p-nc': { name: 'Mouse USB', price: 250, tax: 0, isActive: true }
          }
        }
      });
      try {
        env.win.ERPBilling.switchPanel('invoices');
        env.win.ERPBilling.switchSubTab('invoices', 'pos');
        await env.flushPromises();

        env.click(findPosProductCard(env, 'Mouse USB'));
        assert.ok(hasToastMatching(env, /abrir una sesión de caja/i, 'warning'));
        assert.equal(env.$('modal-cash-open').classList.contains('is-open'), true);
        env.win.ERPBilling.closeModal('modal-cash-open');

        // Seed an open session in Firestore while local activeCashSession is still null
        await env.firestore.db.collection('creaticos_cash_sessions').doc('existing-open').set({
          openedBy: 'admin@futunet.com.do',
          openedByUid: 'e2e-admin-1',
          status: 'open',
          initialCash: 1500,
          salesCash: 0,
          transactionsCount: 0
        });

        env.clearToasts();
        env.fill('form-cash-open-amount', '500');
        await env.win.ERPBilling.openCashSession({ preventDefault() {} });
        await env.flushPromises(5);

        assert.ok(hasToastMatching(env, /Ya existe una sesión de caja abierta/i, 'warning'));
        assert.equal(env.dbDump('creaticos_cash_sessions').length, 1);
      } finally {
        env.close();
      }
    }
  },
  {
    id: 'T2-F5-02',
    tier: 2,
    feature: 'F5',
    tag: '[TARGET: M1 #7]',
    name: 'POS blocks B01/B14/B15 without client RNC BEFORE opening cash/NFC payment modals',
    async run() {
      const env = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        seed: {
          creaticos_cash_sessions: {
            'sess-b01': { openedBy: 'admin@futunet.com.do', openedByUid: 'e2e-admin-1', status: 'open', initialCash: 1000, salesCash: 0, transactionsCount: 0 }
          },
          creaticos_products: {
            'p-b01': { name: 'Servicio Express', price: 100, tax: 18, isActive: true }
          }
        }
      });
      try {
        env.win.ERPBilling.switchPanel('invoices');
        env.win.ERPBilling.switchSubTab('invoices', 'pos');
        await env.flushPromises();

        env.click(findPosProductCard(env, 'Servicio Express'));
        env.select('pos-ncf-type', 'B01');

        await env.win.ERPBilling.checkoutPos('cash');
        assert.equal(
          env.$('modal-pos-cash-payment').classList.contains('is-open'),
          false,
          'M1 #7: B01 without client RNC must block BEFORE opening #modal-pos-cash-payment'
        );
        assert.ok(hasToastMatching(env, /RNC o cédula válido/i, 'danger'));

        env.clearToasts();
        await env.win.ERPBilling.checkoutPos('nfc');
        assert.equal(
          env.$('modal-nfc-payment').classList.contains('is-open'),
          false,
          'M1 #7: B01 without client RNC must block BEFORE opening #modal-nfc-payment'
        );
      } finally {
        env.close();
      }
    }
  },
  {
    id: 'T2-F5-03',
    tier: 2,
    feature: 'F5',
    tag: '[TARGET: M1 #7]',
    name: 'POS refuses silent Consumidor Final billing when user typed unchosen text in pos-client-search',
    async run() {
      const env = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        seed: {
          creaticos_cash_sessions: {
            'sess-cli': { openedBy: 'admin@futunet.com.do', openedByUid: 'e2e-admin-1', status: 'open', initialCash: 1000, salesCash: 0, transactionsCount: 0 }
          },
          creaticos_products: {
            'p-cli': { name: 'Producto POS', price: 200, tax: 0, isActive: true }
          }
        }
      });
      try {
        env.win.ERPBilling.switchPanel('invoices');
        env.win.ERPBilling.switchSubTab('invoices', 'pos');
        await env.flushPromises();

        env.click(findPosProductCard(env, 'Producto POS'));
        env.fill('pos-client-search', 'Cliente No Seleccionado');

        await env.win.ERPBilling.checkoutPos('cash');
        assert.equal(
          env.$('modal-pos-cash-payment').classList.contains('is-open'),
          false,
          'M1 #7: Unchosen free-text client search must block instead of silently billing Consumidor Final'
        );
        assert.equal(env.dbDump('creaticos_invoices').length, 0);
      } finally {
        env.close();
      }
    }
  },
  {
    id: 'T2-F5-04',
    tier: 2,
    feature: 'F5',
    tag: '[BASELINE]',
    name: 'POS disables cash submit when received < total, rejects short NFC ref, and blocks zero/over stock',
    async run() {
      const env = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        seed: {
          creaticos_cash_sessions: {
            'sess-st': { openedBy: 'admin@futunet.com.do', openedByUid: 'e2e-admin-1', status: 'open', initialCash: 500, salesCash: 0, transactionsCount: 0 }
          },
          products: {
            'p-zero': { title: 'Agotado Item', price: 100, tax: 0, stock: 0, isActive: true },
            'p-one': { title: 'Limitado Item', price: 100, tax: 0, stock: 1, isActive: true }
          }
        }
      });
      try {
        env.win.ERPBilling.switchPanel('invoices');
        env.win.ERPBilling.switchSubTab('invoices', 'pos');
        await env.flushPromises();

        // Zero stock blocked
        env.click(findPosProductCard(env, 'Agotado Item'));
        assert.ok(hasToastMatching(env, /agotado/i, 'warning'));

        // Over-stock blocked
        env.clearToasts();
        const cardOne = findPosProductCard(env, 'Limitado Item');
        env.click(cardOne);
        env.click(cardOne);
        assert.ok(hasToastMatching(env, /Stock insuficiente/i, 'warning'));

        // Cash underpayment
        env.click('[data-erp-click="ERPBilling.checkoutPos(\'cash\')"]');
        env.fill('pos-cash-amount-received', '50');
        assert.equal(env.$('pos-cash-submit-btn').disabled, true);
        await env.win.ERPBilling.confirmPosCashPayment({ preventDefault() {} });
        assert.ok(hasToastMatching(env, /insuficiente/i, 'danger'));
        env.win.ERPBilling.closeModal('modal-pos-cash-payment');

        // Short NFC ref (< 4 chars)
        env.clearToasts();
        env.click('[data-erp-click="ERPBilling.checkoutPos(\'nfc\')"]');
        env.fill('nfc-manual-reference', 'AB');
        await env.win.ERPBilling.simulateNfcCardTap();
        assert.ok(hasToastMatching(env, /referencia válida/i, 'warning'));
      } finally {
        env.close();
      }
    }
  },
  {
    id: 'T2-F5-05',
    tier: 2,
    feature: 'F5',
    tag: '[TARGET: M3 #18]',
    name: 'Cash close rejects negative real cash and Cash Out movement exceeding expected drawer balance is blocked',
    async run() {
      const env = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        seed: {
          creaticos_cash_sessions: {
            'sess-neg': { openedBy: 'admin@futunet.com.do', openedByUid: 'e2e-admin-1', status: 'open', initialCash: 200, salesCash: 0, transactionsCount: 0 }
          }
        }
      });
      try {
        env.win.ERPBilling.switchPanel('invoices');
        env.win.ERPBilling.switchSubTab('invoices', 'pos');
        await env.flushPromises();

        env.click('pos-btn-cash-session');
        env.fill('form-cash-close-real', '-50');
        await env.win.ERPBilling.closeCashSession({ preventDefault() {} });
        assert.ok(hasToastMatching(env, /mayor o igual a cero/i, 'danger'));
        assert.equal(env.dbGet('creaticos_cash_sessions', 'sess-neg').status, 'open');
        env.win.ERPBilling.closeModal('modal-cash-close');

        // Cash Out > expected drawer balance (200)
        const moveBtn = env.$('#subtab-invoices-pos [data-erp-click*="CashMovement" i], #subtab-invoices-pos [id*="cash-movement"], #modal-cash-movement') ||
          findButtonByText(env, '#subtab-invoices-pos', /ingreso.*retiro|movimiento.*caja|entrada.*salida/i);
        const outBtn = !moveBtn ? findButtonByText(env, '#subtab-invoices-pos', /^(retiro|salida)/i) : null;
        const trigger = moveBtn || outBtn;
        assert.ok(trigger, 'Cash movement UI must exist for excessive Cash Out test');
        if (trigger.tagName === 'BUTTON') env.click(trigger);
        await env.flushPromises();

        const container = findActiveDialogOrModal(env) || env.$('#modal-cash-movement') || env.$('#subtab-invoices-pos');
        const rootSel = container.id ? `#${container.id}` : '.erp-action-dialog.is-open, .admin-modal.is-open';
        const typeSel = container.querySelector('#form-cash-movement-type, [name="cashMovementType"], select') ||
          findInputByLabel(env, rootSel, /tipo/i, 'select');
        const amtInput = container.querySelector('#form-cash-movement-amount, [name="cashMovementAmount"], input[type="number"]') ||
          findInputByLabel(env, rootSel, /monto|cantidad|importe/i, 'input[type="number"]');
        const moveForm = container.querySelector('#cash-movement-form, form');
        assert.ok(amtInput && (moveForm || container.querySelector('[data-dialog-confirm]')), 'Cash movement form inputs must exist');
        if (typeSel) {
          const optOut = Array.from(typeSel.options || []).find(o => /^(out|retiro|salida)$/i.test(o.value.trim()) || /^(out|retiro|salida)$/i.test(o.textContent.trim()));
          env.select(typeSel, optOut ? optOut.value : 'out');
        }
        env.fill(amtInput, '9999');
        if (moveForm) {
          env.submit(moveForm);
        } else {
          env.click(container.querySelector('[data-dialog-confirm]'));
        }
        await env.flushPromises(6);

        const sessAfter = env.dbGet('creaticos_cash_sessions', 'sess-neg');
        assert.equal(env.dbDump('creaticos_cash_movements').length, 0, 'Excessive Cash Out (> drawer balance) must be blocked');
        assert.equal(Array.isArray(sessAfter.movements) ? sessAfter.movements.length : 0, 0, 'Excessive Cash Out must not be appended to session movements');
        assert.equal(Number(sessAfter.cashOutTotal || 0), 0, 'Excessive Cash Out must not alter cashOutTotal');
        assert.ok(
          hasToastMatching(env, /saldo|insuficiente|excede|caja|mayor|disponible/i, 'danger') ||
          hasToastMatching(env, /saldo|insuficiente|excede|caja|mayor|disponible/i, 'warning'),
          'Excessive Cash Out must show error or warning toast'
        );
      } finally {
        env.close();
      }
    }
  },
  {
    id: 'T2-F5-06',
    tier: 2,
    feature: 'F5',
    tag: '[TARGET: M3 #17]',
    name: 'POS rejects split payment mismatch and persists POS cart across reload per tenant/user',
    async run() {
      const env = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        seed: {
          creaticos_cash_sessions: {
            'sess-p': { openedBy: 'admin@futunet.com.do', openedByUid: 'e2e-admin-1', status: 'open', initialCash: 500, salesCash: 0, transactionsCount: 0 }
          },
          creaticos_products: {
            'p-pers': { name: 'SSD 1TB', price: 3000, tax: 0, isActive: true }
          }
        }
      });
      let savedStorage;
      try {
        env.win.ERPBilling.switchPanel('invoices');
        env.win.ERPBilling.switchSubTab('invoices', 'pos');
        await env.flushPromises();

        env.click(findPosProductCard(env, 'SSD 1TB'));
        await env.flushPromises();

        // Check split payment mismatch
        const splitBtn = env.$('#subtab-invoices-pos [data-erp-click*="split" i], #subtab-invoices-pos [data-erp-click*="mixed" i], #subtab-invoices-pos [data-erp-click*="mixto" i]') ||
          findButtonByText(env, '#subtab-invoices-pos', /mixto|dividido|combinado/i);
        assert.ok(splitBtn, 'POS must expose split/mixed checkout trigger');
        env.click(splitBtn);
        await env.flushPromises();

        const modal = findActiveDialogOrModal(env) || env.$('#modal-pos-split-payment');
        assert.ok(modal, 'POS split payment modal or dialog must open');
        const modalRootSel = modal.id ? `#${modal.id}` : '.erp-action-dialog.is-open, .admin-modal.is-open';
        const cashSplit = modal.querySelector('[data-split-method="cash" i], [data-split-method="Efectivo" i], input[id*="cash"], #pos-split-cash') ||
          findInputByLabel(env, modalRootSel, /efectivo/i, 'input[type="number"]');
        const trfSplit = modal.querySelector('[data-split-method="transfer" i], [data-split-method="Transferencia" i], input[id*="transfer"], #pos-split-transfer') ||
          findInputByLabel(env, modalRootSel, /transferencia/i, 'input[type="number"]');
        const splitForm = modal.querySelector('#pos-split-payment-form, form');

        if (cashSplit && trfSplit) {
          env.fill(cashSplit, '1000');
          env.fill(trfSplit, '500');
        } else {
          const splitSelects = Array.from(modal.querySelectorAll('select'));
          const splitAmounts = Array.from(modal.querySelectorAll('input[type="number"]'));
          assert.ok(splitSelects.length >= 2 && splitAmounts.length >= 2, 'POS split payment modal must expose payment method inputs');
          const cashOpt = Array.from(splitSelects[0].options).find(o => /efectivo|cash/i.test(o.value) || /efectivo|cash/i.test(o.textContent));
          const trfOpt = Array.from(splitSelects[1].options).find(o => /transfer/i.test(o.value) || /transfer/i.test(o.textContent));
          if (cashOpt) env.select(splitSelects[0], cashOpt.value);
          if (trfOpt) env.select(splitSelects[1], trfOpt.value);
          env.fill(splitAmounts[0], '1000');
          env.fill(splitAmounts[1], '500');
        }
        if (splitForm) {
          env.submit(splitForm);
        } else {
          const submitBtn = modal.querySelector('[data-dialog-confirm]') ||
            findButtonByText(env, modalRootSel, /confirmar|cobrar|pagar|guardar/i);
          assert.ok(submitBtn, 'POS split modal must have submit/confirm control');
          env.click(submitBtn);
        }
        await env.flushPromises(5);
        assert.equal(env.dbDump('creaticos_invoices').length, 0, 'Mismatched split payment must not save');

        // Close split modal cleanly before snapshotting localStorage for reload persistence check
        if (modal.id && typeof env.win.ERPBilling.closeModal === 'function') {
          env.win.ERPBilling.closeModal(modal.id);
        } else {
          const closeBtn = modal.querySelector('[data-dialog-cancel], [data-erp-click*="closeModal"], .modal-close');
          if (closeBtn) env.click(closeBtn);
        }
        await env.flushPromises();

        // Capture localStorage for reload cart persistence test
        savedStorage = {};
        for (let i = 0; i < env.win.localStorage.length; i += 1) {
          const k = env.win.localStorage.key(i);
          savedStorage[k] = env.win.localStorage.getItem(k);
        }
      } finally {
        env.close();
      }

      const envReloaded = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        localStorageData: savedStorage,
        seed: {
          creaticos_cash_sessions: {
            'sess-p': { openedBy: 'admin@futunet.com.do', openedByUid: 'e2e-admin-1', status: 'open', initialCash: 500, salesCash: 0, transactionsCount: 0 }
          },
          creaticos_products: {
            'p-pers': { name: 'SSD 1TB', price: 3000, tax: 0, isActive: true }
          }
        }
      });
      try {
        envReloaded.win.ERPBilling.switchPanel('invoices');
        envReloaded.win.ERPBilling.switchSubTab('invoices', 'pos');
        await envReloaded.flushPromises();
        assert.match(envReloaded.$('pos-cart-items-list').textContent, /SSD 1TB/, 'POS cart must persist across reload');
      } finally {
        envReloaded.close();
      }
    }
  }
];
