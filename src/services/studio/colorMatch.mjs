import {normalizeHex,hexToLab,ciede2000} from '../../utils/color/ciede2000.mjs';
// Snapshot contains one row per profile; metadata repeated deliberately.
export function findColorMatches(profiles,{hex,limit=5,collection=null,localOnly=true,maxDeltaE=null}={}) {
  hex=normalizeHex(hex);
  if(!Number.isInteger(limit)||limit<1||limit>20) throw new Error('limit debe ser entero entre 1 y 20');
  if(typeof localOnly!=='boolean') throw new Error('localOnly inválido');
  if(collection!==null&&(typeof collection!=='string'||!collection.trim())) throw new Error('collection inválida');
  if(maxDeltaE!==null&&(!Number.isFinite(maxDeltaE)||maxDeltaE<0)) throw new Error('maxDeltaE inválido');
  if(!Array.isArray(profiles)) throw new Error('Snapshot inválido');
  const lab=hexToLab(hex), best=new Map(); let evaluated=0;
  for(const p of profiles) {
    if(p.eliminated===true || (localOnly&&!p.products.length)) continue;
    if(collection!==null&&!p.collections.some(c=>c.toLowerCase()===collection.trim().toLowerCase())) continue;
    const distance=ciede2000(lab,[p.lab_l,p.lab_a,p.lab_b]); evaluated++;
    if(maxDeltaE!==null&&distance>maxDeltaE) continue;
    const previous=best.get(p.decor_code);
    if(!previous||distance<previous.distance||(distance===previous.distance&&p.color_rank<previous.p.color_rank)) best.set(p.decor_code,{p,distance});
  }
  const matches=[...best.values()].sort((a,b)=>a.distance-b.distance||(a.p.decor_code<b.p.decor_code?-1:a.p.decor_code>b.p.decor_code?1:0)).slice(0,limit).map(({p,distance})=>({decor_code:p.decor_code,decor_name:p.decor_name,hex:p.hex_color,rgb:[p.red,p.green,p.blue],color_rank:p.color_rank,source_area:p.source_area,delta_e:Number(distance.toFixed(6)),collections:p.collections,has_local_products:p.products.length>0,products:p.products,eliminated:p.eliminated,source_type:p.source_type}));
  return {success:true,algorithm:'CIEDE2000',lab_reference:'sRGB_D65_2deg',strategy:'minimum_delta_e_per_decor',query:{hex,limit,collection,local_only:localOnly,max_delta_e:maxDeltaE},evaluated_profiles:evaluated,matches,disclaimer:'Referencias cromáticas digitales; validar con muestra física. Producto vinculado no implica stock.'};
}
