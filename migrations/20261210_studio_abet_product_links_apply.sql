\set ON_ERROR_STOP on
BEGIN ISOLATION LEVEL REPEATABLE READ;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';
\ir 20261210_studio_abet_product_links_audit.sql
-- Guardas: si el catálogo cambia, abortar para revisar antes de escribir.
DO $$
BEGIN
  IF (SELECT COUNT(*) FROM studio_link_audit_v1) <> 851
     OR (SELECT COUNT(DISTINCT product_id) FROM studio_link_audit_v1) <> 851
     OR (SELECT COUNT(*) FROM studio_link_audit_v1 WHERE match_method = 'INTERNAL_CODE') <> 780
     OR (SELECT COUNT(*) FROM studio_link_audit_v1 WHERE match_method = 'SKU_AND_NAME') <> 31
     OR (SELECT COUNT(*) FROM studio_link_audit_v1 WHERE match_method = 'NO_MATCH') <> 38
     OR (SELECT COUNT(*) FROM studio_link_audit_v1 WHERE match_method = 'NAME_CONFLICT') <> 2 THEN
    RAISE EXCEPTION 'Auditoria diferente de la revisada (851/780/31/38/2). Ejecutar preview y revisar.';
  END IF;
  IF EXISTS (SELECT 1 FROM studio_link_audit_v1 a
      WHERE a.candidate_code IS NOT NULL AND NOT EXISTS
       (SELECT 1 FROM public.studio_abet_colors c WHERE c.decor_code = a.candidate_code)) THEN
    RAISE EXCEPTION 'Existe un candidato sin perfil cromatico.';
  END IF;
END $$;
CREATE TABLE IF NOT EXISTS public.studio_abet_product_links (
  product_id uuid PRIMARY KEY REFERENCES public.products(id) ON DELETE CASCADE,
  decor_code text NOT NULL REFERENCES public.studio_abet_decors(decor_code) ON DELETE RESTRICT,
  match_method text NOT NULL CHECK (match_method IN ('INTERNAL_CODE', 'SKU_AND_NAME', 'MANUAL_REVIEW')),
  is_verified boolean NOT NULL DEFAULT false,
  verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (is_verified = (verified_at IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS studio_abet_product_links_decor_idx
ON public.studio_abet_product_links(decor_code);
LOCK TABLE public.studio_abet_product_links IN SHARE ROW EXCLUSIVE MODE;
-- Nunca sobreescribir una relacion anterior, incluso si fue verificada manualmente.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM studio_link_audit_v1 a
    JOIN public.studio_abet_product_links l ON l.product_id = a.product_id
    WHERE a.candidate_code IS NOT NULL AND l.decor_code <> a.candidate_code) THEN
    RAISE EXCEPTION 'Hay una vinculacion previa contradictoria. No se modifica; revisar manualmente.';
  END IF;
END $$;
INSERT INTO public.studio_abet_product_links (product_id, decor_code, match_method)
SELECT product_id, candidate_code, match_method
FROM studio_link_audit_v1 WHERE candidate_code IS NOT NULL
ON CONFLICT (product_id) DO NOTHING;
SELECT COUNT(*) AS candidatos_vinculados, COUNT(DISTINCT l.decor_code) AS decorativos_distintos
FROM studio_link_audit_v1 a JOIN public.studio_abet_product_links l
ON l.product_id = a.product_id AND l.decor_code = a.candidate_code;
COMMIT;
