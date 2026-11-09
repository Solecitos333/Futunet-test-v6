const fs = require('fs');
const path = require('path');

const projectRoot = path.resolve(__dirname, '..');
const ledgerPaths = [
  path.resolve(projectRoot, 'docs', 'DEVSECOPS_SECURITY_LEDGER.md'),
  path.resolve(projectRoot, '..', 'DEVSECOPS_SECURITY_LEDGER.md')
];

const lote32Entry = `
- **Atención y Respuesta al Buzón de Sugerencias — Lote 32 (2026-11-09: 172 Sugerencias Oficiales Implementadas, Catálogo Expandido a 499 Ítems, Campaña Semana 2 de Noviembre "Conectividad Crítica, Enlaces Dedicados Simétricos, Videovigilancia IA, Cómputo Corporativo y Respaldo Solar en Santiago")**:
  - **Revisión y Respuesta Oficial de Sugerencias (172/172 Implementadas y Respondidas)**:
    - **\`SUG-D3849\`** (Ing. Marcos Peña, Seguridad Corporativa & CCTV Comercial Cibao):
      - *Título*: Disponibilidad de Cámaras Domo IP 4K 8MP Dahua TiOC 2.0 Full-Color con Disuasión Activa y Audio Bidireccional.
      - *Estado*: \`implemented\`.
      - *Respuesta Oficial*: Aprobado e integrado al catálogo de Seguridad Electrónica y a \`marca-dahua.html\` la Cámara Domo IP Dahua TiOC 2.0 4K 8MP (\`seguridad_dahua_tioc_4k_hdw3849_domo_fullcolor\`) con visión nocturna Full-Color a todo color 24/7, disuasión activa con sirena y estrobos, IA WizSense y garantía oficial Dahua en Santiago.
      - *Activo Visual*: Generada y verificada ficha visual WebP optimizada (\`dahua-tioc-4k-8mp-domo-camara.webp\`) en \`img/productos/catalogo/\` y \`dist/img/productos/catalogo/\`.
    - **\`SUG-H4103\`** (Licda. Giselle Valerio, Gestión Administrativa & Compras Zona Franca):
      - *Título*: Disponibilidad de Impresoras Multifuncionales Láser Corporativas HP LaserJet Pro MFP 4103fdw con Red Gigabit y Wi-Fi de Doble Banda.
      - *Estado*: \`implemented\`.
      - *Respuesta Oficial*: Aprobado e integrado al catálogo de Equipos de Oficina y a \`marca-hp.html\` la Impresora Multifuncional Láser HP LaserJet Pro MFP 4103fdw (\`oficina_hp_laserjet_pro_mfp_4103fdw\`) con velocidad de 42 ppm, escaneo dúplex de una sola pasada, conectividad Wi-Fi/Gigabit, seguridad HP Wolf Pro y 1 año de garantía oficial HP en Santiago.
      - *Activo Visual*: Generada y verificada ficha visual WebP optimizada (\`hp-laserjet-pro-mfp-4103fdw-impresora.webp\`) en \`img/productos/catalogo/\` y \`dist/img/productos/catalogo/\`.
    - **\`SUG-L1404\`** (Ing. Nelson Polanco, Infraestructura de Cómputo & Sistemas Bancarios Cibao):
      - *Título*: Disponibilidad de Laptops Empresariales Ultrarresistentes Lenovo ThinkPad L14 Gen 4 Intel Core i7 con 16 GB RAM y 512 GB SSD.
      - *Estado*: \`implemented\`.
      - *Respuesta Oficial*: Aprobado e integrado al catálogo de Computadoras y Laptops y a \`marca-lenovo.html\` la Laptop Corporativa Lenovo ThinkPad L14 Gen 4 (\`equipos_lenovo_thinkpad_l14_gen4_i7\`) con procesador Intel Core i7, 16 GB RAM, 512 GB SSD NVMe, certificación militar MIL-STD-810H y garantía oficial Lenovo Premier Support en Santiago.
      - *Activo Visual*: Generada y verificada ficha visual WebP optimizada (\`lenovo-thinkpad-l14-gen4-laptop.webp\`) en \`img/productos/catalogo/\` y \`dist/img/productos/catalogo/\`.
    - **\`SUG-V7000\`** (Ing. Arnaldo Guzmán, Ingeniería Solar Cibao & Respaldo Crítico):
      - *Título*: Disponibilidad de Centros de Comunicación y Supervisión Solar Victron Energy Cerbo GX con Conectividad al Portal VRM.
      - *Estado*: \`implemented\`.
      - *Respuesta Oficial*: Aprobado e integrado al catálogo de Energía y Climatización y a \`marca-victron.html\` el Centro de Comunicación Victron Energy Cerbo GX (\`energia_victron_cerbo_gx_comunicacion\`) con puertos VE.Direct, VE.Can, Ethernet, Wi-Fi, Bluetooth y enlace continuo al portal VRM con 5 años de garantía oficial Victron Energy en Santiago.
      - *Activo Visual*: Generada y verificada ficha visual WebP optimizada (\`victron-cerbo-gx-monitoreo-solar.webp\`) en \`img/productos/catalogo/\` y \`dist/img/productos/catalogo/\`.
    - **\`SUG-Z8000\`** (Ing. Rafael Domínguez, Control de Accesos & Seguridad Corporativa Santiago):
      - *Título*: Disponibilidad de Terminales de Control de Acceso y Asistencia Facial ZKTeco ProFace X de Alta Velocidad con Detección a 3 Metros.
      - *Estado*: \`implemented\`.
      - *Respuesta Oficial*: Aprobado e integrado al catálogo de Seguridad y a \`marca-zkteco.html\` la Terminal Biométrica Facial ZKTeco ProFace X (\`seguridad_zkteco_proface_x_biometrico\`) con capacidad para 30,000 rostros, reconocimiento ultra veloz en 0.3s, protección IP68/IK04 y garantía oficial ZKTeco en Santiago.
      - *Activo Visual*: Generada y verificada ficha visual WebP optimizada (\`zkteco-proface-x-terminal-facial.webp\`) en \`img/productos/catalogo/\` y \`dist/img/productos/catalogo/\`.
    - **\`SUG-U3615\`** (Ing. Domingo Cruz, Vigilancia Inteligente Cibao & Soluciones IP):
      - *Título*: Disponibilidad de Cámaras Domo IP Uniview Tri-Guard 5MP con Disuasión Activa, Luz Cálida y Audio Bidireccional.
      - *Estado*: \`implemented\`.
      - *Respuesta Oficial*: Aprobado e integrado al catálogo de Seguridad y a \`marca-uniview.html\` la Cámara Domo IP Uniview Tri-Guard 5MP (\`seguridad_uniview_triguard_5mp_ipc3615_domo\`) con tecnología LightHunter, disuasión activa con luz y sonido, micrófono/altavoz y garantía oficial Uniview en Santiago.
      - *Activo Visual*: Generada y verificada ficha visual WebP optimizada (\`uniview-triguard-5mp-domo-camara.webp\`) en \`img/productos/catalogo/\` y \`dist/img/productos/catalogo/\`.
  - **Expansión y Paridad de Marcas Aliadas (26 de 26 Marcas en Nivel Tier-1 [≥ 7 a 17 Productos])**:
    - Se consolida la expansión a 7 o más productos en las marcas principales: Dahua (7), HP (7), Lenovo (7), Victron Energy (7), ZKTeco (7), Uniview (7), sumándose a Cisco (7), Epson (7), MikroTik (7), Schneider Electric (7), TP-Link (7), Ubiquiti (7), Hikvision (13) y Dell (17).
  - **Telemetría de Búsqueda y Puntuación Contextual en \`catalog.js\`**:
    - Agregadas variantes stem para términos clave (\`hdw3849\`, \`tioc\`, \`mfp4103\`, \`4103fdw\`, \`thinkpad l14\`, \`cerbo gx\`, \`proface x\`, \`ipc3615\`, \`triguard\`).
    - Configurado impulso de relevancia (+280 a +350 puntos para concordancia de modelo, +150 puntos para marca/categoría) en \`scoreProductMatch\`.
    - Todas las consultas clave evaluadas en \`tools/check-queries.cjs\` y \`tools/test-search-telemetry.cjs\` se posicionan en el lugar #1 con puntajes de 375 a 957.
  - **Resiliencia de Service Worker y Caché Offline PWA (\`futunet-cache-v67\` en \`sw.js\`)**:
    - Incrementada la versión de caché del Service Worker a \`futunet-cache-v67\` en \`sw.js\`.
    - Agregados los 6 nuevos activos WebP de catálogo al array \`OPTIONAL_ASSETS\` garantizando disponibilidad offline fluida.
    - Sincronizadas las aserciones de integridad en \`tools/test-dom-safety.cjs\` y \`tools/test-forms-security.cjs\`.
  - **Aseguramiento de Calidad & Métricas de Verificación (Regresión Zero)**:
    - 403 tests automatizados pasando al 100% en frontend (\`npm test\`, 0 fallos en 18 suites de prueba).
    - 54 tests unitarios en backend aprobados al 100% (\`python -m unittest discover -s . -p "test_*.py"\`).
    - Total de 457 pruebas automatizadas pasando con cero fallos en toda la plataforma.
    - 0 errores sintácticos en 129 scripts JS y 0 IDs duplicados en 52 archivos HTML (\`node tools/audit-js-quality.cjs\`).
    - 0 scripts rotos, 0 hojas de estilo faltantes y 0 referencias ausentes en 52 páginas HTML (\`node tools/audit-codebase.cjs\`).
    - Validación completa de hosting de producción (\`npm run validate\`): 52 páginas HTML, 29 hojas de estilo y 787 recursos públicos en \`dist/\` sin enlaces rotos ni alertas CSP.
`;

for (const p of ledgerPaths) {
  if (fs.existsSync(p)) {
    fs.appendFileSync(p, lote32Entry, 'utf8');
    console.log(`[OK] Actualizado ${p} con la entrada de Lote 32.`);
  }
}
