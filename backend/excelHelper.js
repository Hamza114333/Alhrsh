let cachedXlsx = null;

export async function getXlsx() {
  if (!cachedXlsx) {
    const mod = await import('xlsx');
    cachedXlsx = mod?.utils ? mod : mod?.default || mod;
  }
  return cachedXlsx;
}
