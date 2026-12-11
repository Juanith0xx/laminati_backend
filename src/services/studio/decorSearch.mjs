const fold = value => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
// Textual aliases only; these are not colorimetric matches.
const aliases = {
 blanco:['bianco','white'], blancos:['bianco','white'], negro:['nero','black'], oscuros:['nero','black','dark','scuro'],
 gris:['grigio','grey','gray'], rojo:['rosso','red'], verde:['verde','green'], azul:['blu','blue','azzurro'],
 amarillo:['giallo','yellow'], naranja:['arancio','orange'], rosa:['rosa','pink'], marron:['marrone','brown'],
 madera:['legni','wood','legno','rovere','oak'], maderas:['legni','wood','legno','rovere','oak'],
 piedra:['rocks','stone','pietra'], neutros:['beige','neutro','neutral'], mate:['mate','matt','matte','sei'],
};
const collator=new Intl.Collator('en',{numeric:true,sensitivity:'base'});
export function rankDecors(decors,search){
 const q=fold(search);
 if(!q)return [...decors].sort((a,b)=>collator.compare(a.decor_code,b.decor_code));
 const tokens=q.split(/\s+/).filter(Boolean);
 const ranked=[];
 for(const d of decors){
  const code=fold(d.decor_code),name=fold(d.decor_name);
  const collection=(d.collections||[]).map(fold);
  const material=(d.products||[]).flatMap(p=>[p.finish,p.texture,p.category].map(fold));
  const fields=[code,name,...collection,...material];
  if(!tokens.every(t=>[t,...(Object.hasOwn(aliases,t)?aliases[t]:[])].some(a=>fields.some(f=>f.includes(a)))))continue;
  const score=code===q?0:name===q?1:code.startsWith(q)?2:name.startsWith(q)?3:collection.includes(q)?4:5;
  ranked.push({d,score});
 }
 return ranked.sort((a,b)=>a.score-b.score||collator.compare(a.d.decor_code,b.d.decor_code)).map(x=>x.d);
}
