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
    orderStatus: OrderStatus;
    transaction: PaymentTransactionRecord;
    providerEventReference: string;
  }): Promise<"committed" | "duplicate" | "conflict">;
}

export function createMockWebhookSignature(rawBody: string, secret: string): string {
  return createHmac("sha256", secret).update(rawBody).digest("hex");
}

export function verifyMockWebhookSignature(rawBody: string, signature: string, secret: string): boolean {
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
    typeof record.providerEventReference !== "string" || !record.providerEventReference ||
    typeof record.paymentId !== "string" ||
    typeof record.orderId !== "string" ||
    typeof record.providerReference !== "string" ||
    !["paid", "failed", "expired"].includes(String(record.outcome)) ||
    !Number.isSafeInteger(record.amountIdr) ||
    record.currency !== "IDR" ||
    typeof record.occurredAt !== "string" || Number.isNaN(Date.parse(record.occurredAt))
  ) return null;
  return record as unknown as PaymentWebhookEvent;
}

function rejected(error: string): PaymentWebhookResult {
  return { accepted: false, duplicate: false, payment: null, orderStatus: null, error };
}

export async function handleMockPaymentWebhook(
  rawBody: string,
  signature: string,
  secret: string,
  repository: PaymentWebhookRepository,
  now = new Date(),
): Promise<PaymentWebhookResult> {
  if (!verifyMockWebhookSignature(rawBody, signature, secret)) return rejected("Signature mock webhook tidak valid.");
  const event = parseWebhookEvent(rawBody);
  if (!event) return rejected("Payload webhook tidak valid.");
  if (await repository.hasProviderEvent("mock", event.providerEventReference)) {
    return { accepted: true, duplicate: true, payment: null, orderStatus: null, error: null };
  }

  const payment = await repository.findPayment(event.paymentId);
  const order = await repository.findOrder(event.orderId);
  if (!payment || !order) return rejected("Payment atau order tidak ditemukan.");
  if (payment.provider !== "mock") return rejected("Provider tidak cocok.");
  if (order.status !== "pending_payment") return rejected("Order tidak dalam status yang dapat dibayar.");

  const result = applyVerifiedWebhookEvent(payment, order, event, true, now);
  if (!result.accepted || !result.payment || !result.orderStatus) return result;
  if (!canTransitionOrderStatus(order.status, result.orderStatus)) {
    return rejected("Transisi status order tidak diizinkan.");
  }

  const transactionType = {
    paid: "payment_succeeded",
    failed: "payment_failed",
    expired: "payment_expired",
  } as const;
  const transaction = createPaymentTransaction(
    result.payment,
    transactionType[event.outcome],
    now.toISOString(),
    `Event provider mock terverifikasi: ${event.outcome}.`,
    event.providerEventReference,
  );
  const committed = await repository.commitVerifiedEvent({
    payment: result.payment,
    orderId: order.id,
    orderStatus: result.orderStatus,
    transaction,
    providerEventReference: event.providerEventReference,
  });
  if (committed === "duplicate") {
    return { accepted: true, duplicate: true, payment: null, orderStatus: null, error: null };
  }
  if (committed === "conflict") return rejected("Payment berubah saat event diproses; event perlu direkonsiliasi.");
  return result;
}
