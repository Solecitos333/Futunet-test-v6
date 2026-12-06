const fs = require('fs');
const path = require('path');
const sharp = require('sharp');

const targetDir = path.resolve(__dirname, '../img/productos/catalogo');
const distDir = path.resolve(__dirname, '../dist/img/productos/catalogo');

if (!fs.existsSync(targetDir)) fs.mkdirSync(targetDir, { recursive: true });
if (!fs.existsSync(distDir)) fs.mkdirSync(distDir, { recursive: true });

const products = [
  {
    fileName: 'ezviz-eb8-4k-solar-camara.webp',
    brand: 'Ezviz',
    brandBadge: 'EZVIZ 4K DUAL-BAND SOLAR 4G/WIFI OUTDOOR PAN-TILT',
    badgeColor: '#0284c7',
    model: 'Ezviz EB8 4K Solar Pan-Tilt',
    subtitle: 'Cámara Motorizada 4K Pan-Tilt • Batería 10,400 mAh • Panel Solar • 4G LTE y Wi-Fi',
    specs: [
      'Resolución Ultra HD 4K a Todo Color con Visión Nocturna en Color Real',
      'Batería Recargable Integrada de 10,400 mAh y Panel Solar Dedicado',
      'Conectividad Dual: Ranura Micro-SIM 4G LTE y Wi-Fi 2.4 GHz',
      'Detección Inteligente de Humanos y Vehículos con Autoseguimiento'
    ],
    priceTag: 'RD$ 13,900.00',
    warranty: 'Garantía Oficial Ezviz con Respaldo en República Dominicana',
    accentColor: '#38bdf8',
    iconType: 'ezviz_solar'
  },
  {
    fileName: 'juniper-ex3400-24p-poe-switch.webp',
    brand: 'Juniper Networks',
    brandBadge: 'JUNIPER EX3400 ENTERPRISE 10G/40G VIRTUAL CHASSIS SWITCH',
    badgeColor: '#059669',
    model: 'Juniper EX3400-24P PoE+',
    subtitle: 'Switch Capa 2/3 de 24 Puertos GbE PoE+ (370W) • 4x 10G SFP+ • 2x 40G QSFP+',
    specs: [
      '24 Puertos 10/100/1000Base-T PoE+ con Presupuesto de 370W',
      '4 Puertos Enlace Ascendente Dedicados 10G SFP+ para Fibra Óptica',
      '2 Puertos Troncales de Ultra Alta Velocidad 40G QSFP+ para Stacking',
      'Tecnología de Conmutación Virtual Chassis con Junos OS Seguro'
    ],
    priceTag: 'RD$ 89,500.00',
    warranty: 'Garantía Oficial Juniper Networks en Santiago y RD',
    accentColor: '#10b981',
    iconType: 'juniper_switch'
  },
  {
    fileName: 'lg-ultragear-27-qhd-nano-ips-monitor.webp',
    brand: 'LG',
    brandBadge: 'LG ULTRAGEAR NANO IPS 165HZ QHD CREATIVE WORKSTATION',
    badgeColor: '#dc2626',
    model: 'LG UltraGear 27" QHD Nano IPS',
    subtitle: 'Monitor Profesional y Gaming QHD (2560x1440) • 165Hz 1ms • 98% DCI-P3 • G-Sync',
    specs: [
      'Panel Nano IPS de 27 Pulgadas con Resolución QHD 2K (2560 x 1440)',
      'Frecuencia de Refresco Ultra Fluida de 165Hz y Tiempo de Respuesta 1ms GtG',
      'Precisión Cromática de Grado Cine con Cobertura 98% DCI-P3 y HDR400',
      'Compatibilidad Oficial NVIDIA G-Sync y AMD FreeSync Premium'
    ],
    priceTag: 'RD$ 26,900.00',
    warranty: 'Garantía Oficial LG con Asistencia Técnica en Santiago',
    accentColor: '#ef4444',
    iconType: 'lg_ultragear'
  },
  {
    fileName: 'linksys-atlas-pro-6-mesh-ax5400.webp',
    brand: 'Linksys',
    brandBadge: 'LINKSYS ATLAS PRO 6 WHOLE-HOME INTELLIGENT MESH SYSTEM',
    badgeColor: '#2563eb',
    model: 'Linksys Atlas Pro 6 AX5400',
    subtitle: 'Sistema Wi-Fi 6 Mesh Doble Banda AX5400 • Canales 160 MHz • Intelligent Mesh',
    specs: [
      'Velocidades Combinadas Wi-Fi 6 de Ultra Alta Velocidad de hasta 5.4 Gbps',
      'Canales Ultra Anchos de 160 MHz para Streaming y Transferencias Masivas',
      'Tecnología Velop Intelligent Mesh para Cobertura Fluida sin Cortes',
      'Soporta más de 60 Dispositivos Concurrentes con Gestión Centralizada'
    ],
    priceTag: 'RD$ 19,500.00',
    warranty: 'Garantía Oficial Linksys de 3 Años en República Dominicana',
    accentColor: '#60a5fa',
    iconType: 'linksys_mesh'
  },
  {
    fileName: 'logitech-rally-bar-mini-videoconferencia.webp',
    brand: 'Logitech',
    brandBadge: 'LOGITECH RALLY BAR MINI 4K ALL-IN-ONE VIDEO BAR',
    badgeColor: '#4f46e5',
    model: 'Logitech Rally Bar Mini',
    subtitle: 'Sistema Todo-en-Uno para Salas de Videoconferencia • 4K UHD • RightSight 2 IA',
    specs: [
      'Cámara Ultra HD 4K con Zoom Óptico Digital y Encuadre Motorizado',
      'Inteligencia Artificial RightSight 2 con Encuadre Automático de Participantes',
      'Matriz de Micrófonos Beamforming con Cancelación Activa de Ruido y Eco',
      'Certificación Oficial para Microsoft Teams Rooms y Zoom Rooms'
    ],
    priceTag: 'RD$ 98,000.00',
    warranty: 'Garantía Corporativa Oficial Logitech en Santiago',
    accentColor: '#818cf8',
    iconType: 'logitech_bar'
  },
  {
    fileName: 'mitsubishi-pead-m36-ducto-aire.webp',
    brand: 'Mitsubishi Electric',
    brandBadge: 'MITSUBISHI ELECTRIC PEAD-M INVERTER DUCTED SYSTEM',
    badgeColor: '#ea580c',
    model: 'Mitsubishi Electric PEAD-M 36k',
    subtitle: 'Climatización Comercial Tipo Ducto Inverter 36,000 BTU • Oculta • Presión Alta',
    specs: [
      'Capacidad Comercial de 36,000 BTU con Compresor Inverter de Alta Eficiencia',
      'Diseño Ultradelgado Oculto en Falso Techo con Presión Estática hasta 150 Pa',
      'Funcionamiento Silencioso con Bomba de Condensado Integrada de Serie',
      '5 Años de Garantía Oficial en Compresor con Respaldo Técnico en Santiago'
    ],
    priceTag: 'RD$ 138,000.00',
    warranty: 'Garantía Oficial Mitsubishi Electric en República Dominicana',
    accentColor: '#f97316',
    iconType: 'mitsubishi_ducto'
  }
];

