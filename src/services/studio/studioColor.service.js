import { findColorMatches } from './colorMatch.mjs';
import { normalizeHex } from '../../utils/color/ciede2000.mjs';

// No writes, no external catalogue calls; only public product metadata.
export const PROFILE_SQL = `
WITH collections AS (
  SELECT decor_code, jsonb_agg(DISTINCT collection_name ORDER BY collection_name) AS names
  FROM public.studio_abet_decor_collections
  WHERE collection_name IS NOT NULL AND eliminated IS NOT TRUE GROUP BY decor_code
), local_catalog AS (
  SELECT DISTINCT l.decor_code, v.id AS product_id, v.sku, v.name, v.slug, v.category,
    v.finish, v.texture, v.width_mm, v.height_mm, v.thickness_mm,
    v.commercial_mode, l.match_method, l.is_verified
  FROM public.studio_abet_product_links l
  JOIN public.vw_product_catalog v ON v.id=l.product_id
  WHERE v.brand_slug='abet-laminati' AND v.is_active IS TRUE AND v.is_published IS TRUE
    AND (v.allow_sale IS TRUE OR v.commercial_mode='PROJECT_ONLY')
), local_products AS (
  SELECT decor_code, jsonb_agg(to_jsonb(local_catalog)-'decor_code' ORDER BY sku,product_id) AS items
  FROM local_catalog GROUP BY decor_code
)
SELECT d.decor_code,d.decor_name,d.eliminated,d.source_type,c.color_rank,c.hex_color,
  c.red,c.green,c.blue,c.cmyk,c.source_area,c.lab_l,c.lab_a,c.lab_b,
  COALESCE(k.names,'[]'::jsonb) AS collections, COALESCE(p.items,'[]'::jsonb) AS products
FROM public.studio_abet_decors d JOIN public.studio_abet_colors c USING(decor_code)
LEFT JOIN collections k USING(decor_code) LEFT JOIN local_products p USING(decor_code)
WHERE d.eliminated IS NOT TRUE AND c.lab_reference='sRGB_D65_2deg'
ORDER BY d.decor_code,c.color_rank`;

export const IMAGE_SQL = `
SELECT DISTINCT ON (pi.product_id) pi.product_id,pi.id,pi.alt_text,pi.storage_provider,
  pi.image_url,pi.card_key,pi.thumbnail_key,pi.detail_key
FROM public.product_images pi JOIN public.products p ON p.id=pi.product_id
WHERE pi.product_id=ANY($1::uuid[]) AND p.is_active IS TRUE AND p.is_published IS TRUE
  AND (p.allow_sale IS TRUE OR p.commercial_mode='PROJECT_ONLY')
  AND ((pi.storage_provider='RAILWAY' AND COALESCE(NULLIF(BTRIM(pi.card_key),''),NULLIF(BTRIM(pi.thumbnail_key),''),NULLIF(BTRIM(pi.detail_key),'')) IS NOT NULL)
    OR (pi.storage_provider IS DISTINCT FROM 'RAILWAY' AND pi.image_url ~* '^https://'))
ORDER BY pi.product_id,pi.is_primary DESC NULLS LAST,pi.sort_order ASC NULLS LAST,pi.created_at ASC NULLS LAST,pi.id`;

export class StudioInputError extends Error { constructor(message){super(message);this.name='StudioInputError';} }
const bad = message => { throw new StudioInputError(message); };
const text = (v,key,max=120) => { if(v===undefined)return null; if(typeof v!=='string'||!v.trim()||v.trim().length>max)bad(`${key} inválido`); return v.trim(); };
const integer = (v,key,def,min,max) => {if(v===undefined)return def;if(typeof v!=='string'||!/^\d+$/.test(v)||!Number.isSafeInteger(Number(v))||Number(v)<min||Number(v)>max)bad(`${key} debe ser entero entre ${min} y ${max}`);return Number(v);};
const bool = (v,key,def) => {if(v===undefined)return def;if(v==='true')return true;if(v==='false')return false;return bad(`${key} debe ser true o false`);};
const folded = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const filters = q => ({ collection:text(q.collection,'collection'),category:text(q.category,'category'),localOnly:bool(q.local_only,'local_only',true) });
export function parseMatchQuery(q={}) {
  let hex;try{hex=normalizeHex(q.hex);}catch(e){bad(e.message);}
  let maxDeltaE=null;
  if(q.max_delta_e!==undefined){const v=q.max_delta_e;if(typeof v!=='string'||!/^\d+(?:\.\d+)?$/.test(v)||!Number.isFinite(Number(v))||Number(v)>200)bad('max_delta_e debe estar entre 0 y 200');maxDeltaE=Number(v);}
  return {hex,limit:integer(q.limit,'limit',5,1,20),maxDeltaE,...filters(q)};
}
export function parseListQuery(q={}) {return {...filters(q),search:text(q.search,'search',100),page:integer(q.page,'page',1,1,10000),limit:integer(q.limit,'limit',24,1,50)};}
export function parseCode(code) {if(typeof code!=='string'||! /^[A-Za-z0-9_-]{1,40}$/.test(code))bad('Código de decorativo inválido');return code;}

