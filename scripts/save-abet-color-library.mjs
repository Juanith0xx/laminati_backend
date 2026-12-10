import {readFile,writeFile} from 'node:fs/promises';
import {dirname,join,resolve} from 'node:path';
import {normalizeReport} from './abet-colors/db-normalize.mjs';
const args=process.argv.slice(2);
if(args.length!==1||!args[0].startsWith('--file=')||!args[0].slice(7)) throw new Error('Uso: node scripts/save-abet-color-library.mjs --file=ruta/profiles.json');
const input=resolve(args[0].slice(7));
const report=normalizeReport(JSON.parse(await readFile(input,'utf8')));
const ddl=await readFile(new URL('../migrations/20261210_studio_abet_color_library.sql',import.meta.url),'utf8');
const payload=Buffer.from(JSON.stringify(report.rows),'utf8').toString('base64');
const sql=String.raw`\set ON_ERROR_STOP on
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '120s';
${ddl}
LOCK TABLE public.studio_abet_decors, public.studio_abet_colors, public.studio_abet_decor_collections IN SHARE ROW EXCLUSIVE MODE;
CREATE TEMP TABLE studio_color_import_stage ON COMMIT DROP AS
SELECT elem AS doc FROM jsonb_array_elements(convert_from(decode('${payload}', 'base64'), 'UTF8')::jsonb) AS x(elem);
CREATE TEMP TABLE studio_color_import_eligible ON COMMIT DROP AS
SELECT s.doc FROM studio_color_import_stage s
LEFT JOIN public.studio_abet_decors d ON d.decor_code = s.doc->>'code'
WHERE d.decor_code IS NULL OR d.fetched_at <= (s.doc->>'fetched_at')::timestamptz;
INSERT INTO public.studio_abet_decors(decor_code,decor_name,name_published,eliminated,source_url,fetched_at)
SELECT doc->>'code',doc->>'name',doc->>'name_published',(doc->>'eliminated')::boolean,doc->>'source_url',(doc->>'fetched_at')::timestamptz FROM studio_color_import_eligible
ON CONFLICT (decor_code) DO UPDATE SET decor_name=EXCLUDED.decor_name,name_published=EXCLUDED.name_published,eliminated=EXCLUDED.eliminated,source_url=EXCLUDED.source_url,fetched_at=EXCLUDED.fetched_at,updated_at=now();
DELETE FROM public.studio_abet_colors c USING studio_color_import_eligible e WHERE c.decor_code=e.doc->>'code';
INSERT INTO public.studio_abet_colors(decor_code,color_rank,hex_color,red,green,blue,cmyk,source_area,lab_l,lab_a,lab_b)
SELECT e.doc->>'code',(c->>'rank')::int,c->>'hex',(c->'rgb'->>0)::smallint,(c->'rgb'->>1)::smallint,(c->'rgb'->>2)::smallint,NULLIF(c->'cmyk','null'::jsonb),(c->>'area')::double precision,(c->>'lab_l')::double precision,(c->>'lab_a')::double precision,(c->>'lab_b')::double precision
FROM studio_color_import_eligible e CROSS JOIN LATERAL jsonb_array_elements(e.doc->'colors') AS x(c);
DELETE FROM public.studio_abet_decor_collections c USING studio_color_import_eligible e WHERE c.decor_code=e.doc->>'code';
INSERT INTO public.studio_abet_decor_collections(decor_code,collection_rank,external_collection_id,collection_name,application,eliminated)
SELECT e.doc->>'code',(c->>'rank')::int,c->>'id',c->>'name',NULLIF(c->'application','null'::jsonb),(c->>'eliminated')::boolean
FROM studio_color_import_eligible e CROSS JOIN LATERAL jsonb_array_elements(e.doc->'collections') AS x(c);
SELECT (SELECT count(*) FROM studio_color_import_stage) AS perfiles_validos,
       (SELECT count(*) FROM studio_color_import_eligible) AS importados,
       (SELECT count(*) FROM studio_color_import_stage)-(SELECT count(*) FROM studio_color_import_eligible) AS omitidos_por_fecha;
COMMIT;
`;
const dest=join(dirname(input),'studio-color-library.sql');
const warningFile=join(dirname(input),'studio-color-library-metadata-review.json');
await writeFile(warningFile,JSON.stringify({warnings:report.warnings},null,2)+'\n',{encoding:'utf8'});
await writeFile(dest,sql,{encoding:'utf8',flag:'wx'});
console.log(JSON.stringify({selected:report.selected,valid_decors:report.rows.length,colors:report.colors,collections:report.collections,skipped:report.skipped,metadata_warnings:report.warnings.length,metadata_review_file:warningFile,sql_file:dest},null,2));
console.log('Solo se ha generado SQL local. No hay conexión ni escritura a PostgreSQL. Revisa el archivo y ejecútalo desde psql en la base correcta.');
