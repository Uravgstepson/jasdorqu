-- Protect persisted customer/order snapshots from accidental edits.
CREATE OR REPLACE FUNCTION reject_order_item_delete() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'order_items snapshots cannot be deleted';
END;
$$;

DROP TRIGGER IF EXISTS order_items_no_mutation ON order_items;
CREATE TRIGGER order_items_no_delete ON order_items
  FOR EACH ROW EXECUTE FUNCTION reject_order_item_delete();

CREATE OR REPLACE FUNCTION enforce_order_item_snapshot_immutability() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF ROW(
    NEW.id, NEW.order_id, NEW.product_id_snapshot, NEW.variant_id_snapshot,
    NEW.deal_id_snapshot, NEW.deal_name_snapshot, NEW.product_name_snapshot,
    NEW.variant_name_snapshot, NEW.quantity, NEW.unit_price_snapshot_idr,
    NEW.reference_price_snapshot_idr, NEW.line_total_snapshot_idr,
    NEW.reference_total_snapshot_idr, NEW.created_at
  ) IS DISTINCT FROM ROW(
    OLD.id, OLD.order_id, OLD.product_id_snapshot, OLD.variant_id_snapshot,
    OLD.deal_id_snapshot, OLD.deal_name_snapshot, OLD.product_name_snapshot,
    OLD.variant_name_snapshot, OLD.quantity, OLD.unit_price_snapshot_idr,
    OLD.reference_price_snapshot_idr, OLD.line_total_snapshot_idr,
    OLD.reference_total_snapshot_idr, OLD.created_at
  ) THEN
    RAISE EXCEPTION 'order_items snapshots are immutable';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS order_items_snapshot_immutability_guard ON order_items;
CREATE TRIGGER order_items_snapshot_immutability_guard BEFORE UPDATE ON order_items
  FOR EACH ROW EXECUTE FUNCTION enforce_order_item_snapshot_immutability();

CREATE OR REPLACE FUNCTION enforce_order_snapshot_immutability() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF ROW(
    NEW.id, NEW.order_number, NEW.guest_session_id, NEW.idempotency_key, NEW.request_fingerprint,
    NEW.outlet_id, NEW.outlet_name_snapshot, NEW.merchant_name_snapshot,
    NEW.subtotal_idr, NEW.discount_total_idr, NEW.grand_total_idr, NEW.currency,
    NEW.customer_name_snapshot, NEW.customer_phone_snapshot, NEW.created_at
  ) IS DISTINCT FROM ROW(
    OLD.id, OLD.order_number, OLD.guest_session_id, OLD.idempotency_key, OLD.request_fingerprint,
    OLD.outlet_id, OLD.outlet_name_snapshot, OLD.merchant_name_snapshot,
    OLD.subtotal_idr, OLD.discount_total_idr, OLD.grand_total_idr, OLD.currency,
    OLD.customer_name_snapshot, OLD.customer_phone_snapshot, OLD.created_at
  ) THEN
    RAISE EXCEPTION 'snapshot order bersifat immutable';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS orders_snapshot_immutability_guard ON orders;
CREATE TRIGGER orders_snapshot_immutability_guard BEFORE UPDATE ON orders
  FOR EACH ROW EXECUTE FUNCTION enforce_order_snapshot_immutability();
