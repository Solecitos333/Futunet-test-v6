'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { allCanonicalFeaturePairs } = require('./tiers/test-helpers.cjs');

const TIERS_DIR = path.join(__dirname, 'tiers');
const FEATURES = ['F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7', 'F8'];

function normalizePairKey(pair) {
  const m = String(pair || '').match(/^F([1-8])-F([1-8])$/);
  if (!m) return null;
  const a = Number(m[1]);
  const b = Number(m[2]);
  if (a === b) return null;
  return a < b ? `F${a}-F${b}` : `F${b}-F${a}`;
}

async function executeTestCases(testCases) {
  const results = [];
  for (const tc of testCases) {
    const start = Date.now();
    const features = Array.isArray(tc.features) ? tc.features.slice() : [tc.feature];
    const pairs = Array.isArray(tc.pairs) ? tc.pairs.slice() : [];
    try {
      await tc.run();
      results.push({
        id: tc.id,
        tier: tc.tier,
        feature: tc.feature,
        features,
        pairs,
        tag: tc.tag || '[BASELINE]',
        name: tc.name,
        status: 'pass',
        durationMs: Date.now() - start,
        error: null
      });
    } catch (err) {
      results.push({
        id: tc.id,
        tier: tc.tier,
        feature: tc.feature,
        features,
        pairs,
        tag: tc.tag || '[BASELINE]',
        name: tc.name,
        status: 'fail',
        durationMs: Date.now() - start,
        error: err && err.stack ? err.stack : String(err)
      });
    }
  }

  const total = results.length;
  const passed = results.filter(r => r.status === 'pass').length;
  const failed = results.filter(r => r.status === 'fail').length;

  const tiers = {};
  for (const tierKey of ['1', '2', '3', '4']) {
    const sub = results.filter(r => String(r.tier) === tierKey);
    tiers[tierKey] = {
      total: sub.length,
      passed: sub.filter(r => r.status === 'pass').length,
      failed: sub.filter(r => r.status === 'fail').length
    };
  }

  const byFeature = {};
  for (const f of FEATURES) {
    const sub = results.filter(r => r.feature === f);
    byFeature[f] = {
      total: sub.length,
      passed: sub.filter(r => r.status === 'pass').length,
      failed: sub.filter(r => r.status === 'fail').length
    };
  }

  let pairwise = null;
  if (results.some(r => Array.isArray(r.pairs) && r.pairs.length > 0)) {
    const canonicalPairs = allCanonicalFeaturePairs();
    const coveredSet = new Set();
    const passedSet = new Set();
    for (const r of results) {
      for (const rawPair of (r.pairs || [])) {
        const key = normalizePairKey(rawPair);
        if (!key) continue;
        coveredSet.add(key);
        if (r.status === 'pass') passedSet.add(key);
      }
    }
    const missingPairs = canonicalPairs.filter(p => !coveredSet.has(p));
    pairwise = {
      totalCanonicalPairs: canonicalPairs.length,
      coveredPairs: coveredSet.size,
      passedPairs: passedSet.size,
      missingPairs
    };
  }

  return {
    total,
    passed,
    failed,
    tiers,
    byFeature,
    pairwise,
    results
  };
}

function loadTierTests(selectedTier) {
  if (!fs.existsSync(TIERS_DIR)) return [];
  const files = fs.readdirSync(TIERS_DIR)
    .filter(f => f.endsWith('.cjs'))
    .sort();

  const tests = [];
  for (const file of files) {
    const m = file.match(/^tier([1-4])-/);
    if (!m) continue;
    const fileTier = m[1];
    if (selectedTier !== 'all' && fileTier !== selectedTier) continue;
    const loaded = require(path.join(TIERS_DIR, file));
    if (Array.isArray(loaded)) {
      tests.push(...loaded);
    }
  }
  return tests;
}