const disclaimer='Referencias cromáticas digitales; validar con muestra física. Producto vinculado no implica stock.';
const eligible = (rows,opts) => rows.flatMap(row=>{
  if(row.eliminated===true)return [];
  if(opts.collection&&!row.collections.some(c=>c.toLowerCase()===opts.collection.toLowerCase()))return [];
  const products=opts.category?row.products.filter(p=>p.category?.toLowerCase()===opts.category.toLowerCase()):row.products;
  if((opts.localOnly||opts.category)&&!products.length)return [];
  return [{...row,products}];
});
function group(rows){
  const result=new Map();
  for(const r of rows){
    if(!result.has(r.decor_code))result.set(r.decor_code,{decor_code:r.decor_code,decor_name:r.decor_name,collections:r.collections,products:r.products,has_local_products:r.products.length>0,eliminated:r.eliminated,source_type:r.source_type,colors:[]});
    result.get(r.decor_code).colors.push({hex:r.hex_color,rgb:[r.red,r.green,r.blue],cmyk:r.cmyk,lab:[r.lab_l,r.lab_a,r.lab_b],color_rank:r.color_rank,source_area:r.source_area});
  }
  return [...result.values()];
}
function httpsUrl(value){try{const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password?u.href:null;}catch{return null;}}
export function createStudioColorService({db,signImage,onImageError=()=>{}}){
  const load = async()=> (await db.query(PROFILE_SQL)).rows;
  async function attachImages(items){
    const ids=[...new Set(items.flatMap(x=>x.products.map(p=>p.product_id)))];
    if(!ids.length)return items.map(x=>({...x,image_url:null}));
    const {rows}=await db.query(IMAGE_SQL,[ids]);
    const images=new Map();
    // Bounded parallel signing; no signed URLs are cached or logged.
    for(let i=0;i<rows.length;i+=8){await Promise.all(rows.slice(i,i+8).map(async r=>{
      let url=null;try{url=r.storage_provider==='RAILWAY'?httpsUrl(await signImage([r.card_key,r.thumbnail_key,r.detail_key].find(k=>typeof k==='string'&&k.trim()),{expiresIn:900})):httpsUrl(r.image_url);}catch{onImageError(r.id);}
      images.set(r.product_id,{primary_image_url:url,primary_image_alt:r.alt_text||null});
    }));}
    return items.map(x=>{const products=x.products.map(p=>({...p,...(images.get(p.product_id)||{primary_image_url:null,primary_image_alt:null})}));return {...x,products,image_url:products.find(p=>p.primary_image_url)?.primary_image_url||null};});
  }
  return {
    async match(query){const opts=parseMatchQuery(query);const rows=eligible(await load(),opts);const out=findColorMatches(rows,opts);return {...out,query:{...out.query,category:opts.category},matches:await attachImages(out.matches)};},
    async collections(query){const opts=filters(query);const rows=group(eligible(await load(),opts));const counts=new Map();for(const d of rows)for(const c of new Set(d.collections))counts.set(c,(counts.get(c)||0)+1);return {success:true,collections:[...counts].map(([name,decor_count])=>({name,decor_count})).sort((a,b)=>a.name.localeCompare(b.name,'es')),filters:{collection:opts.collection,category:opts.category,local_only:opts.localOnly}};},
    async list(query){const opts=parseListQuery(query);let decors=group(eligible(await load(),opts));if(opts.search){const s=folded(opts.search);decors=decors.filter(d=>folded(d.decor_code).includes(s)||folded(d.decor_name).includes(s));}decors.sort((a,b)=>a.decor_code.localeCompare(b.decor_code,'en',{numeric:true}));const total=decors.length;return {success:true,pagination:{page:opts.page,limit:opts.limit,total,total_pages:Math.ceil(total/opts.limit)},decors:await attachImages(decors.slice((opts.page-1)*opts.limit,opts.page*opts.limit)),disclaimer};},
    async detail(code,query){code=parseCode(code);const opts=filters(query);const decors=group(eligible((await load()).filter(r=>r.decor_code===code),opts));if(!decors.length)return null;return {success:true,decor:(await attachImages(decors))[0],disclaimer};},
    async statistics(){const rows=await load();const decors=group(rows);return {success:true,statistics:{decoratives:decors.length,color_profiles:rows.length,unique_hex:new Set(rows.map(r=>r.hex_color)).size,collections:new Set(decors.flatMap(d=>d.collections)).size,local_products:new Set(decors.flatMap(d=>d.products.map(p=>p.product_id))).size,decors_with_local_products:decors.filter(d=>d.has_local_products).length,decors_without_local_products:decors.filter(d=>!d.has_local_products).length},scope:'non_eliminated_and_public_local_products'};}
  };
}
