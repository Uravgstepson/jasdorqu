import "server-only";
import { randomUUID } from "node:crypto";
import type { Sql, TransactionSql } from "postgres";
import { loadGuestOrderById, loadOrderById } from "../../orders/server/order-service";
import { validateOrderForPayment } from "../payment-validation";
import { createPaymentTransaction } from "../payment-service";
import type {
  PaymentMethod,
  PaymentProvider,
  PaymentProviderId,
  PaymentRecord,
  PaymentStatus,
  PaymentTransactionRecord,
  PaymentTransactionType,
} from "../types";
import type { PaymentWebhookRepository } from "./payment-webhook-handler";

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function toPayment(row: Record<string, unknown>): PaymentRecord {
  const instructions = Array.isArray(row.payment_instructions)
    ? row.payment_instructions.filter((item): item is string => typeof item === "string")
    : [];
  return {
    id: String(row.id),
    orderId: String(row.order_id),
    provider: String(row.provider) as PaymentProviderId,
    providerReference: row.provider_reference === null ? null : String(row.provider_reference),
    amountIdr: Number(row.amount_idr),
    gatewayFeeIdr: Number(row.gateway_fee_idr ?? 0),
    currency: "IDR",
    method: String(row.method) as PaymentMethod,
    status: String(row.status) as PaymentStatus,
    createdAt: new Date(String(row.created_at)).toISOString(),
    expiresAt: new Date(String(row.expires_at)).toISOString(),
    paidAt: row.paid_at ? new Date(String(row.paid_at)).toISOString() : null,
    updatedAt: new Date(String(row.updated_at)).toISOString(),
    refundedAmountIdr: Number(row.refunded_amount_idr ?? 0),
    checkoutUrl: typeof row.checkout_url === "string" ? row.checkout_url : null,
    instructions,
  };
}

function toTransaction(row: Record<string, unknown>): PaymentTransactionRecord {
  return {
    id: String(row.id),
    paymentId: String(row.payment_id),
    orderId: String(row.order_id),
    provider: String(row.provider) as PaymentProviderId,
    providerReference: row.provider_reference === null ? null : String(row.provider_reference),
    providerEventReference: row.provider_event_reference === null ? null : String(row.provider_event_reference),
    type: String(row.event_type) as PaymentTransactionType,
    status: String(row.status) as PaymentStatus,
    amountIdr: Number(row.amount_idr),
    currency: "IDR",
    createdAt: new Date(String(row.created_at)).toISOString(),
    note: String(row.note),
  };
}

const PAYMENT_COLUMNS = `id,order_id,provider,provider_reference,amount_idr,gateway_fee_idr,currency,method,status,
  idempotency_key,created_at,expires_at,paid_at,updated_at,refunded_amount_idr,checkout_url,payment_instructions`;

function isValidProviderIntent(intent: {
  providerReference: string;
  checkoutUrl?: string | null;
  instructions?: string[];
}): boolean {
  if (!intent.providerReference || intent.providerReference.length > 200) return false;
  if (intent.checkoutUrl !== undefined && intent.checkoutUrl !== null) {
    try {
      if (new URL(intent.checkoutUrl).protocol !== "https:") return false;
    } catch {
      return false;
    }
  }
  return intent.instructions === undefined || (
    intent.instructions.length <= 10 &&
    intent.instructions.every((instruction) => typeof instruction === "string" && instruction.length <= 500)
  );
}