function parseArgs(argv) {
  const opts = {
    tier: 'all',
    selfTest: false,
    json: false
  };
  for (const arg of argv) {
    if (arg === '--self-test') opts.selfTest = true;
    else if (arg === '--json') opts.json = true;
    else if (arg.startsWith('--tier=')) {
      const val = arg.slice('--tier='.length).trim().toLowerCase();
      if (!['1', '2', '3', '4', 'all'].includes(val)) {
        throw new Error(`Invalid --tier value: ${val}. Expected 1, 2, 3, 4, or all.`);
      }
      opts.tier = val;
    }
  }
  return opts;
}

function formatHumanReport(summary, mode) {
  const lines = [];
  lines.push(`=== E2E Billing Suite (${mode}) ===`);
  lines.push(`Total: ${summary.total} | Passed: ${summary.passed} | Failed: ${summary.failed}`);
  if (mode !== 'self-test') {
    lines.push('');
    lines.push('By Tier:');
    for (const [tierKey, stats] of Object.entries(summary.tiers)) {
      if (stats.total > 0) {
        lines.push(`  Tier ${tierKey}: ${stats.passed}/${stats.total} passed (${stats.failed} failed)`);
      } else {
        lines.push(`  Tier ${tierKey}: 0 tests registered`);
      }
    }
    lines.push('');
    lines.push('By Feature:');
    for (const [feat, stats] of Object.entries(summary.byFeature)) {
      lines.push(`  ${feat}: ${stats.passed}/${stats.total} passed (${stats.failed} failed)`);
    }
    if (summary.pairwise) {
      lines.push('');
      lines.push(`Pairwise Coverage (F1-F8): ${summary.pairwise.coveredPairs}/${summary.pairwise.totalCanonicalPairs} pairs covered (${summary.pairwise.passedPairs}/${summary.pairwise.totalCanonicalPairs} passing)`);
      if (summary.pairwise.missingPairs.length > 0) {
        lines.push(`  Missing pairs: ${summary.pairwise.missingPairs.join(', ')}`);
      }
    }
  }
  const failures = summary.results.filter(r => r.status === 'fail');
  if (failures.length > 0) {
    lines.push('');
    lines.push('Failures:');
    for (const f of failures) {
      const firstLine = String(f.error || '').split('\n')[0];
      lines.push(`  [FAIL] ${f.id} ${f.tag} (${f.feature}): ${f.name}`);
      lines.push(`         ${firstLine}`);
    }
  }
  return lines.join('\n');
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const origConsole = {
    log: console.log,
    warn: console.warn,
    error: console.error,
    info: console.info
  };

  if (opts.json) {
    // Silence app logs during execution so stdout remains strictly parseable JSON
    console.log = () => {};
    console.warn = () => {};
    console.error = () => {};
    console.info = () => {};
  }

  let summary;
  let mode;

  try {
    if (opts.selfTest) {
      mode = 'self-test';
      const { getSelfTests } = require('./harness/self-test.cjs');
      const tests = getSelfTests(executeTestCases);
      summary = await executeTestCases(tests);
    } else {
      mode = opts.tier === 'all' ? 'all-tiers' : `tier-${opts.tier}`;
      const tests = loadTierTests(opts.tier);
      summary = await executeTestCases(tests);
    }
  } finally {
    if (opts.json) {
      console.log = origConsole.log;
      console.warn = origConsole.warn;
      console.error = origConsole.error;
      console.info = origConsole.info;
    }
  }

  const output = {
    mode,
    total: summary.total,
    passed: summary.passed,
    failed: summary.failed,
    tiers: summary.tiers,
    byFeature: summary.byFeature,
    ...(summary.pairwise ? { pairwise: summary.pairwise } : {}),
    results: summary.results
  };

  if (opts.json) {
    process.stdout.write(JSON.stringify(output, null, 2) + '\n');
  } else {
    process.stdout.write(formatHumanReport(output, mode) + '\n');
  }

  const noTestsSelected = output.total === 0;

  if (output.failed > 0 || noTestsSelected) {
    process.exitCode = 1;
  } else {
    process.exitCode = 0;
  }
}

if (require.main === module) {
  main().catch(err => {
    process.stderr.write((err && err.stack ? err.stack : String(err)) + '\n');
    process.exit(1);
  });
}

module.exports = {
  executeTestCases,
  loadTierTests,
  parseArgs
};
