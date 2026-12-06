'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createBillingEnvironment, PROJECT_ROOT } = require('../harness/billing-env.cjs');

function parseMoneyText(text) {
  const cleaned = String(text || '')
    .replace(/RD\$/gi, '')
    .replace(/\u00a0/g, ' ')
    .replace(/[^0-9.,-]/g, '')
    .replace(/,/g, '');
  const val = Number(cleaned);
  return Number.isFinite(val) ? val : NaN;
}

function assertMoneyEqual(actualText, expectedNumber, message) {
  const actual = parseMoneyText(actualText);
  assert.ok(
    Number.isFinite(actual) && Math.abs(actual - expectedNumber) < 0.015,
    `${message || 'Money mismatch'}: expected ${expectedNumber.toFixed(2)}, got "${actualText}" (parsed ${actual})`
  );
}

function addDaysIso(isoDate, days) {
  const [y, m, d] = String(isoDate).split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

function fillInvoiceRow(env, rowIndex, { description, productId, price, qty, tax, taxPercent, discount, unitCost }) {
  const rows = env.$$('#invoice-form-items-body tr');
  assert.ok(rows[rowIndex], `Invoice row ${rowIndex} must exist`);
  const row = rows[rowIndex];

  const descEl = row.querySelector('.row-product-search');
  const idEl = row.querySelector('.row-product-id');
  const priceEl = row.querySelector('.row-price');
  const qtyEl = row.querySelector('.row-qty');
  const taxEl = row.querySelector('.row-tax');
  const discEl = row.querySelector('.row-discount');
  const costEl = row.querySelector('.row-cost');

  if (productId !== undefined && idEl) idEl.value = String(productId);
  if (description !== undefined && descEl) {
    descEl.value = String(description);
    descEl.dispatchEvent(new env.win.Event('input', { bubbles: true }));
  }
  if (unitCost !== undefined && costEl) {
    costEl.value = String(unitCost);
  }
  if (taxPercent !== undefined && taxEl) {
    taxEl.dataset.percent = String(taxPercent);
    taxEl.dataset.override = 'false';
  }
  if (price !== undefined && priceEl) {
    priceEl.value = String(price);
    priceEl.dispatchEvent(new env.win.Event('input', { bubbles: true }));
  }
  if (qty !== undefined && qtyEl) {
    qtyEl.value = String(qty);
    qtyEl.dispatchEvent(new env.win.Event('input', { bubbles: true }));
  }
  if (discount !== undefined && discEl) {
    discEl.value = String(discount);
    discEl.dispatchEvent(new env.win.Event('input', { bubbles: true }));
  }
  if (tax !== undefined && taxEl) {
    taxEl.value = String(tax);
    taxEl.dispatchEvent(new env.win.Event('input', { bubbles: true }));
  }
  return row;
}

function findPosProductCard(env, productTitle) {
  const cards = env.$$('#pos-products-grid-list .pos-product-card');
  return cards.find(c => (c.textContent || '').includes(productTitle)) || null;
}

function operatorUser(companyCode = 'CREATICOS', extra = {}) {
  const prefix = companyCode === 'CREATICOS' ? 'creaticos' : 'futunetsrl';
  return Object.assign(
    {
      uid: 'e2e-op-1',
      email: 'operador@futunet.com.do',
      displayName: 'Operador E2E',
      emailVerified: true,
      role: 'erp_operator',
      roles: ['erp_operator', `${prefix}_operator`],
      companyCode,
      getIdToken: async () => 'e2e-operator-token'
    },
    extra
  );
}

function hasToastMatching(env, pattern, expectedTone) {
  const list = env.toasts();
  return list.some(t => {
    const matchesText = pattern instanceof RegExp ? pattern.test(t.text) : t.text.includes(pattern);
    if (!matchesText) return false;
    if (!expectedTone) return true;
    return t.className.includes(expectedTone);
  });
}

function resolveRoots(env, rootSelector) {
  if (!rootSelector) return [env.win.document];
  try {
    const many = env.$$(rootSelector);
    if (many.length > 0) return many;
  } catch (_) {
    // Fall back to single element lookup
  }
  const single = env.$(rootSelector);
  return single ? [single] : [];
}

function findButtonByText(env, rootSelector, textRegex) {
  const roots = resolveRoots(env, rootSelector);
  for (const root of roots) {
    const candidates = Array.from(root.querySelectorAll('button, [role="button"], a.admin-btn'));
    const found = candidates.find(btn => {
      const label = [
        btn.textContent || '',
        btn.getAttribute('title') || '',
        btn.getAttribute('aria-label') || ''
      ].join(' ').trim();
      return textRegex.test(label);
    });
    if (found) return found;
  }
  return null;
}

function findInputByLabel(env, rootSelector, labelRegex, inputSelector = 'input, select, textarea') {
  const roots = resolveRoots(env, rootSelector);
  for (const root of roots) {
    const controls = Array.from(root.querySelectorAll(inputSelector));
    const found = controls.find(ctrl => {
      const aria = ctrl.getAttribute('aria-label') || '';
      const ph = ctrl.getAttribute('placeholder') || '';
      const title = ctrl.getAttribute('title') || '';
      let labelText = '';
      if (ctrl.id) {
        const lbl = env.win.document.querySelector(`label[for="${ctrl.id}"]`);
        if (lbl) labelText = lbl.textContent || '';
      }
      if (!labelText) {
        const parentLabel = ctrl.closest('label');
        if (parentLabel) labelText = parentLabel.textContent || '';
      }
      const combined = `${labelText} ${aria} ${ph} ${title}`.trim();
      return labelRegex.test(combined);
    });
    if (found) return found;
  }
  return null;
}

function findActiveDialogOrModal(env) {
  return env.$('.erp-action-dialog.is-open, .admin-modal.is-open');
}

async function openPosTab(env) {
  env.win.ERPBilling.switchPanel('invoices');
  env.win.ERPBilling.switchSubTab('invoices', 'pos');
  await env.flushPromises();
}

async function waitForPrints(env, minCount = 1, maxTicks = 20) {
  for (let i = 0; i < maxTicks && env.prints().length < minCount; i += 1) {
    await new Promise(resolve => setTimeout(resolve, 40));
  }
  return env.prints();
}

function allCanonicalFeaturePairs() {
  const pairs = [];
  for (let i = 1; i <= 8; i += 1) {
    for (let j = i + 1; j <= 8; j += 1) {
      pairs.push(`F${i}-F${j}`);
    }
  }
  return pairs;
}

function hasFacturacionUHiddenRule(env) {
  const links = Array.from(env.win.document.querySelectorAll('link[rel="stylesheet"]'));
  const loadsFacturacionCss = links.some(l => /css\/facturacion\.css/i.test(l.getAttribute('href') || ''));
  if (!loadsFacturacionCss) return { definesHidden: false, hasImportant: false };
  const cssText = fs.readFileSync(path.join(PROJECT_ROOT, 'css', 'facturacion.css'), 'utf8');
  const match = cssText.match(/\.u-hidden\s*\{([^}]*)\}/);
  if (!match) return { definesHidden: false, hasImportant: false };
  const body = match[1];
  const definesHidden = /\bdisplay\s*:\s*none\b/i.test(body);
  const hasImportant = /\bdisplay\s*:\s*none\s*!important\b/i.test(body);
  return { definesHidden, hasImportant };
}

