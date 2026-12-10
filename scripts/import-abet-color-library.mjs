import { mkdir, writeFile, rename, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { catalogEntries, normalizeColors } from './abet-colors/normalize.mjs';
const CATALOG = 'https://abetlaminati.com/wp-content/themes/wk-hello-theme__child/cache/api_collections_cache.json';
const BASE = 'https://toolkit.abetlaminati.com/api/decorativi/colori/';
const args = process.argv.slice(2);
const arg = n => args.find(a=>a.startsWith(`--${n}=`))?.slice(n.length+3);
const all = args.includes('--all');
const only = arg('only');
const limit = Number(arg('limit') ?? 10);
const delay = Number(arg('delay-ms') ?? 1500);
const resume = arg('resume');
const record422 = args.includes('--record-422');
if (args.some(a=> !['--dry-run','--all','--record-422'].includes(a) && !/^--(limit|only|delay-ms|resume)=.+$/.test(a)) || !Number.isSafeInteger(limit) || limit<1 || !Number.isSafeInteger(delay) || delay<1000 || (all && only) || (record422 && !resume)) throw new Error('Argumentos inválidos. Use --dry-run --limit=10, --only=810,431 o --all. delay-ms >=1000. --record-422 requiere --resume.');
const dir = resume || join('reports','abet-color-library',new Date().toISOString().replace(/[:.]/g,'-'));
await mkdir(dir,{recursive:true});
const output = join(dir,'profiles.json');
const save = async (file,data) => { const p=join(dir,file); await writeFile(p+'.tmp',JSON.stringify(data,null,2)+'\n'); await rename(p+'.tmp',p); };
async function get(url) {
  const r = await fetch(url,{headers:{Accept:'application/json'},signal:AbortSignal.timeout(20000),redirect:'error'});
  if (!r.ok) { const e = new Error(`HTTP ${r.status}`); e.status=r.status; e.retryAfter=r.headers.get('retry-after'); throw e; }
  if (!(r.headers.get('content-type')||'').toLowerCase().includes('json')) throw new Error('Respuesta no JSON');
  return r.json();
}
let catalog, report;
if (resume) {
  catalog=JSON.parse(await readFile(join(dir,'catalog.json'),'utf8'));
  report=JSON.parse(await readFile(output,'utf8'));
  if (report.catalog_url !== CATALOG || !Array.isArray(report.results) || !Array.isArray(report.selected_codes)) throw new Error('Checkpoint inválido');
} else {
  catalog=await get(CATALOG);
  const entries=catalogEntries(catalog);
  const codes=only ? only.split(',').map(s=>s.trim()) : null;
  const chosen=codes ? entries.filter(e=>codes.includes(e.code)) : all ? entries : entries.slice(0,limit);
  if (!chosen.length || (codes && codes.some(c=>!chosen.some(e=>e.code===c)))) throw new Error('Código solicitado no encontrado en catálogo');
  report={version:1,catalog_url:CATALOG,source:'ABET_PUBLISHED_DIGITAL_REFERENCE',created_at:new Date().toISOString(),catalog_count:entries.length,selected_codes:chosen.map(e=>e.code),results:[]};
  await save('catalog.json',catalog); await save('profiles.json',report);
}
const entries=catalogEntries(catalog);
const map=new Map(entries.map(e=>[e.code,e]));
const done=new Set(report.results.map(e=>e.code));
if (new Set(report.selected_codes).size!==report.selected_codes.length || done.size!==report.results.length || report.results.some(r=>!report.selected_codes.includes(r.code)) || report.selected_codes.some(c=>!map.has(c))) throw new Error('Checkpoint inconsistente: no se modificó el reporte');
const pending=report.selected_codes.filter(c=>!done.has(c));
console.log(`Catálogo: ${entries.length}; seleccionados: ${report.selected_codes.length}; pendientes: ${pending.length}`);
let stopped=false;
for (const code of pending) {
  const entry=map.get(code);
  if (!entry) throw new Error(`Código ${code} ausente del checkpoint`);
  await sleep(delay);
  const url=BASE+encodeURIComponent(code);
  try {
    const raw=await get(url);
    let colors;
    try { colors=normalizeColors(raw,code); }
    catch(e) { report.results.push({...entry,status:'INVALID_DATA',reason:e.message,raw,source_url:url,fetched_at:new Date().toISOString()}); }
    if (colors) report.results.push({...entry,name_published:typeof raw.name==='string'?raw.name:null,status:colors.length?'OK':'NO_COLORS',colors,source_url:url,fetched_at:new Date().toISOString()});
  } catch(e) {
    if (e.status===404) report.results.push({...entry,status:'NOT_FOUND',source_url:url,fetched_at:new Date().toISOString()});
    else if (e.status===422 && record422 && !e.retryAfter) {
      report.results.push({...entry,status:'INVALID_DATA',reason:'HTTP 422: referencia rechazada por el servicio cromático; requiere revisión manual',http_status:422,source_url:url,fetched_at:new Date().toISOString()});
      console.warn(`Incidencia ${code}: HTTP 422 registrado, sin asignar colores ni reintentar.`);
    }
    else { console.error(`Detenido en ${code}: ${e.message}${e.retryAfter?' · Retry-After: '+e.retryAfter:''}. No se reintenta automáticamente.`); stopped=true; break; }
  }
  await save('profiles.json',report);
  const last=report.results.at(-1);
  console.log(`[${report.results.length}/${report.selected_codes.length}] ${code} ${last.status} ${last.colors?.map(c=>c.hex).join(', ')??''}`);
}
const stats=Object.fromEntries(['OK','NO_COLORS','INVALID_DATA','NOT_FOUND'].map(s=>[s,report.results.filter(r=>r.status===s).length]));
report.summary={...stats,multi_color:report.results.filter(r=>(r.colors?.length??0)>1).length,total_colors:report.results.reduce((n,r)=>n+(r.colors?.length??0),0),pending:report.selected_codes.length-report.results.length};
await save('profiles.json',report);
console.log(JSON.stringify(report.summary,null,2)); console.log(`Reporte: ${output}`);
if(stopped){console.error(`Reanudar cuando corresponda: node scripts/import-abet-color-library.mjs --dry-run --resume=${dir} --delay-ms=${delay}${record422?' --record-422':''}`);process.exitCode=1;}
