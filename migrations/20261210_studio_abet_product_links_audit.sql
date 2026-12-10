-- Archivo auxiliar. Ejecutar mediante preview o apply, no por separado.
CREATE TEMP TABLE studio_link_audit_v1 ON COMMIT DROP AS
WITH source AS (
    SELECT v.id AS product_id, v.sku, v.name, v.category,
           NULLIF(TRIM(v.internal_code::text), '') AS internal_code,
           (REGEXP_MATCH(UPPER(TRIM(v.sku)),
              '^(?:STRAT-|MEG-|LABP-|LAB-)?([0-9]+)(?:S|R|L|P|C|M2?|AQ|G2)?$'))[1] AS sku_code,
           ARRAY(SELECT DISTINCT m[1]
                 FROM REGEXP_MATCHES(SPLIT_PART(v.name, '|', 1),
                      '\m[0-9]{3,5}\M', 'g') AS t(m)) AS name_codes
    FROM public.vw_product_catalog v
    WHERE v.brand_slug = 'abet-laminati'
      AND v.is_active = TRUE AND v.is_published = TRUE
), audit AS (
    SELECT s.*, di.decor_code AS internal_match, ds.decor_code AS sku_match,
           ds.decor_name AS abet_name,
           CASE
             WHEN s.internal_code IS NOT NULL AND s.sku_code IS NOT NULL
                  AND s.internal_code <> s.sku_code THEN 'CODE_CONFLICT'
             WHEN s.sku_code IS NOT NULL AND CARDINALITY(s.name_codes) > 0
                  AND NOT (s.sku_code = ANY(s.name_codes)) THEN 'NAME_CONFLICT'
             WHEN di.decor_code IS NOT NULL AND CARDINALITY(s.name_codes) > 0
                  AND NOT (di.decor_code = ANY(s.name_codes)) THEN 'NAME_CONFLICT'
             WHEN di.decor_code IS NOT NULL THEN 'INTERNAL_CODE'
             WHEN ds.decor_code IS NOT NULL AND s.internal_code IS NULL
                  AND CARDINALITY(s.name_codes) = 1
                  AND s.sku_code = ANY(s.name_codes) THEN 'SKU_AND_NAME'
             WHEN ds.decor_code IS NOT NULL THEN 'MANUAL_REVIEW'
             ELSE 'NO_MATCH'
           END AS match_method
    FROM source s
    LEFT JOIN public.studio_abet_decors di ON di.decor_code = s.internal_code
    LEFT JOIN public.studio_abet_decors ds ON ds.decor_code = s.sku_code
)
SELECT audit.*,
       CASE match_method WHEN 'INTERNAL_CODE' THEN internal_match
                         WHEN 'SKU_AND_NAME' THEN sku_match END AS candidate_code
FROM audit;
