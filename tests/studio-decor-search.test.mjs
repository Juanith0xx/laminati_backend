import test from 'node:test';import assert from 'node:assert/strict';import {rankDecors} from '../src/services/studio/decorSearch.mjs';
const rows=[{decor_code:'1431',decor_name:'Altro',collections:[],products:[]},{decor_code:'431',decor_name:'Rosso',collections:['Colours'],products:[{name:'Rosso 431',category:'Laminados'},{name:'Rosso',category:'Stratificato'}]},{decor_code:'810',decor_name:'Mini Bianco',collections:['Colours'],products:[]},{decor_code:'435',decor_name:'Rosso Antico',collections:['Colours'],products:[]}];
test('código exacto primero, una identidad y variantes intactas',()=>{const r=rankDecors(rows,'431');assert.equal(r[0].decor_code,'431');assert.equal(r[0].products.length,2);assert.equal(r.filter(d=>d.decor_code==='431').length,1);});
test('nombre exacto y búsqueda insensible a acentos',()=>assert.deepEqual(rankDecors(rows,'RÓSSO').map(x=>x.decor_code),['431','435']));
test('colección internacional incluye sin vínculo local',()=>assert.deepEqual(rankDecors(rows,'Colours').map(x=>x.decor_code),['431','435','810']));
test('alias textual en español',()=>assert.equal(rankDecors(rows,'blanco')[0].decor_code,'810'));
test('búsqueda combinada',()=>assert.deepEqual(rankDecors(rows,'rosso 431').map(x=>x.decor_code),['431']));
