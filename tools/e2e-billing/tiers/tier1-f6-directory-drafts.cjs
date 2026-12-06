'use strict';

const assert = require('node:assert/strict');
const {
  createBillingEnvironment,
  operatorUser,
  findButtonByText,
  findActiveDialogOrModal
} = require('./test-helpers.cjs');

module.exports = [
  {
    id: 'T1-F6-01',
    tier: 1,
    feature: 'F6',
    tag: '[BASELINE]',
    name: 'Operator creates client in Clientes form, sees row in directory, and filters by RNC',
    async run() {
      const user = operatorUser('CREATICOS');
      const env = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        user,
        userData: user
      });
      try {
        env.win.ERPBilling.switchPanel('clients');
        env.click('subtab-btn-clients-form');
        await env.flushPromises();

        env.fill('form-client-name', 'Distribuidora Norte');
        env.fill('form-client-rnc', '101010101');
        env.fill('form-client-email', 'norte@test.do');
        env.fill('form-client-phone', '8095550123');
        env.fill('form-client-address', 'Santiago');
        env.submit('client-editor-form');
        await env.flushPromises(8);

        const clients = env.dbDump('creaticos_clients');
        assert.equal(clients.length, 1);
        assert.equal(clients[0].name, 'Distribuidora Norte');
        assert.match(env.$('clients-table-body').textContent, /Distribuidora Norte/);

        env.fill('clients-search', '101010101');
        assert.match(env.$('clients-table-body').textContent, /Distribuidora Norte/);
      } finally {
        env.close();
      }
    }
  },
  {
    id: 'T1-F6-02',
    tier: 1,
    feature: 'F6',
    tag: '[TARGET: M3 #19]',
    name: 'Quick action Nueva Factura from Client row or profile opens invoice editor with client details prefilled',
    async run() {
      const env = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        seed: {
          creaticos_clients: {
            'cli-q': { name: 'Distribuidora Norte', rnc: '101010101', phone: '809-555-0123', email: 'norte@test.do', address: 'Av. Estrella Sadhalá' }
          }
        }
      });
      try {
        env.win.ERPBilling.renderClientsTable();
        await env.flushPromises();

        let quickBtn = env.$('#clients-table-body [data-erp-click*="Invoice"], #clients-table-body [data-erp-click*="Factura"], #clients-table-body button[title*="Factura"]');
        if (!quickBtn) {
          await env.win.ERPBilling.viewClientProfile('cli-q');
          quickBtn = env.$('#panel-client-profile [data-erp-click*="Invoice"], #panel-client-profile [data-erp-click*="Factura"], #panel-client-profile button[title*="Factura"]');
        }
        assert.ok(quickBtn, 'Client directory or profile must expose quick action Nueva Factura');
        env.click(quickBtn);
        await env.flushPromises();

        assert.equal(env.$('subtab-invoices-form').classList.contains('is-active'), true);
        assert.equal(env.$('form-invoice-client-id').value, 'cli-q');
        assert.equal(env.$('form-invoice-client-name').value, 'Distribuidora Norte');
        assert.equal(env.$('form-invoice-client-rnc').value, '101010101');
        assert.equal(env.$('form-invoice-client-phone').value, '809-555-0123');
        assert.equal(env.$('form-invoice-client-email').value, 'norte@test.do');
        assert.equal(env.$('form-invoice-client-address').value, 'Av. Estrella Sadhalá');
      } finally {
        env.close();
      }
    }
  },
  {
    id: 'T1-F6-03',
    tier: 1,
    feature: 'F6',
    tag: '[TARGET: M3 #15 & #19]',
    name: 'Products directory paginates 25 products, displays stock/margin, and enables ITBIS selector for Futunet products',
    async run() {
      const seededProducts = {};
      for (let i = 1; i <= 25; i += 1) {
        seededProducts[`prod-${String(i).padStart(2, '0')}`] = {
          name: `Servicio ${String(i).padStart(2, '0')}`,
          price: 100 * i,
          cost: 50 * i,
          tax: 18,
          isActive: true
        };
      }
      const env = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        seed: { creaticos_products: seededProducts }
      });
      try {
        env.win.ERPBilling.renderProductsTable();
        await env.flushPromises();

        const rowsPage1 = env.$$('#products-table-body tr');
        assert.ok(rowsPage1.length > 0 && rowsPage1.length < 25, `Expected paginated page 1 (<25 rows), got ${rowsPage1.length}`);

        const theadText = env.$('#panel-products thead')?.textContent || '';
        const tbodyText = env.$('products-table-body').textContent || '';
        assert.ok(/margen/i.test(theadText) || /50(\.0+)?%/.test(tbodyText), 'Products directory must display margin column or percentage (50%)');
        assert.ok(
          /stock|inventario|existencia/i.test(theadText) ||
          env.$$('#products-table-body [class*="stock"], #products-table-body [data-col="stock"]').length > 0,
          'Products directory must display stock column'
        );

        const page1Names = rowsPage1.map(r => (r.querySelector('td')?.textContent || r.textContent || '').trim()).filter(Boolean);
        const nextBtn = env.$('#btn-products-page-next') ||
          findButtonByText(env, '#panel-products', /siguiente|next|›|»|^2$/i) ||
          env.$$('#panel-products [data-erp-click*="Page" i], #products-pagination button')
            .find(b => !b.disabled && !/anterior|prev|‹|«|^1$/i.test(b.textContent || ''));
        assert.ok(nextBtn, 'Products directory must expose pagination controls');
        env.click(nextBtn);
        await env.flushPromises();

        const rowsPage2 = env.$$('#products-table-body tr');
        assert.ok(rowsPage2.length > 0 && rowsPage2.length < 25, `Expected paginated page 2 (<25 rows), got ${rowsPage2.length}`);
        assert.ok(rowsPage1.length + rowsPage2.length <= 25, 'Page 1 + Page 2 row counts must not exceed 25 seeded products');
        const page2Names = rowsPage2.map(r => (r.querySelector('td')?.textContent || r.textContent || '').trim()).filter(Boolean);
        assert.ok(page2Names.some(name => !page1Names.includes(name)), 'Page 2 must render distinct products not on page 1');

        // Switch to product form and select Futunet catalog
        env.click('subtab-btn-products-form');
        await env.flushPromises();
        env.select('form-product-source', 'futunet');

        const taxGroup = env.$('form-product-tax-group');
        assert.notEqual(taxGroup.style.display, 'none', 'Futunet product form must show ITBIS rate selector (#form-product-tax-group)');

        env.fill('form-product-name', 'Router WiFi 6');
        env.fill('form-product-price', '4500');
        env.fill('form-product-cost', '3000');
        env.fill('form-product-stock', '10');
        env.select('form-product-tax', '16');
        env.submit('product-editor-form');
        await env.flushPromises(8);

        const futProds = env.dbDump('products');
        assert.equal(futProds.length, 1);
        assert.equal(futProds[0].tax, 16);
        assert.equal(futProds[0].stock, 10);
        assert.equal(futProds[0].cost, 3000);
      } finally {
        env.close();
      }
    }
  },
  {
    id: 'T1-F6-04',
    tier: 1,
    feature: 'F6',
    tag: '[BASELINE]',
    name: 'Archiving product sets isActive=false without deleting document and hides it from table and POS',
    async run() {
      const env = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        seed: {
          creaticos_products: {
            'prod-arch': { name: 'Servicio Obsoleto', price: 200, tax: 18, isActive: true }
          }
        }
      });
      try {
        env.win.ERPBilling.renderProductsTable();
        await env.flushPromises();

        const archPromise = env.win.ERPBilling.deleteProduct('prod-arch', 'Servicio Obsoleto', true);
        await env.clickDialogConfirm();
        await archPromise;
        await env.flushPromises(6);

        const doc = env.dbGet('creaticos_products', 'prod-arch');
        assert.ok(doc, 'Product document must NOT be deleted');
        assert.equal(doc.isActive, false);
        assert.equal(doc.archivedBy, 'e2e-admin-1');
        assert.ok(!env.$('products-table-body').textContent.includes('Servicio Obsoleto'));

        env.win.ERPBilling.switchPanel('invoices');
        env.win.ERPBilling.switchSubTab('invoices', 'pos');
        await env.flushPromises();
        assert.ok(!env.$('pos-products-grid-list').textContent.includes('Servicio Obsoleto'));
      } finally {
        env.close();
      }
    }
  },
  {
    id: 'T1-F6-05',
    tier: 1,
    feature: 'F6',
    tag: '[BASELINE]',
    name: 'Saving and restoring invoice draft persists to localStorage and Firestore and restores form fields',
    async run() {
      const user = operatorUser('CREATICOS');
      const env = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        user,
        userData: user
      });
      try {
        env.click('[data-erp-click*="openNewInvoiceForm"]');
        await env.flushPromises();

        env.fill('form-invoice-client-name', 'Cliente Borrador');
        const desc = env.$('#invoice-form-items-body tr .row-product-search');
        const price = env.$('#invoice-form-items-body tr .row-price');
        env.fill(desc, 'Servicio Borrador');
        env.fill(price, '500');

        await env.win.ERPBillingWorkflows.saveDraftNow();
        await env.flushPromises(5);

        const cloudDrafts = env.dbDump('creaticos_billing_drafts');
        assert.equal(cloudDrafts.length, 1);
        assert.equal(cloudDrafts[0].data.clientName, 'Cliente Borrador');

        env.win.ERPBilling.clearInvoiceForm();
        assert.equal(env.$('form-invoice-client-name').value, '');

        env.win.ERPBilling.switchPanel('dashboard');
        env.win.ERPBilling.switchPanel('invoices');
        env.win.ERPBilling.switchSubTab('invoices', 'form');
        await env.flushPromises();

        assert.equal(env.$('billing-draft-banner').hidden, false);
        env.click('[data-erp-click="ERPBillingWorkflows.restoreLatestDraft()"]');
        await env.flushPromises();

        assert.equal(env.$('form-invoice-client-name').value, 'Cliente Borrador');
        assert.equal(env.$('#invoice-form-items-body tr .row-price').value, '500');
      } finally {
        env.close();
      }
    }
  },
  {
    id: 'T1-F6-06',
    tier: 1,
    feature: 'F6',
    tag: '[TARGET: M3 #19]',
    name: 'Multi-draft park and resume supports 2 independent drafts without overwriting each other',
    async run() {
      const user = operatorUser('CREATICOS');
      const env = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        user,
        userData: user
      });
      try {
        env.click('[data-erp-click*="openNewInvoiceForm"]');
        await env.flushPromises();

        const wf = env.win.ERPBillingWorkflows;
        const parkUiBtn = env.$('#invoice-form-buttons [data-erp-click*="parkDraft" i], #billing-draft-banner [data-erp-click*="parkDraft" i]') ||
          findButtonByText(env, '#invoice-form-buttons, #billing-draft-banner', /aparcar|nuevo borrador|lista.*borradores/i);
        const multiApi = wf.listDrafts || wf.parkDraft || wf.getDrafts;
        assert.ok(parkUiBtn || typeof multiApi === 'function', 'ERPBillingWorkflows must support multi-draft UI or listing/parking API');

        const parkViaUiOrApi = async (label) => {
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

        env.fill('form-invoice-client-name', 'Cliente Draft A');
        env.fill(env.$('#invoice-form-items-body tr .row-product-search'), 'Item A');
        env.fill(env.$('#invoice-form-items-body tr .row-price'), '100');
        await parkViaUiOrApi('Draft A');

        env.win.ERPBilling.openNewInvoiceForm();
        await env.flushPromises();
        env.fill('form-invoice-client-name', 'Cliente Draft B');
        env.fill(env.$('#invoice-form-items-body tr .row-product-search'), 'Item B');
        env.fill(env.$('#invoice-form-items-body tr .row-price'), '200');
        await parkViaUiOrApi('Draft B');

        if (typeof wf.listDrafts === 'function' || typeof wf.getDrafts === 'function') {
          const drafts = await (wf.listDrafts ? wf.listDrafts() : wf.getDrafts());
          assert.ok(Array.isArray(drafts) && drafts.length >= 2, 'At least 2 independent parked drafts must be stored');
          const draftA = drafts.find(d => d.data && d.data.clientName === 'Cliente Draft A');
          const draftB = drafts.find(d => d.data && d.data.clientName === 'Cliente Draft B');
          assert.ok(draftA && draftB, 'Both Draft A and Draft B must coexist independently');

          if (typeof wf.restoreDraft === 'function') {
            await wf.restoreDraft(draftA.id);
          } else {
            await wf.restoreLatestDraft(draftA.id);
          }
          await env.flushPromises();
          assert.equal(env.$('form-invoice-client-name').value, 'Cliente Draft A');
        } else {
          const listBtn = findButtonByText(env, '#invoice-form-buttons, #billing-draft-banner', /lista.*borradores|borradores/i);
          if (listBtn) {
            env.click(listBtn);
            await env.flushPromises();
          }
          const container = findActiveDialogOrModal(env) || env.$('billing-draft-banner');
          const containerText = container ? container.textContent : '';
          assert.match(containerText, /Cliente Draft A/, 'Multi-draft UI must list Draft A');
          assert.match(containerText, /Cliente Draft B/, 'Multi-draft UI must list Draft B');
          const rowA = Array.from(container.querySelectorAll('tr, li, div')).find(el => (el.textContent || '').includes('Cliente Draft A'));
          const restoreBtn = rowA && (rowA.querySelector('button') || findButtonByText(env, '#billing-draft-banner', /restaurar|cargar/i));
          assert.ok(restoreBtn, 'Draft A must have restore trigger in multi-draft list');
          env.click(restoreBtn);
          await env.flushPromises();
          assert.equal(env.$('form-invoice-client-name').value, 'Cliente Draft A');
        }
      } finally {
        env.close();
      }
    }
  }
];
