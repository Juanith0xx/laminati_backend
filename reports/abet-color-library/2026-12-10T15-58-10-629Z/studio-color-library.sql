\set ON_ERROR_STOP on
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '120s';
-- Ejecutar dentro de una transacción. Solo crea tablas Studio.
CREATE TABLE IF NOT EXISTS public.studio_abet_decors (
  decor_code text PRIMARY KEY CHECK (decor_code ~ '^[A-Za-z0-9_-]{1,40}$'),
  decor_name text NOT NULL CHECK (length(trim(decor_name)) > 0),
  name_published text,
  eliminated boolean,
  source_url text NOT NULL,
  source_type text NOT NULL DEFAULT 'ABET_PUBLISHED_DIGITAL_REFERENCE'
    CHECK (source_type = 'ABET_PUBLISHED_DIGITAL_REFERENCE'),
  fetched_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.studio_abet_colors (
  decor_code text NOT NULL REFERENCES public.studio_abet_decors(decor_code) ON DELETE CASCADE,
  color_rank integer NOT NULL CHECK (color_rank > 0),
  hex_color varchar(7) NOT NULL CHECK (hex_color ~ '^#[0-9A-F]{6}$'),
  red smallint NOT NULL CHECK (red BETWEEN 0 AND 255),
  green smallint NOT NULL CHECK (green BETWEEN 0 AND 255),
  blue smallint NOT NULL CHECK (blue BETWEEN 0 AND 255),
  cmyk jsonb CHECK (cmyk IS NULL OR (jsonb_typeof(cmyk) = 'array' AND jsonb_array_length(cmyk) = 4)),
  source_area double precision CHECK (source_area IS NULL OR source_area >= 0),
  lab_l double precision NOT NULL CHECK (lab_l BETWEEN 0 AND 100),
  lab_a double precision NOT NULL,
  lab_b double precision NOT NULL,
  lab_reference text NOT NULL DEFAULT 'sRGB_D65_2deg' CHECK (lab_reference = 'sRGB_D65_2deg'),
  PRIMARY KEY (decor_code, color_rank),
  CHECK (hex_color = '#' || upper(lpad(to_hex(red::integer),2,'0') || lpad(to_hex(green::integer),2,'0') || lpad(to_hex(blue::integer),2,'0')))
);
CREATE TABLE IF NOT EXISTS public.studio_abet_decor_collections (
  decor_code text NOT NULL REFERENCES public.studio_abet_decors(decor_code) ON DELETE CASCADE,
  collection_rank integer NOT NULL CHECK (collection_rank > 0),
  external_collection_id text,
  collection_name text,
  application jsonb,
  eliminated boolean,
  PRIMARY KEY (decor_code, collection_rank)
);
CREATE INDEX IF NOT EXISTS studio_abet_colors_hex_idx ON public.studio_abet_colors(hex_color);
CREATE INDEX IF NOT EXISTS studio_abet_collections_external_id_idx ON public.studio_abet_decor_collections(external_collection_id);

LOCK TABLE public.studio_abet_decors, public.studio_abet_colors, public.studio_abet_decor_collections IN SHARE ROW EXCLUSIVE MODE;
CREATE TEMP TABLE studio_color_import_stage ON COMMIT DROP AS
SELECT elem AS doc FROM jsonb_array_elements(convert_from(decode('W3siY29kZSI6IjQzMSIsIm5hbWUiOiJSb3NzbyIsIm5hbWVfcHVibGlzaGVkIjoiUm9zc28iLCJlbGltaW5hdGVkIjpudWxsLCJzb3VyY2VfdXJsIjoiaHR0cHM6Ly90b29sa2l0LmFiZXRsYW1pbmF0aS5jb20vYXBpL2RlY29yYXRpdmkvY29sb3JpLzQzMSIsImZldGNoZWRfYXQiOiIyMDI2LTEyLTEwVDE1OjU4OjE1LjAwM1oiLCJjb2xvcnMiOlt7InJhbmsiOjEsImhleCI6IiM5RDI2MjAiLCJyZ2IiOlsxNTcsMzgsMzJdLCJjbXlrIjpbMCw3NS44LDc5LjYsMzguNF0sImFyZWEiOjEsImxhYl9sIjozNS4zMjMxMTEzMDcyMjA4MzQsImxhYl9hIjo0OC4xMzkxNjQwNzYxMDA2MSwibGFiX2IiOjMzLjU2MDUyMzc5NTI0MzE3fV0sImNvbGxlY3Rpb25zIjpbeyJyYW5rIjoxLCJpZCI6IjQ5IiwibmFtZSI6IkhSLUxBUSIsImFwcGxpY2F0aW9uIjpbImludGVyaW9yIl0sImVsaW1pbmF0ZWQiOmZhbHNlfSx7InJhbmsiOjIsImlkIjoiMiIsIm5hbWUiOiJDb2xvdXJzIiwiYXBwbGljYXRpb24iOlsiaW50ZXJpb3IiXSwiZWxpbWluYXRlZCI6ZmFsc2V9XX0seyJjb2RlIjoiODEwIiwibmFtZSI6Ik1pbmkgQmlhbmNvIiwibmFtZV9wdWJsaXNoZWQiOiJNaW5pIEJpYW5jbyIsImVsaW1pbmF0ZWQiOm51bGwsInNvdXJjZV91cmwiOiJodHRwczovL3Rvb2xraXQuYWJldGxhbWluYXRpLmNvbS9hcGkvZGVjb3JhdGl2aS9jb2xvcmkvODEwIiwiZmV0Y2hlZF9hdCI6IjIwMjYtMTItMTBUMTU6NTg6MTYuODMyWiIsImNvbG9ycyI6W3sicmFuayI6MSwiaGV4IjoiI0Y4RURERiIsInJnYiI6WzI0OCwyMzcsMjIzXSwiY215ayI6WzAsNC40LDEwLjEsMi43XSwiYXJlYSI6MSwibGFiX2wiOjk0LjI0OTY3NDYzNzU4NTAyLCJsYWJfYSI6MS4zNzg4MjQ0MTc3OTY2MzEzLCJsYWJfYiI6OC4wOTkxMzcyMTUyMjIwODZ9XSwiY29sbGVjdGlvbnMiOlt7InJhbmsiOjEsImlkIjoiMjciLCJuYW1lIjoiTGFiZ3JhZGUiLCJhcHBsaWNhdGlvbiI6WyJpbnRlcmlvciJdLCJlbGltaW5hdGVkIjpmYWxzZX0seyJyYW5rIjoyLCJpZCI6IjQ5IiwibmFtZSI6IkhSLUxBUSIsImFwcGxpY2F0aW9uIjpbImludGVyaW9yIl0sImVsaW1pbmF0ZWQiOmZhbHNlfSx7InJhbmsiOjMsImlkIjoiMjUiLCJuYW1lIjoiRnVsbC1Db2xvdXIiLCJhcHBsaWNhdGlvbiI6WyJpbnRlcmlvciJdLCJlbGltaW5hdGVkIjpmYWxzZX0seyJyYW5rIjo0LCJpZCI6IjIiLCJuYW1lIjoiQ29sb3VycyIsImFwcGxpY2F0aW9uIjpbImludGVyaW9yIl0sImVsaW1pbmF0ZWQiOmZhbHNlfV19XQ==', 'base64'), 'UTF8')::jsonb) AS x(elem);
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
