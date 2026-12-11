BEGIN;
ALTER TABLE public.quotation_project_management
  ADD COLUMN IF NOT EXISTS lost_observation text,
  ADD COLUMN IF NOT EXISTS lost_at timestamptz,
  ADD COLUMN IF NOT EXISTS lost_by uuid;
CREATE INDEX IF NOT EXISTS idx_quotations_board_created_at ON public.quotations (created_at);
COMMIT;
