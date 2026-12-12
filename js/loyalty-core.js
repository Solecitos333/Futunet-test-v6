/**
 * Futunet Fidelidad — núcleo de reglas (sin Firestore ni DOM).
 * Se usa en el navegador (window.FutunetLoyaltyCore) y en las pruebas de Node.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.FutunetLoyaltyCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const CARD_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  const CARD_PATTERN = /^FTN-[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$/;
  const MAX_POINTS_PER_MOVEMENT = 100000;

  const TRANSACTION_TYPES = {
    ontime_invoice: 'Pago a tiempo de factura',
    ontime_internet: 'Mensualidad de internet a tiempo',
    visit: 'Visita a la tienda',
    redeem: 'Canje de premio',
    adjust: 'Ajuste manual'
  };

  // Valores de ejemplo: se pueden cambiar desde Facturación → Fidelidad.
  const DEFAULT_SETTINGS = Object.freeze({
    enabled: true,
    pointsOnTimeInvoice: 100,
    pointsOnTimeInternet: 100,
    pointsPerVisit: 10,
    tiers: [
      { id: 'bronce', name: 'Bronce', min: 0 },
      { id: 'plata', name: 'Plata', min: 1000 },
      { id: 'oro', name: 'Oro', min: 3000 }
    ],
    rewards: [
      { id: 'desc-equipos-500', name: 'RD$500 de descuento en equipos de la tienda', cost: 500, active: true },
      { id: 'desc-mensualidad-10', name: '10% de descuento en tu próxima mensualidad', cost: 800, active: true },
      { id: 'velocidad-1-mes', name: 'Un mes de velocidad mejorada', cost: 1200, active: true },
      { id: 'visita-tecnica', name: 'Visita técnica gratis', cost: 1500, active: true }
    ]
  });

  function toInt(value, fallback) {
    const number = Number(value);
    return Number.isFinite(number) ? Math.trunc(number) : fallback;
  }

  function clampPoints(value, fallback) {
    const number = toInt(value, fallback);
    return Math.min(MAX_POINTS_PER_MOVEMENT, Math.max(0, number));
  }

  function cleanText(value, maxLength) {
    return String(value == null ? '' : value).replace(/\s+/g, ' ').trim().slice(0, maxLength);
  }

  function slugify(value) {
    return cleanText(value, 60)
      .toLowerCase()
      .normalize('NFD').replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'premio';
  }

  /** Combina la configuración guardada con los valores por defecto y la sanea. */
  function normalizeSettings(raw) {
    const source = raw && typeof raw === 'object' ? raw : {};
    const settings = {
      enabled: source.enabled !== false,
      pointsOnTimeInvoice: clampPoints(source.pointsOnTimeInvoice, DEFAULT_SETTINGS.pointsOnTimeInvoice),
      pointsOnTimeInternet: clampPoints(source.pointsOnTimeInternet, DEFAULT_SETTINGS.pointsOnTimeInternet),
      pointsPerVisit: clampPoints(source.pointsPerVisit, DEFAULT_SETTINGS.pointsPerVisit)
    };

    const tiersSource = Array.isArray(source.tiers) && source.tiers.length ? source.tiers : DEFAULT_SETTINGS.tiers;
    const tiers = tiersSource
      .map(tier => ({
        id: slugify(tier && (tier.id || tier.name)),
        name: cleanText(tier && tier.name, 40),
        min: clampPoints(tier && tier.min, 0)
      }))
      .filter(tier => tier.name)
      .sort((a, b) => a.min - b.min);
    if (!tiers.length || tiers[0].min !== 0) tiers.unshift({ id: 'miembro', name: 'Miembro', min: 0 });
    settings.tiers = tiers.slice(0, 6);

    const rewardsSource = Array.isArray(source.rewards) ? source.rewards : DEFAULT_SETTINGS.rewards;
    const seen = new Set();
    settings.rewards = rewardsSource
      .map(reward => ({
        id: slugify(reward && (reward.id || reward.name)),
        name: cleanText(reward && reward.name, 100),
        cost: clampPoints(reward && reward.cost, 0),
        active: !(reward && reward.active === false)
      }))
      .filter(reward => {
        if (!reward.name || reward.cost <= 0 || seen.has(reward.id)) return false;
        seen.add(reward.id);
        return true;
      })
      .slice(0, 30);
    return settings;
  }

  /** Genera un número de tarjeta FTN-XXXX-XXXX sin caracteres ambiguos (0/O, 1/I). */
  function generateCardNumber(randomInt) {
    const pick = typeof randomInt === 'function'
      ? randomInt
      : max => Math.floor(Math.random() * max);
    let body = '';
    for (let index = 0; index < 8; index += 1) body += CARD_ALPHABET[pick(CARD_ALPHABET.length)];
    return `FTN-${body.slice(0, 4)}-${body.slice(4)}`;
  }

  /** Acepta lo que entrega un lector o lo que escribe el cajero y lo lleva al formato canónico. */
  function normalizeCardNumber(input) {
    const compact = String(input || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    const body = compact.startsWith('FTN') ? compact.slice(3) : compact;
    if (body.length !== 8) return '';
    const candidate = `FTN-${body.slice(0, 4)}-${body.slice(4)}`;
    return CARD_PATTERN.test(candidate) ? candidate : '';
  }

  function isValidCardNumber(value) {
    return CARD_PATTERN.test(String(value || ''));
  }

  /** Nivel actual según los puntos acumulados históricamente (los canjes no bajan de nivel). */
  function tierFor(lifetimePoints, tiers) {
    const list = (tiers && tiers.length ? tiers : normalizeSettings({}).tiers).slice().sort((a, b) => a.min - b.min);
    const points = Math.max(0, toInt(lifetimePoints, 0));
    let currentIndex = 0;
    list.forEach((tier, index) => { if (points >= tier.min) currentIndex = index; });
    const current = list[currentIndex];
    const next = list[currentIndex + 1] || null;
    const progress = next ? Math.min(1, (points - current.min) / Math.max(1, next.min - current.min)) : 1;
    return { current, next, progress, pointsToNext: next ? next.min - points : 0 };
  }

  // República Dominicana usa UTC−4 todo el año (sin horario de verano). Las reglas de Firestore
  // calculan el mismo día de negocio, así que no se usa la zona horaria del equipo.
  const BUSINESS_UTC_OFFSET_HOURS = -4;

  function toBusinessDateString(value) {
    const date = value && typeof value.toDate === 'function' ? value.toDate() : (value instanceof Date ? value : new Date(value));
    if (Number.isNaN(date.getTime())) return '';
    return new Date(date.getTime() + BUSINESS_UTC_OFFSET_HOURS * 3600000).toISOString().slice(0, 10);
  }

  /**
   * Una factura cuenta como pagada a tiempo si quedó saldada con un cobro hecho
   * en la fecha de vencimiento o antes. Los abonos parciales no suman hasta saldarla.
   * `paymentDate` es la marca de tiempo del cobro que la saldó (no la hora actual).
   */
  function isInvoicePaidOnTime(invoice, paymentDate) {
    if (!invoice || invoice.docType !== 'invoice' || invoice.status !== 'paid') return false;
    const due = String(invoice.dueDate || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(due)) return false;
    // Las ventas de contado (vencen el mismo día que se emiten) no son "pagos a tiempo".
    const issued = String(invoice.date || '').slice(0, 10);
    if (issued && issued >= due) return false;
    if (!paymentDate) return false;
    const paid = toBusinessDateString(paymentDate);
    return Boolean(paid) && paid <= due;
  }

  /**
   * La mensualidad de internet vence cada fin de mes: un comprobante enviado dentro del mes
   * cuenta para ese mes, salvo que el servicio estuviera suspendido por falta de pago.
   */
  function internetOnTimePeriod(submittedAt, wasSuspended) {
    if (wasSuspended) return '';
    const day = toBusinessDateString(submittedAt);
    return day ? day.slice(0, 7) : '';
  }

  function invoiceAwardId(companyCode, invoiceId) {
    return `inv_${String(companyCode || '').toUpperCase()}_${String(invoiceId || '')}`;
  }

  function internetAwardId(uid, period) {
    return `net_${uid}_${period}`;
  }

  function visitId(uid, date) {
    return `visit_${uid}_${toBusinessDateString(date || new Date())}`;
  }

  function canRedeem(balance, reward) {
    return Boolean(reward && reward.active !== false && reward.cost > 0 && toInt(balance, 0) >= reward.cost);
  }

  function describeTransaction(type) {
    return TRANSACTION_TYPES[type] || 'Movimiento';
  }

  // ─── Código de barras Code 128 (subconjunto B) ───
  // Anchos barra/espacio de cada símbolo 0–106 (106 = parada).
  const CODE128_PATTERNS = [
    '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213',
    '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132',
    '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211',
    '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
    '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331',
    '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111',
    '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214',
    '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
    '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141',
    '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141',
    '114131', '311141', '411131', '211412', '211214', '211232', '2331112'
  ];
  const CODE128_START_B = 104;
  const CODE128_STOP = 106;

  /** Devuelve los valores de símbolo (inicio, datos, control, parada). */
  function code128Values(text) {
    const value = String(text || '');
    if (!value || !/^[\x20-\x7E]+$/.test(value)) throw new Error('Code 128B solo admite texto ASCII imprimible.');
    const data = Array.from(value, char => char.charCodeAt(0) - 32);
    let checksum = CODE128_START_B;
    data.forEach((symbol, index) => { checksum += symbol * (index + 1); });
    return [CODE128_START_B, ...data, checksum % 103, CODE128_STOP];
  }

  /** Lista de anchos alternando barra/espacio, empezando por barra. */
  function code128Widths(text) {
    return code128Values(text).flatMap(symbol => Array.from(CODE128_PATTERNS[symbol], Number));
  }

  /** SVG autónomo con zona de silencio de 10 módulos a cada lado. */
  function code128Svg(text, options) {
    const opts = options || {};
    const moduleWidth = opts.moduleWidth || 2;
    const height = opts.height || 70;
    const quiet = 10 * moduleWidth;
    const widths = code128Widths(text);
    let x = quiet;
    let bars = '';
    widths.forEach((width, index) => {
      const w = width * moduleWidth;
      if (index % 2 === 0) bars += `<rect x="${x}" y="0" width="${w}" height="${height}"/>`;
      x += w;
    });
    const total = x + quiet;
    const label = String(text).replace(/[<>&"]/g, '');
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${height}" width="${total}" height="${height}" role="img" aria-label="Código de barras ${label}" preserveAspectRatio="none"><rect width="${total}" height="${height}" fill="#fff"/><g fill="#000">${bars}</g></svg>`;
  }

  return {
    CARD_PATTERN,
    DEFAULT_SETTINGS,
    TRANSACTION_TYPES,
    MAX_POINTS_PER_MOVEMENT,
    CODE128_PATTERNS,
    normalizeSettings,
    generateCardNumber,
    normalizeCardNumber,
    isValidCardNumber,
    tierFor,
    toBusinessDateString,
    isInvoicePaidOnTime,
    internetOnTimePeriod,
    invoiceAwardId,
    internetAwardId,
    visitId,
    canRedeem,
    describeTransaction,
    code128Values,
    code128Widths,
    code128Svg,
    slugify
  };
});
