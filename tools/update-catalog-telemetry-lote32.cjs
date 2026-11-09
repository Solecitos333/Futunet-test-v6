const fs = require('fs');
const path = require('path');

const catPath = path.resolve(__dirname, '../js/catalog.js');
let content = fs.readFileSync(catPath, 'utf8');

// 1. Stem variants
const targetStem = "if (word === 'srv6k' || word === 'srv6krilrk' || word === 'srv6000') variants.push('apc', 'schneider', 'easy', 'ups', 'srv', '6kva', '6000va', 'online', 'rack', 'energia');";
if (!content.includes(targetStem)) {
  console.error('Target stem not found in catalog.js');
  process.exit(1);
}

const newStems = `${targetStem}
  if (word === 'hdw3849' || word === 'tioc' || word === 'tioc2' || word === 'tioc-2') variants.push('dahua', 'tioc', 'domo', 'camara', '4k', 'fullcolor', 'estrobos', 'sirena', 'seguridad');
  if (word === 'mfp4103' || word === '4103fdw' || word === 'laserjet4103') variants.push('hp', 'laserjet', 'pro', 'mfp', 'impresora', 'multifuncional', 'duplex', 'oficina');
  if (word === 'thinkpad' || word === 'l14' || word === 'l14-gen4' || word === 'thinkpad-l14') variants.push('lenovo', 'thinkpad', 'laptop', 'computadora', 'portatil', 'i7', 'equipos');
  if (word === 'cerbo' || word === 'cerbogx' || word === 'cerbo-gx') variants.push('victron', 'energy', 'cerbo', 'gx', 'solar', 'monitoreo', 'vrm', 'energia');
  if (word === 'profacex' || word === 'proface-x' || word === 'proface') variants.push('zkteco', 'proface', 'biometrico', 'facial', 'asistencia', 'acceso', 'seguridad');
  if (word === 'ipc3615' || word === 'triguard' || word === 'tri-guard') variants.push('uniview', 'unv', 'triguard', 'lighthunter', 'domo', 'camara', '5mp', 'seguridad');`;

content = content.replace(targetStem, newStems);

// 2. Score boosting
const targetBoost = `  // Priorizar APC Easy UPS SRV 6kVA al buscar srv6k, srv6krilrk, apc 6kva, ups 6kva online, ups rack apc 6000va (SUG-A6000)
  if (/\\b(srv6k|srv6krilrk|apc\\s*6kva|ups\\s*6kva|ups\\s*rack\\s*apc\\s*6000va|srv\\s*6000)\\b/i.test(normalizedQuery) || (/\\b(apc|schneider)\\b/i.test(normalizedQuery) && /\\b(srv6k|6kva|6000va|srv6krilrk)\\b/i.test(normalizedQuery))) {
    if (product.brand && (product.brand.toLowerCase().includes('schneider') || product.brand.toLowerCase().includes('apc'))) {
      if (/srv\\s*6kva|6000va|srv6k/i.test(title)) {
        score += 280;
      } else {
        score += 150;
      }
    }
  }`;

if (!content.includes(targetBoost)) {
  console.error('Target boost not found in catalog.js');
  process.exit(1);
}

