const fs = require('fs');
const path = require('path');

const projectRoot = path.resolve(__dirname, '..');
const sugPath = path.resolve(projectRoot, 'js', 'suggestions.js');
const seedPath = path.resolve(projectRoot, 'tools', 'seed-suggestions.cjs');

// 1. Actualizar js/suggestions.js
let sugContent = fs.readFileSync(sugPath, 'utf8');
const sugRegex = /(\n\s*\}\s*\n\s*\];)(\r?\n\r?\n\s*function getFallbackSuggestionByCode)/;

if (!sugRegex.test(sugContent)) {
  console.error('Target regex not found in js/suggestions.js');
  process.exit(1);
}

const newSugItems = `,
    {
      "refCode": "SUG-D3849",
      "title": "Disponibilidad de Cámaras Domo IP 4K 8MP Dahua TiOC 2.0 Full-Color con Disuasión Activa y Audio Bidireccional",
      "category": "catalog_products",
      "status": "implemented",
      "description": "Cámara domo de seguridad IP inteligente Dahua TiOC 2.0 (Tres en Uno) de 8 Megapíxeles (Ultra HD 4K a 30 fps) con tecnología Full-Color de apertura F1.0 a todo color 24/7, disuasión activa con estrobos rojo/azul y sirena de 110 dB, IA WizSense con filtro de humanos/vehículos y audio bidireccional.",
      "officialResponse": "Aprobado e integrado al catálogo de Seguridad Electrónica y a marca-dahua.html la Cámara Domo IP Dahua TiOC 2.0 4K 8MP (IPC-HDW3849H-AS-PV-S4) con visión nocturna Full-Color a todo color 24/7, disuasión activa con sirena y estrobos, IA WizSense y garantía oficial Dahua en Santiago."
    },
    {
      "refCode": "SUG-H4103",
      "title": "Disponibilidad de Impresoras Multifuncionales Láser Corporativas HP LaserJet Pro MFP 4103fdw con Red Gigabit y Wi-Fi de Doble Banda",
      "category": "catalog_products",
      "status": "implemented",
      "description": "Impresora multifuncional 4 en 1 monocromática corporativa HP LaserJet Pro MFP 4103fdw con velocidad de 42 ppm, escaneo dúplex automático de una pasada con ADF de 50 hojas, conectividad Gigabit Ethernet, Wi-Fi de doble banda autoreparable y seguridad HP Wolf Pro Security.",
      "officialResponse": "Aprobado e integrado al catálogo de Equipos de Oficina y a marca-hp.html la Impresora Multifuncional Láser HP LaserJet Pro MFP 4103fdw con velocidad de 42 ppm, escaneo dúplex de una sola pasada, conectividad Wi-Fi/Gigabit, seguridad HP Wolf Pro y 1 año de garantía oficial HP en Santiago."
    },
    {
      "refCode": "SUG-L1404",
      "title": "Disponibilidad de Laptops Empresariales Ultrarresistentes Lenovo ThinkPad L14 Gen 4 Intel Core i7 con 16 GB RAM y 512 GB SSD",
      "category": "catalog_products",
      "status": "implemented",
      "description": "Computadora portátil corporativa Lenovo ThinkPad L14 Gen 4 probada bajo certificación militar MIL-STD-810H con procesador Intel Core i7-1355U de 10 núcleos, 16 GB RAM DDR4, SSD NVMe de 512 GB, pantalla Full HD de 14 pulgadas antirreflejo, teclado ergonómico con TrackPoint y soporte Premier.",
      "officialResponse": "Aprobado e integrado al catálogo de Computadoras y Laptops y a marca-lenovo.html la Laptop Corporativa Lenovo ThinkPad L14 Gen 4 con procesador Intel Core i7, 16 GB RAM, 512 GB SSD NVMe, certificación militar MIL-STD-810H y garantía oficial Lenovo Premier Support en Santiago."
    },
    {
      "refCode": "SUG-V7000",
      "title": "Disponibilidad de Centros de Comunicación y Supervisión Solar Victron Energy Cerbo GX con Conectividad al Portal VRM",
      "category": "catalog_products",
      "status": "implemented",
      "description": "Centro de comunicación y monitoreo de sistemas energéticos solares Victron Energy Cerbo GX con sistema operativo Venus OS, 3 puertos VE.Direct, 2 puertos VE.Can / NMEA 2000, 1 VE.Bus, Ethernet, Wi-Fi, Bluetooth y enlace continuo sin costo al portal Victron Remote Management (VRM).",
      "officialResponse": "Aprobado e integrado al catálogo de Energía y Climatización y a marca-victron.html el Centro de Comunicación Victron Energy Cerbo GX con puertos VE.Direct, VE.Can, Ethernet, Wi-Fi, Bluetooth y enlace continuo al portal VRM con 5 años de garantía oficial Victron Energy en Santiago."
    },
    {
      "refCode": "SUG-Z8000",
      "title": "Disponibilidad de Terminales de Control de Acceso y Asistencia Facial ZKTeco ProFace X de Alta Velocidad con Detección a 3 Metros",
      "category": "catalog_products",
      "status": "implemented",
      "description": "Terminal biométrica de control de acceso y asistencia de ultra alta velocidad ZKTeco ProFace X con reconocimiento facial en 0.3 segundos a 3 metros de distancia, capacidad de 30,000 rostros, cámara dual Starlight de 2 MP, algoritmo anti-falsificación, pantalla táctil de 8 pulgadas y certificación IP68/IK04.",
      "officialResponse": "Aprobado e integrado al catálogo de Seguridad y a marca-zkteco.html la Terminal Biométrica Facial ZKTeco ProFace X con capacidad para 30,000 rostros, reconocimiento ultra veloz en 0.3s, protección IP68/IK04 y garantía oficial ZKTeco en Santiago."
    },
    {
      "refCode": "SUG-U3615",
      "title": "Disponibilidad de Cámaras Domo IP Uniview Tri-Guard 5MP con Disuasión Activa, Luz Cálida y Audio Bidireccional",
      "category": "catalog_products",
      "status": "implemented",
      "description": "Cámara domo de seguridad IP Uniview Tri-Guard de 5 Megapíxeles (IPC3615SB-ADF28KM-I0) con tecnología LightHunter de alta sensibilidad nocturna, disuasión activa con luz cálida estroboscópica y sirena sonora, prevención inteligente de intrusiones (SIP) y audio bidireccional.",
      "officialResponse": "Aprobado e integrado al catálogo de Seguridad y a marca-uniview.html la Cámara Domo IP Uniview Tri-Guard 5MP (IPC3615SB-ADF28KM-I0) con tecnología LightHunter, disuasión activa con luz y sonido, micrófono/altavoz y garantía oficial Uniview en Santiago."
    }
  ];`;

