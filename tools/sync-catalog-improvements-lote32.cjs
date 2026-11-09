/**
 * sync-catalog-improvements-lote32.cjs
 * Sincroniza los 6 nuevos productos de Lote 32 (Dahua, HP, Lenovo, Victron Energy, ZKTeco, Uniview)
 * tanto en js/backup_data.js como en la colección 'products' de Firestore.
 */

const fs = require('fs');
const path = require('path');
const admin = require('firebase-admin');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');

const projectRoot = path.resolve(__dirname, '..');
const serviceAccountPath = path.resolve(projectRoot, '..', 'futunet-backend', 'firebase-service-account.json');

const dahuaTiocDomeItems = [
  {
    id: 'seguridad_dahua_tioc_4k_hdw3849_domo_fullcolor',
    department: 'seguridad',
    category: 'Seguridad Electrónica',
    brand: 'Dahua',
    title: 'Cámara Domo IP Dahua TiOC 2.0 4K 8MP Full-Color con Disuasión Activa Estrobos y Audio Bidireccional (IPC-HDW3849H-AS-PV-S4)',
    desc: 'Cámara domo de seguridad IP inteligente Dahua TiOC 2.0 (Tres en Uno) de 8 Megapíxeles (Ultra HD 4K a 30 fps) con tecnología Full-Color de apertura ultra luminosa F1.0 que captura imágenes a todo color real las 24 horas del día incluso en oscuridad total. Dispone de disuasión activa perimetral con luces estroboscópicas roja y azul y sirena disuasoria de hasta 110 dB para advertir a intrusos antes de ingresar a la propiedad, algoritmo de inteligencia artificial WizSense con filtrado avanzado de humanos y vehículos para eliminar el 99% de falsas alarmas provocadas por lluvia o vegetación, micrófonos duales con cancelación de ruido ambiental y potente altavoz integrado para comunicación bidireccional en vivo. Alojada en chasis metálico para exterior con certificación IP67. Ideal para clínicas, almacenes, plazas comerciales y residencias en Santiago. Garantía oficial Dahua Technology en República Dominicana.',
    price: 'RD$ 11,850.00',
    img: 'img/productos/catalogo/dahua-tioc-4k-8mp-domo-camara.webp',
    gallery: ['img/productos/catalogo/dahua-tioc-4k-8mp-domo-camara.webp'],
    specs: [
      'Resolución Ultra HD 4K (8 Megapíxeles) a 30 fps con sensor de 1/2.8 pulgadas',
      'Tecnología Full-Color con apertura F1.0 y LED cálido para color real 24/7',
      'Disuasión activa con luces estroboscópicas roja/azul y sirena de 110 dB',
      'Inteligencia artificial WizSense con detección perimetral de humanos y vehículos',
      'Audio bidireccional con doble micrófono de reducción de ruido y altavoz integrado',
      'Protección exterior IP67 contra intemperie y garantía oficial Dahua en Santiago'
    ]
  }
];

const hpLaserJetMfp4103Items = [
  {
    id: 'oficina_hp_laserjet_pro_mfp_4103fdw',
    department: 'oficina',
    category: 'Equipos de Oficina',
    brand: 'HP',
    title: 'Impresora Multifuncional Láser Monocromática Corporativa HP LaserJet Pro MFP 4103fdw con Red Gigabit y Wi-Fi de Doble Banda',
    desc: 'Impresora multifuncional 4 en 1 de alto rendimiento HP LaserJet Pro MFP 4103fdw diseñada para grupos de trabajo empresariales y departamentos de administración exigentes. Ofrece velocidades de impresión de hasta 42 páginas por minuto (ppm) en blanco y negro con calidad profesional nítida de 1200 x 1200 dpi, escaneo dúplex automático de una sola pasada con alimentador automático de documentos (ADF) de 50 hojas, copia y fax rápido. Incluye conectividad de red cableada Gigabit Ethernet 10/100/1000, Wi-Fi 802.11b/g/n autoreparable de doble banda, puerto USB 2.0 de alta velocidad, compatibilidad con Apple AirPrint, Mopria y HP Smart App. Equipada con el escudo de seguridad multinivel HP Wolf Pro Security preconfigurado de fábrica para blindar la red contra ataques de firmware. Ideal para oficinas contables, legales e industrias en Santiago. Garantía corporativa oficial HP en República Dominicana.',
    price: 'RD$ 33,500.00',
    img: 'img/productos/catalogo/hp-laserjet-pro-mfp-4103fdw-impresora.webp',
    gallery: ['img/productos/catalogo/hp-laserjet-pro-mfp-4103fdw-impresora.webp'],
    specs: [
      'Velocidad de impresión de hasta 42 páginas por minuto en blanco y negro',
      'Multifuncional 4 en 1: Impresión, Escaneo, Copia y Fax de alto volumen',
      'Escáner dúplex automático de una sola pasada con alimentador ADF de 50 hojas',
      'Conectividad Ethernet Gigabit, Wi-Fi 802.11ac de doble banda y puerto USB',
      'Seguridad integrada HP Wolf Pro Security para protección en la red empresarial',
      'Garantía corporativa oficial HP con servicio técnico especializado en Santiago'
    ]
  }
];

