BEGIN;

ALTER TABLE projects
  ADD COLUMN IF NOT EXISTS show_on_home BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE projects
  ADD COLUMN IF NOT EXISTS home_sort_order INTEGER NOT NULL DEFAULT 0;

ALTER TABLE projects
  DROP CONSTRAINT IF EXISTS projects_home_sort_order_check;

ALTER TABLE projects
  ADD CONSTRAINT projects_home_sort_order_check
  CHECK (home_sort_order >= 0);

CREATE INDEX IF NOT EXISTS idx_projects_home_gallery
  ON projects (
    show_on_home,
    home_sort_order,
    published_at DESC
  )
  WHERE
    deleted_at IS NULL
    AND status = 'PUBLISHED'
    AND is_active = TRUE;

COMMIT;
