const fs = require('fs');
const path = require('path');

const catPath = path.resolve(__dirname, '../js/catalog.js');
let content = fs.readFileSync(catPath, 'utf8');

// 1. Ensure Dahua boost prioritizes HDW3849 4K when searching hdw3849
const targetDahuaBoost = `  // Priorizar Dahua TiOC 2.0 4K Domo al buscar hdw3849, dahua tioc, tioc 4k, domo tioc, dahua 4k fullcolor (SUG-D3849)
  if (/\\b(hdw3849|tioc|dahua\\s*tioc|tioc\\s*4k|domo\\s*tioc|dahua\\s*4k\\s*fullcolor)\\b/i.test(normalizedQuery) || (/\\b(dahua)\\b/i.test(normalizedQuery) && /\\b(tioc|hdw3849|fullcolor|estrobos)\\b/i.test(normalizedQuery))) {
    if (product.brand && product.brand.toLowerCase().includes('dahua')) {
      if (/tioc|hdw3849|full-color/i.test(title)) {
        score += 280;
      } else {
        score += 150;
      }
    }
  }`;

const refinedDahuaBoost = `  // Priorizar Dahua TiOC 2.0 4K Domo al buscar hdw3849, dahua tioc, tioc 4k, domo tioc, dahua 4k fullcolor (SUG-D3849)
  if (/\\b(hdw3849|tioc|dahua\\s*tioc|tioc\\s*4k|domo\\s*tioc|dahua\\s*4k\\s*fullcolor)\\b/i.test(normalizedQuery) || (/\\b(dahua)\\b/i.test(normalizedQuery) && /\\b(tioc|hdw3849|fullcolor|estrobos)\\b/i.test(normalizedQuery))) {
    if (product.brand && product.brand.toLowerCase().includes('dahua')) {
      if (/hdw3849|3849/i.test(title) && /hdw3849/i.test(normalizedQuery)) {
        score += 350;
      } else if (/tioc|hdw3849|full-color/i.test(title)) {
        score += 280;
      } else {
        score += 150;
      }
    }
  }`;

if (content.includes(targetDahuaBoost)) {
  content = content.replace(targetDahuaBoost, refinedDahuaBoost);
  fs.writeFileSync(catPath, content, 'utf8');
  console.log('[OK] Dahua telemetry refined in js/catalog.js');
}
