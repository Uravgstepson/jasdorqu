-- Server-owned payment attempts, provider idempotency, and webhook audit trail.
ALTER TABLE payment_records
  ADD COLUMN IF NOT EXISTS idempotency_key uuid,
  ADD COLUMN IF NOT EXISTS refunded_amount_idr bigint NOT NULL DEFAULT 0 CHECK (refunded_amount_idr >= 0),
  ADD COLUMN IF NOT EXISTS checkout_url text,
  ADD COLUMN IF NOT EXISTS payment_instructions jsonb NOT NULL DEFAULT '[]'::jsonb;

UPDATE payment_records SET idempotency_key=gen_random_uuid() WHERE idempotency_key IS NULL;
ALTER TABLE payment_records ALTER COLUMN idempotency_key SET NOT NULL;
ALTER TABLE payment_records DROP CONSTRAINT IF EXISTS payment_records_refunded_amount_idr_check;
ALTER TABLE payment_records DROP CONSTRAINT IF EXISTS payment_records_refund_amount_limit_check;
ALTER TABLE payment_records ADD CONSTRAINT payment_records_refund_amount_limit_check
  CHECK (refunded_amount_idr >= 0 AND refunded_amount_idr <= amount_idr);

ALTER TABLE payment_records DROP CONSTRAINT IF EXISTS payment_records_provider_check;
ALTER TABLE payment_records ADD CONSTRAINT payment_records_provider_check
  CHECK (provider IN ('mock','doku','midtrans','xendit'));
ALTER TABLE payment_records DROP CONSTRAINT IF EXISTS payment_records_status_check;
ALTER TABLE payment_records ADD CONSTRAINT payment_records_status_check
  CHECK (status IN ('pending','paid','failed','expired','cancelled','refund_pending','refunded','partially_refunded'));

ALTER TABLE payment_transactions DROP CONSTRAINT IF EXISTS payment_transactions_provider_check;
ALTER TABLE payment_transactions ADD CONSTRAINT payment_transactions_provider_check
  CHECK (provider IN ('mock','doku','midtrans','xendit'));
ALTER TABLE payment_transactions DROP CONSTRAINT IF EXISTS payment_transactions_status_check;
ALTER TABLE payment_transactions ADD CONSTRAINT payment_transactions_status_check
  CHECK (status IN ('pending','paid','failed','expired','cancelled','refund_pending','refunded','partially_refunded'));

CREATE UNIQUE INDEX IF NOT EXISTS payment_records_order_idempotency_unique
  ON payment_records(order_id, idempotency_key);
CREATE UNIQUE INDEX IF NOT EXISTS payment_records_one_attempt_per_order
  ON payment_records(order_id);

ALTER TABLE payment_refunds ADD COLUMN IF NOT EXISTS provider text NOT NULL DEFAULT 'mock';
ALTER TABLE payment_refunds DROP CONSTRAINT IF EXISTS payment_refunds_provider_reference_key;
CREATE UNIQUE INDEX IF NOT EXISTS payment_refunds_provider_reference_unique
  ON payment_refunds(provider,provider_reference) WHERE provider_reference IS NOT NULL;
ALTER TABLE payment_refunds DROP CONSTRAINT IF EXISTS payment_refunds_provider_check;
ALTER TABLE payment_refunds ADD CONSTRAINT payment_refunds_provider_check
  CHECK (provider IN ('mock','doku','midtrans','xendit'));

CREATE TABLE IF NOT EXISTS payment_webhook_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider text NOT NULL CHECK (provider IN ('mock','doku','midtrans','xendit')),
  provider_event_reference text NOT NULL,
  payment_id uuid REFERENCES payment_records(id) ON DELETE RESTRICT,
  order_id uuid REFERENCES orders(id) ON DELETE RESTRICT,
  outcome text NOT NULL,
  amount_idr bigint,
  currency text,
  accepted boolean NOT NULL,
  rejection_code text,
  received_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider, provider_event_reference)
);

CREATE INDEX IF NOT EXISTS payment_webhook_events_payment_lookup
  ON payment_webhook_events(payment_id, received_at DESC);
