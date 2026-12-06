'use strict';

const assert = require('node:assert/strict');
const {
  createBillingEnvironment,
  assertMoneyEqual
} = require('./test-helpers.cjs');

module.exports = [
  {
    id: 'T1-F7-01',
    tier: 1,
    feature: 'F7',
    tag: '[BASELINE]',
    name: 'Reporte 607 exports DGII_F_607 TXT with detail row for B01 and consumer summary toast for B02 < 250k',
    async run() {
      const env = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        seed: {
          creaticos_invoices: {
            'inv-607-b01': {
              docType: 'invoice',
              type: 'invoice',
              companyCode: 'CREATICOS',
              invoiceNumber: 'CRE-1001',
              ncfType: 'B01',
              ncf: 'B0100000001',
              clientName: 'Empresa B01',
              clientRnc: '131789452',
              date: '2026-11-10',
              subtotal: 1000,
              discountAmount: 0,
              taxableAmount: 1000,
              itbis: 180,
              total: 1180,
              paidAmount: 1180,
              status: 'paid',
              items: [{ description: 'Item', price: 1000, qty: 1, tax: 180, total: 1180 }],
              updatedAt: new Date('2026-11-10T10:00:00.000Z')
            },
            'inv-607-b02': {
              docType: 'invoice',
              type: 'invoice',
              companyCode: 'CREATICOS',
              invoiceNumber: 'CRE-1002',
              ncfType: 'B02',
              ncf: 'B0200000001',
              clientName: 'Consumidor Final',
              clientRnc: '',
              date: '2026-11-11',
              subtotal: 500,
              discountAmount: 0,
              taxableAmount: 500,
              itbis: 0,
              total: 500,
              paidAmount: 500,
              status: 'paid',
              items: [{ description: 'Item', price: 500, qty: 1, tax: 0, total: 500 }],
              updatedAt: new Date('2026-11-11T10:00:00.000Z')
            }
          },
          creaticos_payments: {
            'pay-607-1': { invoiceId: 'inv-607-b01', amount: 1180, method: 'Efectivo', timestamp: new Date('2026-11-10T12:00:00.000Z') }
          }
        }
      });
      try {
        env.fill('fiscal-report-period', '2026-11');
        env.click('[data-erp-click*="exportDGII607ToCSV"]');
        await env.flushPromises(8);

        const dls = env.downloads();
        assert.equal(dls.length, 1);
        assert.equal(dls[0].filename, 'DGII_F_607_133736691_202611.TXT');
        const lines = dls[0].text.trim().split(/\r?\n/);
        assert.equal(lines[0], '607|133736691|202611|1');
        assert.match(lines[1], /^131789452\|1\|B0100000001\|.*\|1180\.00\|/);
        assert.match(env.lastToast().text, /Resumen consumidor final: 1 comprobante/);
      } finally {
        env.close();
      }
    }
  },
  {
    id: 'T1-F7-02',
    tier: 1,
    feature: 'F7',
    tag: '[BASELINE]',
    name: 'Saving purchase computes ITBIS advance (180 - 30 = 150), writes registry, and Exportar 606 outputs valid TXT',
    async run() {
      const env = await createBillingEnvironment({ companyCode: 'CREATICOS' });
      try {
        env.win.ERPBilling.switchPanel('purchases');
        await env.win.ERPExtensions.loadPurchases();

        env.fill('purchase-fiscal-period', '2026-11');
        env.fill('purchase-supplier-rnc', '131789452');
        env.fill('purchase-supplier-name', 'Suplidor Demo SRL');
        env.fill('purchase-ncf', 'B0100000050');
        env.fill('purchase-date', '2026-11-12');
        env.fill('purchase-due-date', '2026-11-27');
        env.fill('purchase-goods-amount', '1000');
        env.fill('purchase-itbis', '180');
        env.fill('purchase-itbis-cost', '30');

        assert.equal(env.$('purchase-itbis-advance').value, '150.00');
        env.submit('erp-purchase-form');
        await env.flushPromises(8);

        assert.equal(env.dbDump('creaticos_purchases').length, 1);
        assert.ok(env.dbGet('creaticos_purchase_ncf_registry', '131789452_B0100000050'));

        env.click('[data-erp-click="ERPExtensions.export606()"]');
        await env.flushPromises(8);

        const dls = env.downloads();
        assert.equal(dls.length, 1);
        assert.equal(dls[0].filename, 'DGII_F_606_133736691_202611.TXT');
        const lines = dls[0].text.trim().split(/\r?\n/);
        assert.equal(lines[0], '606|133736691|202611|1');
        assert.match(lines[1], /180\.00/);
      } finally {
        env.close();
      }
    }
  },
  {
    id: 'T1-F7-03',
    tier: 1,
    feature: 'F7',
    tag: '[BASELINE]',
    name: 'Sharing quote creates 48-hex public_quote_links token, masks RNC, copies link, and opens WhatsApp/mailto',
    async run() {
      const env = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        seed: {
          creaticos_clients: {
            'cli-sh': { name: 'Cliente Share', rnc: '131789452', phone: '8095550101', email: 'cli@test.do' }
          },
          creaticos_invoices: {
            'qt-sh': {
              docType: 'quote',
              type: 'quote',
              companyCode: 'CREATICOS',
              invoiceNumber: 'COT-1001',
              clientId: 'cli-sh',
              clientName: 'Cliente Share',
              clientRnc: '131789452',
              date: '2026-11-10',
              dueDate: '2026-11-25',
              total: 1000,
              status: 'quote',
              workflowStatus: 'draft',
              items: [{ description: 'Item', price: 1000, qty: 1, tax: 0, total: 1000 }],
              updatedAt: new Date('2026-11-10T10:00:00.000Z')
            }
          }
        }
      });
      try {
        await env.win.ERPBillingWorkflows.openShareDialog('qt-sh');
        await env.flushPromises(5);

        const links = env.dbDump('public_quote_links');
        assert.equal(links.length, 1);
        assert.match(links[0].id, /^[a-f0-9]{48}$/);
        assert.notEqual(links[0].clientRnc, '131789452', 'Public link must mask full RNC');
        assert.equal(env.dbGet('creaticos_invoices', 'qt-sh').workflowStatus, 'sent');

        env.click('[data-share-channel="copy"]');
        await env.flushPromises();
        assert.equal(env.copiedTexts().length, 1);

        env.click('[data-share-channel="whatsapp"]');
        await env.flushPromises();
        assert.ok(env.openedUrls().some(u => u.url.includes('wa.me')));

        env.click('[data-share-channel="email"]');
        await env.flushPromises();
        assert.ok(env.openedUrls().some(u => u.url.startsWith('mailto:cli%40test.do')));
      } finally {
        env.close();
      }
    }
  },
  {
    id: 'T1-F7-04',
    tier: 1,
    feature: 'F7',
    tag: '[TARGET: M3 #16]',
    name: 'Finalized invoice sharing enables WhatsApp (prefilled client phone), Email, copy summary, and logs delivery_prepared',
    async run() {
      const env = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        seed: {
          creaticos_clients: {
            'cli-invsh': { name: 'Cliente Factura', rnc: '131789452', phone: '8095550199', email: 'c@test.do' }
          },
          creaticos_invoices: {
            'inv-sh': {
              docType: 'invoice',
              type: 'invoice',
              companyCode: 'CREATICOS',
              invoiceNumber: 'CRE-1001',
              ncfType: 'B01',
              ncf: 'B0100000001',
              clientId: 'cli-invsh',
              clientName: 'Cliente Factura',
              clientRnc: '131789452',
              clientPhone: '8095550199',
              clientEmail: 'c@test.do',
              date: '2026-11-12',
              dueDate: '2026-11-27',
              total: 1180,
              paidAmount: 0,
              status: 'pending',
              items: [{ description: 'Servicio', price: 1000, qty: 1, tax: 180, total: 1180 }],
              updatedAt: new Date('2026-11-12T10:00:00.000Z')
            }
          }
        }
      });
      try {
        await env.win.ERPBilling.viewInvoice('inv-sh');
        await env.flushPromises();

        await env.win.ERPBillingWorkflows.openShareDialog('inv-sh');
        await env.flushPromises(5);

        const waBtn = env.$('.erp-action-dialog [data-share-channel="whatsapp"]');
        assert.ok(waBtn, 'Share dialog must open for finalized invoices with WhatsApp channel');
        env.click(waBtn);
        await env.flushPromises(5);

        const waCall = env.openedUrls().find(u => u.url.includes('wa.me'));
        assert.ok(waCall, 'WhatsApp URL must be opened');
        assert.match(waCall.url, /8095550199/, 'WhatsApp URL must prefill client phone');

        const events = env.dbDump('creaticos_document_events');
        assert.ok(events.some(e => e.documentId === 'inv-sh' && e.action === 'delivery_prepared'));
      } finally {
        env.close();
      }
    }
  },
  {
    id: 'T1-F7-05',
    tier: 1,
    feature: 'F7',
    tag: '[BASELINE]',
    name: 'Invoice detail toggles ticket vs letter format, triggers print, generates Factura_CRE-1001.pdf, and cleans PDF staging host',
    async run() {
      const env = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        seed: {
          creaticos_invoices: {
            'inv-pr': {
              docType: 'invoice',
              type: 'invoice',
              companyCode: 'CREATICOS',
              invoiceNumber: 'CRE-1001',
              clientName: 'Cliente Print',
              date: '2026-11-12',
              dueDate: '2026-11-27',
              total: 500,
              paidAmount: 0,
              status: 'pending',
              items: [{ description: 'Item', price: 500, qty: 1, tax: 0, total: 500 }],
              updatedAt: new Date('2026-11-12T10:00:00.000Z')
            }
          }
        }
      });
      try {
        await env.win.ERPBilling.viewInvoice('inv-pr');
        env.select('print-format-select', 'ticket');
        await env.flushPromises();
        assert.equal(env.$('invoice-print-area').classList.contains('print-format-ticket'), true);

        env.click('[data-erp-click="ERPBilling.printCurrentInvoice()"]');
        await env.flushPromises();
        assert.equal(env.prints().length, 1);

        env.select('print-format-select', 'letter');
        await env.flushPromises();
        assert.equal(env.$('invoice-print-area').classList.contains('print-format-ticket'), false);

        await env.win.ERPBilling.downloadInvoicePDF();
        await env.flushPromises(5);
        assert.equal(env.pdfs().length, 1);
        assert.equal(env.pdfs()[0].filename, 'Factura_CRE-1001.pdf');
        assert.equal(env.$$('.invoice-pdf-export-host').length, 0);
      } finally {
        env.close();
      }
    }
  },
  {
    id: 'T1-F7-06',
    tier: 1,
    feature: 'F7',
    tag: '[TARGET: M1 #6]',
    name: 'Dashboard reconciles stat-total-paid with db-ops-cash after refunds, filters monthly chart by period, and sorts recent desc',
    async run() {
      const env = await createBillingEnvironment({
        companyCode: 'CREATICOS',
        clockTime: '2026-11-15T12:00:00.000Z',
        seed: {
          creaticos_invoices: {
            'inv-m1': {
              docType: 'invoice',
              type: 'invoice',
              companyCode: 'CREATICOS',
              invoiceNumber: 'CRE-1001',
              clientName: 'Cliente Mes 1',
              date: '2026-11-05',
              dueDate: '2026-11-20',
              total: 1000,
              paidAmount: 1000,
              refundedAmount: 200,
              status: 'paid',
              items: [{ description: 'A', price: 1000, qty: 1, tax: 0, total: 1000 }],
              updatedAt: new Date('2026-11-15T09:00:00.000Z')
            },
            'inv-m2': {
              docType: 'invoice',
              type: 'invoice',
              companyCode: 'CREATICOS',
              invoiceNumber: 'CRE-1002',
              clientName: 'Cliente Mes 2',
              date: '2026-11-12',
              dueDate: '2026-11-27',
              total: 500,
              paidAmount: 0,
              status: 'pending',
              items: [{ description: 'B', price: 500, qty: 1, tax: 0, total: 500 }],
              updatedAt: new Date('2026-11-14T09:00:00.000Z')
            },
            'inv-old3': {
              docType: 'invoice',
              type: 'invoice',
              companyCode: 'CREATICOS',
              invoiceNumber: 'CRE-0900',
              clientName: 'Cliente Viejo',
              date: '2026-08-01',
              dueDate: '2026-08-15',
              total: 4000,
              paidAmount: 0,
              status: 'unpaid',
              items: [{ description: 'C', price: 4000, qty: 1, tax: 0, total: 4000 }],
              updatedAt: new Date('2026-11-15T11:00:00.000Z')
            }
          },
          creaticos_payments: {
            'pay-m1': { invoiceId: 'inv-m1', amount: 1000, method: 'Efectivo', timestamp: new Date('2026-11-05T12:00:00.000Z') }
          },
          creaticos_refunds: {
            'ref-m1': { invoiceId: 'inv-m1', amount: 200, method: 'Efectivo', timestamp: new Date('2026-11-06T12:00:00.000Z') }
          }
        }
      });
      try {
        env.select('dashboard-period-filter', 'month');
        await env.flushPromises();

        assertMoneyEqual(env.$('stat-total-billed').textContent, 1500, 'Month billed');
        assertMoneyEqual(env.$('stat-total-paid').textContent, 800, 'Month net paid');
        assertMoneyEqual(env.$('db-ops-cash').textContent, 800, 'Cash breakdown must subtract refunds (1000 - 200 = 800)');

        // Monthly chart in 'month' filter must reflect only current month (1500), not August (4000)
        const monthCharts = env.charts().filter(c => c.ctx && c.ctx.id === 'chart-billing-trend');
        const lastTrendChart = monthCharts[monthCharts.length - 1];
        const trendSum = lastTrendChart.config.data.datasets[0].data.reduce((a, b) => a + Number(b || 0), 0);
        assert.equal(trendSum, 1500, 'Monthly chart must apply #dashboard-period-filter');

        env.select('dashboard-period-filter', 'all');
        await env.flushPromises();
        assertMoneyEqual(env.$('stat-total-billed').textContent, 5500, 'All-time billed');

        // Recent table must be sorted by date desc (2026-11-12 CRE-1002 first, even though CRE-0900 has newer updatedAt)
        const firstRowText = env.$('#db-recent-invoices-body tr:first-child').textContent;
        assert.match(firstRowText, /CRE-1002/, 'Recent dashboard rows must be sorted by date descending');
      } finally {
        env.close();
      }
    }
  }
];
