const SOURCE = 'ABET_PUBLISHED_DIGITAL_REFERENCE';
const BASE = 'https://toolkit.abetlaminati.com/api/decorativi/colori/';
const CATALOG = 'https://abetlaminati.com/wp-content/themes/wk-hello-theme__child/cache/api_collections_cache.json';
const assert = (ok, message) => { if (!ok) throw new Error(message); };
const nullableString = x => x === null || typeof x === 'string';
// A missing/unknown flag is not equivalent to false (active).
function normalizeFlag(value, code, field, warnings) {
  if (value === null || value === undefined || typeof value === 'boolean') return value ?? null;
  const token = typeof value === 'string' ? value.trim().toLowerCase() : value;
  if (token === 1 || token === '1' || token === 'true') return true;
  if (token === 0 || token === '0' || token === 'false') return false;
  warnings.push({code,field,original:value,resolution:'UNKNOWN_TO_NULL'});
  return null;
}
function nonempty(value) { return typeof value === 'string' && value.trim() ? value.trim() : null; }
export function rgbToLab(rgb) {
  assert(Array.isArray(rgb) && rgb.length === 3 && rgb.every(x=>Number.isInteger(x)&&x>=0&&x<=255), 'RGB inválido');
  const [r,g,b]=rgb.map(n=>{const v=n/255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;});
  const xyz=[(.4124564*r+.3575761*g+.1804375*b)/.95047, .2126729*r+.7151522*g+.0721750*b, (.0193339*r+.1191920*g+.9503041*b)/1.08883];
  const [x,y,z]=xyz.map(t=>t>(6/29)**3?Math.cbrt(t):t/(3*(6/29)**2)+4/29);
  return [Math.max(0,Math.min(100,116*y-16)),500*(x-y),200*(y-z)];
}
export function normalizeReport(report) {
  assert(report?.version===1 && report.source===SOURCE && report.catalog_url===CATALOG && Array.isArray(report.results) && Array.isArray(report.selected_codes), 'No es un profiles.json válido de Abet V1');
  const selected=new Set(report.selected_codes);
  assert(selected.size===report.selected_codes.length && selected.size>0 && [...selected].every(c=>typeof c==='string'&&/^[A-Za-z0-9_-]{1,40}$/.test(c)), 'Lista de códigos inválida');
  const seen=new Set(), rows=[], skipped={}, warnings=[];
  for (const r of report.results) {
    assert(r && selected.has(r.code) && !seen.has(r.code), 'Código no seleccionado o duplicado'); seen.add(r.code);
    assert(['OK','NO_COLORS','NOT_FOUND','INVALID_DATA'].includes(r.status), `Estado desconocido: ${r.code}`);
    if(r.status!=='OK'){skipped[r.status]=(skipped[r.status]||0)+1;continue;}
    const publishedName=nonempty(r.name_published);
    const catalogName=nonempty(r.name);
    const name=catalogName ?? publishedName ?? r.code;
    if (!catalogName) warnings.push({code:r.code,field:'name',original:r.name??null,resolution:publishedName?'PUBLISHED_NAME':'CODE_ONLY'});
    if (r.name_published!=null && !publishedName) warnings.push({code:r.code,field:'name_published',original:r.name_published,resolution:'EMPTY_OR_INVALID_TO_NULL'});
    const eliminated=normalizeFlag(r.eliminated,r.code,'eliminated',warnings);
    assert(r.source_url===BASE+encodeURIComponent(r.code) && typeof r.fetched_at==='string' && Number.isFinite(Date.parse(r.fetched_at)), `Origen o fecha inválidos: ${r.code}`);
    assert(Array.isArray(r.colors)&&r.colors.length>0&&Array.isArray(r.collections),`Sin colores o colecciones: ${r.code}`);
    const colors=r.colors.map((c,i)=>{
      assert(c && c.rank===i+1 && typeof c.hex==='string'&&/^#[0-9A-F]{6}$/i.test(c.hex),`Color inválido: ${r.code}`);
      const hex=c.hex.toUpperCase(), rgb=[1,3,5].map(j=>parseInt(hex.slice(j,j+2),16));
      assert(Array.isArray(c.rgb)&&c.rgb.length===3&&rgb.every((v,j)=>v===c.rgb[j]),`HEX/RGB inconsistente: ${r.code}`);
      const cmyk=c.cmyk??null, area=c.area??null;
      assert(cmyk===null||(Array.isArray(cmyk)&&cmyk.length===4&&cmyk.every(v=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=100)),`CMYK inválido: ${r.code}`);
      assert(area===null||(typeof area==='number'&&Number.isFinite(area)&&area>=0),`Area inválida: ${r.code}`);
      const [l,a,b]=rgbToLab(rgb);
      return {rank:i+1,hex,rgb,cmyk,area,lab_l:l,lab_a:a,lab_b:b};
    });
    const collections=r.collections.map((c,i)=>{
      assert(c&&nullableString(c.id??null)&&nullableString(c.name??null),`Colección inválida: ${r.code}`);
      return {rank:i+1,id:c.id??null,name:c.name??null,application:c.application??null,eliminated:normalizeFlag(c.eliminated,r.code,`collections[${i}].eliminated`,warnings)};
    });
    rows.push({code:r.code,name,name_published:publishedName,eliminated,source_url:r.source_url,fetched_at:new Date(r.fetched_at).toISOString(),colors,collections});
  }
  const pending=selected.size-seen.size;
  assert(pending===0,`Reporte incompleto: ${pending} pendientes. Reanuda el importador antes de generar SQL.`);
  assert(rows.length>0,'No hay perfiles OK para guardar');
  return {rows,skipped,warnings,selected:selected.size,colors:rows.reduce((n,r)=>n+r.colors.length,0),collections:rows.reduce((n,r)=>n+r.collections.length,0)};
}
