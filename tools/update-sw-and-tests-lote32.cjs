const fs = require('fs');
const path = require('path');

const projectRoot = path.resolve(__dirname, '..');

// 1. sw.js
const swPath = path.join(projectRoot, 'sw.js');
let swContent = fs.readFileSync(swPath, 'utf8');

if (swContent.includes("const CACHE_NAME = 'futunet-cache-v66';")) {
  swContent = swContent.replace(
    "const CACHE_NAME = 'futunet-cache-v66';",
    "const CACHE_NAME = 'futunet-cache-v67';"
  );
}

const targetSwAsset = "  './img/productos/catalogo/apc-easy-ups-srv-6kva-rack-online.webp',";
const newSwAssets = `${targetSwAsset}
  './img/productos/catalogo/dahua-tioc-4k-8mp-domo-camara.webp',
  './img/productos/catalogo/hp-laserjet-pro-mfp-4103fdw-impresora.webp',
  './img/productos/catalogo/lenovo-thinkpad-l14-gen4-laptop.webp',
  './img/productos/catalogo/victron-cerbo-gx-monitoreo-solar.webp',
  './img/productos/catalogo/zkteco-proface-x-terminal-facial.webp',
  './img/productos/catalogo/uniview-triguard-5mp-domo-camara.webp',`;

if (swContent.includes(targetSwAsset) && !swContent.includes('dahua-tioc-4k-8mp-domo-camara.webp')) {
  swContent = swContent.replace(targetSwAsset, newSwAssets);
  fs.writeFileSync(swPath, swContent, 'utf8');
  console.log('[OK] sw.js actualizado a futunet-cache-v67 con los 6 activos de Lote 32.');
} else {
  console.log('[INFO] sw.js ya contiene los activos de Lote 32.');
}

// 2. tools/test-dom-safety.cjs
const testDomPath = path.join(projectRoot, 'tools', 'test-dom-safety.cjs');
let testDomContent = fs.readFileSync(testDomPath, 'utf8');
if (testDomContent.includes('futunet-cache-v66')) {
  testDomContent = testDomContent.replace('futunet-cache-v66', 'futunet-cache-v67');
  fs.writeFileSync(testDomPath, testDomContent, 'utf8');
  console.log('[OK] tools/test-dom-safety.cjs actualizado con futunet-cache-v67.');
}

// 3. tools/test-forms-security.cjs
const testFormsPath = path.join(projectRoot, 'tools', 'test-forms-security.cjs');
let testFormsContent = fs.readFileSync(testFormsPath, 'utf8');
if (testFormsContent.includes('futunet-cache-v66')) {
  testFormsContent = testFormsContent.replace('futunet-cache-v66', 'futunet-cache-v67');
  fs.writeFileSync(testFormsPath, testFormsContent, 'utf8');
  console.log('[OK] tools/test-forms-security.cjs actualizado con futunet-cache-v67.');
}

// 4. tools/test-search-telemetry.cjs
const testSearchPath = path.join(projectRoot, 'tools', 'test-search-telemetry.cjs');
let testSearchContent = fs.readFileSync(testSearchPath, 'utf8');

const targetSearchQuery = "  'srv6k'];";
const newSearchQueries = `  'srv6k',
  'hdw3849',
  'mfp4103',
  'thinkpad l14',
  'cerbo gx',
  'proface x',
  'ipc3615'];`;

if (testSearchContent.includes(targetSearchQuery)) {
  testSearchContent = testSearchContent.replace(targetSearchQuery, newSearchQueries);
}

const targetSearchAssert = `    if (q === 'srv6k') {
      assert.strictEqual(
        scored[0].p.brand,
        'Schneider Electric',
        'La búsqueda "srv6k" debe priorizar el UPS Online en Rack APC Easy UPS SRV 6kVA'
      );
      assert.ok(
        /srv\\s*6kva|6000va|srv6k/i.test(scored[0].p.title),
        'El producto top para "srv6k" debe ser APC Easy UPS SRV 6kVA'
      );
    }`;

