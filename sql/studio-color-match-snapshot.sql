-- Solo lectura. Devuelve un JSON con perfiles y productos activos/publicados.
WITH collections AS (
  SELECT decor_code, jsonb_agg(DISTINCT collection_name ORDER BY collection_name) AS names
  FROM public.studio_abet_decor_collections
  WHERE collection_name IS NOT NULL AND eliminated IS NOT TRUE GROUP BY decor_code
), local_catalog AS (
  SELECT DISTINCT l.decor_code, v.id AS product_id, v.sku, v.name, v.slug, v.category, l.match_method
  FROM public.studio_abet_product_links l
  JOIN public.vw_product_catalog v ON v.id=l.product_id
  WHERE v.brand_slug='abet-laminati' AND v.is_active IS TRUE AND v.is_published IS TRUE
), local_products AS (
  SELECT decor_code, jsonb_agg(to_jsonb(local_catalog)-'decor_code' ORDER BY sku,product_id) AS items
  FROM local_catalog GROUP BY decor_code
), profiles AS (
  SELECT d.decor_code,d.decor_name,d.eliminated,d.source_type,c.color_rank,c.hex_color,
    c.red,c.green,c.blue,c.source_area,c.lab_l,c.lab_a,c.lab_b,
    COALESCE(k.names,'[]'::jsonb) AS collections,COALESCE(p.items,'[]'::jsonb) AS products
  FROM public.studio_abet_decors d JOIN public.studio_abet_colors c USING(decor_code)
  LEFT JOIN collections k USING(decor_code) LEFT JOIN local_products p USING(decor_code)
  WHERE c.lab_reference='sRGB_D65_2deg'
)
SELECT COALESCE(jsonb_agg(to_jsonb(profiles) ORDER BY decor_code,color_rank),'[]'::jsonb) AS profiles FROM profiles;
