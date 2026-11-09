const fs = require('fs');
const path = require('path');

const checkQueriesPath = path.resolve(__dirname, 'check-queries.cjs');
let content = fs.readFileSync(checkQueriesPath, 'utf8');

const target = `  'srv6k',
  'ups rack apc 6000va'];`;

const replacement = `  'srv6k',
  'ups rack apc 6000va',
  'hdw3849',
  'dahua tioc',
  'mfp4103',
  'hp 4103',
  'thinkpad l14',
  'lenovo l14',
  'cerbo gx',
  'victron cerbo',
  'proface x',
  'zkteco proface',
  'ipc3615',
  'uniview triguard'];`;

if (!content.includes(target)) {
  console.error('Target queries not found in check-queries.cjs');
  process.exit(1);
}

content = content.replace(target, replacement);
fs.writeFileSync(checkQueriesPath, content, 'utf8');
console.log('[OK] tools/check-queries.cjs actualizado con las consultas de Lote 32.');
