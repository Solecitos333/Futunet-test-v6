const CACHE_NAME = 'futunet-cache-v71';

// Assets críticos que deben cachearse (verificados como existentes)
const CRITICAL_ASSETS = [
  './',
  './index.html',
  './offline.html',
  './catalogo.html',
  './internet.html',
  './energia-climatizacion.html',
  './equipos-oficina.html',
  './infraestructura-remozamiento.html',
  './mobiliario-suministros.html',
  './redes-datos.html',
  './seguridad-electronica.html',
  './punto-de-venta.html',
  './nosotros.html',
  './manifest.json',
  './css/main.css',
  './css/navbar.css',
  './css/sections.css',
  './css/auth.css',
  './css/chatbot.css',
  './css/hero.css',
  './css/portal-rapido.css',
  './css/catalog.css',
  './css/energia-climatizacion.css',
  './css/equipos-oficina.css',
  './css/redes-datos.css',
  './css/seguridad-electronica.css',
  './css/punto-de-venta.css',
  './css/b2b-subpage-base.css',
  './css/nosotros.css',
  './css/service-polish.css',
  './css/internet.css',
  './css/internet-elite.css',
  './css/producto.css',
  './img/logo.webp',
  './img/logo-navbar.webp',
  './img/placeholder.svg',
  './js/main.js',
  './js/config.js',
  './js/brands-preview.js',
  './js/form.js',
  './js/cart.js',
  './js/chatbot.js',
  './js/layout-manager.js',
  './js/internet-portal.js',
  './js/internet-plans.js',
  './js/brand-page-loader.js',
  './js/catalog.js',
  './js/home_showcase.js',
  './js/promo-carousel.js',
  './js/category-showcase.js',
  './js/image_fixes.js',
  './js/inventory_data.js',
  './js/supplier_inventory.js',
  './js/service-page.js',
  './js/product_detail_shared.js',
  './js/product_detail_overrides.js',
  './js/producto.js'
];