export async function createPersistentPaymentAttempt(
  sql: Sql,
  guestSessionId: string,
  orderId: string,
  idempotencyKey: string,
  method: PaymentMethod,
  provider: PaymentProvider,
  now = new Date(),
): Promise<{ payment: PaymentRecord; transaction: PaymentTransactionRecord | null; reused: boolean }> {
  if (!isUuid(orderId) || !isUuid(idempotencyKey)) throw new Error("INVALID_PAYMENT_REQUEST");

  return sql.begin(async (tx) => {
    const lockedOrder = await tx`
      SELECT id FROM orders
      WHERE id=${orderId}::uuid AND guest_session_id=${guestSessionId}::uuid
      FOR UPDATE`;
    if (!lockedOrder.length) throw new Error("ORDER_NOT_FOUND");
    const order = await loadGuestOrderById(tx, orderId, guestSessionId);
    if (!order) throw new Error("ORDER_NOT_FOUND");
    const validationErrors = validateOrderForPayment(order, now);
    if (validationErrors.length) throw new Error("ORDER_NOT_PAYABLE");

    const existingRows = await tx`
      SELECT ${tx.unsafe(PAYMENT_COLUMNS)} FROM payment_records WHERE order_id=${orderId}::uuid FOR UPDATE`;
    let payment: PaymentRecord;
    let transaction: PaymentTransactionRecord | null = null;
    let reused = false;

    if (existingRows.length) {
      payment = toPayment(existingRows[0]);
      if (String(existingRows[0].idempotency_key) !== idempotencyKey) throw new Error("PAYMENT_IDEMPOTENCY_CONFLICT");
      if (payment.method !== method || payment.provider !== provider.id) throw new Error("PAYMENT_IDEMPOTENCY_CONFLICT");
      if (payment.status !== "pending" || Date.parse(payment.expiresAt) <= now.getTime()) {
        throw new Error("PAYMENT_NOT_RETRYABLE");
      }
      reused = true;
      if (payment.providerReference) return { payment, transaction, reused };
    } else {
      const id = randomUUID();
      const expiry = new Date(Math.min(
        now.getTime() + 30 * 60_000,
        Date.parse(order.expiresAt),
      )).toISOString();
      const rows = await tx`
        INSERT INTO payment_records (id,order_id,provider,idempotency_key,amount_idr,currency,method,status,expires_at)
        VALUES (${id}::uuid,${orderId}::uuid,${provider.id},${idempotencyKey}::uuid,${order.grandTotalIdr},'IDR',${method},'pending',${expiry}::timestamptz)
        RETURNING ${tx.unsafe(PAYMENT_COLUMNS)}`;
      payment = toPayment(rows[0]);
    }

    const intent = await provider.createIntent({
      paymentId: payment.id,
      orderId,
      amountIdr: payment.amountIdr,
      idempotencyKey,
      method,
      expiresAt: payment.expiresAt,
    });
    if (!isValidProviderIntent(intent)) throw new Error("INVALID_PROVIDER_RESPONSE");
    const updatedRows = await tx`
      UPDATE payment_records SET provider_reference=${intent.providerReference},
        checkout_url=${intent.checkoutUrl ?? null},
        payment_instructions=${JSON.stringify(intent.instructions ?? [])}::jsonb,
        updated_at=now()
      WHERE id=${payment.id}::uuid AND provider_reference IS NULL
      RETURNING ${tx.unsafe(PAYMENT_COLUMNS)}`;
    if (updatedRows.length) {
      payment = toPayment(updatedRows[0]);
    } else {
      const [current] = await tx`
        SELECT ${tx.unsafe(PAYMENT_COLUMNS)} FROM payment_records WHERE id=${payment.id}::uuid`;
      if (!current) throw new Error("PAYMENT_PERSISTENCE_FAILED");
      payment = toPayment(current);
    }
    if (!reused) {
      transaction = createPaymentTransaction(
        payment,
        "payment_initiated",
        now.toISOString(),
        provider.id === "mock"
          ? "Mock payment dibuat; tidak menyediakan instruksi pembayaran atau memproses uang."
          : "Payment intent dibuat oleh provider.",
      );
      await tx`
        INSERT INTO payment_transactions
          (id,payment_id,provider,provider_reference,provider_event_reference,event_type,status,amount_idr,currency,created_at,note)
        VALUES
          (${transaction.id}::uuid,${payment.id}::uuid,${provider.id},${payment.providerReference},NULL,
           ${transaction.type},${payment.status},${payment.amountIdr},'IDR',
           ${transaction.createdAt}::timestamptz,${transaction.note})`;
    }
    return { payment, transaction, reused };
  });
}