function xmlEscape(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function generateSvg(p) {
  let illustration = '';

  if (p.iconType === 'ezviz_solar') {
    illustration = `
      <!-- Ezviz EB8 4K Solar Camera -->
      <g transform="translate(230, 210)">
        <!-- Solar Panel -->
        <polygon points="20,10 180,10 150,90 -10,90" fill="#1e293b" stroke="${p.accentColor}" stroke-width="3"/>
        <line x1="25" y1="50" x2="160" y2="50" stroke="${p.accentColor}" stroke-width="1.5" stroke-dasharray="4,4"/>
        <line x1="60" y1="10" x2="35" y2="90" stroke="${p.accentColor}" stroke-width="1.5"/>
        <line x1="105" y1="10" x2="80" y2="90" stroke="${p.accentColor}" stroke-width="1.5"/>
        <line x1="145" y1="10" x2="120" y2="90" stroke="${p.accentColor}" stroke-width="1.5"/>
        <!-- Arm Bracket -->
        <rect x="70" y="90" width="16" height="45" rx="4" fill="#64748b"/>
        <!-- Camera Housing / Turret -->
        <circle cx="160" cy="180" r="65" fill="#0f172a" stroke="#334155" stroke-width="4"/>
        <!-- Lens Globe -->
        <circle cx="160" cy="180" r="45" fill="#020617" stroke="${p.accentColor}" stroke-width="3"/>
        <circle cx="160" cy="180" r="22" fill="#1e1b4b"/>
        <circle cx="153" cy="173" r="8" fill="#38bdf8"/>
        <!-- 4K & Solar LEDs -->
        <circle cx="135" cy="155" r="5" fill="#fbbf24"/>
        <circle cx="185" cy="155" r="5" fill="#fbbf24"/>
        <!-- Dual Antennas -->
        <line x1="110" y1="130" x2="85" y2="70" stroke="#94a3b8" stroke-width="4" stroke-linecap="round"/>
        <line x1="210" y1="130" x2="235" y2="70" stroke="#94a3b8" stroke-width="4" stroke-linecap="round"/>
        <rect x="110" y="225" width="100" height="20" rx="6" fill="#1e293b" stroke="${p.accentColor}" stroke-width="1"/>
        <text x="160" y="239" font-family="system-ui, sans-serif" font-size="10" font-weight="900" fill="#38bdf8" text-anchor="middle">4K ULTRA HD • 4G/LTE</text>
      </g>
    `;
  } else if (p.iconType === 'juniper_switch') {
    illustration = `
      <!-- Juniper EX3400-24P Switch -->
      <g transform="translate(200, 230)">
        <!-- Rack Chassis -->
        <rect x="0" y="60" width="400" height="90" rx="8" fill="#0f172a" stroke="${p.accentColor}" stroke-width="3"/>
        <rect x="15" y="75" width="370" height="60" rx="4" fill="#020617" stroke="#334155" stroke-width="1.5"/>
        <!-- 24 Gigabit Ports -->
        <g transform="translate(30, 85)">
          ${Array.from({ length: 12 }).map((_, i) => `
            <rect x="${i * 18}" y="0" width="14" height="12" rx="2" fill="#1e293b" stroke="#10b981" stroke-width="1"/>
            <rect x="${i * 18}" y="16" width="14" height="12" rx="2" fill="#1e293b" stroke="#10b981" stroke-width="1"/>
          `).join('')}
        </g>
        <!-- 4x 10G SFP+ Ports -->
        <g transform="translate(260, 85)">
          <rect x="0" y="4" width="18" height="20" rx="3" fill="#1e293b" stroke="#38bdf8" stroke-width="1.5"/>
          <rect x="22" y="4" width="18" height="20" rx="3" fill="#1e293b" stroke="#38bdf8" stroke-width="1.5"/>
          <rect x="44" y="4" width="18" height="20" rx="3" fill="#1e293b" stroke="#38bdf8" stroke-width="1.5"/>
          <rect x="66" y="4" width="18" height="20" rx="3" fill="#1e293b" stroke="#38bdf8" stroke-width="1.5"/>
        </g>
        <!-- 2x 40G QSFP+ Ports -->
        <g transform="translate(352, 85)">
          <rect x="0" y="2" width="14" height="24" rx="3" fill="#312e81" stroke="#818cf8" stroke-width="1.5"/>
          <rect x="18" y="2" width="14" height="24" rx="3" fill="#312e81" stroke="#818cf8" stroke-width="1.5"/>
        </g>
        <!-- Juniper Badge & Status -->
        <circle cx="15" cy="70" r="3" fill="#10b981"/>
        <text x="30" y="50" font-family="system-ui, sans-serif" font-size="12" font-weight="900" fill="#10b981">JUNIPER EX3400-24P</text>
        <text x="375" y="50" font-family="system-ui, sans-serif" font-size="10" font-weight="700" fill="#818cf8" text-anchor="end">40G VIRTUAL CHASSIS</text>
      </g>
    `;
  } else if (p.iconType === 'lg_ultragear') {
    illustration = `
      <!-- LG UltraGear 27" Monitor -->
      <g transform="translate(210, 200)">
        <!-- Stand Base Hexagonal -->
        <polygon points="190,260 140,290 240,290" fill="#1e293b" stroke="#ef4444" stroke-width="2"/>
        <rect x="184" y="200" width="12" height="65" fill="#334155"/>
        <!-- Monitor Frame -->
        <rect x="20" y="20" width="340" height="200" rx="6" fill="#020617" stroke="#ef4444" stroke-width="3"/>
        <!-- Screen Content -->
        <rect x="28" y="28" width="324" height="184" rx="4" fill="#0f172a"/>
        <!-- Screen Visual Art -->
        <polygon points="40,190 140,80 220,130 300,50 340,110 340,200 40,200" fill="url(#lgGrad)" opacity="0.6"/>
        <circle cx="280" cy="80" r="30" fill="#ef4444" opacity="0.3"/>
        <text x="190" y="115" font-family="system-ui, sans-serif" font-size="18" font-weight="900" fill="#ffffff" text-anchor="middle">ULTRAGEAR NANO IPS</text>
        <text x="190" y="140" font-family="system-ui, sans-serif" font-size="12" font-weight="700" fill="#38bdf8" text-anchor="middle">165Hz • 1ms GtG • QHD 2K</text>
      </g>
    `;
  } else if (p.iconType === 'linksys_mesh') {
    illustration = `
      <!-- Linksys Atlas Pro 6 Mesh Tower -->
      <g transform="translate(260, 200)">
        <!-- Node 1 (Main Tower) -->
        <rect x="40" y="40" width="110" height="210" rx="14" fill="#0f172a" stroke="${p.accentColor}" stroke-width="3"/>
        <rect x="55" y="55" width="80" height="15" rx="4" fill="#1e293b"/>
        <circle cx="95" cy="62" r="4" fill="#38bdf8"/>
        <text x="95" y="120" font-family="system-ui, sans-serif" font-size="11" font-weight="900" fill="#60a5fa" text-anchor="middle">LINKSYS</text>
        <text x="95" y="136" font-family="system-ui, sans-serif" font-size="9" font-weight="700" fill="#94a3b8" text-anchor="middle">ATLAS PRO 6</text>
        <!-- Node 2 (Mesh Satellite) -->
        <rect x="170" y="70" width="95" height="180" rx="12" fill="#1e293b" stroke="#3b82f6" stroke-width="2.5" opacity="0.9"/>
        <circle cx="217" cy="86" r="3.5" fill="#38bdf8"/>
        <!-- Wireless Mesh Waves -->
        <path d="M 140 100 A 30 30 0 0 1 170 100" fill="none" stroke="#38bdf8" stroke-width="2.5" stroke-linecap="round"/>
        <path d="M 135 90 A 45 45 0 0 1 175 90" fill="none" stroke="#60a5fa" stroke-width="2" stroke-linecap="round"/>
        <path d="M 130 80 A 60 60 0 0 1 180 80" fill="none" stroke="#93c5fd" stroke-width="1.5" stroke-linecap="round"/>
      </g>
    `;
  } else if (p.iconType === 'logitech_bar') {
    illustration = `
      <!-- Logitech Rally Bar Mini -->
      <g transform="translate(190, 230)">
        <!-- Soundbar Body -->
        <rect x="20" y="40" width="380" height="95" rx="47" fill="#0f172a" stroke="${p.accentColor}" stroke-width="3"/>
        <!-- Fabric Speaker Grilles -->
        <rect x="35" y="50" width="95" height="75" rx="20" fill="#1e293b" stroke="#334155" stroke-width="1.5"/>
        <rect x="290" y="50" width="95" height="75" rx="20" fill="#1e293b" stroke="#334155" stroke-width="1.5"/>
        <!-- Center Camera Ring -->
        <circle cx="210" cy="87" r="38" fill="#020617" stroke="${p.accentColor}" stroke-width="3"/>
        <circle cx="210" cy="87" r="24" fill="#1e1b4b"/>
        <circle cx="210" cy="87" r="14" fill="#312e81"/>
        <circle cx="206" cy="83" r="5" fill="#818cf8"/>
        <!-- AI ViewFinder Sensor -->
        <circle cx="155" cy="87" r="10" fill="#020617" stroke="#818cf8" stroke-width="1.5"/>
        <circle cx="155" cy="87" r="4" fill="#38bdf8"/>
        <!-- Mic Array Indicators -->
        <circle cx="140" cy="55" r="2" fill="#22c55e"/>
        <circle cx="180" cy="55" r="2" fill="#22c55e"/>
        <circle cx="240" cy="55" r="2" fill="#22c55e"/>
        <circle cx="280" cy="55" r="2" fill="#22c55e"/>
        <text x="210" y="160" font-family="system-ui, sans-serif" font-size="12" font-weight="900" fill="#818cf8" text-anchor="middle">LOGITECH RALLY BAR MINI • 4K AI</text>
      </g>
    `;
  } else if (p.iconType === 'mitsubishi_ducto') {
    illustration = `
      <!-- Mitsubishi Electric PEAD-M Ducted Unit -->
      <g transform="translate(190, 220)">
        <!-- Ceiling Duct Unit Body -->
        <rect x="20" y="40" width="380" height="110" rx="8" fill="#0f172a" stroke="${p.accentColor}" stroke-width="3"/>
        <!-- Air Intake Section -->
        <rect x="35" y="55" width="160" height="80" rx="4" fill="#1e293b" stroke="#334155" stroke-width="1.5"/>
        ${Array.from({ length: 6 }).map((_, i) => `
          <line x1="${50 + i * 24}" y1="60" x2="${50 + i * 24}" y2="130" stroke="#f97316" stroke-width="2"/>
        `).join('')}
        <!-- Air Supply Flange / Duct Transition -->
        <rect x="220" y="55" width="165" height="80" rx="4" fill="#020617" stroke="#f97316" stroke-width="2"/>
        <polygon points="230,70 270,70 290,95 270,120 230,120 250,95" fill="#ea580c" opacity="0.4"/>
        <polygon points="290,70 330,70 350,95 330,120 290,120 310,95" fill="#ea580c" opacity="0.7"/>
        <text x="210" y="175" font-family="system-ui, sans-serif" font-size="12" font-weight="900" fill="#f97316" text-anchor="middle">MITSUBISHI ELECTRIC PEAD-M 36K INVERTER</text>
      </g>
    `;
  }

  return `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 600" width="800" height="600">
      <defs>
        <linearGradient id="bgGrad" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#0b1120"/>
          <stop offset="50%" stop-color="#0f172a"/>
          <stop offset="100%" stop-color="#020617"/>
        </linearGradient>
        <linearGradient id="lgGrad" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#dc2626"/>
          <stop offset="50%" stop-color="#7c3aed"/>
          <stop offset="100%" stop-color="#2563eb"/>
        </linearGradient>
        <linearGradient id="cardGrad" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#1e293b" stop-opacity="0.8"/>
          <stop offset="100%" stop-color="#0f172a" stop-opacity="0.9"/>
        </linearGradient>
      </defs>

      <!-- Background -->
      <rect width="800" height="600" fill="url(#bgGrad)"/>
      <circle cx="400" cy="300" r="280" fill="${p.accentColor}" fill-opacity="0.04"/>
      <circle cx="680" cy="120" r="180" fill="${p.accentColor}" fill-opacity="0.03"/>

      <!-- Header Banner / Category / Brand -->
      <g transform="translate(40, 35)">
        <!-- Brand Badge -->
        <rect x="0" y="0" width="${Math.max(300, p.brandBadge.length * 8.5)}" height="28" rx="6" fill="${p.badgeColor}" fill-opacity="0.2" stroke="${p.badgeColor}" stroke-width="1.5"/>
        <text x="12" y="19" font-family="system-ui, sans-serif" font-size="11" font-weight="900" fill="${p.accentColor}" letter-spacing="1.2">${xmlEscape(p.brandBadge)}</text>

        <!-- Product Title & Model -->
        <text x="0" y="65" font-family="system-ui, sans-serif" font-size="28" font-weight="900" fill="#f8fafc">${xmlEscape(p.model)}</text>
        <text x="0" y="90" font-family="system-ui, sans-serif" font-size="13" font-weight="600" fill="#94a3b8">${xmlEscape(p.subtitle)}</text>
      </g>

      <!-- Central Visual Graphic -->
      ${illustration}

      <!-- Bottom Card Specifications -->
      <g transform="translate(40, 410)">
        <rect x="0" y="0" width="720" height="90" rx="12" fill="url(#cardGrad)" stroke="#334155" stroke-width="1.5"/>
        <g transform="translate(20, 24)">
          <circle cx="4" cy="4" r="3.5" fill="${p.accentColor}"/>
          <text x="16" y="8" font-family="system-ui, sans-serif" font-size="12" font-weight="600" fill="#cbd5e1">${xmlEscape(p.specs[0])}</text>

          <circle cx="4" cy="36" r="3.5" fill="${p.accentColor}"/>
          <text x="16" y="40" font-family="system-ui, sans-serif" font-size="12" font-weight="600" fill="#cbd5e1">${xmlEscape(p.specs[1])}</text>
        </g>
        <g transform="translate(370, 24)">
          <circle cx="4" cy="4" r="3.5" fill="${p.accentColor}"/>
          <text x="16" y="8" font-family="system-ui, sans-serif" font-size="12" font-weight="600" fill="#cbd5e1">${xmlEscape(p.specs[2])}</text>

          <circle cx="4" cy="36" r="3.5" fill="${p.accentColor}"/>
          <text x="16" y="40" font-family="system-ui, sans-serif" font-size="12" font-weight="600" fill="#cbd5e1">${xmlEscape(p.specs[3])}</text>
        </g>
      </g>

      <!-- Footer Info / Price / Stock -->
      <g transform="translate(40, 515)">
        <!-- Price Pill -->
        <rect x="0" y="0" width="280" height="65" rx="14" fill="#0284c7" fill-opacity="0.15" stroke="#0284c7" stroke-width="2"/>
        <text x="20" y="25" font-family="system-ui, sans-serif" font-size="11" font-weight="700" fill="#38bdf8" letter-spacing="1">PRECIO DE REFERENCIA RD</text>
        <text x="20" y="52" font-family="system-ui, sans-serif" font-size="24" font-weight="900" fill="#ffffff">${xmlEscape(p.priceTag)}</text>

        <!-- Stock and Delivery Badge -->
        <g transform="translate(296, 0)">
          <rect x="0" y="0" width="220" height="65" rx="14" fill="#1e293b" stroke="#334155" stroke-width="1.5"/>
          <circle cx="22" cy="32" r="6" fill="#22c55e"/>
          <text x="36" y="28" font-family="system-ui, sans-serif" font-size="11" font-weight="700" fill="#22c55e">DISPONIBLE EN STOCK</text>
          <text x="36" y="48" font-family="system-ui, sans-serif" font-size="12" font-weight="600" fill="#cbd5e1">Envío a Todo el Cibao y RD</text>
        </g>

        <!-- Warranty Badge -->
        <g transform="translate(532, 0)">
          <rect x="0" y="0" width="236" height="65" rx="14" fill="#1e293b" stroke="#334155" stroke-width="1.5"/>
          <circle cx="20" cy="32" r="6" fill="#eab308"/>
          <text x="34" y="28" font-family="system-ui, sans-serif" font-size="10" font-weight="800" fill="#eab308">GARANTÍA CORPORATIVA</text>
          <text x="34" y="47" font-family="system-ui, sans-serif" font-size="11" font-weight="600" fill="#cbd5e1">Soporte Técnico Especializado</text>
        </g>
      </g>
    </svg>
  `;
}

async function run() {
  console.log(`Generando ${products.length} imágenes WebP de catálogo en alta resolución para Lote 33...`);

  for (const p of products) {
    const svg = generateSvg(p);
    const targetFile = path.join(targetDir, p.fileName);
    const distFile = path.join(distDir, p.fileName);

    await sharp(Buffer.from(svg))
      .webp({ quality: 92, effort: 6 })
      .toFile(targetFile);

    fs.copyFileSync(targetFile, distFile);
    console.log(`[OK] Generada: ${p.fileName}`);
  }

  console.log('Todas las imágenes WebP de Lote 33 fueron creadas exitosamente.');
}

run().catch(err => {
  console.error('Error generando imágenes:', err);
  process.exit(1);
});