function assertElementHidden(env, target, message) {
  const el = typeof target === 'string' ? env.$(target) : target;
  assert.ok(el, `${message || 'Element must exist'}: ${String(target)}`);
  const computedDisplay = env.win.getComputedStyle(el).display;
  if (el.hidden === true || el.style.display === 'none' || computedDisplay === 'none') {
    return el;
  }
  if (el.classList.contains('u-hidden')) {
    const inlineDisplay = (el.style.display || '').trim().toLowerCase();
    const cssRule = hasFacturacionUHiddenRule(env);
    const overriddenByInline = Boolean(inlineDisplay && inlineDisplay !== 'none' && !cssRule.hasImportant);
    assert.ok(
      cssRule.definesHidden && !overriddenByInline,
      `${message || 'Element with .u-hidden must hide via CSS display:none without inline override'} (inline="${el.style.display}", definesHidden=${cssRule.definesHidden})`
    );
    return el;
  }
  assert.fail(`${message || 'Expected element to be hidden'} (hidden=${el.hidden}, style.display="${el.style.display}", class="${el.className}", computed="${computedDisplay}")`);
}

function assertElementVisible(env, target, message) {
  const el = typeof target === 'string' ? env.$(target) : target;
  assert.ok(el, `${message || 'Element must exist'}: ${String(target)}`);
  assert.equal(el.hidden, false, `${message || 'Expected element not to have hidden=true'}`);
  assert.notEqual(el.style.display, 'none', `${message || 'Expected element style.display !== none'}`);
  const computedDisplay = env.win.getComputedStyle(el).display;
  assert.notEqual(computedDisplay, 'none', `${message || 'Expected computed display !== none'}`);
  if (el.classList.contains('u-hidden')) {
    const inlineDisplay = (el.style.display || '').trim().toLowerCase();
    const cssRule = hasFacturacionUHiddenRule(env);
    assert.ok(
      inlineDisplay && inlineDisplay !== 'none' && !cssRule.hasImportant,
      `${message || 'Element with .u-hidden must explicitly override display via inline style without !important'} (inline="${el.style.display}", hasImportant=${cssRule.hasImportant})`
    );
  }
  return el;
}

module.exports = {
  createBillingEnvironment,
  parseMoneyText,
  assertMoneyEqual,
  addDaysIso,
  fillInvoiceRow,
  findPosProductCard,
  operatorUser,
  hasToastMatching,
  findButtonByText,
  findInputByLabel,
  findActiveDialogOrModal,
  openPosTab,
  waitForPrints,
  allCanonicalFeaturePairs,
  assertElementHidden,
  assertElementVisible
};
