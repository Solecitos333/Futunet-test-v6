const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const projectRoot = path.resolve(__dirname, '..');

test('DOM Safety: openProductModal es seguro y no arroja excepciones en páginas sin modal', () => {
  const catalogJsPath = path.join(projectRoot, 'js', 'catalog.js');
  const catalogJsCode = fs.readFileSync(catalogJsPath, 'utf8');

  const dom = new JSDOM('<!DOCTYPE html><html><body><div id="catalog-grid-container"></div></body></html>', {
    runScripts: 'outside-only'
  });
  const win = dom.window;

  win.mockDatabase = [{
    id: 'test-item-1',
    title: 'Producto de Prueba',
    brand: 'Futunet',
    price: 'RD$ 1,500.00',
    desc: 'Descripción de prueba'
  }];
  win.parsePrice = () => 1500;
  win.isServiceItem = () => false;
  win.isQuoteOnlyCatalogItem = () => false;
  win.closeMobileFilters = () => {};

  win.eval(catalogJsCode);

  assert.equal(typeof win.openProductModal, 'function');
  assert.doesNotThrow(() => {
    win.openProductModal('test-item-1');
  }, 'openProductModal no debe lanzar TypeError si #product-modal no existe en la página');
});

test('DOM Safety: checkout y renderStep3Summary en cart.js manejan ausencia de radios y campos de forma defensiva', () => {
  const cartJsPath = path.join(projectRoot, 'js', 'cart.js');
  const cartJsCode = fs.readFileSync(cartJsPath, 'utf8');

  assert.ok(
    cartJsCode.includes("const paymentMethod = checkedMethod ? checkedMethod.value : 'whatsapp';"),
    'cart.js debe verificar que el método de pago esté seleccionado sin acceder directamente a.value sobre null'
  );
  assert.ok(
    cartJsCode.includes("const chkForm = document.getElementById('cart-checkout-form');") &&
    cartJsCode.includes("if (chkForm) chkForm.reset();"),
    'cart.js debe verificar que cart-checkout-form exista antes de resetearlo'
  );
});

test('DOM Safety: facturacion.js, workflows y ai-app manejan elementos nulos y portapapeles de forma defensiva', () => {
  const factJsPath = path.join(projectRoot, 'js', 'facturacion.js');
  const factJsCode = fs.readFileSync(factJsPath, 'utf8');

  assert.ok(
    factJsCode.includes("const container = document.getElementById('invoices-pagination');") &&
    factJsCode.includes("if (!container) return;"),
    'renderPaginationControls debe verificar que invoices-pagination exista antes de manipularlo'
  );
  assert.ok(
    factJsCode.includes("const restockEl = document.getElementById('fiscal-adjustment-restock');") &&
    factJsCode.includes("if (restockEl) restockEl.checked = false;"),
    'facturacion.js debe verificar fiscal-adjustment-restock antes de modificar checked'
  );
  assert.ok(
    factJsCode.includes("Boolean(document.getElementById('set-commercial-approval-enabled')?.checked)"),
    'facturacion.js debe usar optional chaining o verificación segura para set-commercial-approval-enabled'
  );

  const bwJsCode = fs.readFileSync(path.join(projectRoot, 'js', 'billing-workflows.js'), 'utf8');
  assert.ok(
    bwJsCode.includes('safeCopyText'),
    'billing-workflows.js debe implementar safeCopyText para evitar fallos de portapapeles'
  );

  const aiAppCode = fs.readFileSync(path.join(projectRoot, 'ai', 'js', 'ai-app.js'), 'utf8');
  assert.ok(
    aiAppCode.includes('safeCopyClipboard'),
    'ai-app.js debe implementar safeCopyClipboard con fallback defensivo'
  );
});