const lenovoThinkPadL14Items = [
  {
    id: 'equipos_lenovo_thinkpad_l14_gen4_i7',
    department: 'equipos',
    category: 'Computadoras',
    brand: 'Lenovo',
    title: 'Laptop Corporativa Ultrarresistente Lenovo ThinkPad L14 Gen 4 Intel Core i7 con 16 GB RAM y 512 GB SSD NVMe',
    desc: 'Computadora portátil empresarial de alta resistencia Lenovo ThinkPad L14 Gen 4 construida bajo estándares militares MIL-STD-810H para máxima durabilidad en campo y oficinas. Integra procesador Intel Core i7-1355U de 13ª generación con 10 núcleos (2 de desempeño y 8 de eficiencia) y hasta 5.0 GHz con tecnología Intel Turbo Boost, 16 GB de memoria RAM DDR4-3200 (ampliable hasta 64 GB con dos ranuras SO-DIMM), unidad de almacenamiento de estado sólido SSD de 512 GB M.2 2242 PCIe 4.0 NVMe Opal 2.0, pantalla antirreflejo de 14 pulgadas Full HD IPS (1920 x 1080) de 300 nits, gráficos Intel Iris Xe, teclado ThinkPad resistente a salpicaduras con botón TrackPoint icónico, Wi-Fi 6E AX211, Bluetooth 5.1, cámara web HD con obturador de privacidad ThinkShutter, lector de huellas dactilares integrado en el botón de encendido y chip de seguridad TPM 2.0 discreto. Batería de larga duración con carga rápida Rapid Charge al 80% en 1 hora. Garantía oficial Lenovo Premier Support en Santiago.',
    price: 'RD$ 64,500.00',
    img: 'img/productos/catalogo/lenovo-thinkpad-l14-gen4-laptop.webp',
    gallery: ['img/productos/catalogo/lenovo-thinkpad-l14-gen4-laptop.webp'],
    specs: [
      'Procesador Intel Core i7-1355U de 10 núcleos y 12 hilos hasta 5.0 GHz',
      'Memoria RAM de 16 GB DDR4-3200 (ampliable a 64 GB con 2 ranuras SO-DIMM)',
      'Unidad SSD de 512 GB PCIe 4.0 NVMe Opal 2.0 de ultra alta velocidad',
      'Pantalla antirreflejo de 14 pulgadas Full HD IPS (1920 x 1080) de 300 nits',
      'Chasis probado bajo estándares militares MIL-STD-810H y teclado ergonómico',
      'Garantía oficial Lenovo con soporte empresarial Premier Support en Santiago'
    ]
  }
];

