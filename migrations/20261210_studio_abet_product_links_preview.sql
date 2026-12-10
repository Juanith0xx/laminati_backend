\set ON_ERROR_STOP on
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';
\ir 20261210_studio_abet_product_links_audit.sql
SELECT category, match_method, COUNT(*) AS productos
FROM studio_link_audit_v1 GROUP BY category, match_method
ORDER BY category, match_method;
SELECT COUNT(*) AS total, COUNT(DISTINCT product_id) AS productos_unicos,
       COUNT(*) FILTER (WHERE candidate_code IS NOT NULL) AS vinculables,
       COUNT(DISTINCT candidate_code) AS decorativos_vinculables,
       COUNT(*) FILTER (WHERE candidate_code IS NULL) AS pendientes
FROM studio_link_audit_v1;
-- Identidad del decorativo y estado comercial son conceptos distintos.
SELECT d.eliminated, COUNT(*) AS candidatos
FROM studio_link_audit_v1 a JOIN public.studio_abet_decors d ON d.decor_code = a.candidate_code
GROUP BY d.eliminated ORDER BY d.eliminated;
SELECT sku, internal_code, sku_code, name_codes, name, abet_name, match_method
FROM studio_link_audit_v1 WHERE candidate_code IS NULL
ORDER BY match_method, category, sku;
ROLLBACK;
