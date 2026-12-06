'use strict';

const fs = require('node:fs');
const path = require('node:path');

const PROJECT_ROOT = path.resolve(__dirname, '..', '..', '..');

function stripHtmlComments(html) {
  return String(html || '').replace(/<!--[\s\S]*?-->/g, '');
}

function inspectHtmlCsp(htmlPath) {
  if (!fs.existsSync(htmlPath)) {
    return {
      exists: false,
      path: htmlPath,
      inlineScripts: [],
      inlineEventHandlers: [],
      disallowedProxies: [],
      panitasReferences: []
    };
  }
  const raw = fs.readFileSync(htmlPath, 'utf8');
  const cleaned = stripHtmlComments(raw);

  const inlineScripts = [];
  const scriptRe = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = scriptRe.exec(cleaned)) !== null) {
    const attrs = m[1] || '';
    const body = (m[2] || '').trim();
    if (!/\bsrc\s*=/i.test(attrs) && body.length > 0) {
      inlineScripts.push({ attrs: attrs.trim(), preview: body.slice(0, 120) });
    }
  }

  const inlineEventHandlers = [];
  const handlerRe = /\s(on[a-z]+\s*=\s*["'][^"']*["'])/gi;
  while ((m = handlerRe.exec(cleaned)) !== null) {
    inlineEventHandlers.push(m[1]);
  }

  const disallowedProxies = [];
  for (const proxy of ['rnc.megaplus.com.do', 'api.allorigins.win', 'corsproxy.io', 'api.codetabs.com']) {
    if (cleaned.includes(proxy)) disallowedProxies.push(proxy);
  }

  const panitasReferences = [];
  const panitasMatch = cleaned.match(/PANITAS|Los Panitas|panitas_/gi);
  if (panitasMatch) {
    panitasReferences.push(...Array.from(new Set(panitasMatch)));
  }

  return {
    exists: true,
    path: htmlPath,
    inlineScripts,
    inlineEventHandlers,
    disallowedProxies,
    panitasReferences
  };
}

function checkBillingBootstrap(rootDir = PROJECT_ROOT) {
  const bootstrapPath = path.join(rootDir, 'js', 'billing-bootstrap.js');
  const swPath = path.join(rootDir, 'sw.js');
  const bootstrapExists = fs.existsSync(bootstrapPath);
  const swContent = fs.existsSync(swPath) ? fs.readFileSync(swPath, 'utf8') : '';
  const swHasBootstrap = /['"]\/js\/billing-bootstrap\.js['"]/.test(swContent);
  const swHasFacturacion = /['"]\/js\/facturacion\.js['"]/.test(swContent);
  return {
    bootstrapExists,
    bootstrapPath,
    swHasBootstrap,
    swHasFacturacion
  };
}

function checkPanitasDrift(rootDir = PROJECT_ROOT) {
  const files = [
    path.join(rootDir, 'js', 'auth-guard.js'),
    path.join(rootDir, 'js', 'facturacion.js'),
    path.join(rootDir, 'facturacion.html')
  ];
  const findings = {};
  const tenantDriftRe = /['"]panitas['"]|\bPANITAS\b|Los Panitas|panitas_(?:invoices|clients|products|settings|payments|refunds|cash_sessions|kitchen|admin|operator|user|usuario)\b/g;
  for (const filePath of files) {
    const rel = path.relative(rootDir, filePath).replace(/\\/g, '/');
    if (!fs.existsSync(filePath)) {
      findings[rel] = ['MISSING_FILE'];
      continue;
    }
    const content = fs.readFileSync(filePath, 'utf8');
    const matches = content.match(tenantDriftRe);
    findings[rel] = matches ? Array.from(new Set(matches)) : [];
  }
  return findings;
}

function runFullCspAudit(rootDir = PROJECT_ROOT) {
  const srcHtml = inspectHtmlCsp(path.join(rootDir, 'facturacion.html'));
  const distHtmlPath = path.join(rootDir, 'dist', 'facturacion.html');
  const distHtml = fs.existsSync(distHtmlPath) ? inspectHtmlCsp(distHtmlPath) : null;
  const bootstrap = checkBillingBootstrap(rootDir);
  const panitasDrift = checkPanitasDrift(rootDir);

  return {
    srcHtml,
    distHtml,
    bootstrap,
    panitasDrift
  };
}

module.exports = {
  inspectHtmlCsp,
  checkBillingBootstrap,
  checkPanitasDrift,
  runFullCspAudit
};
