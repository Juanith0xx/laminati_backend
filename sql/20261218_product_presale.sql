ALTER TABLE products
  ADD COLUMN IF NOT EXISTS is_presale boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS presale_estimated_arrival date;

CREATE INDEX IF NOT EXISTS idx_products_public_presale
  ON products (id)
  WHERE is_presale AND is_active AND is_published;
