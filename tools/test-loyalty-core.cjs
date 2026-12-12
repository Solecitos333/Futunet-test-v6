const assert = require('node:assert/strict');
const test = require('node:test');
const core = require('../js/loyalty-core.js');

test('Code 128: cada símbolo ocupa 11 módulos y respeta la paridad barras pares / espacios impares', () => {
  const patterns = core.CODE128_PATTERNS;
  assert.equal(patterns.length, 107);
  assert.equal(new Set(patterns).size, 107, 'no debe haber patrones repetidos');
  patterns.slice(0, 106).forEach((pattern, index) => {
    const w = Array.from(pattern, Number);
    assert.equal(w.reduce((a, b) => a + b, 0), 11, `símbolo ${index}`);
    assert.equal((w[0] + w[2] + w[4]) % 2, 0, `barras pares en símbolo ${index}`);
    assert.equal((w[1] + w[3] + w[5]) % 2, 1, `espacios impares en símbolo ${index}`);
  });
  assert.equal(Array.from(patterns[106], Number).reduce((a, b) => a + b, 0), 13, 'parada de 13 módulos');
});

test('Code 128B: calcula el dígito de control estándar', () => {
  // 104 + 48·1 + 42·2 + 42·3 + 17·4 + 18·5 + 19·6 + 35·7 = 879; 879 mod 103 = 55.
  const values = core.code128Values('PJJ123C');
  assert.equal(values[0], 104);
  assert.equal(values[values.length - 2], 55);
  assert.equal(values[values.length - 1], 106);
  const widths = core.code128Widths('FTN-ABCD-2345');
  assert.equal(widths.reduce((a, b) => a + b, 0), 11 * (13 + 2) + 13);
  assert.match(core.code128Svg('FTN-ABCD-2345'), /^<svg[^>]+aria-label="Código de barras FTN-ABCD-2345"/);
  assert.throws(() => core.code128Values('ñ'));
});

test('genera y normaliza números de tarjeta sin caracteres ambiguos', () => {
  let seed = 0;
  const card = core.generateCardNumber(max => (seed++ * 7) % max);
  assert.ok(core.isValidCardNumber(card), card);
  for (let i = 0; i < 200; i += 1) assert.ok(core.isValidCardNumber(core.generateCardNumber()));
  assert.equal(core.normalizeCardNumber(' ftn abcd 2345 '), 'FTN-ABCD-2345');
  assert.equal(core.normalizeCardNumber('ABCD2345'), 'FTN-ABCD-2345');
  assert.equal(core.normalizeCardNumber('FTN-ABCD-2340'), '', 'el 0 no forma parte del alfabeto');
  assert.equal(core.normalizeCardNumber('FTN-ABCD-23'), '');
});

test('niveles por puntos acumulados', () => {
  const { tiers } = core.normalizeSettings({});
  assert.equal(core.tierFor(0, tiers).current.id, 'bronce');
  const plata = core.tierFor(1500, tiers);
  assert.equal(plata.current.id, 'plata');
  assert.equal(plata.next.id, 'oro');
  assert.equal(plata.pointsToNext, 1500);
  assert.equal(plata.progress, 0.25);
  const oro = core.tierFor(9999, tiers);
  assert.equal(oro.current.id, 'oro');
  assert.equal(oro.next, null);
});

test('normaliza la configuración: enteros, límites, niveles desde 0 y premios válidos', () => {
  const settings = core.normalizeSettings({
    pointsOnTimeInvoice: '150.9', pointsPerVisit: -5, pointsOnTimeInternet: 10000000,
    tiers: [{ name: 'VIP', min: 500 }],
    rewards: [{ name: 'Gorra', cost: '300' }, { name: 'Gorra', cost: 10 }, { name: '', cost: 5 }, { name: 'Gratis', cost: 0 }]
  });
  assert.equal(settings.pointsOnTimeInvoice, 150);
  assert.equal(settings.pointsPerVisit, 0);
  assert.equal(settings.pointsOnTimeInternet, core.MAX_POINTS_PER_MOVEMENT);
  assert.deepEqual(settings.tiers.map(t => t.min), [0, 500]);
  assert.deepEqual(settings.rewards, [{ id: 'gorra', name: 'Gorra', cost: 300, active: true }]);
  assert.equal(core.normalizeSettings({ enabled: false }).enabled, false);
});

// Horas en UTC: República Dominicana es UTC−4, así que 03:00Z del 16 todavía es el 15 a las 23:00.
const utc = (y, m, d, h) => new Date(Date.UTC(y, m - 1, d, h));

test('el día de negocio es el de República Dominicana, sin importar la zona del equipo', () => {
  assert.equal(core.toBusinessDateString(utc(2026, 12, 16, 3)), '2026-12-15');
  assert.equal(core.toBusinessDateString(utc(2026, 12, 16, 4)), '2026-12-16');
  assert.equal(core.toBusinessDateString({ toDate: () => utc(2027, 1, 1, 2) }), '2026-12-31', 'acepta Timestamp de Firestore');
});

test('pago a tiempo: solo facturas a crédito saldadas hasta el vencimiento, según la hora del cobro', () => {
  const invoice = { docType: 'invoice', status: 'paid', date: '2026-12-01', dueDate: '2026-12-15' };
  assert.equal(core.isInvoicePaidOnTime(invoice, utc(2026, 12, 16, 3)), true, '15 dic 23:00 en RD');
  assert.equal(core.isInvoicePaidOnTime(invoice, utc(2026, 12, 16, 5)), false, '16 dic 01:00 en RD');
  assert.equal(core.isInvoicePaidOnTime(invoice, null), false, 'sin hora de cobro no hay premio');
  assert.equal(core.isInvoicePaidOnTime({ ...invoice, status: 'partial' }, utc(2026, 12, 10, 12)), false);
  assert.equal(core.isInvoicePaidOnTime({ ...invoice, date: '2026-12-15' }, utc(2026, 12, 15, 12)), false, 'venta de contado');
  assert.equal(core.isInvoicePaidOnTime({ ...invoice, docType: 'quote' }, utc(2026, 12, 10, 12)), false);
  assert.equal(core.isInvoicePaidOnTime({ ...invoice, dueDate: '' }, utc(2026, 12, 10, 12)), false);
});

test('mensualidad de internet: un premio por mes, nunca si estaba suspendido', () => {
  assert.equal(core.internetOnTimePeriod(utc(2027, 1, 1, 2), false), '2026-12', '31 dic 22:00 en RD');
  assert.equal(core.internetOnTimePeriod(utc(2026, 12, 3, 12), true), '');
  assert.equal(core.internetAwardId('abc', '2026-12'), 'net_abc_2026-12');
  assert.equal(core.visitId('abc', utc(2026, 1, 5, 12)), 'visit_abc_2026-01-05');
  assert.equal(core.invoiceAwardId('futunetsrl', 'X1'), 'inv_FUTUNETSRL_X1');
});

test('canje requiere saldo suficiente y premio activo', () => {
  assert.equal(core.canRedeem(500, { cost: 500, active: true }), true);
  assert.equal(core.canRedeem(499, { cost: 500, active: true }), false);
  assert.equal(core.canRedeem(900, { cost: 500, active: false }), false);
});
