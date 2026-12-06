'use strict';

const assert = require('node:assert/strict');
const {
  createBillingEnvironment,
  operatorUser,
  hasToastMatching,
  findButtonByText
} = require('./test-helpers.cjs');

module.exports = [
  {
    id: 'T2-F6-01',
    tier: 2,
    feature: 'F6',
    tag: '[BASELINE]',
    name: 'Client form rejects duplicate RNC, invalid 3-digit RNC, invalid email, and blank name with zero writes',
    async run() {
      const env = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        seed: {
          creaticos_clients: {
            'cli-ex': { name: 'Existente SRL', rnc: '101010101' }
          }
        }
      });
      try {
        env.win.ERPBilling.switchPanel('clients');
        env.click('subtab-btn-clients-form');
        await env.flushPromises();

        // 1. Duplicate RNC
        env.fill('form-client-name', 'Nuevo');
        env.fill('form-client-rnc', '101010101');
        env.submit('client-editor-form');
        await env.flushPromises(5);
        assert.ok(hasToastMatching(env, /Ya existe otro cliente registrado con ese RNC/i, 'danger'));

        // 2. Invalid 3-digit RNC
        env.clearToasts();
        env.fill('form-client-rnc', '123');
        env.submit('client-editor-form');
        await env.flushPromises(5);
        assert.ok(hasToastMatching(env, /9 u 11 dígitos/i, 'danger'));

        // 3. Invalid email
        env.clearToasts();
        env.fill('form-client-rnc', '');
        env.fill('form-client-email', 'bad-email');
        env.submit('client-editor-form');
        await env.flushPromises(5);
        assert.ok(hasToastMatching(env, /correo electrónico válido/i, 'danger'));

        // 4. Blank name
        env.clearToasts();
        env.fill('form-client-name', '   ');
        env.fill('form-client-email', '');
        env.submit('client-editor-form');
        await env.flushPromises(5);
        assert.ok(hasToastMatching(env, /nombre del cliente es obligatorio/i, 'danger'));

        assert.equal(env.dbDump('creaticos_clients').length, 1);
      } finally {
        env.close();
      }
    }
  },
  {
    id: 'T2-F6-02',
    tier: 2,
    feature: 'F6',
    tag: '[TARGET: M1 #8]',
    name: 'Cancelling client creation launched from POS clears returnToPos so subsequent client save stays on clients list',
    async run() {
      const env = await createBillingEnvironment({ companyCode: 'CREATICOS' });
      try {
        env.win.ERPBilling.switchPanel('invoices');
        env.win.ERPBilling.switchSubTab('invoices', 'pos');
        await env.flushPromises();

        env.click('[data-erp-click="ERPBilling.openNewClientFormFromPos()"]');
        assert.equal(env.$('panel-clients').classList.contains('is-active'), true);

        // User cancels client creation and returns to clients list
        env.click('#subtab-clients-form [data-erp-click*="switchSubTab(\'clients\', \'list\')"]');
        await env.flushPromises();

        // Later user opens client form normally and saves
        env.click('subtab-btn-clients-form');
        env.fill('form-client-name', 'Cliente Normal');
        env.submit('client-editor-form');
        await env.flushPromises(8);

        assert.equal(env.$('panel-clients').classList.contains('is-active'), true, 'M1 #8: Must stay on clients panel instead of jumping to POS');
        assert.equal(env.$('subtab-clients-list').classList.contains('is-active'), true);
      } finally {
        env.close();
      }
    }
  },
  {
    id: 'T2-F6-03',
    tier: 2,
    feature: 'F6',
    tag: '[BASELINE]',
    name: 'Product form rejects negative price, non-integer Futunet stock (1.5), and invalid tax (> 100)',
    async run() {
      const env = await createBillingEnvironment({ companyCode: 'CREATICOS' });
      try {
        env.win.ERPBilling.switchPanel('products');
        env.click('subtab-btn-products-form');
        await env.flushPromises();

        // 1. Negative price
        env.select('form-product-source', 'creaticos');
        env.fill('form-product-name', 'Inválido');
        env.fill('form-product-price', '-10');
        env.submit('product-editor-form');
        await env.flushPromises(5);
        assert.ok(hasToastMatching(env, /precio o el ITBIS.*no es válido/i, 'danger'));

        // 2. Non-integer Futunet stock
        env.clearToasts();
        env.select('form-product-source', 'futunet');
        env.fill('form-product-price', '100');
        env.fill('form-product-stock', '1.5');
        env.submit('product-editor-form');
        await env.flushPromises(5);
        assert.ok(hasToastMatching(env, /precio o el inventario.*no es válido/i, 'danger'));

        // 3. Invalid tax > 100 (inject invalid option/value on Creaticos)
        env.clearToasts();
        env.select('form-product-source', 'creaticos');
        const taxSelect = env.$('form-product-tax');
        const badOpt = env.win.document.createElement('option');
        badOpt.value = '120';
        badOpt.textContent = '120%';
        taxSelect.appendChild(badOpt);
        env.select(taxSelect, '120');
        env.submit('product-editor-form');
        await env.flushPromises(5);
        assert.ok(hasToastMatching(env, /no es válido/i, 'danger'));

        assert.equal(env.dbDump('creaticos_products').length, 0);
        assert.equal(env.dbDump('products').length, 0);
      } finally {
        env.close();
      }
    }
  },
  {
    id: 'T2-F6-04',
    tier: 2,
    feature: 'F6',
    tag: '[TARGET: M1 #8]',
    name: 'deleteClient & deleteProduct respect dialog cancel, emit success toast on Admin confirm, and deny Operator',
    async run() {
      const env = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        seed: {
          creaticos_clients: { 'c-1': { name: 'Cliente Del' } },
          creaticos_products: { 'p-1': { name: 'Producto Arch', price: 100, tax: 18, isActive: true } }
        }
      });
      try {
        // Cancel client delete
        const pCancel = env.win.ERPBilling.deleteClient('c-1', 'Cliente Del');
        await env.clickDialogCancel();
        await pCancel;
        assert.ok(env.dbGet('creaticos_clients', 'c-1'));

        // Confirm client delete -> M1 #8 requires success toast
        env.clearToasts();
        const pConfirm = env.win.ERPBilling.deleteClient('c-1', 'Cliente Del');
        await env.clickDialogConfirm();
        await pConfirm;
        await env.flushPromises(5);
        assert.equal(env.dbGet('creaticos_clients', 'c-1'), null);
        assert.ok(hasToastMatching(env, /eliminado/i, 'success'), 'M1 #8: deleteClient must emit success toast');

        // Confirm product archive -> M1 #8 requires success toast
        env.clearToasts();
        const pProd = env.win.ERPBilling.deleteProduct('p-1', 'Producto Arch', true);
        await env.clickDialogConfirm();
        await pProd;
        await env.flushPromises(5);
        assert.equal(env.dbGet('creaticos_products', 'p-1').isActive, false);
        assert.ok(hasToastMatching(env, /archivado/i, 'success'), 'M1 #8: deleteProduct must emit success toast');
      } finally {
        env.close();
      }

      const op = operatorUser('CREATICOS');
      const envOp = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        user: op,
        userData: op,
        seed: {
          creaticos_clients: { 'c-1': { name: 'Cliente Op' } },
          creaticos_products: { 'p-1': { name: 'Prod Op', price: 100, tax: 18, isActive: true } }
        }
      });
      try {
        await envOp.win.ERPBilling.deleteClient('c-1', 'Cliente Op');
        assert.ok(hasToastMatching(envOp, /permisos de administrador/i, 'danger'));
        envOp.clearToasts();
        await envOp.win.ERPBilling.deleteProduct('p-1', 'Prod Op', true);
        assert.ok(hasToastMatching(envOp, /permisos de administrador/i, 'danger'));
      } finally {
        envOp.close();
      }
    }
  },
  {
    id: 'T2-F6-05',
    tier: 2,
    feature: 'F6',
    tag: '[BASELINE]',
    name: 'Non-matching client/product searches render empty states cleanly and empty form refuses draft save',
    async run() {
      const env = await createBillingEnvironment({ companyCode: 'CREATICOS' });
      try {
        env.win.ERPBilling.renderClientsTable();
        env.fill('clients-search', 'ZZZ_NONEXISTENT');
        assert.match(env.$('clients-table-body').textContent, /No se encontraron clientes/i);

        env.win.ERPBilling.renderProductsTable();
        env.fill('products-search', 'ZZZ_NONEXISTENT');
        assert.match(env.$('products-table-body').textContent, /No se encontraron productos/i);

        env.click('[data-erp-click*="openNewInvoiceForm"]');
        await env.flushPromises();
        await env.win.ERPBillingWorkflows.saveDraftNow();
        assert.equal(env.$('billing-draft-status').textContent, 'Sin contenido para guardar');
        assert.equal(env.dbDump('creaticos_billing_drafts').length, 0);
      } finally {
        env.close();
      }
    }
  },
  {
    id: 'T2-F6-06',
    tier: 2,
    feature: 'F6',
    tag: '[TARGET: M3 #19]',
    name: 'Corrupted localStorage draft JSON does not crash and discarding multi-draft clears local and cloud state',
    async run() {
      const env = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        localStorageData: {
          'erp_billing_draft_CREATICOS_e2e-admin-1': '{broken json',
          'erp_billing_drafts_CREATICOS_e2e-admin-1': '{broken array'
        }
      });
      try {
        const wf = env.win.ERPBillingWorkflows;
        assert.doesNotThrow(() => wf.checkDraftBanner());

        const parkUiBtn = env.$('#invoice-form-buttons [data-erp-click*="parkDraft" i], #billing-draft-banner [data-erp-click*="parkDraft" i]') ||
          findButtonByText(env, '#invoice-form-buttons, #billing-draft-banner', /aparcar|nuevo borrador|lista.*borradores/i);
        const multiApi = wf.listDrafts || wf.parkDraft || wf.getDrafts || wf.restoreDraft;
        assert.ok(parkUiBtn || typeof multiApi === 'function', 'Multi-draft UI or API must exist');

        env.click('[data-erp-click*="openNewInvoiceForm"]');
        await env.flushPromises();
        env.fill('form-invoice-client-name', 'Draft Descartable');
        env.fill(env.$('#invoice-form-items-body tr .row-price'), '300');
        await wf.saveDraftNow();
        await env.flushPromises(5);

        await wf.discardLatestDraft();
        await env.flushPromises(5);

        assert.equal(env.$('billing-draft-banner').hidden, true);
        assert.equal(env.dbDump('creaticos_billing_drafts').length, 0);
      } finally {
        env.close();
      }
    }
  }
];
