'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const core = require('../js/billing-core.js');

const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');

const session = { id: 's1', openedBy: 'a@b.com', initialCash: 1000, salesCash: 500.5, salesCard: 200, salesNfc: 50, salesTransfer: 75, salesCredit: 0, notes: 'ok' };

test('guarda de caja: sesión abierta pasa', () => {
  assert.equal(core.requireOpenCashSession({ id: 'x', status: 'open' }), true);
});
test('guarda de caja: null, sin id o cerrada lanza error claro', () => {
  assert.throws(() => core.requireOpenCashSession(null), /abrir una sesión de caja/);
  assert.throws(() => core.requireOpenCashSession({}), /abrir una sesión de caja/);
  assert.throws(() => core.requireOpenCashSession({ id: 'x', status: 'closed' }), /cerrada/);
});
test('expectedCashFor suma fondo + efectivo y tolera datos inválidos', () => {
  assert.equal(core.expectedCashFor(session), 1500.5);
  assert.equal(core.expectedCashFor(null), 0);
  assert.equal(core.expectedCashFor({ initialCash: 'abc', salesCash: 10.005 }), 10.01);
});
test('buildZReport agrupa por medio de pago, ventas y anulaciones', () => {
  const invs = [
    { id: 'i1', cashSessionId: 's1', docType: 'invoice', total: 100, paymentMethod: 'Efectivo', invoiceNumber: 'A1' },
    { id: 'i2', cashSessionId: 's1', docType: 'invoice', total: 50.25, paymentMethod: 'Tarjeta', invoiceNumber: 'A2' },
    { id: 'i3', cashSessionId: 's1', docType: 'invoice', total: 30, paymentMethod: 'Efectivo', status: 'cancelled', invoiceNumber: 'A3' },
    { id: 'i4', cashSessionId: 's2', docType: 'invoice', total: 999, paymentMethod: 'Efectivo' },
    { id: 'i5', cashSessionId: 's1', docType: 'quote', total: 777, paymentMethod: 'Efectivo' },
    null
  ];
  const r = core.buildZReport({ ...session, realCash: 1490.5 }, invs);
  assert.equal(r.salesCount, 2);
  assert.equal(r.salesTotal, 150.25);
  assert.equal(r.byMethod.cash, 100);
  assert.equal(r.byMethod.card, 50.25);
  assert.equal(r.cancelledCount, 1);
  assert.equal(r.cancelledTotal, 30);
  assert.equal(r.expectedCash, 1500.5);
  assert.equal(r.difference, -10);
  assert.equal(r.sessionTotals.card, 250);
});
test('buildZReport borde: sin facturas ni conteo real deja diferencia nula', () => {
  const r = core.buildZReport(session, undefined);
  assert.equal(r.salesCount, 0);
  assert.equal(r.realCash, null);
  assert.equal(r.difference, null);
});
test('buildZReport error: sesión requerida', () => {
  assert.throws(() => core.buildZReport(null, []), /Sesión de caja requerida/);
});
test('zReportToCsv exporta diferencia negativa sin prefijo y neutraliza fórmulas', () => {
  const r = core.buildZReport({ ...session, realCash: 1000, notes: '=cmd()' }, []);
  const csv = core.zReportToCsv(r);
  assert.match(csv, /"Diferencia",-500\.5/);
  assert.match(csv, /"'=cmd\(\)"/);
  assert.equal(core.zReportToCsv(null).split('\r\n')[0], '"Campo","Valor"');
});
test('matchPosProductByCode: código de barras/SKU exacto, sin distinguir mayúsculas', () => {
  const products = [{ sku: 'ABC-1', barcode: '7501' }, { sku: 'X2' }];
  assert.equal(core.matchPosProductByCode(products, '7501'), products[0]);
  assert.equal(core.matchPosProductByCode(products, ' abc-1 '), products[0]);
  assert.equal(core.matchPosProductByCode(products, 'AB'), null);
  assert.equal(core.matchPosProductByCode(products, ''), null);
  assert.equal(core.matchPosProductByCode(null, 'x'), null);
});
test('contratos: handlers del reporte Z permitidos y UI sin inline', () => {
  const events = read('js/billing-events.js');
  assert.match(events, /'printZReport'/);
  assert.match(events, /'exportZReportCsv'/);
  const html = read('facturacion.html');
  assert.match(html, /id="modal-z-report"/);
  assert.match(html, /pos-shortcuts-hint/);
  assert.doesNotMatch(html.slice(html.indexOf('id="modal-z-report"'), html.indexOf('id="modal-z-report"') + 1200), /onclick=|style=/);
});
test('guarda de caja cableada en POS y firestore.rules exige datos de cierre', () => {
  const js = read('js/facturacion.js');
  assert.match(js, /ensurePosCashSession\('registrar la venta'\)/);
  assert.match(js, /showZReport\(closedSnapshot\)/);
  const rules = read('firestore.rules');
  assert.match(rules, /request\.resource\.data\.realCash is number/);
});
