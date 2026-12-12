import { createHmac, timingSafeEqual } from "node:crypto";
import { canTransitionOrderStatus } from "../../orders/order-service";
import type { Order, OrderStatus } from "../../orders/types";
import { applyVerifiedWebhookEvent, createPaymentTransaction } from "../payment-service";
import type {
  PaymentProviderId,
  PaymentRecord,
  PaymentTransactionRecord,
  PaymentWebhookEvent,
  PaymentWebhookResult,
} from "../types";

export interface PaymentWebhookRepository {
  findPayment(paymentId: string): Promise<PaymentRecord | null>;
  findOrder(orderId: string): Promise<Order | null>;
  hasProviderEvent(provider: PaymentProviderId, eventReference: string): Promise<boolean>;
  /** Must atomically persist payment, order status, and the unique provider event. */
  commitVerifiedEvent(input: {
    payment: PaymentRecord;
    orderId: string;
    orderStatus: OrderStatus | null;
    transaction: PaymentTransactionRecord;
    providerEventReference: string;
    refundReference: string | null;
  }): Promise<"committed" | "duplicate" | "conflict">;
}

export function createMockWebhookSignature(rawBody: string, secret: string): string {
  return createHmac("sha256", secret).update(rawBody).digest("hex");
}

export function verifyMockWebhookSignature(rawBody: string, signature: string, secret: string): boolean {
  if (!/^[0-9a-f]{64}$/i.test(signature)) return false;
  const expected = Buffer.from(createMockWebhookSignature(rawBody, secret), "hex");
  const supplied = Buffer.from(signature, "hex");
  return expected.length === supplied.length && timingSafeEqual(expected, supplied);
}

function parseWebhookEvent(rawBody: string): PaymentWebhookEvent | null {
  let value: unknown;
  try { value = JSON.parse(rawBody); } catch { return null; }
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (
    typeof record.providerEventReference !== "string" || !record.providerEventReference || record.providerEventReference.length > 200 ||
    typeof record.paymentId !== "string" || record.paymentId.length > 64 ||
    typeof record.orderId !== "string" || record.orderId.length > 64 ||
    typeof record.providerReference !== "string" || record.providerReference.length > 200 ||
    !["paid", "failed", "expired", "cancelled", "refund_pending", "refunded"].includes(String(record.outcome)) ||
    !Number.isSafeInteger(record.amountIdr) ||
    (record.refundAmountIdr !== undefined && (!Number.isSafeInteger(record.refundAmountIdr) || Number(record.refundAmountIdr) <= 0)) ||
    (["refund_pending", "refunded"].includes(String(record.outcome)) &&
      (typeof record.refundReference !== "string" || !record.refundReference || record.refundReference.length > 200 ||
        !Number.isSafeInteger(record.refundAmountIdr) || Number(record.refundAmountIdr) <= 0)) ||
    record.currency !== "IDR" ||
    typeof record.occurredAt !== "string" || record.occurredAt.length > 64 || Number.isNaN(Date.parse(record.occurredAt))
  ) return null;
  return record as unknown as PaymentWebhookEvent;
}

function rejected(error: string): PaymentWebhookResult {
  console.warn(JSON.stringify({ event: "payment_webhook_rejected", provider: "mock", reason: error }));
  return { accepted: false, duplicate: false, payment: null, orderStatus: null, error };
}

export async function handleMockPaymentWebhook(
  rawBody: string,
  signature: string,
  secret: string,
  repository: PaymentWebhookRepository,
  now = new Date(),
): Promise<PaymentWebhookResult> {
  if (!verifyMockWebhookSignature(rawBody, signature, secret)) {
    return rejected("Signature mock webhook tidak valid.");
  }
  const event = parseWebhookEvent(rawBody);
  if (!event) {
    return rejected("Payload webhook tidak valid.");
  }
  if (await repository.hasProviderEvent("mock", event.providerEventReference)) {
    return { accepted: true, duplicate: true, payment: null, orderStatus: null, error: null };
  }

  const payment = await repository.findPayment(event.paymentId);
  const order = await repository.findOrder(event.orderId);
  if (!payment || !order) return rejected("Payment atau order tidak ditemukan.");
  if (payment.provider !== "mock") return rejected("Provider tidak cocok.");
  const isRefundEvent = event.outcome === "refund_pending" || event.outcome === "refunded";
  const isPaymentOutcome = ["paid", "failed", "expired", "cancelled"].includes(event.outcome);
  if (
    (isRefundEvent && order.status !== "paid") ||
    (event.outcome === "paid" && order.status !== "pending_payment") ||
    (isPaymentOutcome && event.outcome !== "paid" && !["pending_payment", "expired", "cancelled"].includes(order.status))
  ) {
    return rejected("Order tidak dalam status yang dapat diproses oleh event ini.");
  }

  const rawResult = applyVerifiedWebhookEvent(payment, order, event, true, now);
  const result = isPaymentOutcome && order.status !== "pending_payment" && rawResult.accepted
    ? { ...rawResult, orderStatus: null }
    : rawResult;
  if (!result.accepted || !result.payment) return result;
  if (result.orderStatus && !canTransitionOrderStatus(order.status, result.orderStatus)) {
    return rejected("Transisi status order tidak diizinkan.");
  }

  const transactionType: Record<PaymentWebhookEvent["outcome"], "payment_succeeded" | "payment_failed" | "payment_expired" | "refund" | "partial_refund"> = {
    paid: "payment_succeeded",
    failed: "payment_failed",
    expired: "payment_expired",
    cancelled: "payment_failed",
    refund_pending: "refund",
    refunded: result.payment.status === "partially_refunded" ? "partial_refund" : "refund",
  };
  const transaction = createPaymentTransaction(
    result.payment,
    transactionType[event.outcome],
    now.toISOString(),
    `Event provider mock terverifikasi: ${event.outcome}.`,
    event.providerEventReference,
  );
  if (isRefundEvent) transaction.amountIdr = event.refundAmountIdr ?? 0;
  const committed = await repository.commitVerifiedEvent({
    payment: result.payment,
    orderId: order.id,
    orderStatus: result.orderStatus,
    transaction,
    providerEventReference: event.providerEventReference,
    refundReference: isRefundEvent ? event.refundReference ?? null : null,
  });
  if (committed === "duplicate") {
    return { accepted: true, duplicate: true, payment: null, orderStatus: null, error: null };
  }
  if (committed === "conflict") return rejected("Payment berubah saat event diproses; event perlu direkonsiliasi.");
  return result;
}
