import { createRequire } from 'node:module';

let cachedXlsx = null;

export async function getXlsx() {
  if (!cachedXlsx) {
    let mod;
    if (typeof require === 'function') {
      mod = require('xlsx');
    } else {
      const req = createRequire(import.meta.url);
      mod = req('xlsx');
    }
    cachedXlsx = mod?.utils ? mod : mod?.default || mod;
  }
  return cachedXlsx;
}
