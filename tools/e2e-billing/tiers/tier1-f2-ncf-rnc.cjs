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
    id: 'T1-F2-01',
    tier: 1,
    feature: 'F2',
    tag: '[BASELINE]',
    name: 'Selecting B01 previews next NCF, emits B0100000005 on save, registers in ncf_registry, and increments sequence',
    async run() {
      const env = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        settings: {
          ncfB01Prefix: 'B01',
          ncfB01Seq: 5,
          ncfB01Start: 1,
          ncfB01End: 100,
          ncfB01Expiry: '2027-12-31'
        }
      });
      try {
        env.click('[data-erp-click*="openNewInvoiceForm"]');
        await env.flushPromises();

        env.fill('form-invoice-client-name', 'Empresa Fiscal SRL');
        env.fill('form-invoice-client-rnc', '131789452');
        env.select('form-invoice-ncf-type', 'B01');
        assert.equal(env.$('form-invoice-ncf').value, 'B0100000005');

        fillInvoiceRow(env, 0, {
          description: 'Servicio Fiscal',
          price: 1000,
          qty: 1,
          taxPercent: 18
        });

        env.submit('invoice-editor-form');
        await env.flushPromises(8);

        const inv = env.dbDump('creaticos_invoices')[0];
        assert.equal(inv.ncf, 'B0100000005');
        assert.ok(env.dbGet('creaticos_ncf_registry', 'B0100000005'));
        assert.equal(env.dbGet('creaticos_settings', 'general').ncfB01Seq, 6);
      } finally {
        env.close();
      }
    }
  },
  {
    id: 'T1-F2-02',
    tier: 1,
    feature: 'F2',
    tag: '[BASELINE]',
    name: 'B14 (Regímenes Especiales) and B15 (Gubernamental) emit sequential NCFs and classify for 607 detail',
    async run() {
      const env = await createBillingEnvironment({ companyCode: 'CREATICOS' });
      try {
        for (const [ncfType, expectedNcf] of [['B14', 'B1400000001'], ['B15', 'B1500000001']]) {
          env.click('[data-erp-click*="openNewInvoiceForm"]');
          await env.flushPromises();
          env.fill('form-invoice-client-name', `Entidad ${ncfType}`);
          env.fill('form-invoice-client-rnc', '401000011');
          env.select('form-invoice-ncf-type', ncfType);
          fillInvoiceRow(env, 0, {
            description: `Servicio ${ncfType}`,
            price: 1000,
            qty: 1,
            taxPercent: 18
          });
          env.submit('invoice-editor-form');
          await env.flushPromises(8);
          assert.ok(env.dbGet('creaticos_ncf_registry', expectedNcf), `${expectedNcf} must be registered`);
        }

        const invoices = env.dbDump('creaticos_invoices');
        assert.equal(invoices.length, 2);
        assert.ok(invoices.every(inv => env.core.classify607Invoice(inv) === 'detail'));
      } finally {
        env.close();
      }
    }
  },
  {
    id: 'T1-F2-03',
    tier: 1,
    feature: 'F2',
    tag: '[BASELINE]',
    name: 'Quitar ITBIS zeros all rows and sets override=true; Colocar ITBIS restores 18% per row net amount',
    async run() {
      const env = await createBillingEnvironment({ companyCode: 'CREATICOS' });
      try {
        env.click('[data-erp-click*="openNewInvoiceForm"]');
        await env.flushPromises();
        env.click('[data-erp-click*="addInvoiceFormItemRow"]');

        fillInvoiceRow(env, 0, { description: 'Item 1', price: 200, qty: 1, taxPercent: 18 });
        fillInvoiceRow(env, 1, { description: 'Item 2', price: 100, qty: 2, taxPercent: 18 });
        assertMoneyEqual(env.$('form-summary-itbis').textContent, 72, 'Initial ITBIS');

        env.click('[data-erp-click*="removeAllRowTaxes"]');
        assertMoneyEqual(env.$('form-summary-itbis').textContent, 0, 'ITBIS after Quitar ITBIS');
        env.$$('#invoice-form-items-body .row-tax').forEach(el => {
          assert.equal(el.value, '0.00');
          assert.equal(el.dataset.override, 'true');
        });

        env.click('[data-erp-click*="restoreAllRowTaxes"]');
        assertMoneyEqual(env.$('form-summary-itbis').textContent, 72, 'ITBIS after Colocar ITBIS');
        env.$$('#invoice-form-items-body .row-tax').forEach(el => {
          assert.equal(el.dataset.override, 'false');
        });
      } finally {
        env.close();
      }
    }
  },
  {
    id: 'T1-F2-04',
    tier: 1,
    feature: 'F2',
    tag: '[TARGET: M1 #3]',
    name: 'ERP operator has visible RNC lookup button and querying DGII sends auth + company headers',
    async run() {
      const user = operatorUser('CREATICOS');
      const env = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        user,
        userData: user
      });
      try {
        env.doubles.setFetchRoute('/api/rnc/consulta', {
          status: 200,
          json: {
            nombre_razon_social: 'EMPRESA DEMO SRL',
            nombre_comercial: 'DEMO',
            cedula_rnc: '132702077'
          }
        });

        env.click('[data-erp-click*="openNewInvoiceForm"]');
        await env.flushPromises();

        const lookupBtn = env.$('#invoice-editor-form [data-rnc-lookup]');
        assert.ok(lookupBtn, 'RNC lookup button must exist');
        assert.equal(lookupBtn.hidden, false, 'Operator must see [data-rnc-lookup] button');

        env.fill('form-invoice-client-rnc', '132702077');
        env.click(lookupBtn);
        await env.flushPromises(6);

        const calls = env.fetchCalls();
        assert.equal(calls.length, 1);
        assert.match(calls[0].url, /\/api\/rnc\/consulta\?rnc=132702077$/);
        assert.equal(calls[0].headers.Authorization, 'Bearer e2e-operator-token');
        assert.equal(calls[0].headers['X-Company-Code'], 'CREATICOS');
        assert.equal(env.$('form-invoice-client-name').value, 'EMPRESA DEMO SRL (DEMO)');
        assert.ok(hasToastMatching(env, /Cliente encontrado en DGII/i, 'success'));
      } finally {
        env.close();
      }
    }
  },
  {
    id: 'T1-F2-05',
    tier: 1,
    feature: 'F2',
    tag: '[TARGET: M1 #3]',
    name: 'Operator RNC auto-lookup on Client Form formats RNC and populates name from DGII suggestion box',
    async run() {
      const user = operatorUser('CREATICOS');
      const env = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        user,
        userData: user
      });
      try {
        env.doubles.setFetchRoute('/api/rnc/consulta', {
          status: 200,
          json: {
            nombre_razon_social: 'CREATICOS GROUP SRL',
            nombre_comercial: 'CREATICOS',
            cedula_rnc: '133736691'
          }
        });

        env.win.ERPBilling.switchPanel('clients');
        env.win.ERPBilling.switchSubTab('clients', 'form');
        await env.flushPromises();

        env.fill('form-client-rnc', '133736691');
        assert.equal(env.$('form-client-rnc').value, '133-73669-1');

        // Wait past 600ms auto-lookup debounce
        await new Promise(resolve => setTimeout(resolve, 700));
        await env.flushPromises(5);

        const sugBox = env.$('form-client-rnc-suggestion');
        assert.ok(sugBox, 'RNC suggestion box must exist for operator');
        assert.notEqual(sugBox.style.display, 'none', 'Suggestion box must become visible');
        assert.match(sugBox.textContent, /CREATICOS GROUP SRL/);

        env.click(sugBox);
        assert.equal(env.$('form-client-name').value, 'CREATICOS GROUP SRL (CREATICOS)');
      } finally {
        env.close();
      }
    }
  },
  {
    id: 'T1-F2-06',
    tier: 1,
    feature: 'F2',
    tag: '[BASELINE]',
    name: 'Manual NCF selection unlocks input, validates 11-char physical NCF, and writes to ncf_registry',
    async run() {
      const env = await createBillingEnvironment({ companyCode: 'CREATICOS' });
      try {
        env.click('[data-erp-click*="openNewInvoiceForm"]');
        await env.flushPromises();

        env.fill('form-invoice-client-name', 'Cliente Manual NCF');
        env.fill('form-invoice-client-rnc', '131789452');
        env.select('form-invoice-ncf-type', 'manual');
        assert.equal(env.$('form-invoice-ncf').hasAttribute('readonly'), false);

        env.fill('form-invoice-ncf', 'B0100000999');
        fillInvoiceRow(env, 0, { description: 'Servicio Manual', price: 1000, qty: 1, taxPercent: 18 });
        env.submit('invoice-editor-form');
        await env.flushPromises(8);

        const inv = env.dbDump('creaticos_invoices')[0];
        assert.equal(inv.ncf, 'B0100000999');
        assert.ok(env.dbGet('creaticos_ncf_registry', 'B0100000999'));
      } finally {
        env.close();
      }
    }
  }
];