const victronCerboGxItems = [
  {
    id: 'energia_victron_cerbo_gx_comunicacion',
    department: 'energia',
    category: 'Energía y Climatización',
    brand: 'Victron Energy',
    title: 'Centro de Comunicación y Monitoreo Remoto Victron Energy Cerbo GX con Conexión al Portal VRM (BPP900450100)',
    desc: 'Centro de comunicación y supervisión integral de vanguardia Victron Energy Cerbo GX. Permite controlar y monitorizar en tiempo real el estado completo de sistemas energéticos solares e híbridos, bancos de baterías de litio, inversores/cargadores MultiPlus y Quattro, controladores solares SmartSolar MPPT y grupos electrógenos. Equipado con potente procesador de doble núcleo con sistema operativo Venus OS, 3 puertos VE.Direct, 2 puertos VE.Can / NMEA 2000, 1 puerto VE.Bus, 4 entradas digitales para alarmas, 4 entradas para sensores resistivos de temperatura y tanques, 2 salidas de relé programables, puerto Ethernet Gigabit, Wi-Fi integrado y conectividad Bluetooth Low Energy para emparejamiento instantáneo desde smartphones. Permite acceso total e histórico de rendimiento sin costo adicional a través del portal en la nube Victron Remote Management (VRM). Diseñado para instalaciones críticas en telecomunicaciones, industria y residencias en Santiago. Garantía oficial Victron Energy de 5 años.',
    price: 'RD$ 23,800.00',
    img: 'img/productos/catalogo/victron-cerbo-gx-monitoreo-solar.webp',
    gallery: ['img/productos/catalogo/victron-cerbo-gx-monitoreo-solar.webp'],
    specs: [
      'Procesador Dual Core con sistema operativo Venus OS para monitoreo en tiempo real',
      '3 Puertos VE.Direct, 2 Puertos VE.Can / NMEA 2000 y 1 Puerto VE.Bus',
      'Conectividad Ethernet Gigabit, Wi-Fi integrado y Bluetooth para configuración rápida',
      '4 Entradas digitales y 4 Entradas para sensores de nivel de combustible y temperatura',
      'Integración total y gratuita con el portal web Victron Remote Management (VRM)',
      'Garantía corporativa de 5 años con respaldo oficial Victron Energy en Santiago'
    ]
  }
];

const zktecoProFaceXItems = [
  {
    id: 'seguridad_zkteco_proface_x_biometrico',
    department: 'seguridad',
    category: 'Seguridad Electrónica',
    brand: 'ZKTeco',
    title: 'Terminal Biométrica Facial y Huella de Alta Velocidad ZKTeco ProFace X con Capacidad para 30,000 Rostros (IP68 / IK04)',
    desc: 'Terminal biométrica para control de acceso y asistencia de ultra alta velocidad ZKTeco ProFace X equipada con tecnología de reconocimiento facial Visible Light y procesador de red neuronal optimizado para inteligencia artificial. Capaz de reconocer el rostro humano en menos de 0.3 segundos a distancias de entre 0.3 y 3 metros en movimiento continuo sin necesidad de que el colaborador se detenga ante la cámara. Cuenta con una capacidad masiva de memoria para 30,000 rostros, 50,000 tarjetas de proximidad RFID y 1,000,000 de registros de eventos. Incorpora cámara dual Starlight de 2 MP con amplio rango dinámico (WDR) y luz de relleno LED regulable para operar en oscuridad o bajo luz solar directa, algoritmo patentado anti-falsificación contra fotos impresas, pantallas de celular y máscaras 3D, pantalla táctil IPS de 8 pulgadas de alta resolución, chasis metálico sellado con certificación IP68 para intemperie extrema y grado de protección antivandálica IK04. Compatible con torniquetes, molinetes y electroimanes. Garantía corporativa oficial ZKTeco en Santiago.',
    price: 'RD$ 48,000.00',
    img: 'img/productos/catalogo/zkteco-proface-x-terminal-facial.webp',
    gallery: ['img/productos/catalogo/zkteco-proface-x-terminal-facial.webp'],
    specs: [
      'Capacidad masiva para 30,000 plantillas faciales y 50,000 tarjetas de proximidad',
      'Reconocimiento facial ultra rápido en menos de 0.3 segundos a 3 metros de distancia',
      'Algoritmo de IA con protección anti-falsificación contra fotos impresas y videos en pantalla',
      'Pantalla táctil brillante de 8 pulgadas IPS con cámara dual Starlight de 2 MP',
      'Certificación de resistencia extrema IP68 para exterior y protección antivandálica IK04',
      'Garantía corporativa oficial ZKTeco con soporte e integración en Santiago'
    ]
  }
];

