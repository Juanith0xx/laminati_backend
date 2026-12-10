\set ON_ERROR_STOP on
-- Run in production Railway as authorized DB administrator, once.
-- Existing role causes an error rather than silently reusing its privileges.
BEGIN;
DO $$ BEGIN
  IF current_database() <> 'railway' THEN
    RAISE EXCEPTION 'Expected Railway database railway; current database is %', current_database();
  END IF;
END $$;
CREATE ROLE laminati_studio_reader NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 5;
GRANT CONNECT ON DATABASE railway TO laminati_studio_reader;
GRANT USAGE ON SCHEMA public TO laminati_studio_reader;
GRANT SELECT ON public.studio_abet_decors, public.studio_abet_colors,
  public.studio_abet_decor_collections, public.studio_abet_product_links TO laminati_studio_reader;
GRANT SELECT (id,sku,name,slug,category,finish,texture,width_mm,height_mm,thickness_mm,
  commercial_mode,brand_slug,is_active,is_published,allow_sale)
  ON public.vw_product_catalog TO laminati_studio_reader;
GRANT SELECT (id,is_active,is_published,allow_sale,commercial_mode)
  ON public.products TO laminati_studio_reader;
GRANT SELECT (product_id,id,alt_text,storage_provider,image_url,card_key,thumbnail_key,detail_key,is_primary,sort_order,created_at)
  ON public.product_images TO laminati_studio_reader;
ALTER ROLE laminati_studio_reader IN DATABASE railway SET default_transaction_read_only = on;
ALTER ROLE laminati_studio_reader IN DATABASE railway SET statement_timeout = '15s';
-- Fail if the new role inherits unexpected write grants via PUBLIC.
DO $$ BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relkind IN ('r','p','v','m','f')
      AND (has_table_privilege('laminati_studio_reader',c.oid,'INSERT,UPDATE,DELETE,TRUNCATE,TRIGGER')
        OR has_any_column_privilege('laminati_studio_reader',c.oid,'INSERT,UPDATE'))
  ) THEN RAISE EXCEPTION 'Unexpected write privileges via PUBLIC; review database permissions'; END IF;
  IF has_schema_privilege('laminati_studio_reader','public','CREATE') THEN
    RAISE EXCEPTION 'Unexpected CREATE privilege on public schema';
  END IF;
END $$;
-- psql prompts twice, without writing the plaintext password in this script.
\password laminati_studio_reader
ALTER ROLE laminati_studio_reader LOGIN;
COMMIT;