export async function loadGuestPayment(
  sql: Sql,
  guestSessionId: string,
  orderId: string,
): Promise<{ payment: PaymentRecord | null; transactions: PaymentTransactionRecord[]; orderStatus: string | null }> {
  const orders = await sql`
    SELECT status FROM orders WHERE id=${orderId}::uuid AND guest_session_id=${guestSessionId}::uuid`;
  if (!orders.length) return { payment: null, transactions: [], orderStatus: null };
  await sql.begin(async (tx) => {
    const expired = await tx`
      UPDATE payment_records SET status='expired',updated_at=now()
      WHERE order_id=${orderId}::uuid AND status='pending' AND expires_at<=now()
      RETURNING id,provider,provider_reference,amount_idr`;
    for (const row of expired) {
      await tx`
        INSERT INTO payment_transactions
          (id,payment_id,provider,provider_reference,provider_event_reference,event_type,status,amount_idr,currency,note)
        VALUES
          (${randomUUID()}::uuid,${String(row.id)}::uuid,${String(row.provider)},${row.provider_reference},
           NULL,'payment_expired','expired',${Number(row.amount_idr)},'IDR','Payment expired by trusted server clock.')`;
    }
    if (expired.length) {
      await tx`
        UPDATE orders SET status='expired'
        WHERE id=${orderId}::uuid AND status='pending_payment' AND expires_at<=now()`;
    }
  });
  const rows = await sql`
    SELECT p.${sql.unsafe(PAYMENT_COLUMNS.split(",").join(",p."))},o.status AS order_status
    FROM payment_records p JOIN orders o ON o.id=p.order_id
    WHERE p.order_id=${orderId}::uuid AND o.guest_session_id=${guestSessionId}::uuid`;
  if (!rows.length) return { payment: null, transactions: [], orderStatus: String(orders[0].status) };
  const transactionRows = await sql`
    SELECT t.* FROM payment_transactions t WHERE t.payment_id=${String(rows[0].id)}::uuid
    ORDER BY t.created_at DESC,t.id DESC`;
  return {
    payment: toPayment(rows[0]),
    transactions: transactionRows.map(toTransaction),
    orderStatus: String(rows[0].order_status),
  };
}

class PaymentWebhookConflict extends Error {}

