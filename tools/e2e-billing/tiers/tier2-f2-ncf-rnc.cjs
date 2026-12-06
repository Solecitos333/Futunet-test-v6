'use strict';

const assert = require('node:assert/strict');
const {
  createBillingEnvironment,
  fillInvoiceRow,
  hasToastMatching
} = require('./test-helpers.cjs');

module.exports = [
  {
    id: 'T2-F2-01',
    tier: 2,
    feature: 'F2',
    tag: '[BASELINE]',
    name: 'Blocks B01 without RNC, B02 >= RD$ 250,000 without RNC, and invalid 8-digit RNC',
    async run() {
      const env = await createBillingEnvironment({ companyCode: 'CREATICOS' });
      try {
        env.click('[data-erp-click*="openNewInvoiceForm"]');
        await env.flushPromises();

        // 1. B01 with empty RNC
        env.fill('form-invoice-client-name', 'Sin RNC');
        env.select('form-invoice-ncf-type', 'B01');
        fillInvoiceRow(env, 0, { description: 'Servicio', price: 1000, qty: 1, taxPercent: 0 });
        env.submit('invoice-editor-form');
        await env.flushPromises(5);
        assert.ok(hasToastMatching(env, /requiere un RNC o cédula válido/i, 'danger'));

        // 2. B02 >= 250,000 without RNC
        env.clearToasts();
        env.select('form-invoice-ncf-type', 'B02');
        fillInvoiceRow(env, 0, { description: 'Equipo Mayor', price: 250000, qty: 1, taxPercent: 0 });
        env.submit('invoice-editor-form');
        await env.flushPromises(5);
        assert.ok(hasToastMatching(env, /250,000 requieren la identificación/i, 'danger'));

        // 3. Invalid 8-digit RNC
        env.clearToasts();
        env.fill('form-invoice-client-rnc', '12345678');
        fillInvoiceRow(env, 0, { description: 'Equipo', price: 100, qty: 1, taxPercent: 0 });
        env.submit('invoice-editor-form');
        await env.flushPromises(5);
        assert.ok(hasToastMatching(env, /9 u 11 dígitos/i, 'danger'));

        assert.equal(env.dbDump('creaticos_invoices').length, 0);
      } finally {
        env.close();
      }
    }
  },
  {
    id: 'T2-F2-02',
    tier: 2,
    feature: 'F2',
    tag: '[BASELINE]',
    name: 'Blocks expired NCF range, exhausted range, electronic E-NCF in manual mode, and duplicate manual NCF',
    async run() {
      const env = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        settings: {
          ncfB01Expiry: '2020-01-01',
          ncfB02Seq: 101,
          ncfB02Start: 1,
          ncfB02End: 100
        },
        seed: {
          creaticos_invoices: {
            'inv-dup': {
              docType: 'invoice',
              type: 'invoice',
              companyCode: 'CREATICOS',
              invoiceNumber: 'CRE-0999',
              ncfType: 'B01',
              ncf: 'B0100000001',
              clientName: 'Existente',
              date: '2026-11-01',
              total: 100,
              status: 'paid',
              items: [{ description: 'X', price: 100, qty: 1, tax: 0, total: 100 }],
              updatedAt: new Date('2026-11-01T10:00:00.000Z')
            }
          }
        }
      });
      try {
        env.click('[data-erp-click*="openNewInvoiceForm"]');
        await env.flushPromises();

        // 1. Expired B01
        env.select('form-invoice-ncf-type', 'B01');
        assert.ok(hasToastMatching(env, /venció/i, 'danger'));
        assert.equal(env.$('form-invoice-ncf').value, '');

        // 2. Exhausted B02
        env.clearToasts();
        env.select('form-invoice-ncf-type', 'B02');
        assert.ok(hasToastMatching(env, /agotado/i, 'danger'));

        // 3. Electronic E31 in manual mode
        env.clearToasts();
        env.fill('form-invoice-client-name', 'Cliente Manual');
        env.select('form-invoice-ncf-type', 'manual');
        env.fill('form-invoice-ncf', 'E310000000001');
        fillInvoiceRow(env, 0, { description: 'Item', price: 100, qty: 1, taxPercent: 0 });
        env.submit('invoice-editor-form');
        await env.flushPromises(5);
        assert.ok(hasToastMatching(env, /comprobante físico válido/i, 'danger'));

        // 4. Duplicate manual NCF
        env.clearToasts();
        env.fill('form-invoice-ncf', 'B0100000001');
        env.submit('invoice-editor-form');
        await env.flushPromises(5);
        assert.ok(hasToastMatching(env, /ya está asociado/i, 'danger'));
      } finally {
        env.close();
      }
    }
  },
  {
    id: 'T2-F2-03',
    tier: 2,
    feature: 'F2',
    tag: '[TARGET: M1 #3]',
    name: 'RNC lookup handles AbortController timeout, HTTP 401/429/502, and upstream {error:true} without implicit event crash',
    async run() {
      const env = await createBillingEnvironment({ companyCode: 'CREATICOS' });
      try {
        env.click('[data-erp-click*="openNewInvoiceForm"]');
        await env.flushPromises();

        // Patch window.setTimeout briefly so a 10-12s AbortController timeout resolves quickly?
        // First verify signal IS passed to fetch and handles HTTP 401, 429, 502, and {error:true}
        const cases = [
          { status: 401, json: { detail: 'Token inválido' } },
          { status: 429, json: { detail: 'Límite excedido' } },
          { status: 502, json: { detail: 'Error DGII upstream' } },
          { status: 200, json: { error: true, mensaje: 'RNC no encontrado' } }
        ];
        for (const spec of cases) {
          env.clearToasts();
          env.doubles.enqueueFetchResponse(spec);
          await env.win.ERPBilling.searchClientByRnc('132702077', 'invoice-form');
          assert.ok(hasToastMatching(env, /Error en consulta RNC/i, 'danger'), `Expected danger toast for status ${spec.status}`);
        }

        // Verify AbortSignal is actually attached to fetch call!
        const calls = env.fetchCalls();
        assert.equal(calls.length, 4);

        // Verify AbortController timeout handling when fetch hangs & aborts
        env.clearToasts();
        let sawSignal = false;
        env.doubles.setFetchHandler((url, init) => {
          sawSignal = Boolean(init && init.signal && typeof init.signal.aborted === 'boolean');
          return { hang: true };
        });

        // Fast-forward timeout callback if lookupRncSecure uses setTimeout(abort, >=5000)
        const origSetTimeout = env.win.setTimeout;
        env.win.setTimeout = function (fn, delay, ...args) {
          const effectiveDelay = delay >= 5000 ? 15 : delay;
          return origSetTimeout(fn, effectiveDelay, ...args);
        };

        await env.win.ERPBilling.searchClientByRnc('132702077', 'invoice-form');
        assert.equal(sawSignal, true, 'lookupRncSecure MUST pass AbortController signal to fetch()');
        assert.ok(hasToastMatching(env, /Error en consulta RNC/i, 'danger'));
      } finally {
        env.close();
      }
    }
  },
  {
    id: 'T2-F2-04',
    tier: 2,
    feature: 'F2',
    tag: '[TARGET: M1 #3]',
    name: 'RNC auto-lookup discards stale slow response when user changes RNC before resolution',
    async run() {
      const env = await createBillingEnvironment({ companyCode: 'CREATICOS' });
      try {
        env.doubles.setFetchRoute('/api/rnc/consulta', url => {
          if (url.includes('132702077')) {
            return {
              delayMs: 250,
              status: 200,
              json: { nombre_razon_social: 'EMPRESA VIEJA STALE', cedula_rnc: '132702077' }
            };
          }
          return {
            delayMs: 10,
            status: 200,
            json: { nombre_razon_social: 'EMPRESA ACTUAL FRESH', cedula_rnc: '133736691' }
          };
        });

        env.click('[data-erp-click*="openNewInvoiceForm"]');
        await env.flushPromises();

        env.fill('form-invoice-client-rnc', '132702077');
        await new Promise(resolve => setTimeout(resolve, 650)); // Trigger first fetch (takes 250ms)

        env.fill('form-invoice-client-rnc', '133736691');
        await new Promise(resolve => setTimeout(resolve, 750)); // Trigger second fetch & let stale resolve
        await env.flushPromises(6);

        const sug = env.$('form-invoice-client-rnc-suggestion');
        assert.ok(sug);
        assert.match(sug.textContent, /EMPRESA ACTUAL FRESH/);
        assert.doesNotMatch(sug.textContent, /EMPRESA VIEJA STALE/);
      } finally {
        env.close();
      }
    }
  },
  {
    id: 'T2-F2-05',
    tier: 2,
    feature: 'F2',
    tag: '[BASELINE]',
    name: 'searchClientByRnc rejects short RNC without fetch and reports expired session when currentUser is null',
    async run() {
      const env = await createBillingEnvironment({ companyCode: 'CREATICOS' });
      try {
        await env.win.ERPBilling.searchClientByRnc('12345', 'invoice-form');
        assert.equal(env.fetchCalls().length, 0);
        assert.ok(hasToastMatching(env, /RNC válido de 9 u 11 dígitos/i, 'warning'));

        env.clearToasts();
        env.firestore.setAuthUser(null);
        await env.win.ERPBilling.searchClientByRnc('132702077', 'invoice-form');
        assert.equal(env.fetchCalls().length, 0);
        assert.ok(hasToastMatching(env, /sesión expiró/i, 'danger'));
      } finally {
        env.close();
      }
    }
  },
  {
    id: 'T2-F2-06',
    tier: 2,
    feature: 'F2',
    tag: '[BASELINE]',
    name: 'saveSettings preserves higher concurrent NCF sequence in Firestore and shows warning toast',
    async run() {
      const env = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        settings: { ncfB01Seq: 5 }
      });
      try {
        env.win.ERPBilling.loadSettingsForm();
        await env.flushPromises();
        assert.equal(env.$('set-ncf-b01-seq').value, '5');

        // Simulate concurrent user advancing ncfB01Seq to 8 in Firestore
        await env.firestore.db.collection('creaticos_settings').doc('general').update({ ncfB01Seq: 8 });

        env.submit('settings-editor-form');
        await env.flushPromises(8);

        assert.equal(env.dbGet('creaticos_settings', 'general').ncfB01Seq, 8);
        assert.ok(hasToastMatching(env, /secuencias ya habían avanzado/i, 'warning'));
      } finally {
        env.close();
      }
    }
  }
];
