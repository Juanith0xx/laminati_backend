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
