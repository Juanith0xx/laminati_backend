import test from 'node:test';
import assert from 'node:assert/strict';
import {ciede2000,hexToLab,normalizeHex} from '../src/utils/color/ciede2000.mjs';
import {findColorMatches} from '../src/services/studio/colorMatch.mjs';
// Sharma, Wu, Dalal (2005), supplementary reference pairs.
const pairs=[[[50,2.6772,-79.7751],[50,0,-82.7485],2.0425],[[50,3.1571,-77.2803],[50,0,-82.7485],2.8615],[[50,2.8361,-74.02],[50,0,-82.7485],3.4412]];
for(const [i,[a,b,e]] of pairs.entries())test(`Referencia Sharma ${i+1}`,()=>{assert.ok(Math.abs(ciede2000(a,b)-e)<.0001);assert.ok(Math.abs(ciede2000(b,a)-e)<.0001);});
test('HEX y conversión iguales al importador',()=>{assert.equal(normalizeHex('9d2620'),'#9D2620');const expected=[35.323111307220834,48.13916407610061,33.56052379524317];hexToLab('#9D2620').forEach((v,i)=>assert.ok(Math.abs(v-expected[i])<1e-10));assert.deepEqual(hexToLab('#000000'),[0,0,0]);});
const p=(code,hex,rank=1,extra={})=>{const [lab_l,lab_a,lab_b]=hexToLab(hex);return {decor_code:code,decor_name:code,hex_color:hex,color_rank:rank,red:parseInt(hex.slice(1,3),16),green:parseInt(hex.slice(3,5),16),blue:parseInt(hex.slice(5,7),16),lab_l,lab_a,lab_b,products:[{sku:code}],collections:['Colours'],eliminated:false,...extra};};
const rows=[p('431','#9D2620'),p('431','#9D2621',2),p('810','#F8EDDF'),p('X','#9D2620',1,{eliminated:true}),p('Y','#9D2620',1,{products:[]}),p('Z','#9D2620',1,{collections:['Rocks']})];
test('Identidad y agrupación por decorativo',()=>{const r=findColorMatches(rows,{hex:'9D2620'});assert.equal(r.matches[0].decor_code,'431');assert.equal(r.matches[0].delta_e,0);assert.equal(r.matches.filter(x=>x.decor_code==='431').length,1);assert.equal(r.matches.length,3);});
test('Filtros de colección, local y distancia',()=>{const r=findColorMatches(rows,{hex:'#9D2620',collection:'colours',localOnly:false,maxDeltaE:0});assert.deepEqual(r.matches.map(x=>x.decor_code),['431','Y']);});
test('Límite y ausencia de coincidencias',()=>{assert.equal(findColorMatches(rows,{hex:'9D2620',limit:1}).matches.length,1);assert.deepEqual(findColorMatches(rows,{hex:'9D2620',collection:'no existe'}).matches,[]);});
test('Validación de entrada',()=>{for(const opt of [{hex:'red'},{hex:'9D2620',limit:0},{hex:'9D2620',maxDeltaE:-1},{hex:'9D2620',localOnly:'false'}])assert.throws(()=>findColorMatches(rows,opt));});
test('Cero cromaticidad y simetría',()=>{assert.equal(ciede2000([50,0,0],[50,0,0]),0);assert.equal(ciede2000([0,0,0],[100,0,0]),100);assert.ok(Math.abs(ciede2000([50,0,0],[50,1,2])-ciede2000([50,1,2],[50,0,0]))<1e-12);});
