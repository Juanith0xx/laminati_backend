import db, { closeStudioDatabase } from '../src/config/studioDatabase.js';
import { PROFILE_SQL, IMAGE_SQL } from '../src/services/studio/studioColor.service.js';
try {
  const {rows:[info]}=await db.query(`SELECT current_database() AS database, current_user AS role,
    current_setting('transaction_read_only') AS read_only,
    (SELECT ssl FROM pg_stat_ssl WHERE pid=pg_backend_pid()) AS tls,
    to_regclass('public.studio_abet_decors')::text AS decors,
    to_regclass('public.studio_abet_colors')::text AS colors,
    to_regclass('public.studio_abet_decor_collections')::text AS collections,
    to_regclass('public.studio_abet_product_links')::text AS product_links`);
  console.table([info]);
  if(info.database!=='railway'||info.role!=='laminati_studio_reader'||info.read_only!=='on'||info.tls!==true||!info.decors||!info.colors||!info.collections||!info.product_links) throw new Error('Conexión Studio no cumple los requisitos');
  const {rows}=await db.query(PROFILE_SQL);
  const ids=[...new Set(rows.flatMap(r=>r.products.map(p=>p.product_id)))];
  const {rows:images}=await db.query(IMAGE_SQL,[ids]);
  console.log(JSON.stringify({success:true,profiles:rows.length,decors:new Set(rows.map(r=>r.decor_code)).size,local_products:ids.length,image_rows:images.length},null,2));
} catch(error) {
  // Never print the URL, credentials, or full error config.
  console.error('Studio diagnóstico:', error.code || '', error.message);
  process.exitCode=1;
} finally { await closeStudioDatabase(); }
