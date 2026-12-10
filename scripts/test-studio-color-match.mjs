import {readFile} from 'node:fs/promises';
import {parseArgs} from 'node:util';
import {findColorMatches} from '../src/services/studio/colorMatch.mjs';
try {
 const {values:v}=parseArgs({options:{file:{type:'string'},hex:{type:'string'},limit:{type:'string',default:'5'},collection:{type:'string'},'all-decors':{type:'boolean',default:false},'max-delta-e':{type:'string'}}});
 if(!v.file||!v.hex) throw new Error('Uso: --file=archivo.json --hex=9D2620 [--limit=5] [--collection=Colours] [--all-decors]');
 const profiles=JSON.parse(await readFile(v.file,'utf8'));
 const result=findColorMatches(profiles,{hex:v.hex,limit:Number(v.limit),collection:v.collection??null,localOnly:!v['all-decors'],maxDeltaE:v['max-delta-e']===undefined?null:Number(v['max-delta-e'])});
 console.log(JSON.stringify(result,null,2));
} catch(e){console.error(e.message);process.exitCode=1;}