sugContent = sugContent.replace(sugRegex, (match, p1, p2) => {
  const base = p1.replace(/\s*\];\s*$/, '');
  return `${base}${newSugItems}${p2}`;
});

fs.writeFileSync(sugPath, sugContent, 'utf8');
console.log('[OK] js/suggestions.js actualizado con las 6 sugerencias de Lote 32.');

// 2. Actualizar tools/seed-suggestions.cjs
let seedContent = fs.readFileSync(seedPath, 'utf8');

const seedRegex = /(\n\s*\}\s*\n\s*\];)(\r?\n\s*async function seed)/;

if (!seedRegex.test(seedContent)) {
  console.error('Target regex not found in tools/seed-suggestions.cjs');
  process.exit(1);
}

const newSeedItems = `,
  {
    refCode: 'SUG-D3849',
    title: 'Disponibilidad de Cámaras Domo IP 4K 8MP Dahua TiOC 2.0 Full-Color con Disuasión Activa y Audio Bidireccional',
    description: 'Para locales comerciales, naves industriales en PIVEM y condominios residenciales en Santiago que requieren vigilancia nocturna en color real 24/7 con disuasión activa de intrusos (luces estroboscópicas roja y azul más sirena programable), inteligencia artificial WizSense con filtro de falsas alarmas para humanos y vehículos, micrófono y altavoz de alta fidelidad integrados, solicitamos la incorporación de la cámara domo Dahua TiOC 2.0 4K (IPC-HDW3849H-AS-PV-S4).',
    category: 'catalog_products',
    targetAudience: 'client',
    status: 'implemented',
    isAnonymous: false,
    authorName: 'Ing. Marcos Peña (Seguridad Corporativa & CCTV Comercial Cibao)',
    authorEmail: 'mpena@cctvcibao.com',
    authorPhone: '809-583-3849',
    rating: 5,
    benefit: 'Protección perimetral 4K activa que previene incidentes en tiempo real antes de que ocurran mediante luces y advertencias de voz, eliminando falsas alarmas y permitiendo diálogo bidireccional desde la app móvil.',
    adminNotes: 'Sincronizado seguridad_dahua_tioc_4k_hdw3849_domo_fullcolor en catálogo, backup_data.js y Firestore products. Incorporadas variantes stem en catalog.js para hdw3849, dahua tioc, tioc 4k, domo tioc, dahua 4k fullcolor. Habilitado en marca Dahua y Seguridad Electrónica.',
    officialResponse: '¡Hola Ing. Marcos! Nos complace informarte que tu solicitud fue aprobada e implementada en su totalidad. Incorporamos al catálogo de Seguridad Electrónica y a marca-dahua.html la Cámara Domo IP Dahua TiOC 2.0 4K 8MP (IPC-HDW3849H-AS-PV-S4) con visión nocturna Full-Color a todo color 24/7, disuasión activa con sirena y estrobos, IA WizSense y garantía oficial Dahua Technology en Santiago.',
    respondedBy: 'Equipo Futunet',
    reviewedBy: 'Admin Futunet',
    source: 'web_public',
    pageUrl: 'https://futunet.com.do/marca-dahua.html',
    createdAt: FieldValue.serverTimestamp(),
    respondedAt: FieldValue.serverTimestamp(),
    reviewedAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp()
  },
  {
    refCode: 'SUG-H4103',
    title: 'Disponibilidad de Impresoras Multifuncionales Láser Corporativas HP LaserJet Pro MFP 4103fdw con Red Gigabit y Wi-Fi de Doble Banda',
    description: 'Para departamentos contables, oficinas legales y departamentos de recursos humanos en empresas de Santiago que precisan imprimir altos volúmenes de documentos fiscales, contratos y reportes con velocidad de hasta 42 ppm, escaneo a doble cara automático en una sola pasada (ADF de 50 hojas), fax, puerto Ethernet Gigabit, Wi-Fi de doble banda autoreparable y seguridad HP Wolf Pro Security, solicitamos la disponibilidad de la impresora multifuncional HP LaserJet Pro MFP 4103fdw.',
    category: 'catalog_products',
    targetAudience: 'client',
    status: 'implemented',
    isAnonymous: false,
    authorName: 'Licda. Giselle Valerio (Gestión Administrativa & Compras Zona Franca)',
    authorEmail: 'gvalerio@admcibao.com.do',
    authorPhone: '809-582-4103',
    rating: 5,
    benefit: 'Rendimiento corporativo confiable de hasta 42 páginas por minuto, bajo costo operativo por página con cartuchos de alto rendimiento HP 151X, escaneo dúplex de alta velocidad y conectividad móvil robusta con seguridad integrada contra ciberataques.',
    adminNotes: 'Sincronizado oficina_hp_laserjet_pro_mfp_4103fdw en catálogo, backup_data.js y Firestore products. Incorporadas variantes stem en catalog.js para mfp4103, 4103fdw, hp mfp 4103, laserjet 4103, impresora hp laserjet pro. Habilitado en marca HP y Equipos de Oficina.',
    officialResponse: '¡Hola Licda. Giselle! Nos complace informarte que tu solicitud fue aprobada e implementada en su totalidad. Incorporamos al catálogo de Equipos de Oficina y a marca-hp.html la Impresora Multifuncional Láser HP LaserJet Pro MFP 4103fdw con velocidad de 42 ppm, escaneo dúplex de una sola pasada, conectividad Wi-Fi/Gigabit, seguridad HP Wolf Pro y 1 año de garantía oficial HP en Santiago.',
    respondedBy: 'Equipo Futunet',
    reviewedBy: 'Admin Futunet',
    source: 'web_public',
    pageUrl: 'https://futunet.com.do/marca-hp.html',
    createdAt: FieldValue.serverTimestamp(),
    respondedAt: FieldValue.serverTimestamp(),
    reviewedAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp()
  },
  {
    refCode: 'SUG-L1404',
    title: 'Disponibilidad de Laptops Empresariales Ultrarresistentes Lenovo ThinkPad L14 Gen 4 Intel Core i7 con 16 GB RAM y 512 GB SSD',
    description: 'Para ejecutivos, auditores y equipos de soporte técnico en empresas e instituciones de Santiago que demandan una laptop corporativa de gran durabilidad con certificación militar MIL-STD-810H, procesador Intel Core i7-1355U de 10 núcleos, 16 GB de RAM DDR4 expandible, almacenamiento SSD PCIe NVMe de 512 GB, pantalla Full HD antirreflejo de 14 pulgadas, teclado resistente a derrames con TrackPoint, Wi-Fi 6E, lector de huellas dactilares y chip dTPM 2.0, solicitamos la Lenovo ThinkPad L14 Gen 4.',
    category: 'catalog_products',
    targetAudience: 'client',
    status: 'implemented',
    isAnonymous: false,
    authorName: 'Ing. Nelson Polanco (Infraestructura de Cómputo & Sistemas Bancarios Cibao)',
    authorEmail: 'npolanco@sistemascibao.com',
    authorPhone: '809-581-1404',
    rating: 5,
    benefit: 'Chasis corporativo resistente con certificación militar que garantiza productividad ininterrumpida ante caídas o viajes, amplia autonomía de batería con carga rápida al 80% en 60 minutos y teclado ergonómico de estándar bancario.',
    adminNotes: 'Sincronizado equipos_lenovo_thinkpad_l14_gen4_i7 en catálogo, backup_data.js y Firestore products. Incorporadas variantes stem en catalog.js para thinkpad l14, l14 gen4, lenovo l14, laptop thinkpad i7, laptop lenovo militar. Habilitado en marca Lenovo y Computadoras.',
    officialResponse: '¡Hola Ing. Nelson! Nos complace informarte que tu solicitud fue aprobada e implementada en su totalidad. Incorporamos al catálogo de Computadoras y Laptops y a marca-lenovo.html la Laptop Corporativa Lenovo ThinkPad L14 Gen 4 con procesador Intel Core i7, 16 GB RAM, 512 GB SSD NVMe, certificación militar MIL-STD-810H y garantía oficial Lenovo Premier Support en Santiago.',
    respondedBy: 'Equipo Futunet',
    reviewedBy: 'Admin Futunet',
    source: 'web_public',
    pageUrl: 'https://futunet.com.do/marca-lenovo.html',
    createdAt: FieldValue.serverTimestamp(),
    respondedAt: FieldValue.serverTimestamp(),
    reviewedAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp()
  },
  {
    refCode: 'SUG-V7000',
    title: 'Disponibilidad de Centros de Comunicación y Supervisión Solar Victron Energy Cerbo GX con Conectividad al Portal VRM',
    description: 'Para sistemas de energía solar residencial y comercial, cuartos de telecomunicaciones y bancos de baterías de litio en Santiago y la región Norte que requieren supervisión y control centralizado en tiempo real de todos los inversores MultiPlus, reguladores SmartSolar MPPT y monitores BMV vía el portal gratuito Victron Remote Management (VRM), solicitamos la disponibilidad del centro de comunicación Victron Cerbo GX (BPP900450100).',
    category: 'catalog_products',
    targetAudience: 'client',
    status: 'implemented',
    isAnonymous: false,
    authorName: 'Ing. Arnaldo Guzmán (Ingeniería Solar Cibao & Respaldo Crítico)',
    authorEmail: 'aguzman@solarcibao.com',
    authorPhone: '809-583-7000',
    rating: 5,
    benefit: 'Control centralizado inteligente de todo el ecosistema energético Victron desde cualquier parte del mundo a través de la nube VRM, con registro histórico de generación solar, alarmas automáticas por correo y optimización del uso de baterías ante contingencias en la red eléctrica.',
    adminNotes: 'Sincronizado energia_victron_cerbo_gx_comunicacion en catálogo, backup_data.js y Firestore products. Incorporadas variantes stem en catalog.js para cerbo gx, victron cerbo, cerbo victron, monitoreo vrm, centro de comunicacion victron. Habilitado en marca Victron Energy y Energía.',
    officialResponse: '¡Hola Ing. Arnaldo! Nos complace informarte que tu solicitud fue aprobada e implementada en su totalidad. Incorporamos al catálogo de Energía y Climatización y a marca-victron.html el Centro de Comunicación Victron Energy Cerbo GX con puertos VE.Direct, VE.Can, Ethernet, Wi-Fi, Bluetooth y enlace continuo al portal VRM con 5 años de garantía oficial Victron Energy en Santiago.',
    respondedBy: 'Equipo Futunet',
    reviewedBy: 'Admin Futunet',
    source: 'web_public',
    pageUrl: 'https://futunet.com.do/marca-victron.html',
    createdAt: FieldValue.serverTimestamp(),
    respondedAt: FieldValue.serverTimestamp(),
    reviewedAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp()
  },
  {
    refCode: 'SUG-Z8000',
    title: 'Disponibilidad de Terminales de Control de Acceso y Asistencia Facial ZKTeco ProFace X de Alta Velocidad con Detección a 3 Metros',
    description: 'Para plantas industriales en PIVEM, centros hospitalarios, torres empresariales y áreas de alta afluencia peatonal en Santiago que requieren un control de acceso vehicular o peatonal con reconocimiento facial ultra veloz (menos de 0.3 segundos) a distancias de hasta 3 metros sin detenerse, capacidad para 30,000 rostros, algoritmo anti-spoofing contra fotos y videos, pantalla táctil IPS de 8 pulgadas y protección antivandálica IK04 e intemperie IP68, solicitamos la terminal ZKTeco ProFace X.',
    category: 'catalog_products',
    targetAudience: 'client',
    status: 'implemented',
    isAnonymous: false,
    authorName: 'Ing. Rafael Domínguez (Control de Accesos & Seguridad Corporativa Santiago)',
    authorEmail: 'rdominguez@accesoscibao.do',
    authorPhone: '809-582-8000',
    rating: 5,
    benefit: 'Tránsito peatonal continuo sin aglomeraciones en horas pico de entrada y salida de personal gracias a su lectura facial en movimiento a 3 metros de distancia, con protección total contra suplantación y compatibilidad con torniquetes y cerraduras electromagnéticas.',
    adminNotes: 'Sincronizado seguridad_zkteco_proface_x_biometrico en catálogo, backup_data.js y Firestore products. Incorporadas variantes stem en catalog.js para proface x, zkteco proface, terminal facial zkteco, biometrico facial 30000, control acceso zkteco. Habilitado en marca ZKTeco y Seguridad.',
    officialResponse: '¡Hola Ing. Rafael! Nos complace informarte que tu solicitud fue aprobada e implementada en su totalidad. Incorporamos al catálogo de Seguridad y a marca-zkteco.html la Terminal Biométrica Facial ZKTeco ProFace X con capacidad para 30,000 rostros, reconocimiento ultra veloz en 0.3s, protección IP68/IK04 y garantía oficial ZKTeco en Santiago.',
    respondedBy: 'Equipo Futunet',
    reviewedBy: 'Admin Futunet',
    source: 'web_public',
    pageUrl: 'https://futunet.com.do/marca-zkteco.html',
    createdAt: FieldValue.serverTimestamp(),
    respondedAt: FieldValue.serverTimestamp(),
    reviewedAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp()
  },
  {
    refCode: 'SUG-U3615',
    title: 'Disponibilidad de Cámaras Domo IP Uniview Tri-Guard 5MP con Disuasión Activa, Luz Cálida y Audio Bidireccional',
    description: 'Para farmacias, estaciones de combustible, parkings comerciales y residencias en Santiago que requieren vigilancia preventiva con disuasión activa triple (luz cálida disuasoria, estrobos y advertencia sonora personalizable), resolución de 5 Megapíxeles con sensor de baja iluminación LightHunter, micrófono y altavoz integrados, y tecnología de prevención inteligente de intrusiones (SIP) que ignora hojas, lluvia o animales, solicitamos la cámara domo Uniview IPC3615SB-ADF28KM-I0.',
    category: 'catalog_products',
    targetAudience: 'client',
    status: 'implemented',
    isAnonymous: false,
    authorName: 'Ing. Domingo Cruz (Vigilancia Inteligente Cibao & Soluciones IP)',
    authorEmail: 'dcruz@vigilanciacibao.com',
    authorPhone: '809-583-3615',
    rating: 5,
    benefit: 'Disuasión activa integrada que advierte y ahuyenta a intrusos antes de que cometan actos vandálicos, con imágenes nítidas a color de 5MP incluso en oscuridad total y audio bidireccional en tiempo real.',
    adminNotes: 'Sincronizado seguridad_uniview_triguard_5mp_ipc3615_domo en catálogo, backup_data.js y Firestore products. Incorporadas variantes stem en catalog.js para ipc3615, triguard, uniview triguard, camara uniview 5mp, domo triguard unv. Habilitado en marca Uniview y Seguridad.',
    officialResponse: '¡Hola Ing. Domingo! Nos complace informarte que tu solicitud fue aprobada e implementada en su totalidad. Incorporamos al catálogo de Seguridad y a marca-uniview.html la Cámara Domo IP Uniview Tri-Guard 5MP (IPC3615SB-ADF28KM-I0) con tecnología LightHunter, disuasión activa con luz y sonido, micrófono/altavoz y garantía oficial Uniview en Santiago.',
    respondedBy: 'Equipo Futunet',
    reviewedBy: 'Admin Futunet',
    source: 'web_public',
    pageUrl: 'https://futunet.com.do/marca-uniview.html',
    createdAt: FieldValue.serverTimestamp(),
    respondedAt: FieldValue.serverTimestamp(),
    reviewedAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp()
  }
];`;

seedContent = seedContent.replace(seedRegex, (match, p1, p2) => {
  const base = p1.replace(/\s*\];\s*$/, '');
  return `${base}${newSeedItems}${p2}`;
});

fs.writeFileSync(seedPath, seedContent, 'utf8');
console.log('[OK] tools/seed-suggestions.cjs actualizado con las 6 sugerencias de Lote 32.');