test('Anchor & PWA: soporte.html contiene ancla estática #sp-cases y sw.js está en v39 con offline backup_data', () => {
  const soporteHtml = fs.readFileSync(path.join(projectRoot, 'soporte.html'), 'utf8');
  assert.ok(
    soporteHtml.includes('id="sp-cases"'),
    'soporte.html debe contener el id="sp-cases" para navegación estática accesible'
  );

  const swJs = fs.readFileSync(path.join(projectRoot, 'sw.js'), 'utf8');
  assert.ok(swJs.includes("const CACHE_NAME = 'futunet-cache-v68';"), 'sw.js debe estar en la versión futunet-cache-v68');
  assert.ok(swJs.includes("'./css/financing.css'"), 'sw.js debe incluir financing.css en OPTIONAL_ASSETS');
  assert.ok(swJs.includes("'./css/legal.css'"), 'sw.js debe incluir legal.css en OPTIONAL_ASSETS');
  assert.ok(!swJs.includes("'./css/user-panel.css'"), 'sw.js no debe incluir archivo inexistente user-panel.css');
  assert.ok(swJs.includes("'./gaming.html'"), 'sw.js debe incluir gaming.html en OPTIONAL_ASSETS');
  assert.ok(swJs.includes("'./corporativo.html'"), 'sw.js debe incluir corporativo.html en OPTIONAL_ASSETS');
  assert.ok(swJs.includes("'./mi-cuenta.html'"), 'sw.js debe incluir mi-cuenta.html en OPTIONAL_ASSETS');
  assert.ok(swJs.includes("'./js/user-panel.js'"), 'sw.js debe incluir user-panel.js en OPTIONAL_ASSETS');
  assert.ok(swJs.includes("'./js/backup_data.js'"), 'sw.js debe incluir backup_data.js en OPTIONAL_ASSETS para resiliencia offline');
  assert.ok(!swJs.includes("event.request.url.includes('backup_data.js')"), 'sw.js no debe excluir backup_data.js de la respuesta de caché');
  assert.ok(swJs.includes("'./img/gaming/componentes/cpu-amd-ryzen-7-7800x3d.jpg'"), 'sw.js debe incluir componentes gaming en OPTIONAL_ASSETS');
  assert.ok(swJs.includes("'./img/productos/catalogo/apc-smart-ups-2200-rack.webp'"), 'sw.js debe incluir apc-smart-ups-2200-rack.webp en OPTIONAL_ASSETS');
  assert.ok(swJs.includes("'./img/productos/catalogo/cisco-cbs350-24p-4g.webp'"), 'sw.js debe incluir cisco-cbs350-24p-4g.webp en OPTIONAL_ASSETS');
  assert.ok(swJs.includes("'./img/productos/catalogo/dahua-tioc-4mp-camara-ip.webp'"), 'sw.js debe incluir dahua-tioc-4mp-camara-ip.webp en OPTIONAL_ASSETS');
    assert.ok(swJs.includes("'./img/productos/catalogo/ubiquiti-uk-ultra-ap.webp'"), 'sw.js debe incluir ubiquiti-uk-ultra-ap.webp en OPTIONAL_ASSETS');
  assert.ok(swJs.includes("'./img/productos/catalogo/tesla-universal-wall-connector.webp'"), 'sw.js debe incluir tesla-universal-wall-connector.webp en OPTIONAL_ASSETS');
  assert.ok(swJs.includes("'./img/productos/catalogo/mikrotik-crs326-24g-2s-switch.webp'"), 'sw.js debe incluir mikrotik-crs326-24g-2s-switch.webp en OPTIONAL_ASSETS');
  assert.ok(swJs.includes("'./img/productos/catalogo/ezviz-db2-pro-timbre-camara.webp'"), 'sw.js debe incluir ezviz-db2-pro-timbre-camara.webp en OPTIONAL_ASSETS');
    assert.ok(swJs.includes("'./img/productos/catalogo/logitech-brio-4k-pro-webcam.webp'"), 'sw.js debe incluir logitech-brio-4k-pro-webcam.webp en OPTIONAL_ASSETS');
  assert.ok(swJs.includes("'./img/productos/catalogo/samsung-smart-monitor-m7-32-4k.webp'"), 'sw.js debe incluir samsung-smart-monitor-m7-32-4k.webp en OPTIONAL_ASSETS');
  assert.ok(swJs.includes("'./img/productos/catalogo/lenovo-tab-m11-tablet-corporativa.webp'"), 'sw.js debe incluir lenovo-tab-m11-tablet-corporativa.webp en OPTIONAL_ASSETS');
  assert.ok(swJs.includes("'./img/productos/catalogo/lg-27qn880-ergo-qhd-monitor.webp'"), 'sw.js debe incluir lg-27qn880-ergo-qhd-monitor.webp en OPTIONAL_ASSETS');
    assert.ok(swJs.includes("'./img/productos/catalogo/netgear-nighthawk-m6-pro-5g-router.webp'"), 'sw.js debe incluir netgear-nighthawk-m6-pro-5g-router.webp en OPTIONAL_ASSETS');
  assert.ok(swJs.includes("'./img/productos/catalogo/victron-cerbo-gx-monitoreo-solar.webp'"), 'sw.js debe incluir victron-cerbo-gx-monitoreo-solar.webp en OPTIONAL_ASSETS');
  assert.ok(swJs.includes("'./img/productos/catalogo/linksys-velop-pro-7-wifi7-mesh.webp'"), 'sw.js debe incluir linksys-velop-pro-7-wifi7-mesh.webp en OPTIONAL_ASSETS');
  assert.ok(swJs.includes("'./img/productos/catalogo/siemens-sinamics-v20-variador-frecuencia.webp'"), 'sw.js debe incluir siemens-sinamics-v20-variador-frecuencia.webp en OPTIONAL_ASSETS');
      assert.ok(swJs.includes("'./img/productos/catalogo/panasonic-kx-ns500-central-pbx.webp'"), 'sw.js debe incluir panasonic-kx-ns500-central-pbx.webp en OPTIONAL_ASSETS');
  assert.ok(swJs.includes("'./img/productos/catalogo/juniper-srx320-firewall-poe.webp'"), 'sw.js debe incluir juniper-srx320-firewall-poe.webp en OPTIONAL_ASSETS');
  assert.ok(swJs.includes("'./img/productos/catalogo/mitsubishi-msz-gl24-aire-inverter.webp'"), 'sw.js debe incluir mitsubishi-msz-gl24-aire-inverter.webp en OPTIONAL_ASSETS');
  assert.ok(swJs.includes("'./img/productos/catalogo/paradox-tm70-teclado-tactil.webp'"), 'sw.js debe incluir paradox-tm70-teclado-tactil.webp en OPTIONAL_ASSETS');
  assert.ok(swJs.includes("'./img/productos/catalogo/tesla-backup-gateway-2.webp'"), 'sw.js debe incluir tesla-backup-gateway-2.webp en OPTIONAL_ASSETS');
  assert.ok(swJs.includes("'./img/productos/catalogo/juniper-ex3400-24t.webp'"), 'sw.js debe incluir juniper-ex3400-24t.webp en OPTIONAL_ASSETS');
  assert.ok(swJs.includes("'./img/productos/catalogo/mitsubishi-msz-gl24.webp'"), 'sw.js debe incluir mitsubishi-msz-gl24.webp en OPTIONAL_ASSETS');
  assert.ok(swJs.includes("'./img/productos/catalogo/paradox-tm70-teclado-tactil.webp'"), 'sw.js debe incluir paradox-tm70-teclado-tactil.webp en OPTIONAL_ASSETS');
  assert.ok(swJs.includes("'./img/productos/catalogo/tesla-powerwall-3.webp'"), 'sw.js debe incluir tesla-powerwall-3.webp en OPTIONAL_ASSETS');
  assert.ok(swJs.includes("'./img/productos/catalogo/mikrotik-crs328-24p-4s-switch-poe.webp'"), 'sw.js debe incluir mikrotik-crs328-24p-4s-switch-poe.webp en OPTIONAL_ASSETS');  assert.ok(swJs.includes("'./img/productos/catalogo/victron-lynx-distributor-1000a.webp'"), 'sw.js debe incluir victron-lynx-distributor-1000a.webp en OPTIONAL_ASSETS');
  assert.ok(swJs.includes("'./img/productos/catalogo/hp-elitebook-840-g10-laptop-corporativa.webp'"), 'sw.js debe incluir hp-elitebook-840-g10 en OPTIONAL_ASSETS');
  assert.ok(swJs.includes("'./img/productos/catalogo/lenovo-thinkpad-t14-gen4-laptop-corporativa.webp'"), 'sw.js debe incluir lenovo-thinkpad-t14-gen4 en OPTIONAL_ASSETS');
  assert.ok(swJs.includes("'./img/productos/catalogo/lg-ultrafine-32un650-monitor-4k-ips.webp'"), 'sw.js debe incluir lg-ultrafine-32un650 en OPTIONAL_ASSETS');
  assert.ok(swJs.includes("'./img/productos/catalogo/netgear-wax630-access-point-wifi6-multigigabit.webp'"), 'sw.js debe incluir netgear-wax630 en OPTIONAL_ASSETS');
  assert.ok(swJs.includes("'./img/productos/catalogo/linksys-lgs328pc-switch-smart-poe.webp'"), 'sw.js debe incluir linksys-lgs328pc en OPTIONAL_ASSETS');
  assert.ok(swJs.includes("'./img/productos/catalogo/mitsubishi-msz-gl09-aire-inverter.webp'"), 'sw.js debe incluir mitsubishi-msz-gl09 en OPTIONAL_ASSETS');
  assert.ok(swJs.includes("'./img/productos/catalogo/panasonic-kx-hdv430-telefono-ip-video.webp'"), 'sw.js debe incluir panasonic-kx-hdv430 en OPTIONAL_ASSETS');
  assert.ok(swJs.includes("'./img/productos/catalogo/paradox-evo192-panel-seguridad-alarma.webp'"), 'sw.js debe incluir paradox-evo192 en OPTIONAL_ASSETS');
  assert.ok(swJs.includes("'./img/productos/catalogo/siemens-sirius-3rw30-arrancador-suave.webp'"), 'sw.js debe incluir siemens-sirius-3rw30 en OPTIONAL_ASSETS');
  assert.ok(swJs.includes("'./img/productos/catalogo/schneider-compact-nsx100f-interruptor.webp'"), 'sw.js debe incluir schneider-compact-nsx100f en OPTIONAL_ASSETS');
  assert.ok(swJs.includes("'./img/productos/catalogo/cisco-catalyst-9105ax-access-point.webp'"), 'sw.js debe incluir cisco-catalyst-9105ax en OPTIONAL_ASSETS');
  assert.ok(swJs.includes("'./img/productos/catalogo/ubiquiti-usw-pro-24-poe-switch.webp'"), 'sw.js debe incluir ubiquiti-usw-pro-24 en OPTIONAL_ASSETS');
  assert.ok(swJs.includes("'./img/productos/catalogo/dahua-nvr4216-16p-wizsense-4k.webp'"), 'sw.js debe incluir dahua-nvr4216 en OPTIONAL_ASSETS');
  assert.ok(swJs.includes("'./img/productos/catalogo/tplink-er7206-omada-vpn-router.webp'"), 'sw.js debe incluir tplink-er7206 en OPTIONAL_ASSETS');
  assert.ok(swJs.includes("'./img/productos/catalogo/mikrotik-crs305-switch-fibra-10g.webp'"), 'sw.js debe incluir mikrotik-crs305 en OPTIONAL_ASSETS');
  assert.ok(swJs.includes("'./img/productos/catalogo/victron-multiplus-ii-48-5000-inversor.webp'"), 'sw.js debe incluir victron-multiplus-ii en OPTIONAL_ASSETS');
  assert.ok(swJs.includes("'./img/productos/catalogo/zkteco-speedface-v5l-terminal-biometrica.webp'"), 'sw.js debe incluir zkteco-speedface-v5l en OPTIONAL_ASSETS');
  assert.ok(swJs.includes("'./img/productos/catalogo/ezviz-h8-pro-3k-camara-ptz.webp'"), 'sw.js debe incluir ezviz-h8-pro-3k en OPTIONAL_ASSETS');
  assert.ok(swJs.includes("'./img/productos/catalogo/lenovo-thinkcentre-neo-50s-gen4-desktop.webp'"), 'sw.js debe incluir lenovo-thinkcentre-neo-50s en OPTIONAL_ASSETS');
});

test('Cart & Bundle: custom_office_bundle incluye department oficina y sincronización reactiva de eventos', () => {
  const cartJs = fs.readFileSync(path.join(projectRoot, 'js', 'cart.js'), 'utf8');
  assert.ok(
    cartJs.includes("department: 'oficina'"),
    'custom_office_bundle en cart.js debe incluir department oficina para cupones'
  );
  assert.ok(
    cartJs.includes("window.addEventListener('futunet-cart-updated'"),
    'cart.js debe escuchar futunet-cart-updated para sincronizar con el panel de usuario'
  );
  assert.ok(
    cartJs.includes("document.getElementById('close-checkout-modal')?.addEventListener"),
    'cart.js debe proteger el listener de close-checkout-modal'
  );
  assert.ok(
    cartJs.includes("addItem: function"),
    'cart.js debe exponer addItem en FutunetCart'
  );
  assert.ok(
    cartJs.includes("supplierInventory.getMergedCatalog"),
    'cart.js findProduct debe resolver productos desde supplierInventory'
  );
});

test('Forms & Security: Las 7 páginas de servicios B2B incluyen honeypot y consentimiento de privacidad estático', () => {
  const serviceFiles = [
    'corporativo.html',
    'energia-climatizacion.html',
    'equipos-oficina.html',
    'redes-datos.html',
    'infraestructura-remozamiento.html',
    'seguridad-electronica.html',
    'mobiliario-suministros.html'
  ];

  serviceFiles.forEach(file => {
    const content = fs.readFileSync(path.join(projectRoot, file), 'utf8');
    assert.ok(
      content.includes('name="_hp_security_check"'),
      `${file} debe contener el campo honeypot _hp_security_check estático`
    );
    assert.ok(
      content.includes('id="req-privacy-consent"'),
      `${file} debe contener la casilla de privacidad req-privacy-consent estática`
    );
  });
});

