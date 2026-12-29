-- Apply before deploying checkout, POS and pickup services.
CREATE TABLE IF NOT EXISTS order_pickup_authorizations (
  order_id uuid PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('SELF','THIRD_PARTY','CARRIER')),
  full_name varchar(150),
  rut varchar(16),
  phone varchar(24),
  email varchar(254),
  created_at timestamptz NOT NULL DEFAULT now(),
  verified_at timestamptz,
  CHECK (kind = 'SELF' OR (full_name IS NOT NULL AND rut IS NOT NULL AND phone IS NOT NULL))
);