const newSearchAsserts = `${targetSearchAssert}

    if (q === 'hdw3849') {
      assert.strictEqual(
        scored[0].p.brand,
        'Dahua',
        'La búsqueda "hdw3849" debe priorizar la Cámara Domo Dahua TiOC 4K HDW3849'
      );
      assert.ok(
        /hdw3849|tioc/i.test(scored[0].p.title),
        'El producto top para "hdw3849" debe ser Dahua TiOC 4K HDW3849'
      );
    }

    if (q === 'mfp4103') {
      assert.strictEqual(
        scored[0].p.brand,
        'HP',
        'La búsqueda "mfp4103" debe priorizar la Impresora Multifuncional HP LaserJet Pro MFP 4103fdw'
      );
      assert.ok(
        /4103|mfp/i.test(scored[0].p.title),
        'El producto top para "mfp4103" debe ser HP LaserJet Pro MFP 4103fdw'
      );
    }

    if (q === 'thinkpad l14') {
      assert.strictEqual(
        scored[0].p.brand,
        'Lenovo',
        'La búsqueda "thinkpad l14" debe priorizar la Laptop Lenovo ThinkPad L14'
      );
      assert.ok(
        /thinkpad\\s*l14|l14/i.test(scored[0].p.title),
        'El producto top para "thinkpad l14" debe ser Lenovo ThinkPad L14'
      );
    }

    if (q === 'cerbo gx') {
      assert.strictEqual(
        scored[0].p.brand,
        'Victron Energy',
        'La búsqueda "cerbo gx" debe priorizar el Centro de Comunicación Victron Cerbo GX'
      );
      assert.ok(
        /cerbo|gx/i.test(scored[0].p.title),
        'El producto top para "cerbo gx" debe ser Victron Cerbo GX'
      );
    }

    if (q === 'proface x') {
      assert.strictEqual(
        scored[0].p.brand,
        'ZKTeco',
        'La búsqueda "proface x" debe priorizar la Terminal Facial ZKTeco ProFace X'
      );
      assert.ok(
        /proface\\s*x|proface/i.test(scored[0].p.title),
        'El producto top para "proface x" debe ser ZKTeco ProFace X'
      );
    }

    if (q === 'ipc3615') {
      assert.strictEqual(
        scored[0].p.brand,
        'Uniview',
        'La búsqueda "ipc3615" debe priorizar la Cámara Domo Uniview Tri-Guard IPC3615'
      );
      assert.ok(
        /triguard|3615/i.test(scored[0].p.title),
        'El producto top para "ipc3615" debe ser Uniview Tri-Guard IPC3615'
      );
    }`;

if (!testSearchContent.includes(targetSearchAssert)) {
  console.error('Target assert not found in test-search-telemetry.cjs');
  process.exit(1);
}
testSearchContent = testSearchContent.replace(targetSearchAssert, newSearchAsserts);
fs.writeFileSync(testSearchPath, testSearchContent, 'utf8');
console.log('[OK] tools/test-search-telemetry.cjs actualizado con aserciones de Lote 32.');

// 5. tools/test-suggestions.cjs
const testSugPath = path.join(projectRoot, 'tools', 'test-suggestions.cjs');
let testSugContent = fs.readFileSync(testSugPath, 'utf8');

const targetSugTest = `test('Mejora demandada por usuarios: UPS Online Doble Conversión en Rack APC Easy UPS SRV 6kVA 208/240V SNMP (SUG-A6000)', () => {
  const seedCjs = fs.readFileSync(path.join(projectRoot, 'tools', 'seed-suggestions.cjs'), 'utf8');
  assert.ok(seedCjs.includes("refCode: 'SUG-A6000'") && seedCjs.includes("status: 'implemented'"), 'SUG-A6000 debe figurar como implemented en seed-suggestions.cjs');

  const sugJs = fs.readFileSync(path.join(projectRoot, 'js', 'suggestions.js'), 'utf8');
  assert.ok(sugJs.includes('SUG-A6000') && sugJs.includes('APC Easy UPS SRV 6kVA'), 'SUG-A6000 debe figurar en el muro y lista canónica de suggestions.js');

  const backupJs = fs.readFileSync(path.join(projectRoot, 'js', 'backup_data.js'), 'utf8');
  assert.ok(backupJs.includes('energia_apc_schneider_easy_ups_srv_6000va_rack_online'), 'backup_data.js debe contener energia_apc_schneider_easy_ups_srv_6000va_rack_online');

  const imgPath = path.join(projectRoot, 'img', 'productos', 'catalogo', 'apc-easy-ups-srv-6kva-rack-online.webp');
  assert.ok(fs.existsSync(imgPath), 'La imagen del APC Easy UPS SRV 6kVA debe existir en disco');

  const catJs = fs.readFileSync(path.join(projectRoot, 'js', 'catalog.js'), 'utf8');
  assert.ok(catJs.includes("'srv6k'") && catJs.includes("'srv6krilrk'"), 'catalog.js debe incluir srv6k en stem variants');
  assert.ok(catJs.includes('srv6k'), 'catalog.js debe priorizar APC Easy UPS SRV 6kVA');
});`;