test('DOM Safety: suggestions, chatbot, public-quote, facturacion y gaming manejan elementos null defensivamente', () => {
  const sugJs = fs.readFileSync(path.join(projectRoot, 'js', 'suggestions.js'), 'utf8');
  assert.ok(sugJs.includes("document.getElementById('sug-title')?.value"), 'suggestions.js debe usar optional chaining');

  const chatJs = fs.readFileSync(path.join(projectRoot, 'js', 'chatbot.js'), 'utf8');
  assert.ok(chatJs.includes("document.getElementById('cb-ticket')?.addEventListener"), 'chatbot.js debe proteger listener de tickets');

  const quoteJs = fs.readFileSync(path.join(projectRoot, 'js', 'public-quote.js'), 'utf8');
  assert.ok(quoteJs.includes("document.getElementById('quote-response-form')?.addEventListener"), 'public-quote.js debe proteger listener del formulario');

  const facturacionJs = fs.readFileSync(path.join(projectRoot, 'js', 'facturacion.js'), 'utf8');
  assert.ok(facturacionJs.includes("if (shareButton)"), 'facturacion.js debe comprobar que shareButton exista antes de replaceWith');
  assert.ok(facturacionJs.includes("if (historyButton)"), 'facturacion.js debe comprobar que historyButton exista antes de replaceWith');

  const gamingJs = fs.readFileSync(path.join(projectRoot, 'js', 'gaming.js'), 'utf8');
  assert.ok(gamingJs.includes("window.FutunetCart.openDrawer()"), 'gaming.js addToCart debe abrir el drawer del carrito');
});