// Assets opcionales (si fallan, no se rompe la instalación)
const OPTIONAL_ASSETS = [
  './producto.html',
  './soporte.html',
  './sugerencias.html',
  './mi-cuenta.html',
  './gaming.html',
  './corporativo.html',
  './privacidad.html',
  './terminos.html',
  './css/suggestions.css',
  './css/financing.css',
  './css/legal.css',
  './css/gaming.css',
  './js/user-panel.js',
  './js/gaming.js',
  './js/suggestions.js',
  './js/backup_data.js',
  './js/chatbot-firebase.mjs',
  './css/support.css',
  './img/gaming/componentes/case-lian-li-o11-dynamic-evo.jpg',
  './img/gaming/componentes/case-msi-mag-pano-100r.jpg',
  './img/gaming/componentes/cooler-nzxt-kraken-elite-360.jpg',
  './img/gaming/componentes/cooler-tryx-panorama-360-argb.jpg',
  './img/gaming/componentes/cpu-amd-ryzen-7-7800x3d.jpg',
  './img/gaming/componentes/cpu-amd-ryzen-9-9950x.jpg',
  './img/gaming/componentes/motherboard-asus-tuf-x870e-plus-wifi7.jpg',
  './img/gaming/componentes/psu-msi-mag-a1000gs-pcie5.jpg',
  './img/gaming/componentes/ram-kingston-fury-beast-ddr5-64gb.jpg',
  './img/gaming/componentes/ssd-crucial-p310-1tb.jpg',
  './img/gaming/componentes/ssd-crucial-p310-2tb.jpg',
  './img/gaming/componentes/ssd-samsung-9100-pro-2tb.jpg',
  './img/productos/catalogo/panasonic-kxhdv230-ip-phone.webp',
  './img/productos/catalogo/juniper-srx300-security-gateway.webp',
  './img/productos/catalogo/siemens-sirius-contactor-3rt-25a.webp',
  './img/productos/catalogo/uniview-colorhunter-4k-poe-camera.webp',
  './img/productos/catalogo/netgear-gs308pp-switch-8p-poe.webp',
  './img/productos/catalogo/victron-smartsolar-mppt-100-30.webp',
  './img/productos/catalogo/ezviz-h8c-camara-ptz-exterior.webp',
  './img/productos/catalogo/logitech-meetup-videoconferencia-4k.webp',
  './img/productos/catalogo/zkteco-tl400b-cerradura-inteligente.webp',
  './img/productos/catalogo/ubiquiti-unifi-u6-pro-access-point.webp',
  './img/productos/catalogo/tesla-wall-connector-gen3.webp',
  './img/productos/catalogo/mitsubishi-cassette-inverter-36k.webp',
  './img/productos/catalogo/paradox-ip150-modulo-comunicador.webp',
  './img/productos/catalogo/linksys-velop-pro-6e-mesh.webp',
  './img/productos/catalogo/samsung-flip-pro-65-pantalla-interactiva.webp',
  './img/productos/catalogo/dell-precision-3660-tower-workstation.webp',
  './img/productos/catalogo/apc-schneider-metered-rack-pdu-120v.webp',
  './img/productos/catalogo/dahua-terminal-reconocimiento-facial-ia.webp',
  './img/productos/catalogo/lg-34wp500-monitor-ultrawide-34.webp',
  './img/productos/catalogo/mikrotik-hap-ax3-wifi6-router.webp',
  './img/productos/catalogo/cisco-business-cbs350-8p-poe-switch.webp',
  './img/productos/catalogo/apc-smart-ups-smt1500c-senoidal-puro.webp',
  './img/productos/catalogo/lenovo-thinkpad-e16-laptop-corporativa.webp',
  './img/productos/catalogo/tplink-omada-eap653-wifi6-ap.webp',
  './img/productos/catalogo/epson-ecotank-l5590-multifuncional.webp',
  './img/productos/catalogo/hikvision-acusense-4k-camara-ip.webp',
  './img/productos/catalogo/linksys-lrt224-dualwan-vpn-router.webp',
  './img/productos/catalogo/netgear-gs724tp-24p-gigabit-poe-switch.webp',
  './img/productos/catalogo/victron-smartshunt-500a-monitor-bateria.webp',
  './img/productos/catalogo/panasonic-kxtgp600-dect-ip-inalambrico.webp',
  './img/productos/catalogo/juniper-ex2300-c-12p.webp',
  './img/productos/catalogo/mitsubishi-msz-gl12.webp',
  './img/productos/catalogo/paradox-magellan-mg5050.webp',
  './img/productos/catalogo/siemens-logo-230rce-plc.webp',
  './img/productos/catalogo/apc-smart-ups-2200-rack.webp',
  './img/productos/catalogo/cisco-cbs350-24p-4g.webp',
  './img/productos/catalogo/dahua-tioc-4mp-camara-ip.webp',
    './img/productos/catalogo/ubiquiti-uk-ultra-ap.webp',
  './img/productos/catalogo/tesla-universal-wall-connector.webp',
  './img/productos/catalogo/mikrotik-crs326-24g-2s-switch.webp',
  './img/productos/catalogo/ezviz-db2-pro-timbre-camara.webp',
    './img/productos/catalogo/logitech-brio-4k-pro-webcam.webp',
  './img/productos/catalogo/samsung-smart-monitor-m7-32-4k.webp',
  './img/productos/catalogo/lenovo-tab-m11-tablet-corporativa.webp',
  './img/productos/catalogo/lg-27qn880-ergo-qhd-monitor.webp',
    './img/productos/catalogo/netgear-nighthawk-m6-pro-5g-router.webp',
  './img/productos/catalogo/victron-cerbo-gx-monitoreo-solar.webp',
  './img/productos/catalogo/linksys-velop-pro-7-wifi7-mesh.webp',
  './img/productos/catalogo/siemens-sinamics-v20-variador-frecuencia.webp',
      './img/productos/catalogo/panasonic-kx-ns500-central-pbx.webp',
  './img/productos/catalogo/juniper-srx320-firewall-poe.webp',
  './img/productos/catalogo/mitsubishi-msz-gl24-aire-inverter.webp',
  './img/productos/catalogo/mitsubishi-msz-gl24.webp',
  './img/productos/catalogo/paradox-tm70-teclado-tactil.webp',
  './img/productos/catalogo/tesla-backup-gateway-2.webp',
  './img/productos/catalogo/juniper-ex3400-24t.webp',
  './img/productos/catalogo/tesla-powerwall-3.webp',
  './img/productos/catalogo/mikrotik-crs328-24p-4s-switch-poe.webp',
  './img/productos/catalogo/victron-lynx-distributor-1000a.webp',
  './img/productos/catalogo/ezviz-eb8-4g-camara-solar-ptz.webp',
  './img/productos/catalogo/logitech-rally-plus-videoconferencia-4k.webp',
  './img/productos/catalogo/samsung-the-frame-pro-55-qled-4k.webp',
  './img/productos/catalogo/zkteco-cmp200-barrera-vehicular-automatica.webp',
  './img/productos/catalogo/hp-elitebook-840-g10-laptop-corporativa.webp',
  './img/productos/catalogo/lenovo-thinkpad-t14-gen4-laptop-corporativa.webp',
  './img/productos/catalogo/lg-ultrafine-32un650-monitor-4k-ips.webp',
  './img/productos/catalogo/netgear-wax630-access-point-wifi6-multigigabit.webp',
  './img/productos/catalogo/linksys-lgs328pc-switch-smart-poe.webp',
  './img/productos/catalogo/mitsubishi-msz-gl09-aire-inverter.webp',
  './img/productos/catalogo/panasonic-kx-hdv430-telefono-ip-video.webp',
  './img/productos/catalogo/paradox-evo192-panel-seguridad-alarma.webp',
  './img/productos/catalogo/siemens-sirius-3rw30-arrancador-suave.webp',
  './img/productos/catalogo/schneider-compact-nsx100f-interruptor.webp',
  './img/productos/catalogo/cisco-catalyst-9105ax-access-point.webp',
  './img/productos/catalogo/ubiquiti-usw-pro-24-poe-switch.webp',
  './img/productos/catalogo/dahua-nvr4216-16p-wizsense-4k.webp',
  './img/productos/catalogo/tplink-er7206-omada-vpn-router.webp',
  './img/productos/catalogo/mikrotik-crs305-switch-fibra-10g.webp',
  './img/productos/catalogo/victron-multiplus-ii-48-5000-inversor.webp',
  './img/productos/catalogo/zkteco-speedface-v5l-terminal-biometrica.webp',
  './img/productos/catalogo/ezviz-h8-pro-3k-camara-ptz.webp',
  './img/productos/catalogo/lenovo-thinkcentre-neo-50s-gen4-desktop.webp',
  './img/productos/catalogo/hp-pro-sff-400-g9-desktop.webp',
  './img/productos/catalogo/juniper-ap43-access-point-wifi6-mist.webp',
  './img/productos/catalogo/lg-32un880-ergo-4k-monitor.webp',
  './img/productos/catalogo/linksys-lgs352mpc-smart-poe-switch.webp',
  './img/productos/catalogo/netgear-m4250-10g2f-poe-switch.webp',
  './img/productos/catalogo/mitsubishi-pca-m36-piso-techo-inverter.webp',
  './img/productos/catalogo/panasonic-kx-hdv800-conferencia-sip.webp',
  './img/productos/catalogo/paradox-nvx80-detector-exterior.webp',
  './img/productos/catalogo/siemens-sentron-3va11-breaker-125a.webp',
  './img/productos/catalogo/tesla-solar-inverter-76kw.webp',
  './img/productos/catalogo/uniview-ptz-4mp-33x-lighthunter.webp',
  './img/productos/catalogo/cisco-catalyst-9200l-24p-4x-switch.webp',
  './img/productos/catalogo/ubiquiti-unifi-u6-enterprise-ap.webp',
  './img/productos/catalogo/mikrotik-ccr2004-16g-2s-router.webp',
  './img/productos/catalogo/tplink-omada-eap670-wifi6-ap.webp',
  './img/productos/catalogo/epson-powerlite-l530u-proyector-laser.webp',
  './img/productos/catalogo/apc-easy-ups-srv-6kva-rack-online.webp',
  './img/productos/catalogo/dahua-tioc-4k-8mp-domo-camara.webp',
  './img/productos/catalogo/hp-laserjet-pro-mfp-4103fdw-impresora.webp',
  './img/productos/catalogo/lenovo-thinkpad-l14-gen4-laptop.webp',
  './img/productos/catalogo/victron-cerbo-gx-monitoreo-solar.webp',
  './img/productos/catalogo/zkteco-proface-x-terminal-facial.webp',
  './img/productos/catalogo/uniview-triguard-5mp-domo-camara.webp',
  './marca-cisco.html',
  './marca-dahua.html',
  './marca-dell.html',
  './marca-epson.html',
  './marca-ezviz.html',
  './marca-hikvision.html',
  './marca-hp.html',
  './marca-juniper.html',
  './marca-lenovo.html',
  './marca-lg.html',
  './marca-linksys.html',
  './marca-logitech.html',
  './marca-mikrotik.html',
  './marca-mitsubishi.html',
  './marca-netgear.html',
  './marca-panasonic.html',
  './marca-paradox.html',
  './marca-samsung.html',
  './marca-schneiderelectric.html',
  './marca-siemens.html',
  './marca-tesla.html',
  './marca-tp-link.html',
  './marca-ubiquiti.html',
  './marca-uniview.html',
  './marca-victronenergy.html',
  './marca-zkteco.html',
  './img/brands-preview/cisco.webp',
  './img/brands-preview/dahua.webp',
  './img/brands-preview/dell.webp',
  './img/brands-preview/epson.webp',
  './img/brands-preview/ezviz.webp',
  './img/brands-preview/hikvision.webp',
  './img/brands-preview/hp.webp',
  './img/brands-preview/juniper.webp',
  './img/brands-preview/lenovo.webp',
  './img/brands-preview/lg.webp',
  './img/brands-preview/linksys.webp',
  './img/brands-preview/logitech.webp',
  './img/brands-preview/mikrotik.webp',
  './img/brands-preview/mitsubishi.webp',
  './img/brands-preview/netgear.webp',
  './img/brands-preview/panasonic.webp',
  './img/brands-preview/paradox.webp',
  './img/brands-preview/samsung.webp',
  './img/brands-preview/schneiderelectric.webp',
  './img/brands-preview/siemens.webp',
  './img/brands-preview/tesla.webp',
  './img/brands-preview/tplink.webp',
  './img/brands-preview/ubiquiti.webp',
  './img/brands-preview/uniview.webp',
  './img/brands-preview/victronenergy.webp',
  './img/brands-preview/zkteco.webp'
];