const newSugTests = `${targetSugTest}

test('Mejora demandada por usuarios: Cámara Domo IP 4K 8MP Dahua TiOC 2.0 Full-Color (SUG-D3849)', () => {
  const seedCjs = fs.readFileSync(path.join(projectRoot, 'tools', 'seed-suggestions.cjs'), 'utf8');
  assert.ok(seedCjs.includes("refCode: 'SUG-D3849'") && seedCjs.includes("status: 'implemented'"), 'SUG-D3849 debe figurar como implemented en seed-suggestions.cjs');

  const sugJs = fs.readFileSync(path.join(projectRoot, 'js', 'suggestions.js'), 'utf8');
  assert.ok(sugJs.includes('SUG-D3849') && sugJs.includes('Dahua TiOC 2.0 4K'), 'SUG-D3849 debe figurar en el muro y lista canónica de suggestions.js');

  const backupJs = fs.readFileSync(path.join(projectRoot, 'js', 'backup_data.js'), 'utf8');
  assert.ok(backupJs.includes('seguridad_dahua_tioc_4k_hdw3849_domo_fullcolor'), 'backup_data.js debe contener seguridad_dahua_tioc_4k_hdw3849_domo_fullcolor');

  const imgPath = path.join(projectRoot, 'img', 'productos', 'catalogo', 'dahua-tioc-4k-8mp-domo-camara.webp');
  assert.ok(fs.existsSync(imgPath), 'La imagen de la Cámara Dahua TiOC 4K Domo debe existir en disco');

  const catJs = fs.readFileSync(path.join(projectRoot, 'js', 'catalog.js'), 'utf8');
  assert.ok(catJs.includes("'hdw3849'") && catJs.includes("'tioc'"), 'catalog.js debe incluir hdw3849 en stem variants');
  assert.ok(catJs.includes('hdw3849'), 'catalog.js debe priorizar Dahua TiOC 4K');
});

test('Mejora demandada por usuarios: Impresora Multifuncional Láser HP LaserJet Pro MFP 4103fdw (SUG-H4103)', () => {
  const seedCjs = fs.readFileSync(path.join(projectRoot, 'tools', 'seed-suggestions.cjs'), 'utf8');
  assert.ok(seedCjs.includes("refCode: 'SUG-H4103'") && seedCjs.includes("status: 'implemented'"), 'SUG-H4103 debe figurar como implemented en seed-suggestions.cjs');

  const sugJs = fs.readFileSync(path.join(projectRoot, 'js', 'suggestions.js'), 'utf8');
  assert.ok(sugJs.includes('SUG-H4103') && sugJs.includes('HP LaserJet Pro MFP 4103fdw'), 'SUG-H4103 debe figurar en el muro y lista canónica de suggestions.js');

  const backupJs = fs.readFileSync(path.join(projectRoot, 'js', 'backup_data.js'), 'utf8');
  assert.ok(backupJs.includes('oficina_hp_laserjet_pro_mfp_4103fdw'), 'backup_data.js debe contener oficina_hp_laserjet_pro_mfp_4103fdw');

  const imgPath = path.join(projectRoot, 'img', 'productos', 'catalogo', 'hp-laserjet-pro-mfp-4103fdw-impresora.webp');
  assert.ok(fs.existsSync(imgPath), 'La imagen de la HP LaserJet Pro MFP 4103fdw debe existir en disco');

  const catJs = fs.readFileSync(path.join(projectRoot, 'js', 'catalog.js'), 'utf8');
  assert.ok(catJs.includes("'mfp4103'") && catJs.includes("'4103fdw'"), 'catalog.js debe incluir mfp4103 en stem variants');
  assert.ok(catJs.includes('mfp4103'), 'catalog.js debe priorizar HP LaserJet Pro MFP 4103fdw');
});

test('Mejora demandada por usuarios: Laptop Corporativa Ultrarresistente Lenovo ThinkPad L14 Gen 4 i7 (SUG-L1404)', () => {
  const seedCjs = fs.readFileSync(path.join(projectRoot, 'tools', 'seed-suggestions.cjs'), 'utf8');
  assert.ok(seedCjs.includes("refCode: 'SUG-L1404'") && seedCjs.includes("status: 'implemented'"), 'SUG-L1404 debe figurar como implemented en seed-suggestions.cjs');

  const sugJs = fs.readFileSync(path.join(projectRoot, 'js', 'suggestions.js'), 'utf8');
  assert.ok(sugJs.includes('SUG-L1404') && sugJs.includes('Lenovo ThinkPad L14 Gen 4'), 'SUG-L1404 debe figurar en el muro y lista canónica de suggestions.js');

  const backupJs = fs.readFileSync(path.join(projectRoot, 'js', 'backup_data.js'), 'utf8');
  assert.ok(backupJs.includes('equipos_lenovo_thinkpad_l14_gen4_i7'), 'backup_data.js debe contener equipos_lenovo_thinkpad_l14_gen4_i7');

  const imgPath = path.join(projectRoot, 'img', 'productos', 'catalogo', 'lenovo-thinkpad-l14-gen4-laptop.webp');
  assert.ok(fs.existsSync(imgPath), 'La imagen de la Lenovo ThinkPad L14 Gen 4 debe existir en disco');

  const catJs = fs.readFileSync(path.join(projectRoot, 'js', 'catalog.js'), 'utf8');
  assert.ok(catJs.includes("'thinkpad'") && catJs.includes("'l14'"), 'catalog.js debe incluir thinkpad y l14 en stem variants');
  assert.ok(catJs.includes('thinkpad\\s*l14') || catJs.includes('thinkpad'), 'catalog.js debe priorizar Lenovo ThinkPad L14');
});

test('Mejora demandada por usuarios: Centro de Comunicación y Monitoreo Solar Victron Cerbo GX (SUG-V7000)', () => {
  const seedCjs = fs.readFileSync(path.join(projectRoot, 'tools', 'seed-suggestions.cjs'), 'utf8');
  assert.ok(seedCjs.includes("refCode: 'SUG-V7000'") && seedCjs.includes("status: 'implemented'"), 'SUG-V7000 debe figurar como implemented en seed-suggestions.cjs');

  const sugJs = fs.readFileSync(path.join(projectRoot, 'js', 'suggestions.js'), 'utf8');
  assert.ok(sugJs.includes('SUG-V7000') && sugJs.includes('Victron Energy Cerbo GX'), 'SUG-V7000 debe figurar en el muro y lista canónica de suggestions.js');

  const backupJs = fs.readFileSync(path.join(projectRoot, 'js', 'backup_data.js'), 'utf8');
  assert.ok(backupJs.includes('energia_victron_cerbo_gx_comunicacion'), 'backup_data.js debe contener energia_victron_cerbo_gx_comunicacion');

  const imgPath = path.join(projectRoot, 'img', 'productos', 'catalogo', 'victron-cerbo-gx-monitoreo-solar.webp');
  assert.ok(fs.existsSync(imgPath), 'La imagen del Victron Cerbo GX debe existir en disco');

  const catJs = fs.readFileSync(path.join(projectRoot, 'js', 'catalog.js'), 'utf8');
  assert.ok(catJs.includes("'cerbo'") && catJs.includes("'cerbo-gx'"), 'catalog.js debe incluir cerbo en stem variants');
  assert.ok(catJs.includes('cerbo'), 'catalog.js debe priorizar Victron Cerbo GX');
});

test('Mejora demandada por usuarios: Terminal Biométrica Facial y Huella ZKTeco ProFace X (SUG-Z8000)', () => {
  const seedCjs = fs.readFileSync(path.join(projectRoot, 'tools', 'seed-suggestions.cjs'), 'utf8');
  assert.ok(seedCjs.includes("refCode: 'SUG-Z8000'") && seedCjs.includes("status: 'implemented'"), 'SUG-Z8000 debe figurar como implemented en seed-suggestions.cjs');

  const sugJs = fs.readFileSync(path.join(projectRoot, 'js', 'suggestions.js'), 'utf8');
  assert.ok(sugJs.includes('SUG-Z8000') && sugJs.includes('ZKTeco ProFace X'), 'SUG-Z8000 debe figurar en el muro y lista canónica de suggestions.js');

  const backupJs = fs.readFileSync(path.join(projectRoot, 'js', 'backup_data.js'), 'utf8');
  assert.ok(backupJs.includes('seguridad_zkteco_proface_x_biometrico'), 'backup_data.js debe contener seguridad_zkteco_proface_x_biometrico');

  const imgPath = path.join(projectRoot, 'img', 'productos', 'catalogo', 'zkteco-proface-x-terminal-facial.webp');
  assert.ok(fs.existsSync(imgPath), 'La imagen del ZKTeco ProFace X debe existir en disco');

  const catJs = fs.readFileSync(path.join(projectRoot, 'js', 'catalog.js'), 'utf8');
  assert.ok(catJs.includes("'proface'") && catJs.includes("'proface-x'"), 'catalog.js debe incluir proface en stem variants');
  assert.ok(catJs.includes('proface'), 'catalog.js debe priorizar ZKTeco ProFace X');
});

test('Mejora demandada por usuarios: Cámara Domo IP Uniview Tri-Guard 5MP (SUG-U3615)', () => {
  const seedCjs = fs.readFileSync(path.join(projectRoot, 'tools', 'seed-suggestions.cjs'), 'utf8');
  assert.ok(seedCjs.includes("refCode: 'SUG-U3615'") && seedCjs.includes("status: 'implemented'"), 'SUG-U3615 debe figurar como implemented en seed-suggestions.cjs');

  const sugJs = fs.readFileSync(path.join(projectRoot, 'js', 'suggestions.js'), 'utf8');
  assert.ok(sugJs.includes('SUG-U3615') && sugJs.includes('Uniview Tri-Guard 5MP'), 'SUG-U3615 debe figurar en el muro y lista canónica de suggestions.js');

  const backupJs = fs.readFileSync(path.join(projectRoot, 'js', 'backup_data.js'), 'utf8');
  assert.ok(backupJs.includes('seguridad_uniview_triguard_5mp_ipc3615_domo'), 'backup_data.js debe contener seguridad_uniview_triguard_5mp_ipc3615_domo');

  const imgPath = path.join(projectRoot, 'img', 'productos', 'catalogo', 'uniview-triguard-5mp-domo-camara.webp');
  assert.ok(fs.existsSync(imgPath), 'La imagen de la Uniview Tri-Guard 5MP debe existir en disco');

  const catJs = fs.readFileSync(path.join(projectRoot, 'js', 'catalog.js'), 'utf8');
  assert.ok(catJs.includes("'ipc3615'") && catJs.includes("'triguard'"), 'catalog.js debe incluir ipc3615 en stem variants');
  assert.ok(catJs.includes('triguard'), 'catalog.js debe priorizar Uniview Tri-Guard 5MP');
});`;

if (!testSugContent.includes(targetSugTest)) {
  console.error('Target suggestion test not found in test-suggestions.cjs');
  process.exit(1);
}
testSugContent = testSugContent.replace(targetSugTest, newSugTests);
fs.writeFileSync(testSugPath, testSugContent, 'utf8');
console.log('[OK] tools/test-suggestions.cjs actualizado con las 6 pruebas de Lote 32.');