export function createDatabasePaymentWebhookRepository(sql: Sql): PaymentWebhookRepository {
  return {
    async findPayment(paymentId) {
      if (!isUuid(paymentId)) return null;
      const rows = await sql`SELECT ${sql.unsafe(PAYMENT_COLUMNS)} FROM payment_records WHERE id=${paymentId}::uuid`;
      return rows[0] ? toPayment(rows[0]) : null;
    },
    async findOrder(orderId) {
      if (!isUuid(orderId)) return null;
      return loadOrderById(sql, orderId);
    },
    async hasProviderEvent(provider, eventReference) {
      const rows = await sql`
        SELECT 1 FROM payment_webhook_events
        WHERE provider=${provider} AND provider_event_reference=${eventReference} LIMIT 1`;
      return rows.length > 0;
    },
    async commitVerifiedEvent(input) {
      try {
        return await sql.begin(async (tx: TransactionSql) => {
          const eventRows = await tx`
            INSERT INTO payment_webhook_events
              (provider,provider_event_reference,payment_id,order_id,outcome,amount_idr,currency,accepted)
            VALUES
              (${input.payment.provider},${input.providerEventReference},${input.payment.id}::uuid,
               ${input.orderId}::uuid,${input.payment.status},${input.transaction.amountIdr},'IDR',true)
            ON CONFLICT (provider,provider_event_reference) DO NOTHING
            RETURNING id`;
          if (!eventRows.length) return "duplicate" as const;

          const payments = await tx`
            SELECT ${tx.unsafe(PAYMENT_COLUMNS)} FROM payment_records
            WHERE id=${input.payment.id}::uuid FOR UPDATE`;
          const orders = await tx`
            SELECT id,status FROM orders WHERE id=${input.orderId}::uuid FOR UPDATE`;
          if (!payments.length || !orders.length) throw new PaymentWebhookConflict();
          const current = toPayment(payments[0]);
          const currentOrderStatus = String(orders[0].status);
          const pendingTransition = ["paid", "failed", "expired", "cancelled"].includes(input.payment.status);
          const allowedCurrentStatuses = pendingTransition
            ? ["pending"]
            : ["paid", "refund_pending", "partially_refunded"];
          if (!allowedCurrentStatuses.includes(current.status)) throw new PaymentWebhookConflict();

          const updated = await tx`
            UPDATE payment_records SET status=${input.payment.status},
              paid_at=${input.payment.paidAt}::timestamptz,
              refunded_amount_idr=${input.payment.refundedAmountIdr},
              updated_at=${input.payment.updatedAt}::timestamptz
            WHERE id=${input.payment.id}::uuid AND status=${current.status}
            RETURNING id`;
          if (!updated.length) throw new PaymentWebhookConflict();
          const isRefundEvent = ["refund_pending", "refunded", "partially_refunded"].includes(input.payment.status);
          if (isRefundEvent) {
            if (!input.refundReference || input.transaction.amountIdr <= 0) throw new PaymentWebhookConflict();
            if (input.payment.status === "refund_pending") {
              const insertedRefund = await tx`
                INSERT INTO payment_refunds
                  (payment_id,provider,provider_reference,amount_idr,currency,status,reason)
                VALUES
                  (${input.payment.id}::uuid,${input.payment.provider},${input.refundReference},
                   ${input.transaction.amountIdr},'IDR','pending','Provider reported refund pending')
                ON CONFLICT (provider,provider_reference) DO NOTHING
                RETURNING id`;
              if (!insertedRefund.length) throw new PaymentWebhookConflict();
            } else {
              const completedRefund = await tx`
                UPDATE payment_refunds SET status='succeeded',updated_at=now()
                WHERE payment_id=${input.payment.id}::uuid AND provider=${input.payment.provider}
                  AND provider_reference=${input.refundReference} AND amount_idr=${input.transaction.amountIdr}
                  AND status='pending'
                RETURNING id`;
              if (!completedRefund.length) {
                const insertedRefund = await tx`
                  INSERT INTO payment_refunds
                    (payment_id,provider,provider_reference,amount_idr,currency,status,reason)
                  VALUES
                    (${input.payment.id}::uuid,${input.payment.provider},${input.refundReference},
                     ${input.transaction.amountIdr},'IDR','succeeded','Provider confirmed refund')
                  ON CONFLICT (provider,provider_reference) DO NOTHING
                  RETURNING id`;
                if (!insertedRefund.length) throw new PaymentWebhookConflict();
              }
            }
          }
          if (input.orderStatus) {
            const orderUpdate = await tx`
              UPDATE orders SET status=${input.orderStatus}
              WHERE id=${input.orderId}::uuid AND status=${currentOrderStatus}
              RETURNING id`;
            if (!orderUpdate.length) throw new PaymentWebhookConflict();
          }
          await tx`
            INSERT INTO payment_transactions
              (id,payment_id,provider,provider_reference,provider_event_reference,event_type,status,amount_idr,currency,created_at,note)
            VALUES
              (${input.transaction.id}::uuid,${input.transaction.paymentId}::uuid,${input.transaction.provider},
               ${input.transaction.providerReference},${input.providerEventReference},${input.transaction.type},
               ${input.transaction.status},${input.transaction.amountIdr},'IDR',
               ${input.transaction.createdAt}::timestamptz,${input.transaction.note})`;
          return "committed" as const;
        });
      } catch (error) {
        if (error instanceof PaymentWebhookConflict) return "conflict";
        throw error;
      }
    },
  };
}