const univiewTriGuardDomeItems = [
  {
    id: 'seguridad_uniview_triguard_5mp_ipc3615_domo',
    department: 'seguridad',
    category: 'Seguridad Electrónica',
    brand: 'Uniview',
    title: 'Cámara Domo IP Uniview Tri-Guard 5MP con Disuasión Activa de Luz Cálida y Sirena (IPC3615SB-ADF28KM-I0)',
    desc: 'Cámara domo de seguridad IP Uniview Tri-Guard de 5 Megapíxeles (2592 x 1944 a 30 fps) diseñada para prevención activa de delitos y monitoreo inteligente. Integra tecnología Tri-Guard que combina iluminación con luz cálida estroboscópica de alta intensidad, sirena audible con mensajes de voz personalizables y prevención inteligente de intrusiones (Smart Intrusion Prevention - SIP) para disuadir a intrusos al instante en que traspasan perímetros prohibidos. Incorpora sensor de ultrabaja iluminación LightHunter con tecnología WDR de 120 dB para registrar colores fieles en escenas de alto contraste, micrófono de alta sensibilidad y altavoz integrado para comunicación de dos vías en directo desde la aplicación móvil EZView, ranura para tarjeta MicroSD de hasta 256 GB y chasis antivandálico para exterior con certificación IP67. Ideal para estaciones de servicio, farmacias, estacionamientos y residencias en Santiago. Garantía oficial Uniview Networks en República Dominicana.',
    price: 'RD$ 9,950.00',
    img: 'img/productos/catalogo/uniview-triguard-5mp-domo-camara.webp',
    gallery: ['img/productos/catalogo/uniview-triguard-5mp-domo-camara.webp'],
    specs: [
      'Resolución de alta definición de 5 Megapíxeles a 30 fps con tecnología LightHunter',
      'Tecnología Tri-Guard con disuasión activa mediante luz cálida estroboscópica y sirena',
      'Prevención inteligente de intrusiones (SIP) con filtro avanzado de humanos y vehículos',
      'Audio bidireccional con micrófono de alta sensibilidad y altavoz potente integrado',
      'Visión nocturna dual IR y luz visible de hasta 30 metros de alcance efectivo',
      'Garantía oficial Uniview con asistencia técnica y repuestos en República Dominicana'
    ]
  }
];

const allNewItems = [
  ...dahuaTiocDomeItems,
  ...hpLaserJetMfp4103Items,
  ...lenovoThinkPadL14Items,
  ...victronCerboGxItems,
  ...zktecoProFaceXItems,
  ...univiewTriGuardDomeItems
];

// 1. Inyectar en js/backup_data.js
const backupPath = path.resolve(projectRoot, 'js', 'backup_data.js');
let backupContent = fs.readFileSync(backupPath, 'utf8');

for (const item of allNewItems) {
  if (backupContent.includes(item.id)) {
    console.log(`[SKIP] El producto ${item.id} ya existe en js/backup_data.js`);
    continue;
  }

  const exportIndex = backupContent.lastIndexOf('if (typeof module !==');
  if (exportIndex === -1) {
    console.error('No se encontró el bloque de exportación en js/backup_data.js');
    process.exit(1);
  }

  const beforeExport = backupContent.substring(0, exportIndex);
  const afterExport = backupContent.substring(exportIndex);
  const closingBracketIndex = beforeExport.lastIndexOf('];');

  if (closingBracketIndex === -1) {
    console.error('No se encontró el cierre de array ]; en js/backup_data.js');
    process.exit(1);
  }

  const jsonSnippet = ',\n  ' + JSON.stringify(item, null, 2).replace(/\n/g, '\n  ') + '\n';
  backupContent = beforeExport.substring(0, closingBracketIndex) + jsonSnippet + beforeExport.substring(closingBracketIndex) + afterExport;
  console.log(`[APPEND] Añadido ${item.id} a js/backup_data.js`);
}

fs.writeFileSync(backupPath, backupContent, 'utf8');
console.log('[OK] js/backup_data.js sincronizado exitosamente con Lote 32.');

// 2. Sincronizar en Firestore
async function syncFirestore() {
  if (!fs.existsSync(serviceAccountPath)) {
    console.warn('[WARN] No se encontró el archivo de credenciales de Firebase en:', serviceAccountPath);
    return;
  }

  if (!admin.getApps().length) {
    const serviceAccount = require(serviceAccountPath);
    admin.initializeApp({
      credential: admin.cert(serviceAccount)
    });
  }

  const db = getFirestore();
  const productsCol = db.collection('products');

  for (const item of allNewItems) {
    const docRef = productsCol.doc(item.id);
    await docRef.set({
      ...item,
      updatedAt: FieldValue.serverTimestamp()
    }, { merge: true });
    console.log(`[FIRESTORE] Producto ${item.id} sincronizado en la colección 'products'.`);
  }

  console.log('Todos los productos de Lote 32 fueron sincronizados en Firestore.');
}

syncFirestore().catch(err => {
  console.error('Error sincronizando con Firestore:', err);
  process.exit(1);
});