test('Catalog Image Assets: Todas las imágenes de backup_data.js y supplier_inventory.js existen en disco', () => {
  const code = fs.readFileSync(path.join(projectRoot, 'js', 'supplier_inventory.js'), 'utf8');
  let window = {};
  var mockDatabase = [];
  eval(code);

  const catalog = window.supplierInventory.getMergedCatalog();
  const missing = [];
  catalog.forEach(p => {
    if (p.img && !p.img.startsWith('http') && !p.img.startsWith('data:')) {
      const imgPath = path.join(projectRoot, p.img.replace(/^\//, ''));
      if (!fs.existsSync(imgPath)) {
        missing.push({ id: p.id, img: p.img });
      }
    }
  });

  assert.strictEqual(missing.length, 0, `Imágenes faltantes encontradas: ${JSON.stringify(missing)}`);
});

test('Catalog Resilience & Offline Fallback: backup_data export y resiliencia de catálogo sin Firebase', () => {
  // 1. backup_data.js no debe fallar en Node (sin window global) y debe exportar un catálogo completo
  const backupProducts = require(path.join(projectRoot, 'js', 'backup_data.js'));
  assert.ok(Array.isArray(backupProducts), 'backup_data.js debe exportar un array');
  assert.ok(backupProducts.length >= 300, `backup_data debe contener al menos 300 productos (actual: ${backupProducts.length})`);

  // 2. inventory_data.js debe implementar getLocalFallbackList y no vaciar productos en offline fallback
  const invJs = fs.readFileSync(path.join(projectRoot, 'js', 'inventory_data.js'), 'utf8');
  assert.ok(invJs.includes('getLocalFallbackList()'), 'inventory_data.js debe implementar getLocalFallbackList()');
  assert.ok(!invJs.includes("publishProducts([], 'local-fallback')"), 'inventory_data.js no debe vaciar el catálogo con array vacío en local-fallback');

  // 3. index.html, catalogo.html, producto.html y páginas de marcas deben cargar backup_data.js antes de inventory_data.js
  const idxHtml = fs.readFileSync(path.join(projectRoot, 'index.html'), 'utf8');
  const catHtml = fs.readFileSync(path.join(projectRoot, 'catalogo.html'), 'utf8');
  const prodHtml = fs.readFileSync(path.join(projectRoot, 'producto.html'), 'utf8');
  assert.ok(idxHtml.includes('backup_data.js'), 'index.html debe cargar backup_data.js');
  assert.ok(catHtml.includes('backup_data.js'), 'catalogo.html debe cargar backup_data.js');
  assert.ok(prodHtml.includes('backup_data.js'), 'producto.html debe cargar backup_data.js');
  assert.ok(
    idxHtml.indexOf('backup_data.js') < idxHtml.indexOf('inventory_data.js'),
    'index.html debe cargar backup_data.js antes de inventory_data.js'
  );
  assert.ok(
    catHtml.indexOf('backup_data.js') < catHtml.indexOf('inventory_data.js'),
    'catalogo.html debe cargar backup_data.js antes de inventory_data.js'
  );
  assert.ok(
    prodHtml.indexOf('backup_data.js') < prodHtml.indexOf('inventory_data.js'),
    'producto.html debe cargar backup_data.js antes de inventory_data.js'
  );

  const brandFiles = fs.readdirSync(projectRoot).filter(f => f.startsWith('marca-') && f.endsWith('.html'));
  for (const bFile of brandFiles) {
    const bHtml = fs.readFileSync(path.join(projectRoot, bFile), 'utf8');
    assert.ok(bHtml.includes('backup_data.js'), `${bFile} debe cargar backup_data.js`);
    assert.ok(
      bHtml.indexOf('backup_data.js') < bHtml.indexOf('inventory_data.js'),
      `${bFile} debe cargar backup_data.js antes de inventory_data.js`
    );
  }

  // 4. cart.js debe consultar window.backupDatabase y proteger checkout con AbortController
  const cartJs = fs.readFileSync(path.join(projectRoot, 'js', 'cart.js'), 'utf8');
  assert.ok(cartJs.includes('window.backupDatabase'), 'cart.js findProduct debe buscar en window.backupDatabase');
  assert.ok(cartJs.includes('AbortController'), 'cart.js checkout debe usar AbortController contra demoras de red');
  assert.ok(cartJs.includes('backendFailed'), 'cart.js checkout debe permitir fallback a WhatsApp directo si backend demora');
});

test('Node.js & Data Integrity: supplier_inventory.js es modular sin window y prod_ad1d2a977b no contiene papelería', () => {
  // 1. supplier_inventory.js se puede requerir en Node.js de forma limpia
  const suppModule = require('../js/supplier_inventory.js');
  assert.ok(suppModule && suppModule.supplierInventory, 'supplier_inventory.js debe exportar supplierInventory');
  assert.ok(typeof suppModule.supplierInventory.getMergedCatalog === 'function', 'getMergedCatalog debe ser función');

  // 2. prod_ad1d2a977b tiene descripción técnica genuina de Apple AirPods (no papelería)
  const cat = require('../js/backup_data.js');
  const airpods = cat.find(p => p.id === 'prod_ad1d2a977b');
  assert.ok(airpods, 'prod_ad1d2a977b debe existir en el catálogo');
  assert.ok(airpods.brand === 'Apple', 'La marca debe ser Apple');
  assert.ok(airpods.desc.includes('AirPods'), 'La descripción debe mencionar AirPods');
  assert.ok(!airpods.desc.toLowerCase().includes('papelería'), 'No debe contener texto de papelería');
  assert.ok(!airpods.desc.toLowerCase().includes('escolar'), 'No debe contener texto escolar');
  assert.ok(Array.isArray(airpods.specs) && airpods.specs.some(s => s.includes('Apple H1')), 'Debe incluir specs de chip Apple H1');
});

test('Catalog Search Stemming: gamer, gamers, pc gamer y pantalla coinciden con productos relevantes', () => {
  const catJs = fs.readFileSync(path.join(projectRoot, 'js', 'catalog.js'), 'utf8');
  const fn = new Function(`
    ${catJs.slice(catJs.indexOf('function normalizeSearch'), catJs.indexOf('const state ='))}
    return { normalizeSearch, scoreProductMatch };
  `);
  const { normalizeSearch, scoreProductMatch } = fn();

  const cat = require('../js/backup_data.js');

  const gamerMatches = cat.filter(p => scoreProductMatch(p, normalizeSearch('gamer')) > 0);
  assert.ok(gamerMatches.length > 0, 'La búsqueda "gamer" debe arrojar resultados de gaming');

  const gamersMatches = cat.filter(p => scoreProductMatch(p, normalizeSearch('gamers')) > 0);
  assert.ok(gamersMatches.length > 0, 'La búsqueda "gamers" debe arrojar resultados de gaming');

  const pantallaMatches = cat.filter(p => scoreProductMatch(p, normalizeSearch('pantalla dell')) > 0);
  assert.ok(pantallaMatches.length > 0, 'La búsqueda "pantalla dell" debe arrojar monitores/laptops Dell');

  const airpodsMatches = cat.filter(p => scoreProductMatch(p, normalizeSearch('audifonos apple')) > 0);
  assert.ok(airpodsMatches.some(p => p.id === 'prod_ad1d2a977b'), 'La búsqueda "audifonos apple" debe incluir AirPods');
});

test('Catalog POS, Dahua & Energy Search Precision: scanner, gaveta, dahua e inversor', () => {
  const catJs = fs.readFileSync(path.join(projectRoot, 'js', 'catalog.js'), 'utf8');
  const fn = new Function(`
    ${catJs.slice(catJs.indexOf('function normalizeSearch'), catJs.indexOf('const state ='))}
    return { normalizeSearch, scoreProductMatch };
  `);
  const { normalizeSearch, scoreProductMatch } = fn();

  const cat = require('../js/backup_data.js');

  // 1. Escáner de código de barras
  const scannerMatches = cat
    .map(p => ({ p, score: scoreProductMatch(p, normalizeSearch('scanner')) }))
    .filter(x => x.score > 0)
    .sort((a, b) => b.score - a.score);
  assert.ok(scannerMatches.length > 0, 'La búsqueda "scanner" debe arrojar resultados');
  assert.ok(
    scannerMatches[0].p.id === 'pos_lector_codigo_barra_2d',
    'El primer resultado para "scanner" debe ser el lector de códigos de barra POS'
  );

  // 2. Gaveta de dinero
  const gavetaMatches = cat
    .map(p => ({ p, score: scoreProductMatch(p, normalizeSearch('gaveta de dinero')) }))
    .filter(x => x.score > 0)
    .sort((a, b) => b.score - a.score);
  assert.ok(gavetaMatches.length > 0, 'La búsqueda "gaveta de dinero" debe arrojar resultados');
  assert.ok(
    gavetaMatches[0].p.id === 'pos_gaveta_dinero_metalica',
    'El primer resultado para "gaveta de dinero" debe ser la gaveta metálica RJ11'
  );

  // 3. Dahua CCTV
  const dahuaMatches = cat
    .map(p => ({ p, score: scoreProductMatch(p, normalizeSearch('dahua')) }))
    .filter(x => x.score > 0)
    .sort((a, b) => b.score - a.score);
  assert.ok(dahuaMatches.length >= 3, 'La búsqueda "dahua" debe encontrar al menos 3 productos Dahua');
  assert.ok(dahuaMatches[0].p.brand === 'Dahua', 'El primer resultado para "dahua" debe ser de marca Dahua');

  // 4. Inversor y energía
  const inversorMatches = cat
    .map(p => ({ p, score: scoreProductMatch(p, normalizeSearch('inversor')) }))
    .filter(x => x.score > 0)
    .sort((a, b) => b.score - a.score);
  assert.ok(inversorMatches.length > 0, 'La búsqueda "inversor" debe arrojar resultados');
  assert.ok(
    !inversorMatches[0].p.title.toLowerCase().includes('aspiradora'),
    'El primer resultado para "inversor" no debe ser una aspiradora'
  );
  assert.ok(
    inversorMatches[0].p.title.includes('UPS') || inversorMatches[0].p.department === 'energia',
    'El primer resultado para "inversor" debe ser un equipo de respaldo/UPS'
  );
});

test('Estabilidad y Resiliencia: auth defensivo, cupones Q4, carga de producto y redirección a marcas', () => {
  // 1. auth.js protege contra getAuth() null y FieldValue sin error
  const authJs = fs.readFileSync(path.join(projectRoot, 'js', 'auth.js'), 'utf8');
  assert.ok(
    authJs.includes('var auth = getAuth();') && authJs.includes('var user = auth ? auth.currentUser : null;'),
    'auth.js isLoggedIn debe verificar auth antes de acceder a currentUser'
  );
  assert.ok(
    authJs.includes('var authInstance = getAuth();') && authJs.includes('(authInstance && authInstance.currentUser) || user'),
    'auth.js refreshAuthenticatedSession debe usar comprobación segura en currentUser'
  );

  // 2. producto.js implementa try/catch defensivo en initProductPageLoader
  const prodJs = fs.readFileSync(path.join(projectRoot, 'js', 'producto.js'), 'utf8');
  assert.ok(
    prodJs.includes('initProductPageLoader: Fallo al esperar readyPromise'),
    'producto.js debe manejar rechazos de readyPromise con try/catch defensivo'
  );

  // 3. cart.js incluye cupones OCTUBRE2026 y CONTINUIDAD2026 y comprobación de array de departamentos
  const cartJs = fs.readFileSync(path.join(projectRoot, 'js', 'cart.js'), 'utf8');
  assert.ok(cartJs.includes('OCTUBRE2026'), 'cart.js debe incluir el cupón OCTUBRE2026 para octubre 2026');
  assert.ok(cartJs.includes('CONTINUIDAD2026'), 'cart.js debe incluir el cupón CONTINUIDAD2026 para la semana de continuidad');
  assert.ok(
    cartJs.includes('Array.isArray(activeCoupon.departments) && activeCoupon.departments.includes(product.department)'),
    'cart.js debe verificar que activeCoupon.departments sea un array'
  );


  // 4. login.html permite redirecciones a páginas de marcas
  const loginHtml = fs.readFileSync(path.join(projectRoot, 'login.html'), 'utf8');
  assert.ok(
    loginHtml.includes("redirectFile.startsWith('marca-') && redirectFile.endsWith('.html')"),
    'login.html debe permitir redirecciones locales a marca-*.html'
  );

  // 5. public-quote.js verifica elementos DOM de loading y error
  const quoteJs = fs.readFileSync(path.join(projectRoot, 'js', 'public-quote.js'), 'utf8');
  assert.ok(
    quoteJs.includes("const loadEl = document.getElementById('quote-loading');") &&
    quoteJs.includes('if (loadEl) loadEl.hidden = true;'),
    'public-quote.js fail() debe comprobar existencia de elementos DOM'
  );

  // 6. user-panel.js sanitiza el nombre de carritos guardados
  const userPanelJs = fs.readFileSync(path.join(projectRoot, 'js', 'user-panel.js'), 'utf8');
  assert.ok(
    userPanelJs.includes('sanitizeProfileInput(name.trim()).slice(0, 60)'),
    'user-panel.js debe sanitizar y delimitar la longitud del nombre del carrito'
  );
});

test('Resiliencia de Ciclo de Vida: Inicialización universal con document.readyState y control de carga diferida', () => {
  const filesToCheck = [
    { path: 'login.html', pattern: "if (document.readyState === 'loading')" },
    { path: 'punto-de-venta.html', pattern: "if (document.readyState === 'loading')" },
    { path: 'sugerencias.html', pattern: "if (document.readyState === 'loading')" },
    { path: 'mi-cuenta.html', pattern: "if (document.readyState === 'loading')" },
    { path: 'js/billing-bootstrap.js', pattern: "if (document.readyState === 'loading')" },
    { path: 'admin.html', pattern: "if (document.readyState === 'loading')" },
    { path: 'index.html', pattern: "if (document.readyState === 'loading')" },
    { path: 'energia-climatizacion.html', pattern: "if (document.readyState === 'loading')" },
    { path: 'equipos-oficina.html', pattern: "if (document.readyState === 'loading')" },
    { path: 'redes-datos.html', pattern: "if (document.readyState === 'loading')" },
    { path: 'seguridad-electronica.html', pattern: "if (document.readyState === 'loading')" },
    { path: '404.html', pattern: "if (document.readyState === 'loading')" },
    { path: 'catalogo.html', pattern: "if (document.readyState === 'loading')" },
    { path: 'producto.html', pattern: "if (document.readyState === 'loading')" },
    { path: 'corporativo.html', pattern: "if (document.readyState === 'loading')" },
    { path: 'js/form.js', pattern: "if (document.readyState === 'loading')" },
    { path: 'js/admin-financing.js', pattern: "if (document.readyState === 'loading')" },
    { path: 'js/chatbot-settings.js', pattern: "if (document.readyState === 'loading')" },
    { path: 'js/internet-plans.js', pattern: "if (document.readyState === 'loading')" }
  ];

  filesToCheck.forEach(({ path: filePath, pattern }) => {
    const content = fs.readFileSync(path.join(projectRoot, filePath), 'utf8');
    assert.ok(
      content.includes(pattern),
      `${filePath} debe implementar inicialización resiliente verificando document.readyState`
    );
  });
});

test('Precisión de Búsqueda Biométrica y Sincronización de Perfil: ZKTeco, cupones y checkout', () => {
  const catJs = fs.readFileSync(path.join(projectRoot, 'js', 'catalog.js'), 'utf8');
  const fn = new Function(`
    ${catJs.slice(catJs.indexOf('function normalizeSearch'), catJs.indexOf('const state ='))}
    return { normalizeSearch, scoreProductMatch };
  `);
  const { normalizeSearch, scoreProductMatch } = fn();
  const cat = require('../js/backup_data.js');

  // 1. "biometrico" prioriza terminal biométrica sobre cerraduras o accesorios
  const bioMatches = cat
    .map(p => ({ p, score: scoreProductMatch(p, normalizeSearch('biometrico')) }))
    .filter(x => x.score > 0)
    .sort((a, b) => b.score - a.score);
  assert.ok(bioMatches.length > 0, 'La búsqueda "biometrico" debe arrojar resultados');
  assert.ok(
    bioMatches[0].p.id === 'zkteco_mb20_terminal_biometrica',
    'El resultado prioritario para "biometrico" debe ser la terminal biométrica ZKTeco'
  );
  assert.ok(
    !bioMatches[0].p.title.toLowerCase().includes('cerradura'),
    'El primer resultado para "biometrico" no debe ser una cerradura'
  );

  // 2. "zkteco" prioriza equipos biométricos principales
  const zkMatches = cat
    .map(p => ({ p, score: scoreProductMatch(p, normalizeSearch('zkteco')) }))
    .filter(x => x.score > 0)
    .sort((a, b) => b.score - a.score);
  assert.ok(zkMatches.length > 0, 'La búsqueda "zkteco" debe arrojar resultados');
  assert.ok(
    zkMatches[0].p.id === 'zkteco_mb20_terminal_biometrica',
    'El resultado prioritario para "zkteco" debe ser la terminal biométrica ZKTeco MB20'
  );

  // 3. cart.js maneja Enter en cupón y verifica defensivamente secciones del step 3
  const cartJs = fs.readFileSync(path.join(projectRoot, 'js', 'cart.js'), 'utf8');
  assert.ok(
    cartJs.includes("couponInput.addEventListener('keydown'"),
    'cart.js debe manejar el evento keydown en couponInput para aplicar cupones con Enter'
  );
  assert.ok(
    cartJs.includes('if (bankSection) bankSection.style.display') &&
    cartJs.includes('if (whatsappSection) whatsappSection.style.display') &&
    cartJs.includes('if (financingSection) financingSection.style.display'),
    'cart.js debe verificar la existencia de secciones bancaria, whatsapp y financiamiento de forma defensiva'
  );

  // 4. user-panel.js sincroniza userData en memoria
  const userPanelJs = fs.readFileSync(path.join(projectRoot, 'js', 'user-panel.js'), 'utf8');
  assert.ok(
    userPanelJs.includes('Object.assign(userData, updateData);'),
    'user-panel.js debe actualizar userData en memoria con updateData antes de renderProfile()'
  );

  // 5. producto.js implementa fallbackCopy sin ventanas emergentes redundantes
  const prodJs = fs.readFileSync(path.join(projectRoot, 'js', 'producto.js'), 'utf8');
  assert.ok(
    prodJs.includes('function fallbackCopy(text)'),
    'producto.js debe definir fallbackCopy para copiado en portapapeles sin popup inesperado'
  );
});

test('Robustez & Mantenimiento Continuo: public-quote setText, image_fixes global export, fallbacks y accesibilidad', () => {
  // 1. public-quote.js define setText y gestiona visibilidad de documentView
  const quoteJs = fs.readFileSync(path.join(projectRoot, 'js', 'public-quote.js'), 'utf8');
  assert.ok(
    quoteJs.includes('function setText(id, text)'),
    'public-quote.js debe definir la función setText para evitar ReferenceError en render y fail'
  );
  assert.ok(
    quoteJs.includes('if (documentView) documentView.hidden = false;'),
    'public-quote.js debe mostrar documentView al renderizar cotización'
  );
  assert.ok(
    quoteJs.includes('if (docEl) docEl.hidden = true;'),
    'public-quote.js debe ocultar el documento al fallar la carga'
  );

  // 2. image_fixes.js exporta applyImageFixes sin return prematuro
  const imgFixesJs = fs.readFileSync(path.join(projectRoot, 'js', 'image_fixes.js'), 'utf8');
  assert.ok(
    !imgFixesJs.includes("if (typeof mockDatabase === 'undefined') return;"),
    'image_fixes.js no debe abortar prematuramente si mockDatabase aún no se ha declarado'
  );
  assert.ok(
    imgFixesJs.includes('window.applyImageFixes = applyFixes;'),
    'image_fixes.js debe exportar applyImageFixes globalmente para sincronización de Firestore'
  );

  // 3. product_detail_shared.js y cart.js contemplan FutunetData.products
  const prodSharedJs = fs.readFileSync(path.join(projectRoot, 'js', 'product_detail_shared.js'), 'utf8');
  assert.ok(
    prodSharedJs.includes('window.FutunetData.products'),
    'product_detail_shared.js debe consultar window.FutunetData.products en getCatalogData'
  );
  const cartJs = fs.readFileSync(path.join(projectRoot, 'js', 'cart.js'), 'utf8');
  assert.ok(
    cartJs.includes('window.FutunetData.products'),
    'cart.js debe consultar window.FutunetData.products en findProduct'
  );

  // 4. financing.js valida la existencia de button en el bloque finally
  const finJs = fs.readFileSync(path.join(projectRoot, 'js', 'financing.js'), 'utf8');
  assert.ok(
    /if\s*\(\s*button\s*\)\s*\{\s*button\.disabled\s*=\s*false;/.test(finJs),
    'financing.js debe verificar la existencia de button en el bloque finally de forma defensiva'
  );

  // 5. Soporte de tecla Escape en internet-portal, catalog y user-panel
  const portalJs = fs.readFileSync(path.join(projectRoot, 'js', 'internet-portal.js'), 'utf8');
  assert.ok(
    /e\.key\s*===\s*'Escape'\s*\)\s*\{\s*window\.closePortalModals\(\);/.test(portalJs),
    'internet-portal.js debe permitir cerrar modales con la tecla Escape'
  );
  const userPanelJs = fs.readFileSync(path.join(projectRoot, 'js', 'user-panel.js'), 'utf8');
  assert.ok(
    /e\.key\s*===\s*'Escape'\s*\)\s*\{\s*window\.closeUserOrderModal\(\);/.test(userPanelJs),
    'user-panel.js debe permitir cerrar el modal de detalle de pedido con Escape'
  );
  const catJs = fs.readFileSync(path.join(projectRoot, 'js', 'catalog.js'), 'utf8');
  assert.ok(
    catJs.includes("drop.classList.remove('active');") && catJs.includes("else if (e.key === 'Escape')"),
    'catalog.js debe cerrar el menú desplegable de búsqueda con Escape y al ejecutar búsqueda'
  );

  // 6. Resiliencia contra bloqueadores de popups en WhatsApp
  const formJs = fs.readFileSync(path.join(projectRoot, 'js', 'form.js'), 'utf8');
  assert.ok(
    /if\s*\(!win\s*\|\|\s*win\.closed/.test(formJs) && formJs.includes('window.location.href = waUrl;'),
    'form.js debe incorporar fallback de redirección para bloqueadores de ventanas emergentes'
  );
  const srvJs = fs.readFileSync(path.join(projectRoot, 'js', 'service-page.js'), 'utf8');
  assert.ok(
    /if\s*\(!win\s*\|\|\s*win\.closed/.test(srvJs) && srvJs.includes('window.location.href = waUrl;'),
    'service-page.js debe incorporar fallback de redirección para bloqueadores de ventanas emergentes'
  );

  // 7. login.html alterna icono de visibilidad de contraseña
  const loginHtml = fs.readFileSync(path.join(projectRoot, 'login.html'), 'utf8');
  assert.ok(
    loginHtml.includes('M17.94 17.94A10.07 10.07'),
    'login.html debe alternar visualmente al icono de ojo tachado al mostrar contraseña'
  );
});

test('DOM Safety & Resiliencia: internet-portal.js maneja vistas, modales y formularios de forma 100% null-safe', () => {
  const portalJs = fs.readFileSync(path.join(projectRoot, 'js', 'internet-portal.js'), 'utf8');

  // Vistas públicas y del cliente
  assert.ok(portalJs.includes('if (pubView) pubView.style.display'), 'showPublicView/showPortalView debe verificar pubView');
  assert.ok(portalJs.includes('if (portView) portView.style.display'), 'showPublicView/showPortalView debe verificar portView');
  assert.ok(portalJs.includes('if (card) card.style.display'), 'showPortalView/showNoClientView debe verificar card');
  assert.ok(portalJs.includes('if (noClient) noClient.style.display'), 'showPortalView/showNoClientView debe verificar noClient');

  // Modales
  assert.ok(portalJs.includes('window.openPaymentReportModal = function () {\n    var modal = document.getElementById(\'payment-report-modal\');\n    if (!modal) return;'), 'openPaymentReportModal debe verificar existencia del modal');
  assert.ok(portalJs.includes('window.openSupportModal = function (type) {\n    var modal = document.getElementById(\'support-modal\');\n    if (!modal) return;'), 'openSupportModal debe verificar existencia del modal');

  // Formulario y Stepper
  assert.ok(portalJs.includes('if (pName) pName.value = planName;'), 'selectHiringPlan debe verificar pName antes de asignar valor');
  assert.ok(portalJs.includes('if (pId) pId.value = planId;'), 'selectHiringPlan debe verificar pId antes de asignar valor');
  assert.ok(portalJs.includes('if (pLabel) pLabel.textContent = planName'), 'selectHiringPlan debe verificar pLabel antes de asignar textContent');

  // Buscador de FAQ
  assert.ok(portalJs.includes('var qText = qSpan ? qSpan.textContent.toLowerCase() : \'\';'), 'applyFaqFilters debe verificar qSpan');
  assert.ok(portalJs.includes('var aText = aP ? aP.textContent.toLowerCase() : \'\';'), 'applyFaqFilters debe verificar aP');
});

test('Brand Page Loader: reactividad a futunet:inventory-ready, aliases de marcas y banner único', () => {
  const loaderJs = fs.readFileSync(path.join(projectRoot, 'js', 'brand-page-loader.js'), 'utf8');

  // Reactividad
  assert.ok(loaderJs.includes("window.addEventListener('futunet:inventory-ready'"), 'brand-page-loader.js debe escuchar el evento futunet:inventory-ready');

  // Aliases de marcas
  assert.ok(loaderJs.includes("normP === 'zkteco' && normT === 'zk'"), 'matchesBrandLocal debe soportar equivalencia ZKTeco / ZK');
  assert.ok(loaderJs.includes("normP === 'westerndigital' && normT === 'wd'"), 'matchesBrandLocal debe soportar equivalencia Western Digital / WD');
  assert.ok(loaderJs.includes("normP.includes('schneider') || normP.includes('apc')"), 'matchesBrandLocal debe soportar equivalencia Schneider / APC');

  // Prevención de duplicados en banner
  assert.ok(loaderJs.includes("!document.querySelector('.cross-selling-banner')"), 'brand-page-loader.js debe evitar insertar banners de venta cruzada duplicados');
});

test('Estándares Web & CSP: Cero presencia de document.write en los 52 archivos HTML del sitio', () => {
  const htmlFiles = fs.readdirSync(projectRoot).filter(f => f.endsWith('.html'));
  assert.ok(htmlFiles.length >= 50, `Deben existir al menos 50 archivos HTML (encontrados: ${htmlFiles.length})`);

  const filesWithDocWrite = [];
  htmlFiles.forEach(file => {
    const content = fs.readFileSync(path.join(projectRoot, file), 'utf8');
    if (content.includes('document.write')) {
      filesWithDocWrite.push(file);
    }
  });

  assert.strictEqual(
    filesWithDocWrite.length,
    0,
    `Archivos con document.write detectados: ${filesWithDocWrite.join(', ')}`
  );
});

test('Resiliencia URL & DOM: syncCatalogUrl, initFooterYear y escapeHTML global en marcas', () => {
  // 1. main.js usa querySelectorAll para actualizar todos los footer-year
  const mainJs = fs.readFileSync(path.join(projectRoot, 'js', 'main.js'), 'utf8');
  assert.ok(
    mainJs.includes("querySelectorAll('#footer-year, .footer-year')"),
    'main.js initFooterYear debe usar querySelectorAll para abarcar todos los elementos de año'
  );

  // 2. catalog.js syncCatalogUrl es resiliente a subrutas y pathname
  const catJs = fs.readFileSync(path.join(projectRoot, 'js', 'catalog.js'), 'utf8');
  assert.ok(
    catJs.includes("window.location.pathname.toLowerCase().includes('catalogo')"),
    'catalog.js syncCatalogUrl debe admitir rutas con y sin extensión .html'
  );
  assert.ok(
    catJs.includes('${window.location.pathname}${query ? `?${query}` : \'\'}'),
    'catalog.js syncCatalogUrl debe preservar window.location.pathname en replaceState'
  );

  // 3. producto.js protege la construcción de imageUrl
  const prodJs = fs.readFileSync(path.join(projectRoot, 'js', 'producto.js'), 'utf8');
  assert.ok(
    prodJs.includes("imageUrl = new URL(detail.img || 'img/logo.webp', 'https://futunet.com.do/').href;"),
    'producto.js debe construir imageUrl usando base canónica con try/catch'
  );

  // 4. brand-page-loader.js normaliza aliases de Victron y Mitsubishi
  const loaderJs = fs.readFileSync(path.join(projectRoot, 'js', 'brand-page-loader.js'), 'utf8');
  assert.ok(
    loaderJs.includes("normP === 'victron' && normT === 'victronenergy'"),
    'brand-page-loader.js debe normalizar equivalencia Victron / Victron Energy'
  );
  assert.ok(
    loaderJs.includes("normP === 'mitsubishi' && normT === 'mitsubishielectric'"),
    'brand-page-loader.js debe normalizar equivalencia Mitsubishi / Mitsubishi Electric'
  );
});

test('Cobertura de marcas: las 26 páginas de marca cuentan con productos en catálogo y sin páginas huérfanas', () => {
  const brandFiles = fs.readdirSync(projectRoot).filter(f => f.startsWith('marca-') && f.endsWith('.html') && f !== 'marca-template.html');
  assert.equal(brandFiles.length, 26, 'Deben existir 26 páginas de marca en la plataforma');

  const products = require('../js/backup_data.js');
  const catJsContent = fs.readFileSync(path.join(projectRoot, 'js', 'catalog.js'), 'utf8');

  const vm = require('vm');
  const sandbox = { window: {}, console };
  vm.createContext(sandbox);
  const start = catJsContent.indexOf('function matchesBrand');
  const end = catJsContent.indexOf('function fuzzyMatch');
  vm.runInContext(catJsContent.substring(start, end), sandbox);
  const matchesBrand = sandbox.matchesBrand;

  const emptyBrands = [];
  brandFiles.forEach(f => {
    const html = fs.readFileSync(path.join(projectRoot, f), 'utf8');
    const m = html.match(/data-brand-name="([^"]+)"/);
    assert.ok(m, `${f} debe incluir data-brand-name en document.body`);
    const brandName = m[1];
    const brandProducts = products.filter(p => matchesBrand(p.brand, brandName));
    if (brandProducts.length === 0) {
      emptyBrands.push({ file: f, brand: brandName });
    }
  });

  assert.equal(emptyBrands.length, 0, `Ninguna página de marca debe estar vacía. Encontradas vacías: ${JSON.stringify(emptyBrands)}`);
});

test('DOM Safety: admin-panel.js, erp-extensions.js, facturacion.js y ai-server.js libres de accesos no protegidos getElementById', () => {
  const filesToCheck = ['admin-panel.js', 'erp-extensions.js', 'ai-server.js', 'cart.js', 'form.js', 'internet-portal.js', 'facturacion.js'];
  const unsafePattern = /getElementById\([^)]+\)\.(value|innerText|innerHTML|addEventListener|focus|click)/;

  filesToCheck.forEach(filename => {
    const code = fs.readFileSync(path.join(projectRoot, 'js', filename), 'utf8');
    const lines = code.split('\n');
    const violations = [];
    lines.forEach((line, index) => {
      const trimmed = line.trim();
      if (trimmed.startsWith('//') || trimmed.startsWith('*')) return;
      if (unsafePattern.test(line)) {
        violations.push({ line: index + 1, content: trimmed });
      }
    });
    assert.equal(violations.length, 0, `Archivo js/${filename} contiene accesos DOM no protegidos: ${JSON.stringify(violations)}`);
  });
});

test('Seguridad & DOM Safety: admin-financing.js abre documentos con noopener,noreferrer y facturacion.js implementa helpers null-safe', () => {
  const finJs = fs.readFileSync(path.join(projectRoot, 'js', 'admin-financing.js'), 'utf8');
  assert.ok(
    finJs.includes("window.open('', '_blank', 'noopener,noreferrer')"),
    'admin-financing.js debe abrir documentos protegidos con noopener,noreferrer'
  );

  const factJs = fs.readFileSync(path.join(projectRoot, 'js', 'facturacion.js'), 'utf8');
  assert.ok(
    factJs.includes('function getVal(id)') &&
    factJs.includes('function setVal(id, val)') &&
    factJs.includes('function getText(id)') &&
    factJs.includes('function setText(id, text)') &&
    factJs.includes('function setHTML(id, html)'),
    'facturacion.js debe definir los helpers utilitarios getVal, setVal, getText, setText y setHTML'
  );
});

test('Estabilidad & Blindaje Numérico: producto.js, cart.js, user-panel.js y sw.js libres de NaN y protegidos contra fallos offline', () => {
  // 1. producto.js previene NaN en updateSelectedQuantity
  const prodJs = fs.readFileSync(path.join(projectRoot, 'js', 'producto.js'), 'utf8');
  assert.ok(
    prodJs.includes("const parsed = parseInt(nextValue, 10);") &&
    (prodJs.includes("selectedQuantity = (!isNaN(parsed) && parsed >= 1) ? Math.min(parsed, 999) : 1;") || prodJs.includes("selectedQuantity = (!isNaN(parsed) && parsed >= 1) ? parsed : 1;")),
    'producto.js debe parsear nextValue y prevenir propagación de NaN en cantidades'
  );

  // 2. cart.js previene NaN en cantidades y mutaciones
  const cartJs = fs.readFileSync(path.join(projectRoot, 'js', 'cart.js'), 'utf8');
  assert.ok(
    cartJs.includes("const safeQty = (!isNaN(parsedQty) && parsedQty > 0) ? parsedQty : 1;"),
    'cart.js debe asegurar safeQty numérica en addToCart'
  );
  assert.ok(
    cartJs.includes("const parsedDelta = parseInt(delta, 10) || 0;"),
    'cart.js debe parsear delta en changeCartQuantity'
  );
  assert.ok(
    cartJs.includes("if (e && typeof e.preventDefault === 'function') e.preventDefault();"),
    'cart.js handleCheckoutSubmit debe proteger preventDefault ante llamadas programáticas sin evento'
  );

  // 3. main.js toasts son accesibles y capturan unhandledrejection
  const mainJs = fs.readFileSync(path.join(projectRoot, 'js', 'main.js'), 'utf8');
  assert.ok(
    mainJs.includes("toast.setAttribute('role', 'alert');") &&
    mainJs.includes("toast.setAttribute('aria-live', 'polite');"),
    'main.js showToast debe incluir atributos ARIA role=alert y aria-live=polite'
  );
  assert.ok(
    mainJs.includes("window.addEventListener('unhandledrejection'"),
    'main.js debe incluir listener global para capturar promesas no controladas y proteger la interfaz'
  );

  // 4. sw.js provee fallback graceful para imágenes offline
  const swJs = fs.readFileSync(path.join(projectRoot, 'sw.js'), 'utf8');
  assert.ok(
    swJs.includes("caches.match('./img/placeholder.svg')"),
    'sw.js debe servir img/placeholder.svg cuando las solicitudes de imagen fallan offline'
  );
});

test('Resiliencia, Accesibilidad Universal y Blindaje de Precios: service-page, admin-panel, internet-portal, cart, suggestions y mi-cuenta', () => {
  // 1. service-page.js extrae numPrice y previene 'RD$ NaN' ante cadenas con prefijo RD$
  const srvJs = fs.readFileSync(path.join(projectRoot, 'js', 'service-page.js'), 'utf8');
  assert.ok(
    srvJs.includes("var numPrice = typeof p.price === 'number'") &&
    srvJs.includes(".replace(/[^0-9.-]+/g, '')"),
    'service-page.js debe sanitizar caracteres no numéricos en p.price para evitar RD$ NaN'
  );

  // 2. admin-panel.js extrae precios numéricos genuinos en órdenes, WhatsApp y CSV
  const adminJs = fs.readFileSync(path.join(projectRoot, 'js', 'admin-panel.js'), 'utf8');
  assert.ok(
    adminJs.includes("var price = typeof item.price === 'number' ? item.price : (parseFloat(String(item.price || '').replace(/[^0-9.-]+/g, '')) || 0);"),
    'admin-panel.js debe extraer precios numéricos de items en el modal de órdenes'
  );
  assert.ok(
    adminJs.includes("var num = typeof p === 'number' ? p : (parseFloat(String(p).replace(/[^0-9.-]+/g, '')) || NaN);"),
    'admin-panel.js formatPrice debe normalizar cadenas monetarias con replace'
  );

  // 3. internet-portal.js neutraliza selectores maliciosos en typeParam
  const portalJs = fs.readFileSync(path.join(projectRoot, 'js', 'internet-portal.js'), 'utf8');
  assert.ok(
    portalJs.includes("CSS.escape(typeParam)") || portalJs.includes('CSS.escape'),
    'internet-portal.js debe sanear o escapar typeParam para evitar DOMException en querySelector'
  );

  // 4. cart.js sincroniza Firestore de forma defensiva y previene NaN en getCartItemCount
  const cartJs = fs.readFileSync(path.join(projectRoot, 'js', 'cart.js'), 'utf8');
  assert.ok(
    cartJs.includes("const rawVal = typeof value === 'object' && value !== null ? value.qty : value;") &&
    cartJs.includes("const parsedVal = parseInt(rawVal, 10);"),
    'cart.js debe parsear defensivamente cantidades numéricas u objetos en syncCartToFirestore'
  );
  assert.ok(
    cartJs.includes("return total + (!isNaN(q) && q > 0 ? q : 0);"),
    'cart.js getCartItemCount debe asegurar cómputo numérico sin NaN'
  );

  // 5. suggestions.js sincroniza aria-checked y teclado en selector de categorías y audiencias
  const sugJs = fs.readFileSync(path.join(projectRoot, 'js', 'suggestions.js'), 'utf8');
  assert.ok(
    sugJs.includes("card.setAttribute('aria-checked', 'true');") &&
    sugJs.includes("c.setAttribute('aria-checked', 'false');"),
    'suggestions.js debe actualizar aria-checked dinámicamente en categorías'
  );
  assert.ok(
    sugJs.includes("btn.setAttribute('aria-checked', 'true');") &&
    sugJs.includes("b.setAttribute('aria-checked', 'false');"),
    'suggestions.js debe actualizar aria-checked dinámicamente en audiencias'
  );

  // 6. producto.js deshabilita botón de decremento al llegar a 1 unidad
  const prodJs = fs.readFileSync(path.join(projectRoot, 'js', 'producto.js'), 'utf8');
  assert.ok(
    prodJs.includes("minusBtn.disabled = selectedQuantity <= 1;") &&
    prodJs.includes("minusBtn.setAttribute('aria-disabled', String(selectedQuantity <= 1));"),
    'producto.js debe alternar disabled y aria-disabled en el botón de restar cantidad'
  );

  // 7. mi-cuenta.html y user-panel.js cuentan con soporte ARIA para tabs
  const miCuentaHtml = fs.readFileSync(path.join(projectRoot, 'mi-cuenta.html'), 'utf8');
  assert.ok(
    miCuentaHtml.includes('role="tablist"') && miCuentaHtml.includes('role="tab"'),
    'mi-cuenta.html debe definir role="tablist" y role="tab" para accesibilidad WCAG'
  );
  const userPanelJs = fs.readFileSync(path.join(projectRoot, 'js', 'user-panel.js'), 'utf8');
  assert.ok(
    userPanelJs.includes("this.setAttribute('aria-selected', 'true');") &&
    userPanelJs.includes("t.setAttribute('aria-selected', 'false');"),
    'user-panel.js debe alternar dinámicamente aria-selected en las pestañas'
  );
});

test('DOM Safety & Selector Hardening: prevención de excepciones por inyección de selectores CSS en user-panel.js, internet-plans.js y erp-extensions.js', () => {
  const userPanelJs = fs.readFileSync(path.join(projectRoot, 'js', 'user-panel.js'), 'utf8');
  assert.ok(
    userPanelJs.includes("safeTab = (typeof CSS !== 'undefined' && typeof CSS.escape === 'function')") &&
    userPanelJs.includes("CSS.escape(requestedTab)") &&
    userPanelJs.includes("safeTarget = (typeof CSS !== 'undefined' && typeof CSS.escape === 'function')"),
    'user-panel.js debe escapar de forma segura requestedTab y target con CSS.escape'
  );

  const internetPlansJs = fs.readFileSync(path.join(projectRoot, 'js', 'internet-plans.js'), 'utf8');
  assert.ok(
    internetPlansJs.includes("safeAudience = (typeof CSS !== 'undefined' && typeof CSS.escape === 'function')") &&
    internetPlansJs.includes("CSS.escape(audience)"),
    'internet-plans.js debe escapar de forma segura audience con CSS.escape'
  );

  const erpExtJs = fs.readFileSync(path.join(projectRoot, 'js', 'erp-extensions.js'), 'utf8');
  assert.ok(
    erpExtJs.includes("safeTarget = (typeof CSS !== 'undefined' && typeof CSS.escape === 'function')") &&
    erpExtJs.includes("CSS.escape(target)"),
    'erp-extensions.js debe escapar de forma segura target con CSS.escape en openPanel'
  );
});

test('Resiliencia, Accesibilidad y Campaña Q4 2026: Cupones Black TI, Clean URLs, Scoped Panels y Control ARIA en Carrito', () => {
  const cartJs = fs.readFileSync(path.join(projectRoot, 'js', 'cart.js'), 'utf8');
  assert.ok(cartJs.includes('BLACKTI2026'), 'cart.js debe incluir el cupón BLACKTI2026');
  assert.ok(cartJs.includes('EARLYBIRD2026'), 'cart.js debe incluir el cupón EARLYBIRD2026');
  assert.ok(
    cartJs.includes('aria-label="Disminuir cantidad"') && cartJs.includes('aria-label="Aumentar cantidad"'),
    'cart.js debe incluir etiquetas aria-label accesibles para botones de cantidad en el drawer'
  );

  const mainJs = fs.readFileSync(path.join(projectRoot, 'js', 'main.js'), 'utf8');
  assert.ok(
    mainJs.includes("safeActiveGroup = (typeof CSS !== 'undefined' && typeof CSS.escape === 'function')") &&
    mainJs.includes("isCatalogPage = window.location.pathname.toLowerCase().includes('catalogo')"),
    'main.js debe soportar Clean URLs y escapar selectores en activeGroup'
  );

  const facturacionJs = fs.readFileSync(path.join(projectRoot, 'js', 'facturacion.js'), 'utf8');
  assert.ok(
    facturacionJs.includes("const panel = document.getElementById(`panel-${tabGroup}`);") &&
    facturacionJs.includes("panel.querySelectorAll('.erp-subtab-btn')"),
    'facturacion.js debe acotar las consultas de sub-pestañas directamente sobre el panel'
  );

  const billingWorkflowsJs = fs.readFileSync(path.join(projectRoot, 'js', 'billing-workflows.js'), 'utf8');
  assert.ok(
    billingWorkflowsJs.includes("const errList = content.querySelector('.commercial-list');") &&
    billingWorkflowsJs.includes("if (errList)"),
    'billing-workflows.js debe verificar de forma defensiva la existencia de .commercial-list en catch'
  );

  const authGuardJs = fs.readFileSync(path.join(projectRoot, 'js', 'auth-guard.js'), 'utf8');
  assert.ok(
    authGuardJs.includes("(window.location.pathname.split('/').pop() || 'index.html')"),
    'auth-guard.js debe asegurar fallback a index.html en currentPage y verificationRedirect'
  );
});



test('DevSecOps Hardening: getSafeReturnUrl previene Open Redirects / XSS y admin-panel valida Firebase Storage en comprobantes', () => {
  const prodSharedPath = path.join(projectRoot, 'js', 'product_detail_shared.js');
  const prodSharedCode = fs.readFileSync(prodSharedPath, 'utf8');

  const dom = new JSDOM('<!DOCTYPE html><html><body></body></html>', {
    url: 'https://futunet.com.do/producto.html?id=item-1',
    runScripts: 'outside-only'
  });
  const win = dom.window;
  win.eval(prodSharedCode);

  assert.ok(win.FutunetProductDetail, 'FutunetProductDetail debe existir');
  const getSafeReturnUrl = win.FutunetProductDetail.getSafeReturnUrl;
  assert.equal(typeof getSafeReturnUrl, 'function');

  // 1. Valid URLs & Clean URLs
  assert.equal(getSafeReturnUrl('catalogo.html'), 'catalogo.html');
  assert.equal(getSafeReturnUrl('redes-datos'), 'redes-datos');
  assert.equal(getSafeReturnUrl('catalogo.html?q=cisco#grid'), 'catalogo.html?q=cisco#grid');
  assert.equal(getSafeReturnUrl('/redes-datos.html'), 'redes-datos.html');
  assert.equal(getSafeReturnUrl('https://futunet.com.do/redes-datos.html?cat=switches'), 'redes-datos.html?cat=switches');

  // 2. Open Redirect Attacks and Injections
  assert.equal(getSafeReturnUrl('https://evil-attacker.com/login.html'), 'catalogo.html', 'Debe bloquear dominios externos');
  assert.equal(getSafeReturnUrl('javascript:alert(1)'), 'catalogo.html', 'Debe bloquear esquema javascript:');
  assert.equal(getSafeReturnUrl('data:text/html,<script>alert(1)</script>'), 'catalogo.html', 'Debe bloquear esquema data:');
  assert.equal(getSafeReturnUrl('//evil.com/phish'), 'catalogo.html', 'Debe bloquear URLs relativas a protocolo');
  assert.equal(getSafeReturnUrl('../../etc/passwd'), 'catalogo.html', 'Debe bloquear path traversal');

  // 3. Admin Panel Voucher URL Security
  const adminPanelJs = fs.readFileSync(path.join(projectRoot, 'js', 'admin-panel.js'), 'utf8');
  assert.ok(
    adminPanelJs.includes("vHost === 'firebasestorage.googleapis.com' || vHost.endsWith('.firebasestorage.app')"),
    'admin-panel.js debe validar estrictamente que el comprobante pertenezca a Firebase Storage'
  );
  assert.ok(
    adminPanelJs.includes("Aviso de seguridad DevSecOps"),
    'admin-panel.js debe incluir aviso de seguridad cuando el origen del comprobante sea sospechoso'
  );

  // 4. User Panel Voucher URL Security & DevSecOps Notice
  const userPanelJs = fs.readFileSync(path.join(projectRoot, 'js', 'user-panel.js'), 'utf8');
  assert.ok(
    userPanelJs.includes("vHost === 'firebasestorage.googleapis.com' || vHost.endsWith('.firebasestorage.app')"),
    'user-panel.js debe validar estrictamente que el comprobante pertenezca a Firebase Storage'
  );
  assert.ok(
    userPanelJs.includes("Aviso de seguridad DevSecOps"),
    'user-panel.js debe incluir aviso de seguridad cuando el comprobante no pertenezca a Firebase Storage'
  );

  // 5. Dynamic Script Loading & Catalog Fallback Resilience
  const mainJs = fs.readFileSync(path.join(projectRoot, 'js', 'main.js'), 'utf8');
  assert.ok(
    mainJs.includes("await loadSingleScript('js/backup_data.js')"),
    'main.js loadInventoryDataScript debe cargar secuencialmente backup_data.js antes de inventory_data.js'
  );

  // 6. Chatbot Firebase Clean URLs Resolution
  const chatbotFirebaseMjs = fs.readFileSync(path.join(projectRoot, 'js', 'chatbot-firebase.mjs'), 'utf8');
  assert.ok(
    chatbotFirebaseMjs.includes("resolvedPage") &&
    chatbotFirebaseMjs.includes("trimmed.endsWith('.html')"),
    'chatbot-firebase.mjs debe resolver rutas limpias sin extensión .html hacia su archivo canonical'
  );
});

test('Accessibility & Robustness: openProductModal trap, product_detail_shared module, y sugerencias limit', () => {
  // 1. catalog.js implementa focus trap y navegación por teclado en miniaturas
  const catJs = fs.readFileSync(path.join(projectRoot, 'js', 'catalog.js'), 'utf8');
  assert.ok(catJs.includes('thumb.tabIndex = 0;'), 'catalog.js debe hacer navegables las miniaturas por teclado');
  assert.ok(catJs.includes("thumb.setAttribute('role', 'button');"), 'catalog.js debe asignar role button a miniaturas');
  assert.ok(catJs.includes('productModalCleanup'), 'catalog.js debe implementar limpieza de focus trap en modal de producto');

  // 2. product_detail_shared.js es compatible con Node.js y exporta el módulo
  const pd = require('../js/product_detail_shared.js');
  assert.ok(typeof pd.getProductDetailData === 'function', 'product_detail_shared debe exportar getProductDetailData');
  assert.ok(typeof pd.normalizeCopy === 'function', 'product_detail_shared debe exportar normalizeCopy');

  // 3. suggestions.js consulta hasta 250 sugerencias en el muro comunitario
  const sugJs = fs.readFileSync(path.join(projectRoot, 'js', 'suggestions.js'), 'utf8');
  assert.ok(sugJs.includes('.limit(250)'), 'suggestions.js debe consultar con limit(250) para no truncar propuestas');

  // 4. producto.js contiene alias de marcas Tapo, Victron y Mitsubishi Electric
  const prodJs = fs.readFileSync(path.join(projectRoot, 'js', 'producto.js'), 'utf8');
  assert.ok(prodJs.includes("'tapo': 'marca-tp-link.html'"), 'producto.js debe rutear Tapo a marca-tp-link.html');
  assert.ok(prodJs.includes("'victron': 'marca-victronenergy.html'"), 'producto.js debe rutear Victron a marca-victronenergy.html');
  assert.ok(prodJs.includes("'mitsubishi electric': 'marca-mitsubishi.html'"), 'producto.js debe rutear Mitsubishi Electric');

  // 5. admin-panel.js tiene límite de 1000 en lectura de inventario para dashboard
  const adminJs = fs.readFileSync(path.join(projectRoot, 'js', 'admin-panel.js'), 'utf8');
  assert.ok(adminJs.includes("products: canReadInventory ? db.collection('products').limit(1000).get()"), 'admin-panel.js debe consultar productos con limit 1000');
});
