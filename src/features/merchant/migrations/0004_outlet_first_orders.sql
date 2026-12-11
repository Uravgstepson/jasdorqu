-- Outlet-first customer ordering and combined-payment accounting foundations.
ALTER TABLE outlets ADD COLUMN IF NOT EXISTS accepts_orders boolean NOT NULL DEFAULT true;

CREATE TABLE IF NOT EXISTS customers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  guest_session_id uuid NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO customers (guest_session_id)
SELECT DISTINCT guest_session_id FROM orders
ON CONFLICT (guest_session_id) DO NOTHING;

ALTER TABLE orders ADD COLUMN IF NOT EXISTS customer_id uuid;
UPDATE orders o SET customer_id=c.id
FROM customers c WHERE c.guest_session_id=o.guest_session_id AND o.customer_id IS NULL;
ALTER TABLE orders ALTER COLUMN customer_id SET NOT NULL;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='orders_customer_id_fkey') THEN
    ALTER TABLE orders ADD CONSTRAINT orders_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE RESTRICT;
  END IF;
END $$;

ALTER TABLE orders ADD COLUMN IF NOT EXISTS merchant_goods_amount_idr bigint;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS service_fee_idr bigint NOT NULL DEFAULT 0 CHECK (service_fee_idr >= 0);
ALTER TABLE orders ADD COLUMN IF NOT EXISTS additional_fee_idr bigint NOT NULL DEFAULT 0 CHECK (additional_fee_idr >= 0);
ALTER TABLE orders ADD COLUMN IF NOT EXISTS total_amount_idr bigint;
UPDATE orders SET merchant_goods_amount_idr=grand_total_idr WHERE merchant_goods_amount_idr IS NULL;
UPDATE orders SET total_amount_idr=grand_total_idr WHERE total_amount_idr IS NULL;
ALTER TABLE orders ALTER COLUMN merchant_goods_amount_idr SET NOT NULL;
ALTER TABLE orders ALTER COLUMN merchant_goods_amount_idr SET DEFAULT 0;
ALTER TABLE orders ALTER COLUMN total_amount_idr SET NOT NULL;
ALTER TABLE orders ALTER COLUMN total_amount_idr SET DEFAULT 0;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='orders_combined_amounts_check') THEN
    ALTER TABLE orders ADD CONSTRAINT orders_combined_amounts_check CHECK (
      merchant_goods_amount_idr >= 0 AND service_fee_idr >= 0 AND additional_fee_idr >= 0 AND
      total_amount_idr = merchant_goods_amount_idr + service_fee_idr + additional_fee_idr AND
      grand_total_idr = total_amount_idr
    );
  END IF;
END $$;

ALTER TABLE payment_records ADD COLUMN IF NOT EXISTS gateway_fee_idr bigint NOT NULL DEFAULT 0 CHECK (gateway_fee_idr >= 0);

CREATE TABLE IF NOT EXISTS payment_refunds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id uuid NOT NULL REFERENCES payment_records(id) ON DELETE RESTRICT,
  provider_reference text,
  amount_idr bigint NOT NULL CHECK (amount_idr > 0),
  currency text NOT NULL DEFAULT 'IDR' CHECK (currency='IDR'),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','succeeded','failed','cancelled')),
  reason text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider_reference)
);

CREATE TABLE IF NOT EXISTS merchant_settlements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL UNIQUE REFERENCES orders(id) ON DELETE RESTRICT,
  merchant_id uuid NOT NULL REFERENCES merchants(id) ON DELETE RESTRICT,
  merchant_goods_amount_idr bigint NOT NULL CHECK (merchant_goods_amount_idr >= 0),
  jasdorqu_service_fee_idr bigint NOT NULL DEFAULT 0 CHECK (jasdorqu_service_fee_idr >= 0),
  additional_fee_idr bigint NOT NULL DEFAULT 0 CHECK (additional_fee_idr >= 0),
  payment_gateway_fee_idr bigint NOT NULL DEFAULT 0 CHECK (payment_gateway_fee_idr >= 0),
  net_settlement_idr bigint NOT NULL CHECK (net_settlement_idr >= 0),
  currency text NOT NULL DEFAULT 'IDR' CHECK (currency='IDR'),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','ready','settled','failed','held')),
  provider_reference text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  settled_at timestamptz
);

CREATE INDEX IF NOT EXISTS customers_guest_session_lookup ON customers(guest_session_id);
CREATE INDEX IF NOT EXISTS payment_refunds_payment_lookup ON payment_refunds(payment_id, created_at DESC);
CREATE INDEX IF NOT EXISTS merchant_settlements_merchant_lookup ON merchant_settlements(merchant_id, created_at DESC);

CREATE OR REPLACE FUNCTION enforce_order_snapshot_immutability() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF ROW(
    NEW.id, NEW.order_number, NEW.guest_session_id, NEW.customer_id, NEW.idempotency_key,
    NEW.request_fingerprint, NEW.outlet_id, NEW.outlet_name_snapshot, NEW.merchant_name_snapshot,
    NEW.subtotal_idr, NEW.discount_total_idr, NEW.grand_total_idr, NEW.merchant_goods_amount_idr,
    NEW.service_fee_idr, NEW.additional_fee_idr, NEW.total_amount_idr, NEW.currency,
    NEW.customer_name_snapshot, NEW.customer_phone_snapshot, NEW.created_at
  ) IS DISTINCT FROM ROW(
    OLD.id, OLD.order_number, OLD.guest_session_id, OLD.customer_id, OLD.idempotency_key,
    OLD.request_fingerprint, OLD.outlet_id, OLD.outlet_name_snapshot, OLD.merchant_name_snapshot,
    OLD.subtotal_idr, OLD.discount_total_idr, OLD.grand_total_idr, OLD.merchant_goods_amount_idr,
    OLD.service_fee_idr, OLD.additional_fee_idr, OLD.total_amount_idr, OLD.currency,
    OLD.customer_name_snapshot, OLD.customer_phone_snapshot, OLD.created_at
  ) THEN
    RAISE EXCEPTION 'order and financial snapshots are immutable';
  END IF;
  RETURN NEW;
END;
$$;