const newBoosts = `${targetBoost}

  // Priorizar Dahua TiOC 2.0 4K Domo al buscar hdw3849, dahua tioc, tioc 4k, domo tioc, dahua 4k fullcolor (SUG-D3849)
  if (/\\b(hdw3849|tioc|dahua\\s*tioc|tioc\\s*4k|domo\\s*tioc|dahua\\s*4k\\s*fullcolor)\\b/i.test(normalizedQuery) || (/\\b(dahua)\\b/i.test(normalizedQuery) && /\\b(tioc|hdw3849|fullcolor|estrobos)\\b/i.test(normalizedQuery))) {
    if (product.brand && product.brand.toLowerCase().includes('dahua')) {
      if (/tioc|hdw3849|full-color/i.test(title)) {
        score += 280;
      } else {
        score += 150;
      }
    }
  }

  // Priorizar HP LaserJet Pro MFP 4103fdw al buscar mfp4103, 4103fdw, hp mfp 4103, laserjet 4103, impresora hp laserjet pro (SUG-H4103)
  if (/\\b(mfp4103|4103fdw|hp\\s*mfp\\s*4103|laserjet\\s*4103|impresora\\s*hp\\s*laserjet\\s*pro|mfp\\s*4103fdw)\\b/i.test(normalizedQuery) || (/\\b(hp)\\b/i.test(normalizedQuery) && /\\b(4103|4103fdw|laserjet\\s*pro|mfp)\\b/i.test(normalizedQuery))) {
    if (product.brand && product.brand.toLowerCase() === 'hp') {
      if (/4103|mfp\\s*4103/i.test(title)) {
        score += 280;
      } else {
        score += 150;
      }
    }
  }

  // Priorizar Lenovo ThinkPad L14 Gen 4 al buscar thinkpad l14, l14 gen4, lenovo l14, laptop thinkpad i7, laptop lenovo militar (SUG-L1404)
  if (/\\b(thinkpad\\s*l14|l14\\s*gen4|lenovo\\s*l14|laptop\\s*thinkpad\\s*i7|laptop\\s*lenovo\\s*militar|thinkpad\\s*i7)\\b/i.test(normalizedQuery) || (/\\b(lenovo|thinkpad)\\b/i.test(normalizedQuery) && /\\b(l14|gen4|core\\s*i7)\\b/i.test(normalizedQuery))) {
    if (product.brand && (product.brand.toLowerCase().includes('lenovo') || product.brand.toLowerCase().includes('thinkpad'))) {
      if (/thinkpad\\s*l14|l14\\s*gen/i.test(title)) {
        score += 280;
      } else {
        score += 150;
      }
    }
  }

  // Priorizar Victron Cerbo GX al buscar cerbo gx, victron cerbo, cerbo victron, monitoreo vrm, centro de comunicacion victron (SUG-V7000)
  if (/\\b(cerbo\\s*gx|victron\\s*cerbo|cerbo\\s*victron|monitoreo\\s*vrm|centro\\s*de\\s*comunicacion\\s*victron|cerbo)\\b/i.test(normalizedQuery) || (/\\b(victron)\\b/i.test(normalizedQuery) && /\\b(cerbo|gx|vrm)\\b/i.test(normalizedQuery))) {
    if (product.brand && product.brand.toLowerCase().includes('victron')) {
      if (/cerbo\\s*gx|cerbo/i.test(title)) {
        score += 280;
      } else {
        score += 150;
      }
    }
  }

  // Priorizar ZKTeco ProFace X al buscar proface x, zkteco proface, terminal facial zkteco, biometrico facial 30000, control acceso zkteco (SUG-Z8000)
  if (/\\b(proface\\s*x|zkteco\\s*proface|terminal\\s*facial\\s*zkteco|biometrico\\s*facial\\s*30000|control\\s*acceso\\s*zkteco|proface)\\b/i.test(normalizedQuery) || (/\\b(zkteco)\\b/i.test(normalizedQuery) && /\\b(proface|30000|facial\\s*x)\\b/i.test(normalizedQuery))) {
    if (product.brand && product.brand.toLowerCase().includes('zkteco')) {
      if (/proface\\s*x|proface/i.test(title)) {
        score += 280;
      } else {
        score += 150;
      }
    }
  }

  // Priorizar Uniview Tri-Guard 5MP al buscar ipc3615, triguard, uniview triguard, camara uniview 5mp, domo triguard unv (SUG-U3615)
  if (/\\b(ipc3615|triguard|uniview\\s*triguard|camara\\s*uniview\\s*5mp|domo\\s*triguard\\s*unv|ipc3615sb)\\b/i.test(normalizedQuery) || (/\\b(uniview|unv)\\b/i.test(normalizedQuery) && /\\b(triguard|3615|5mp|disuasion)\\b/i.test(normalizedQuery))) {
    if (product.brand && (product.brand.toLowerCase().includes('uniview') || product.brand.toLowerCase() === 'unv')) {
      if (/triguard|3615/i.test(title)) {
        score += 280;
      } else {
        score += 150;
      }
    }
  }`;

content = content.replace(targetBoost, newBoosts);

fs.writeFileSync(catPath, content, 'utf8');
console.log('[OK] js/catalog.js actualizado con la telemetría y variantes de Lote 32.');
