export function catalogEntries(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Catálogo: se esperaba objeto indexado por código');
  const entries = Object.entries(raw);
  if (!entries.length) throw new Error('Catálogo vacío');
  return entries.map(([code, row]) => {
    if (!/^[A-Za-z0-9_-]{1,40}$/.test(code) || !row || typeof row !== 'object' || typeof row.title !== 'string' || !Array.isArray(row.collection)) throw new Error(`Estructura desconocida en código ${code}`);
    return { code, name: row.title, collections: row.collection.map(c => ({ id: c.ID == null ? null : String(c.ID), name: typeof c.title === 'string' ? c.title : null, application: c.application ?? null, eliminated: c.eliminato ?? null })), eliminated: row.eliminato ?? null };
  });
}
export function normalizeColors(raw, code) {
  if (!raw || String(raw.code) !== code || !Array.isArray(raw.data)) throw new Error('Código de respuesta distinto o data no es array');
  return raw.data.map((c, index) => {
    if (!c || typeof c.hex !== 'string' || !/^#[0-9a-f]{6}$/i.test(c.hex)) throw new Error(`HEX inválido en color ${index + 1}`);
    const hex = c.hex.toUpperCase();
    const rgb = [1,3,5].map(i => parseInt(hex.slice(i,i+2),16));
    if (!Array.isArray(c.rgb) || c.rgb.length !== 3 || c.rgb.some((v,i)=>v!==rgb[i])) throw new Error(`HEX y RGB no coinciden en color ${index+1}`);
    const cmyk = c.cmyk ?? null;
    if (cmyk !== null && (!Array.isArray(cmyk) || cmyk.length !== 4 || cmyk.some(v=>typeof v !== 'number' || !Number.isFinite(v) || v<0 || v>100))) throw new Error('CMYK inválido');
    const area = c.area ?? null;
    if (area !== null && (typeof area !== 'number' || !Number.isFinite(area) || area < 0)) throw new Error('area inválida');
    return {rank:index+1, hex, rgb, cmyk, area};
  });
}