// Install Event — cachear assets críticos
self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(async cache => {
        console.log('[Service Worker] Caching App Shell');

        // Cachear críticos (fallo total si alguno falla)
        // cache: 'reload' evita que la precarga reutilice copias viejas de la
        // caché HTTP del navegador (Firebase sirve con stale-while-revalidate).
        await cache.addAll(CRITICAL_ASSETS.map(asset => new Request(asset, { cache: 'reload' })));

        // Cachear opcionales individualmente (sin romper la instalación)
        for (const asset of OPTIONAL_ASSETS) {
          try {
            await cache.add(new Request(asset, { cache: 'reload' }));
          } catch (e) {
            console.warn('[Service Worker] Optional asset not cached:', asset, e.message);
          }
        }
      })
      .then(() => self.skipWaiting())
  );
});

// Activate Event
self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keyList => {
      return Promise.all(keyList.map(key => {
        if (key !== CACHE_NAME) {
          console.log('[Service Worker] Removing old cache', key);
          return caches.delete(key);
        }
      }));
    }).then(() => self.clients.claim())
  );
});

// Fetch Event
self.addEventListener('fetch', event => {
  const requestUrl = new URL(event.request.url);
  const normalizedPath = requestUrl.pathname.replace(/\/+$/, '') || '/';
  const privatePaths = new Set([
    '/admin', '/admin.html',
    '/mi-cuenta', '/mi-cuenta.html',
    '/facturacion', '/facturacion.html',
    '/login', '/login.html',
    '/cotizacion', '/cotizacion.html',
    '/ai', '/ai/index.html'
  ]);
  const privateScripts = new Set([
    '/js/chatbot-settings.js',
    '/js/support-core.js',
    '/js/support-service.js',
    '/js/support-ui.js',
    '/js/auth.js',
    '/js/auth-guard.js',
    '/js/firebase-config.js',
    '/js/billing-core.js',
    '/js/facturacion.js',
    '/js/erp-extensions.js',
    '/js/billing-workflows.js',
    '/js/billing-events.js',
    '/js/billing-bootstrap.js',
    '/js/admin-panel.js',
    '/js/admin-financing.js',
    '/js/user-panel.js',
    '/js/financing.js',
    '/js/public-quote.js',
    '/js/loyalty-core.js',
    '/js/loyalty-service.js',
    '/js/loyalty-staff.js',
    '/js/loyalty-card.js',
    '/ai/js/ai-app.js',
    '/ai/js/ai-gemini.js',
    '/ai/js/ai-memory.js'
  ]);

  // Skip cross-origin requests, POST requests, and firebase/firestore API calls
  if (
    event.request.method !== 'GET' ||
    requestUrl.origin !== self.location.origin ||
    privatePaths.has(normalizedPath) ||
    privateScripts.has(normalizedPath) ||
    event.request.url.includes('firestore.googleapis.com') ||
    event.request.url.includes('firebaseinstallations.googleapis.com') ||
    event.request.url.includes('identitytoolkit.googleapis.com') ||
    event.request.url.includes('admin-panel.js') ||
    // Excluir archivos de configuración de Firebase del caché por seguridad
    event.request.url.includes('firebase-config.js') ||
    event.request.url.includes('auth.js')
  ) {
    return;
  }

  if (event.request.mode === 'navigate') {
    event.respondWith(
      fetch(event.request)
        .then(networkResponse => {
          if (networkResponse && networkResponse.status === 200) {
            const copy = networkResponse.clone();
            caches.open(CACHE_NAME).then(cache => cache.put(event.request, copy));
          }
          return networkResponse;
        })
        .catch(async () => {
          return (await caches.match(event.request)) || (await caches.match('./offline.html')) || (await caches.match('offline.html')) || caches.match('/offline.html');
        })
    );
    return;
  }

  event.respondWith(
    caches.match(event.request).then(cachedResponse => {
      if (cachedResponse) {
        // Return from cache, but fetch fresh in background for next time if it is a local asset
        if (event.request.url.startsWith(self.location.origin)) {
          // Revalidar contra el servidor (no-cache usa ETag), no contra la
          // caché HTTP, para que una imagen sustituida llegue al usuario.
          fetch(event.request.url, { cache: 'no-cache', credentials: 'same-origin' }).then(networkResponse => {
            if (networkResponse && networkResponse.status === 200) {
              caches.open(CACHE_NAME).then(cache => {
                cache.put(event.request, networkResponse);
              });
            }
          }).catch(() => {});
        }
        return cachedResponse;
      }

      return fetch(event.request).then(networkResponse => {
        if (!networkResponse || networkResponse.status !== 200 || networkResponse.type !== 'basic') {
          return networkResponse;
        }

        // Cache new local dynamic assets
        if (event.request.url.startsWith(self.location.origin)) {
          const responseToCache = networkResponse.clone();
          caches.open(CACHE_NAME).then(cache => {
            cache.put(event.request, responseToCache);
          });
        }

        return networkResponse;
      }).catch(async () => {
        if (event.request.destination === 'image' || event.request.url.match(/\.(png|jpe?g|webp|gif|svg)$/i)) {
          return (await caches.match('./img/placeholder.svg')) || Response.error();
        }
        return Response.error();
      });
    })
  );
});
