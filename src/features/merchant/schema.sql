-- JasdorQU merchant operations migration 0001. Apply with `npm run db:migrate`.
-- Do not run this file manually against production; the migration runner tracks it.
CREATE TABLE IF NOT EXISTS merchants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_name text NOT NULL,
  legal_name text,
  contact_name text NOT NULL,
  phone text NOT NULL,
  email text,
  address text NOT NULL,
  category text NOT NULL,
  status text NOT NULL DEFAULT 'prospect' CHECK (status IN ('prospect','contacted','negotiating','active','paused','rejected','terminated')),
  internal_notes text NOT NULL DEFAULT '',
  archived_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS outlets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  merchant_id uuid NOT NULL REFERENCES merchants(id),
  name text NOT NULL,
  address text NOT NULL,
  city text NOT NULL,
  province text NOT NULL,
  postal_code text,
  latitude double precision,
  longitude double precision,
  contact_info text NOT NULL DEFAULT '',
  operating_hours jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'pending_verification' CHECK (status IN ('active','temporarily_closed','permanently_closed','pending_verification')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, merchant_id)
);
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='outlets_id_merchant_id_key') THEN
    ALTER TABLE outlets ADD CONSTRAINT outlets_id_merchant_id_key UNIQUE (id, merchant_id);
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS sourcing_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  merchant_id uuid REFERENCES merchants(id),
  prospect_name text NOT NULL,
  contact_person text NOT NULL,
  contact_channel text NOT NULL,
  first_contact_at date,
  last_contact_at date,
  status text NOT NULL DEFAULT 'prospect',
  proposed_deal text NOT NULL DEFAULT '',
  merchant_response text NOT NULL DEFAULT '',
  agreed_terms text NOT NULL DEFAULT '',
  internal_notes text NOT NULL DEFAULT '',
  next_follow_up date,
  responsible_admin text NOT NULL,
  timeline jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  merchant_id uuid NOT NULL REFERENCES merchants(id),
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  category text NOT NULL,
  image_url text,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','active','archived')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, merchant_id)
);
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='products_id_merchant_id_key') THEN
    ALTER TABLE products ADD CONSTRAINT products_id_merchant_id_key UNIQUE (id, merchant_id);
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS product_variants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL REFERENCES products(id),
  label text NOT NULL,
  reference_price_idr integer NOT NULL CHECK (reference_price_idr >= 0),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive')),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT product_variants_id_product_unique UNIQUE (id, product_id)
);

-- Keep existing installations compatible with the completed merchant workflow.
ALTER TABLE product_variants ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'active';
ALTER TABLE product_variants DROP CONSTRAINT IF EXISTS product_variants_status_check;
ALTER TABLE product_variants ADD CONSTRAINT product_variants_status_check CHECK (status IN ('active','inactive'));
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='product_variants_id_product_unique') THEN
    ALTER TABLE product_variants ADD CONSTRAINT product_variants_id_product_unique UNIQUE (id, product_id);
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS deals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL DEFAULT '',
  product_id uuid NOT NULL REFERENCES products(id),
  variant_id uuid REFERENCES product_variants(id),
  outlet_id uuid NOT NULL REFERENCES outlets(id),
  merchant_id uuid,
  reference_price_idr integer NOT NULL CHECK (reference_price_idr >= 0),
  merchant_agreed_price_idr integer NOT NULL CHECK (merchant_agreed_price_idr >= 0),
  selling_price_idr integer NOT NULL CHECK (selling_price_idr >= 0),
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','pending_approval','scheduled','active','paused','expired','rejected')),
  approval_status text NOT NULL DEFAULT 'pending' CHECK (approval_status IN ('pending','approved','rejected')),
  approved_by text,
  approved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_at > starts_at)
);

ALTER TABLE deals ADD COLUMN IF NOT EXISTS name text NOT NULL DEFAULT '';
ALTER TABLE deals ADD COLUMN IF NOT EXISTS merchant_id uuid;
UPDATE deals d SET merchant_id = p.merchant_id FROM products p WHERE p.id=d.product_id AND d.merchant_id IS NULL;
ALTER TABLE deals ALTER COLUMN merchant_id SET NOT NULL;
UPDATE deals d SET name = p.name || COALESCE((SELECT ' (' || v.label || ')' FROM product_variants v WHERE v.id=d.variant_id), '')
FROM products p WHERE d.product_id = p.id AND d.name = '';

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='deals_product_merchant_fk') THEN
    ALTER TABLE deals ADD CONSTRAINT deals_product_merchant_fk FOREIGN KEY (product_id, merchant_id) REFERENCES products(id, merchant_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='deals_outlet_merchant_fk') THEN
    ALTER TABLE deals ADD CONSTRAINT deals_outlet_merchant_fk FOREIGN KEY (outlet_id, merchant_id) REFERENCES outlets(id, merchant_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='deals_variant_product_fk') THEN
    ALTER TABLE deals ADD CONSTRAINT deals_variant_product_fk FOREIGN KEY (variant_id, product_id) REFERENCES product_variants(id, product_id);
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS availability_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL REFERENCES products(id),
  outlet_id uuid NOT NULL REFERENCES outlets(id),
  merchant_id uuid,
  status text NOT NULL CHECK (status IN ('available','unavailable','temporarily_unavailable','scheduled')),
  source text NOT NULL CHECK (source IN ('admin_recorded','merchant_confirmed','integration')),
  updated_by text NOT NULL,
  note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE availability_records ADD COLUMN IF NOT EXISTS merchant_id uuid;
UPDATE availability_records a SET merchant_id=p.merchant_id FROM products p WHERE p.id=a.product_id AND a.merchant_id IS NULL;
ALTER TABLE availability_records ALTER COLUMN merchant_id SET NOT NULL;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='availability_product_merchant_fk') THEN
    ALTER TABLE availability_records ADD CONSTRAINT availability_product_merchant_fk FOREIGN KEY (product_id, merchant_id) REFERENCES products(id, merchant_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='availability_outlet_merchant_fk') THEN
    ALTER TABLE availability_records ADD CONSTRAINT availability_outlet_merchant_fk FOREIGN KEY (outlet_id, merchant_id) REFERENCES outlets(id, merchant_id);
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS activity_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_type text NOT NULL,
  entity_id uuid NOT NULL,
  actor text NOT NULL,
  action text NOT NULL,
  previous_value jsonb,
  new_value jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS deals_public_lookup ON deals(status, approval_status, starts_at, ends_at);
CREATE INDEX IF NOT EXISTS activity_entity_lookup ON activity_logs(entity_type, entity_id, created_at DESC);
CREATE INDEX IF NOT EXISTS outlets_merchant_lookup ON outlets(merchant_id, status);
CREATE INDEX IF NOT EXISTS products_merchant_lookup ON products(merchant_id, status);
CREATE INDEX IF NOT EXISTS variants_product_lookup ON product_variants(product_id, status);
CREATE INDEX IF NOT EXISTS sourcing_merchant_lookup ON sourcing_records(merchant_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS availability_product_outlet_lookup ON availability_records(product_id, outlet_id, created_at DESC);

CREATE OR REPLACE FUNCTION reject_activity_log_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'activity_logs bersifat append-only';
END;
$$;
DROP TRIGGER IF EXISTS activity_logs_no_update ON activity_logs;
CREATE TRIGGER activity_logs_no_update BEFORE UPDATE OR DELETE ON activity_logs
  FOR EACH ROW EXECUTE FUNCTION reject_activity_log_mutation();
