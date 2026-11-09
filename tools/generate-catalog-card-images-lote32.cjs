const fs = require('fs');
const path = require('path');
const sharp = require('sharp');

const targetDir = path.resolve(__dirname, '../img/productos/catalogo');
const distDir = path.resolve(__dirname, '../dist/img/productos/catalogo');

if (!fs.existsSync(targetDir)) fs.mkdirSync(targetDir, { recursive: true });
if (!fs.existsSync(distDir)) fs.mkdirSync(distDir, { recursive: true });

const products = [
  {
    fileName: 'dahua-tioc-4k-8mp-domo-camara.webp',
    brand: 'Dahua',
    brandBadge: 'DAHUA TIOC 2.0 4K FULL-COLOR ACTIVE DETERRENCE',
    badgeColor: '#dc2626',
    model: 'Dahua TiOC 2.0 4K Domo',
    subtitle: 'Cámara Domo IP 4K 8MP • Full-Color 24/7 • Disuasión Activa Estrobos y Sirena',
    specs: [
      'Resolución Ultra HD 4K (8 Megapíxeles) a 30 fps con Sensor 1/2.8"',
      'Tecnología Full-Color F1.0 con Iluminación LED Cálida 24/7',
      'Disuasión Activa con Luces Estroboscópicas Roja/Azul y Sirena',
      'Audio Bidireccional con Micrófonos Duales y Altavoz de Alta Fidelidad'
    ],
    priceTag: 'RD$ 11,850.00',
    warranty: 'Garantía Oficial Dahua Technology en RD',
    accentColor: '#ef4444',
    iconType: 'dahua_tioc'
  },
  {
    fileName: 'hp-laserjet-pro-mfp-4103fdw-impresora.webp',
    brand: 'HP',
    brandBadge: 'HP LASERJET PRO ENTERPRISE MULTIFUNCTION',
    badgeColor: '#0284c7',
    model: 'HP LaserJet Pro MFP 4103fdw',
    subtitle: 'Multifuncional Láser Monocromática 4 en 1 • 42 ppm • Wi-Fi Doble Banda y Dúplex',
    specs: [
      'Velocidad de Impresión Corporativa Ultrarrápida de 42 ppm',
      'Escaneo Dúplex de Alta Velocidad en 1 Pasada con ADF de 50 Hojas',
      'Conectividad Wi-Fi Doble Banda Autoreparable y Ethernet Gigabit',
      'Seguridad Empresarial Avanzada HP Wolf Pro Security Integrada'
    ],
    priceTag: 'RD$ 33,500.00',
    warranty: 'Garantía Oficial HP con Soporte en Santiago',
    accentColor: '#38bdf8',
    iconType: 'hp_printer'
  },
  {
    fileName: 'lenovo-thinkpad-l14-gen4-laptop.webp',
    brand: 'Lenovo',
    brandBadge: 'LENOVO THINKPAD MIL-SPEC CORPORATE ULTRABOOK',
    badgeColor: '#e11d48',
    model: 'Lenovo ThinkPad L14 Gen 4',
    subtitle: 'Laptop Corporativa Intel Core i7 • 16GB RAM • 512GB SSD NVMe • Certificación Militar',
    specs: [
      'Procesador Intel Core i7-1355U de 10 Núcleos hasta 5.0 GHz',
      'Memoria RAM 16GB DDR4-3200 (Expandible) + 512GB SSD PCIe NVMe',
      'Pantalla 14" Full HD Antirreflejo IPS con Teclado Ergonómico TrackPoint',
      'Chasis Certificado bajo Estándares Militares MIL-STD-810H'
    ],
    priceTag: 'RD$ 64,500.00',
    warranty: 'Garantía Lenovo Premier Support en República Dominicana',
    accentColor: '#f43f5e',
    iconType: 'lenovo_thinkpad'
  },
  {
    fileName: 'victron-cerbo-gx-monitoreo-solar.webp',
    brand: 'Victron Energy',
    brandBadge: 'VICTRON ENERGY VRM REMOTE MONITORING SYSTEM',
    badgeColor: '#0284c7',
    model: 'Victron Cerbo GX Center',
    subtitle: 'Centro de Comunicación y Supervisión Solar • VE.Direct / VE.Can • Nube VRM',
    specs: [
      'Control y Supervisión Centralizada en Tiempo Real de Ecosistemas Solares',
      'Puertos de Comunicación VE.Direct, VE.Can, NMEA 2000 y VE.Bus',
      'Conectividad Ethernet, Wi-Fi Integrado y Bluetooth para Configuración',
      'Monitoreo Remoto Gratuito y Alarmas Globales en el Portal Victron VRM'
    ],
    priceTag: 'RD$ 23,800.00',
    warranty: 'Garantía Corporativa de 5 Años Victron Energy',
    accentColor: '#0ea5e9',
    iconType: 'victron_cerbo'
  },
  {
    fileName: 'zkteco-proface-x-terminal-facial.webp',
    brand: 'ZKTeco',
    brandBadge: 'ZKTECO ULTRA-SPEED FACIAL & PALM BIOMETRIC',
    badgeColor: '#16a34a',
    model: 'ZKTeco ProFace X Biométrico',
    subtitle: 'Terminal de Acceso y Asistencia Facial • 30,000 Rostros • Pantalla 8" IPS • IP68',
    specs: [
      'Reconocimiento Facial Ultrarrápido en menos de 0.3s a 3 Metros de Distancia',
      'Capacidad Masiva para 30,000 Rostros y Algoritmo Anti-Spoofing',
      'Pantalla Táctil IPS de 8 Pulgadas con Cámara Dual Starlight de 2 MP',
      'Protección Extrema IP68 contra Intemperie y Grado Antivandálico IK04'
    ],
    priceTag: 'RD$ 48,000.00',
    warranty: 'Garantía Oficial ZKTeco con Asistencia Técnica en RD',
    accentColor: '#22c55e',
    iconType: 'zkteco_terminal'
  },
  {
    fileName: 'uniview-triguard-5mp-domo-camara.webp',
    brand: 'Uniview',
    brandBadge: 'UNIVIEW TRIGUARD 5MP ACTIVE DETERRENCE DOME',
    badgeColor: '#d97706',
    model: 'Uniview Tri-Guard 5MP Domo',
    subtitle: 'Cámara Domo IP 5MP • Disuasión Activa Luz y Sonido • Audio 2 Vías • LightHunter',
    specs: [
      'Resolución de 5 Megapíxeles con Sensor Ultra Sensible LightHunter',
      'Disuasión Activa Tri-Guard con Luz Cálida Estroboscópica y Sirena',
      'Prevención Inteligente de Intrusiones (SIP) con Filtro Humano / Vehículo',
      'Audio Bidireccional Integrado y Visión Nocturna Dual de 30 Metros'
    ],
    priceTag: 'RD$ 9,950.00',
    warranty: 'Garantía Oficial Uniview Networks en República Dominicana',
    accentColor: '#f59e0b',
    iconType: 'uniview_triguard'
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

  if (p.iconType === 'dahua_tioc') {
    illustration = `
      <!-- Dahua TiOC 2.0 4K Dome Camera -->
      <g transform="translate(230, 230)">
        <!-- Dome Base -->
        <path d="M 50 150 C 50 60, 350 60, 350 150 Z" fill="#0f172a" stroke="${p.accentColor}" stroke-width="4"/>
        <path d="M 70 150 C 70 85, 330 85, 330 150 Z" fill="#1e293b"/>
        
        <!-- Turret sphere -->
        <circle cx="200" cy="140" r="75" fill="#090d16" stroke="#334155" stroke-width="3"/>
        
        <!-- Lens glass & aperture -->
        <circle cx="200" cy="140" r="45" fill="#020617" stroke="#1e293b" stroke-width="2"/>
        <circle cx="200" cy="140" r="28" fill="#0369a1" fill-opacity="0.6"/>
        <circle cx="200" cy="140" r="16" fill="#0284c7"/>
        <circle cx="193" cy="133" r="5" fill="#ffffff" fill-opacity="0.8"/>
        
        <!-- Active Deterrence Red and Blue Strobes -->
        <circle cx="150" cy="115" r="9" fill="#ef4444" stroke="#fca5a5" stroke-width="2"/>
        <circle cx="250" cy="115" r="9" fill="#3b82f6" stroke="#93c5fd" stroke-width="2"/>
        <text x="150" y="100" font-family="system-ui, sans-serif" font-size="9" font-weight="900" fill="#ef4444" text-anchor="middle">ROJO</text>
        <text x="250" y="100" font-family="system-ui, sans-serif" font-size="9" font-weight="900" fill="#3b82f6" text-anchor="middle">AZUL</text>
        
        <!-- Warm LED Illuminators (Full-Color) -->
        <circle cx="170" cy="175" r="7" fill="#fef08a" stroke="#eab308" stroke-width="1.5"/>
        <circle cx="230" cy="175" r="7" fill="#fef08a" stroke="#eab308" stroke-width="1.5"/>
        <text x="200" y="195" font-family="system-ui, sans-serif" font-size="8" font-weight="700" fill="#fef08a" text-anchor="middle">FULL-COLOR F1.0</text>
        
        <!-- Mic & Speaker Vents -->
        <circle cx="140" cy="145" r="2.5" fill="#64748b"/>
        <circle cx="140" cy="155" r="2.5" fill="#64748b"/>
        <circle cx="260" cy="145" r="2.5" fill="#64748b"/>
        <circle cx="260" cy="155" r="2.5" fill="#64748b"/>

        <!-- Ring Mount Base -->
        <rect x="40" y="148" width="320" height="24" rx="4" fill="#1e293b" stroke="#334155" stroke-width="2"/>
        <text x="200" y="164" font-family="system-ui, sans-serif" font-size="10" font-weight="800" fill="#94a3b8" letter-spacing="2" text-anchor="middle">DAHUA TiOC 2.0 • 4K ULTRA HD</text>
      </g>
    `;
  } else if (p.iconType === 'hp_printer') {
    illustration = `
      <!-- HP LaserJet Pro MFP 4103fdw Multifunction Printer -->
      <g transform="translate(230, 230)">
        <!-- Main Printer Base Chassis -->
        <rect x="50" y="80" width="300" height="110" rx="8" fill="#0f172a" stroke="${p.accentColor}" stroke-width="3"/>
        <rect x="55" y="85" width="290" height="100" rx="6" fill="#1e293b"/>

        <!-- ADF Top Scanner Lid -->
        <rect x="70" y="40" width="260" height="35" rx="6" fill="#0f172a" stroke="#38bdf8" stroke-width="2"/>
        <rect x="100" y="25" width="200" height="18" rx="3" fill="#334155"/>
        <polygon points="120,25 150,15 250,15 280,25" fill="#475569"/>
        <text x="200" y="22" font-family="system-ui, sans-serif" font-size="7" font-weight="800" fill="#38bdf8" text-anchor="middle">ADF 50 HOJAS DÚPLEX</text>

        <!-- Output Paper Tray -->
        <rect x="90" y="90" width="220" height="25" rx="4" fill="#020617" stroke="#334155" stroke-width="1.5"/>
        <rect x="110" y="95" width="180" height="12" rx="2" fill="#ffffff" fill-opacity="0.9"/>
        <text x="200" y="104" font-family="system-ui, sans-serif" font-size="7" font-weight="900" fill="#0f172a" text-anchor="middle">SALIDA 42 PPM</text>

        <!-- Lower Paper Cassette (Tray 2) -->
        <rect x="70" y="145" width="260" height="35" rx="4" fill="#090d16" stroke="#334155" stroke-width="1.5"/>
        <rect x="170" y="152" width="60" height="6" rx="2" fill="#475569"/>
        <text x="200" y="172" font-family="system-ui, sans-serif" font-size="8" font-weight="700" fill="#94a3b8" text-anchor="middle">BANDEJA 250 HOJAS</text>

        <!-- Touch Control Screen -->
        <rect x="275" y="55" width="45" height="30" rx="3" fill="#0284c7" stroke="#ffffff" stroke-width="1.5"/>
        <rect x="278" y="58" width="39" height="24" rx="2" fill="#020617"/>
        <circle cx="297" cy="70" r="4" fill="#38bdf8"/>

        <!-- HP Logo badge -->
        <circle cx="75" cy="115" r="14" fill="#0284c7"/>
        <text x="75" y="120" font-family="system-ui, sans-serif" font-size="11" font-weight="900" fill="#ffffff" text-anchor="middle">hp</text>
      </g>
    `;
  } else if (p.iconType === 'lenovo_thinkpad') {
    illustration = `
      <!-- Lenovo ThinkPad L14 Gen 4 Corporate Ultrabook -->
      <g transform="translate(230, 230)">
        <!-- Display Lid (Opened) -->
        <rect x="70" y="25" width="260" height="145" rx="6" fill="#0f172a" stroke="${p.accentColor}" stroke-width="3"/>
        <rect x="78" y="33" width="244" height="129" rx="3" fill="#020617"/>

        <!-- Screen Content (Dashboard & Metrics) -->
        <rect x="86" y="41" width="228" height="113" rx="2" fill="#1e293b"/>
        <rect x="94" y="49" width="100" height="45" rx="3" fill="#0f172a" stroke="#334155" stroke-width="1"/>
        <text x="144" y="66" font-family="system-ui, sans-serif" font-size="8" font-weight="800" fill="#38bdf8" text-anchor="middle">Intel Core i7</text>
        <text x="144" y="80" font-family="system-ui, sans-serif" font-size="10" font-weight="900" fill="#ffffff" text-anchor="middle">16GB / 512GB</text>

        <rect x="202" y="49" width="112" height="45" rx="3" fill="#0f172a" stroke="#334155" stroke-width="1"/>
        <path d="M 210 82 L 230 70 L 250 75 L 275 60 L 305 55" fill="none" stroke="#22c55e" stroke-width="2"/>
        <text x="258" y="87" font-family="system-ui, sans-serif" font-size="7" font-weight="800" fill="#22c55e" text-anchor="middle">MIL-STD-810H</text>

        <!-- Webcam & Privacy Shutter -->
        <circle cx="200" cy="29" r="2.5" fill="#f43f5e"/>

        <!-- Laptop Keyboard Base (Perspective) -->
        <polygon points="50,170 350,170 375,205 25,205" fill="#090d16" stroke="#475569" stroke-width="2"/>
        
        <!-- Keyboard keys simulation -->
        <polygon points="70,173 330,173 345,190 55,190" fill="#1e293b"/>
        
        <!-- Iconic Red TrackPoint -->
        <circle cx="200" cy="181" r="3.5" fill="#e11d48"/>
        
        <!-- Touchpad -->
        <polygon points="170,192 230,192 235,202 165,202" fill="#334155"/>

        <!-- ThinkPad Logo mark -->
        <text x="330" y="45" font-family="system-ui, sans-serif" font-size="8" font-weight="900" fill="#cbd5e1">ThinkPad</text>
        <circle cx="347" cy="40" r="1.5" fill="#e11d48"/>
      </g>
    `;
  } else if (p.iconType === 'victron_cerbo') {
    illustration = `
      <!-- Victron Energy Cerbo GX Communication Center -->
      <g transform="translate(230, 230)">
        <!-- Dark Blue Cerbo GX Enclosure -->
        <rect x="60" y="45" width="280" height="150" rx="10" fill="#0f172a" stroke="${p.accentColor}" stroke-width="3"/>
        <rect x="66" y="51" width="268" height="138" rx="8" fill="#1e293b"/>

        <!-- Blue Accent Stripe -->
        <rect x="66" y="70" width="268" height="16" fill="#0284c7"/>
        <text x="80" y="82" font-family="system-ui, sans-serif" font-size="10" font-weight="900" fill="#ffffff" letter-spacing="1">victron energy</text>
        <text x="280" y="82" font-family="system-ui, sans-serif" font-size="10" font-weight="900" fill="#ffffff">CERBO GX</text>

        <!-- Status LEDs -->
        <circle cx="90" cy="110" r="4" fill="#22c55e"/>
        <text x="100" y="113" font-family="system-ui, sans-serif" font-size="7" font-weight="700" fill="#94a3b8">PWR</text>
        <circle cx="130" cy="110" r="4" fill="#38bdf8"/>
        <text x="140" y="113" font-family="system-ui, sans-serif" font-size="7" font-weight="700" fill="#94a3b8">VRM</text>
        <circle cx="170" cy="110" r="4" fill="#eab308"/>
        <text x="180" y="113" font-family="system-ui, sans-serif" font-size="7" font-weight="700" fill="#94a3b8">VE.CAN</text>

        <!-- Ports Array Visual -->
        <g transform="translate(80, 130)">
          <!-- VE.Direct 1-3 -->
          <rect x="0" y="0" width="28" height="20" rx="3" fill="#090d16" stroke="#475569" stroke-width="1"/>
          <rect x="35" y="0" width="28" height="20" rx="3" fill="#090d16" stroke="#475569" stroke-width="1"/>
          <rect x="70" y="0" width="28" height="20" rx="3" fill="#090d16" stroke="#475569" stroke-width="1"/>
          <text x="49" y="32" font-family="system-ui, sans-serif" font-size="7" font-weight="700" fill="#38bdf8" text-anchor="middle">3x VE.Direct</text>

          <!-- VE.Can Dual RJ45 -->
          <rect x="115" y="0" width="24" height="20" rx="3" fill="#090d16" stroke="#475569" stroke-width="1"/>
          <rect x="145" y="0" width="24" height="20" rx="3" fill="#090d16" stroke="#475569" stroke-width="1"/>
          <text x="142" y="32" font-family="system-ui, sans-serif" font-size="7" font-weight="700" fill="#38bdf8" text-anchor="middle">2x VE.Can</text>

          <!-- Ethernet RJ45 -->
          <rect x="185" y="0" width="26" height="20" rx="3" fill="#090d16" stroke="#22c55e" stroke-width="1.5"/>
          <text x="198" y="32" font-family="system-ui, sans-serif" font-size="7" font-weight="700" fill="#22c55e" text-anchor="middle">Ethernet</text>
        </g>

        <!-- Wall Mount Flanges -->
        <rect x="48" y="90" width="12" height="60" rx="2" fill="#334155"/>
        <circle cx="54" cy="120" r="3" fill="#0f172a"/>
        <rect x="340" y="90" width="12" height="60" rx="2" fill="#334155"/>
        <circle cx="346" cy="120" r="3" fill="#0f172a"/>
      </g>
    `;
  } else if (p.iconType === 'zkteco_terminal') {
    illustration = `
      <!-- ZKTeco ProFace X Biometric Access Terminal -->
      <g transform="translate(230, 220)">
        <!-- Tall Wall-Mounted Body -->
        <rect x="120" y="10" width="160" height="200" rx="16" fill="#0f172a" stroke="${p.accentColor}" stroke-width="4"/>
        <rect x="126" y="16" width="148" height="188" rx="12" fill="#1e293b"/>

        <!-- Top Sensor Array: Dual Starlight Cameras + IR -->
        <circle cx="175" cy="35" r="7" fill="#020617" stroke="#334155" stroke-width="1.5"/>
        <circle cx="175" cy="35" r="3" fill="#22c55e"/>
        <circle cx="225" cy="35" r="7" fill="#020617" stroke="#334155" stroke-width="1.5"/>
        <circle cx="225" cy="35" r="3" fill="#22c55e"/>
        <circle cx="200" cy="35" r="4" fill="#e11d48"/> <!-- IR Light -->
        <text x="200" y="24" font-family="system-ui, sans-serif" font-size="6" font-weight="800" fill="#94a3b8" text-anchor="middle">DUAL STARLIGHT 2MP</text>

        <!-- 8-Inch Touch Screen -->
        <rect x="136" y="48" width="128" height="120" rx="6" fill="#020617" stroke="#334155" stroke-width="1.5"/>
        
        <!-- Screen UI: Face Mesh Wireframe -->
        <circle cx="200" cy="95" r="28" fill="none" stroke="#22c55e" stroke-width="1.5" stroke-dasharray="3,3"/>
        <circle cx="190" cy="90" r="3" fill="#22c55e"/>
        <circle cx="210" cy="90" r="3" fill="#22c55e"/>
        <path d="M 193 108 Q 200 114 207 108" fill="none" stroke="#22c55e" stroke-width="2"/>
        <rect x="150" y="132" width="100" height="18" rx="4" fill="#22c55e" fill-opacity="0.2" stroke="#22c55e" stroke-width="1"/>
        <text x="200" y="144" font-family="system-ui, sans-serif" font-size="7" font-weight="900" fill="#22c55e" text-anchor="middle">ACCESO AUTORIZADO (0.3s)</text>

        <!-- ZKTeco Logo Bar -->
        <text x="200" y="185" font-family="system-ui, sans-serif" font-size="9" font-weight="900" fill="#ffffff" letter-spacing="2" text-anchor="middle">ZKTECO</text>
        <text x="200" y="196" font-family="system-ui, sans-serif" font-size="7" font-weight="700" fill="#22c55e" text-anchor="middle">IP68 • IK04</text>
      </g>
    `;
  } else if (p.iconType === 'uniview_triguard') {
    illustration = `
      <!-- Uniview Tri-Guard 5MP Dome Camera -->
      <g transform="translate(230, 230)">
        <!-- Dome Body Shell -->
        <path d="M 60 145 C 60 65, 340 65, 340 145 Z" fill="#0f172a" stroke="${p.accentColor}" stroke-width="4"/>
        <path d="M 80 145 C 80 85, 320 85, 320 145 Z" fill="#1e293b"/>

        <!-- Spherical Camera Core -->
        <circle cx="200" cy="135" r="70" fill="#090d16" stroke="#334155" stroke-width="3"/>
        
        <!-- 5MP LightHunter Lens -->
        <circle cx="200" cy="135" r="40" fill="#020617" stroke="#1e293b" stroke-width="2"/>
        <circle cx="200" cy="135" r="24" fill="#b45309" fill-opacity="0.6"/>
        <circle cx="200" cy="135" r="14" fill="#f59e0b"/>
        <circle cx="195" cy="130" r="4" fill="#ffffff" fill-opacity="0.8"/>

        <!-- Dual Warm & IR Illuminators (Tri-Guard) -->
        <circle cx="155" cy="115" r="8" fill="#fef08a" stroke="#eab308" stroke-width="1.5"/>
        <circle cx="245" cy="115" r="8" fill="#fef08a" stroke="#eab308" stroke-width="1.5"/>
        <text x="200" y="98" font-family="system-ui, sans-serif" font-size="8" font-weight="900" fill="#f59e0b" text-anchor="middle">TRIGUARD 5MP</text>

        <!-- Audio Horn Vent (Active Sound Warning) -->
        <g transform="translate(180, 168)">
          <path d="M 0 6 L 10 0 L 10 18 L 0 12 Z" fill="#94a3b8"/>
          <path d="M 15 3 Q 22 9 15 15" fill="none" stroke="#f59e0b" stroke-width="2"/>
          <path d="M 20 0 Q 30 9 20 18" fill="none" stroke="#f59e0b" stroke-width="1.5"/>
        </g>
        <text x="200" y="195" font-family="system-ui, sans-serif" font-size="8" font-weight="800" fill="#94a3b8" text-anchor="middle">SIRENA &amp; AUDIO 2-VÍAS</text>

        <!-- Base Ring -->
        <rect x="50" y="145" width="300" height="22" rx="4" fill="#1e293b" stroke="#334155" stroke-width="2"/>
        <text x="200" y="160" font-family="system-ui, sans-serif" font-size="9" font-weight="800" fill="#cbd5e1" letter-spacing="1.5" text-anchor="middle">UNV LIGHTHUNTER • SIP AI</text>
      </g>
    `;
  }

  return `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 860 860" width="860" height="860">
      <defs>
        <!-- Background Gradient -->
        <linearGradient id="bgGrad" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#090d16"/>
          <stop offset="40%" stop-color="#0f172a"/>
          <stop offset="100%" stop-color="#020617"/>
        </linearGradient>

        <!-- Card Container Gradient -->
        <linearGradient id="cardGrad" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stop-color="#1e293b" stop-opacity="0.8"/>
          <stop offset="100%" stop-color="#0f172a" stop-opacity="0.95"/>
        </linearGradient>

        <!-- Accent Glow Gradient -->
        <radialGradient id="accentGlow" cx="50%" cy="35%" r="50%">
          <stop offset="0%" stop-color="${p.accentColor}" stop-opacity="0.25"/>
          <stop offset="100%" stop-color="${p.accentColor}" stop-opacity="0"/>
        </radialGradient>
      </defs>

      <!-- Background -->
      <rect width="860" height="860" fill="url(#bgGrad)"/>
      <rect width="860" height="860" fill="url(#accentGlow)"/>

      <!-- Header Topbar: Brand & Category Badge -->
      <g transform="translate(56, 48)">
        <!-- Category Badge -->
        <rect x="0" y="0" width="460" height="34" rx="17" fill="${p.badgeColor}" fill-opacity="0.2" stroke="${p.badgeColor}" stroke-width="1.5"/>
        <circle cx="18" cy="17" r="5" fill="${p.badgeColor}"/>
        <text x="32" y="22" font-family="system-ui, sans-serif" font-size="12" font-weight="800" fill="${p.accentColor}" letter-spacing="1">${xmlEscape(p.brandBadge)}</text>

        <!-- Official Seal Badge -->
        <g transform="translate(560, 0)">
          <rect x="0" y="0" width="188" height="34" rx="17" fill="#1e293b" stroke="#334155" stroke-width="1.5"/>
          <text x="24" y="21" font-family="system-ui, sans-serif" font-size="11" font-weight="700" fill="#94a3b8">DISTRIBUIDOR OFICIAL</text>
        </g>
      </g>

      <!-- Main Title & Model Header -->
      <g transform="translate(56, 120)">
        <text x="0" y="32" font-family="system-ui, sans-serif" font-size="34" font-weight="900" fill="#ffffff" letter-spacing="-0.5">${xmlEscape(p.model)}</text>
        <text x="0" y="62" font-family="system-ui, sans-serif" font-size="15" font-weight="500" fill="#94a3b8">${xmlEscape(p.subtitle)}</text>
      </g>

      <!-- Central Visual Illustration Container -->
      <g>
        <!-- Frame background for product illustration -->
        <rect x="56" y="200" width="748" height="270" rx="16" fill="url(#cardGrad)" stroke="#334155" stroke-width="1.5"/>
        
        <!-- Illustration -->
        ${illustration}
      </g>

      <!-- Feature Matrix (Specs Grid) -->
      <g transform="translate(56, 490)">
        <rect x="0" y="0" width="748" height="245" rx="16" fill="#0f172a" fill-opacity="0.8" stroke="#1e293b" stroke-width="1.5"/>

        <text x="24" y="34" font-family="system-ui, sans-serif" font-size="13" font-weight="800" fill="#38bdf8" letter-spacing="1">ESPECIFICACIONES TÉCNICAS DESTACADAS</text>

        <!-- Spec Item 1 -->
        <g transform="translate(24, 52)">
          <circle cx="10" cy="12" r="5" fill="${p.accentColor}"/>
          <text x="26" y="16" font-family="system-ui, sans-serif" font-size="14" font-weight="600" fill="#f1f5f9">${xmlEscape(p.specs[0])}</text>
        </g>

        <!-- Spec Item 2 -->
        <g transform="translate(24, 98)">
          <circle cx="10" cy="12" r="5" fill="${p.accentColor}"/>
          <text x="26" y="16" font-family="system-ui, sans-serif" font-size="14" font-weight="600" fill="#f1f5f9">${xmlEscape(p.specs[1])}</text>
        </g>

        <!-- Spec Item 3 -->
        <g transform="translate(24, 144)">
          <circle cx="10" cy="12" r="5" fill="${p.accentColor}"/>
          <text x="26" y="16" font-family="system-ui, sans-serif" font-size="14" font-weight="600" fill="#f1f5f9">${xmlEscape(p.specs[2])}</text>
        </g>

        <!-- Spec Item 4 -->
        <g transform="translate(24, 190)">
          <circle cx="10" cy="12" r="5" fill="${p.accentColor}"/>
          <text x="26" y="16" font-family="system-ui, sans-serif" font-size="14" font-weight="600" fill="#f1f5f9">${xmlEscape(p.specs[3])}</text>
        </g>
      </g>

      <!-- Footer Bar: Price, Stock & Warranty -->
      <g transform="translate(56, 755)">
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
  console.log(`Generando ${products.length} imágenes WebP de catálogo en alta resolución para Lote 32...`);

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

  console.log('Todas las imágenes WebP de Lote 32 fueron creadas exitosamente.');
}

run().catch(err => {
  console.error('Error generando imágenes:', err);
  process.exit(1);
});
