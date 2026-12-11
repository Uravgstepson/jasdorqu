-- JasdorQU Stage 7C: server-owned guest orders, snapshots, and payment foundation.
CREATE TABLE IF NOT EXISTS orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_number text NOT NULL UNIQUE,
  guest_session_id uuid NOT NULL,
  idempotency_key uuid NOT NULL,
  request_fingerprint text NOT NULL,
  outlet_id uuid NOT NULL REFERENCES outlets(id),
  outlet_name_snapshot text NOT NULL,
  merchant_name_snapshot text NOT NULL,
  status text NOT NULL DEFAULT 'pending_payment'
    CHECK (status IN ('pending_payment','paid','payment_failed','expired','cancelled')),
  subtotal_idr bigint NOT NULL CHECK (subtotal_idr >= 0),
  discount_total_idr bigint NOT NULL CHECK (discount_total_idr >= 0),
  grand_total_idr bigint NOT NULL CHECK (grand_total_idr >= 0),
  currency text NOT NULL DEFAULT 'IDR' CHECK (currency='IDR'),
  customer_name_snapshot text NOT NULL,
  customer_phone_snapshot text,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (guest_session_id, idempotency_key)
);

CREATE TABLE IF NOT EXISTS order_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
  product_id uuid REFERENCES products(id) ON DELETE SET NULL,
  product_id_snapshot uuid NOT NULL,
  variant_id uuid REFERENCES product_variants(id) ON DELETE SET NULL,
  variant_id_snapshot uuid,
  deal_id_snapshot uuid NOT NULL,
  deal_name_snapshot text NOT NULL,
  product_name_snapshot text NOT NULL,
  variant_name_snapshot text,
  quantity integer NOT NULL CHECK (quantity BETWEEN 1 AND 99),
  unit_price_snapshot_idr integer NOT NULL CHECK (unit_price_snapshot_idr >= 0),
  reference_price_snapshot_idr integer NOT NULL CHECK (reference_price_snapshot_idr >= 0),
  line_total_snapshot_idr bigint NOT NULL CHECK (line_total_snapshot_idr >= 0),
  reference_total_snapshot_idr bigint NOT NULL CHECK (reference_total_snapshot_idr >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (line_total_snapshot_idr = unit_price_snapshot_idr::bigint * quantity),
  CHECK (reference_total_snapshot_idr = reference_price_snapshot_idr::bigint * quantity)
);

CREATE TABLE IF NOT EXISTS order_status_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
  previous_status text,
  new_status text NOT NULL CHECK (new_status IN ('pending_payment','paid','payment_failed','expired','cancelled')),
  actor_type text NOT NULL CHECK (actor_type IN ('guest','system','payment_provider','admin')),
  actor_id text,
  reason text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION reject_order_history_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'order_status_history bersifat append-only';
END;
$$;
DROP TRIGGER IF EXISTS order_status_history_no_mutation ON order_status_history;
CREATE TRIGGER order_status_history_no_mutation BEFORE UPDATE OR DELETE ON order_status_history
  FOR EACH ROW EXECUTE FUNCTION reject_order_history_mutation();

CREATE OR REPLACE FUNCTION enforce_order_status_transition() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF OLD.status <> 'pending_payment' OR NEW.status NOT IN ('paid','payment_failed','expired','cancelled') THEN
      RAISE EXCEPTION 'transisi status order tidak diizinkan';
    END IF;
    INSERT INTO order_status_history (order_id,previous_status,new_status,actor_type,reason)
      VALUES (OLD.id,OLD.status,NEW.status,'system','status transition');
  END IF;
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS orders_status_transition_guard ON orders;
CREATE TRIGGER orders_status_transition_guard BEFORE UPDATE ON orders
  FOR EACH ROW EXECUTE FUNCTION enforce_order_status_transition();

CREATE TABLE IF NOT EXISTS payment_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
  provider text NOT NULL CHECK (provider IN ('mock','midtrans','xendit')),
  provider_reference text,
  amount_idr bigint NOT NULL CHECK (amount_idr >= 0),
  currency text NOT NULL DEFAULT 'IDR' CHECK (currency='IDR'),
  method text NOT NULL CHECK (method IN ('qris','virtual_account','ewallet')),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','paid','failed','expired','refunded','partially_refunded')),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  paid_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider, provider_reference)
);

CREATE TABLE IF NOT EXISTS payment_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id uuid NOT NULL REFERENCES payment_records(id) ON DELETE RESTRICT,
  provider text NOT NULL CHECK (provider IN ('mock','midtrans','xendit')),
  provider_reference text,
  provider_event_reference text,
  event_type text NOT NULL CHECK (event_type IN ('payment_initiated','payment_succeeded','payment_failed','payment_expired','refund','partial_refund','webhook_rejected')),
  status text NOT NULL CHECK (status IN ('pending','paid','failed','expired','refunded','partially_refunded')),
  amount_idr bigint NOT NULL CHECK (amount_idr >= 0),
  currency text NOT NULL DEFAULT 'IDR' CHECK (currency='IDR'),
  created_at timestamptz NOT NULL DEFAULT now(),
  note text NOT NULL DEFAULT '',
  UNIQUE (provider, provider_event_reference)
);

CREATE OR REPLACE FUNCTION reject_payment_transaction_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'payment_transactions bersifat append-only';
END;
$$;
DROP TRIGGER IF EXISTS payment_transactions_no_mutation ON payment_transactions;
CREATE TRIGGER payment_transactions_no_mutation BEFORE UPDATE OR DELETE ON payment_transactions
  FOR EACH ROW EXECUTE FUNCTION reject_payment_transaction_mutation();

CREATE INDEX IF NOT EXISTS orders_guest_history ON orders(guest_session_id, created_at DESC);
CREATE INDEX IF NOT EXISTS orders_expiration_lookup ON orders(status, expires_at);
CREATE INDEX IF NOT EXISTS order_items_order_lookup ON order_items(order_id, created_at);
CREATE INDEX IF NOT EXISTS order_status_history_lookup ON order_status_history(order_id, created_at DESC);
CREATE INDEX IF NOT EXISTS payment_records_order_lookup ON payment_records(order_id, created_at DESC);
CREATE INDEX IF NOT EXISTS payment_transactions_payment_lookup ON payment_transactions(payment_id, created_at DESC);
