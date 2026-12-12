import type { Order, OrderStatus } from "../orders/types";
import type {
  PaymentIntentInput,
  PaymentMethod,
  PaymentProvider,
  PaymentRecord,
  PaymentStatus,
  PaymentTransactionRecord,
  PaymentTransactionType,
  PaymentWebhookEvent,
  PaymentWebhookResult,
} from "./types";
import { validateOrderForPayment } from "./payment-validation";

export const MOCK_PAYMENT_EXPIRY_MINUTES = 30;

export interface CreatePaymentAttemptResult {
  payment: PaymentRecord | null;
  transaction: PaymentTransactionRecord | null;
  reused: boolean;
  errors: string[];
}

function createId(prefix: string): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
}

export async function createPaymentAttempt(
  order: Order,
  method: PaymentMethod,
  existingPayments: readonly PaymentRecord[],
  provider: PaymentProvider,
  now = new Date(),
): Promise<CreatePaymentAttemptResult> {
  const errors = validateOrderForPayment(order, now);
  if (errors.length > 0) return { payment: null, transaction: null, reused: false, errors };

  const orderAttempts = existingPayments.filter((payment) => payment.orderId === order.id);
  const pending = orderAttempts.find((payment) => payment.status === "pending");
  if (pending) {
    if (Date.parse(pending.expiresAt) > now.getTime()) {
      return { payment: pending, transaction: null, reused: true, errors: [] };
    }
    return {
      payment: null,
      transaction: null,
      reused: false,
      errors: ["Pembayaran ini sudah melewati waktu berlaku dan perlu diperbarui oleh server. Buat order baru untuk mencoba lagi."],
    };
  }
  if (orderAttempts.length > 0) {
    return {
      payment: null,
      transaction: null,
      reused: false,
      errors: ["Order ini sudah memiliki payment attempt. Untuk mencoba lagi, pelanggan harus membuat checkout dan order baru."],
    };
  }

  const id = createId("pay");
  const expiresAt = new Date(now.getTime() + MOCK_PAYMENT_EXPIRY_MINUTES * 60_000).toISOString();
  const intentInput: PaymentIntentInput = {
    paymentId: id,
    orderId: order.id,
    // Amount always comes from the saved order snapshot, never from a UI amount field.
    amountIdr: order.grandTotalIdr,
    idempotencyKey: id,
    method,
    expiresAt,
  };
  const intent = await provider.createIntent(intentInput);
  const timestamp = now.toISOString();
  const payment: PaymentRecord = {
    id,
    orderId: order.id,
    provider: provider.id,
    providerReference: intent.providerReference,
    amountIdr: order.grandTotalIdr,
    gatewayFeeIdr: 0,
    currency: "IDR",
    method,
    status: "pending",
    createdAt: timestamp,
    expiresAt,
    paidAt: null,
    updatedAt: timestamp,
    refundedAmountIdr: 0,
    checkoutUrl: intent.checkoutUrl ?? null,
    instructions: intent.instructions ?? [],
  };
  const transaction = createPaymentTransaction(payment, "payment_initiated", timestamp, "Payment simulasi dibuat; belum ada instruksi pembayaran yang dapat dipakai.");
  return { payment, transaction, reused: false, errors: [] };
}

export function createPaymentTransaction(
  payment: PaymentRecord,
  type: PaymentTransactionType,
  createdAt: string,
  note: string,
  providerEventReference: string | null = null,
): PaymentTransactionRecord {
  return {
    id: createId("txn"),
    paymentId: payment.id,
    orderId: payment.orderId,
    provider: payment.provider,
    providerReference: payment.providerReference,
    providerEventReference,
    type,
    status: payment.status,
    amountIdr: payment.amountIdr,
    currency: payment.currency,
    createdAt,
    note,
  };
}

export function canTransitionPaymentStatus(
  current: PaymentStatus,
  next: PaymentStatus,
  providerVerified = false,
  hasRefundRecord = false,
): boolean {
  if (current === "pending") {
    return providerVerified && ["paid", "failed", "expired", "cancelled"].includes(next);
  }
  if (current === "paid") {
    return providerVerified && hasRefundRecord && ["refund_pending", "refunded", "partially_refunded"].includes(next);
  }
  if (current === "refund_pending") {
    return providerVerified && hasRefundRecord && ["refunded", "partially_refunded", "paid"].includes(next);
  }
  if (current === "partially_refunded") {
    return providerVerified && hasRefundRecord && ["refund_pending", "partially_refunded", "refunded"].includes(next);
  }
  return false;
}

export function applyVerifiedWebhookEvent(
  payment: PaymentRecord,
  order: Order,
  event: PaymentWebhookEvent,
  verified: boolean,
  now = new Date(),
): PaymentWebhookResult {
  const reject = (error: string): PaymentWebhookResult => ({
    accepted: false,
    duplicate: false,
    payment: null,
    orderStatus: null,
    error,
  });
  if (!verified) return reject("Signature webhook tidak valid.");
  if (!["paid", "failed", "expired", "cancelled"].includes(event.outcome) && !["paid", "refund_pending", "refunded", "partially_refunded"].includes(payment.status)) {
    return reject("Status pembayaran tidak mendukung event ini.");
  }
  if (
    event.paymentId !== payment.id ||
    event.orderId !== payment.orderId ||
    event.providerReference !== payment.providerReference
  ) return reject("Payment ID, order ID, atau provider reference tidak cocok.");
  if (event.amountIdr !== payment.amountIdr || event.currency !== payment.currency || event.amountIdr !== order.grandTotalIdr) {
    return reject("Nominal atau currency webhook tidak cocok dengan payment dan order tersimpan.");
  }
  const isRefundEvent = event.outcome === "refund_pending" || event.outcome === "refunded";
  const refundAmountIdr = event.refundAmountIdr ?? 0;
  if (isRefundEvent && (!Number.isSafeInteger(refundAmountIdr) || refundAmountIdr <= 0 || payment.refundedAmountIdr + refundAmountIdr > payment.amountIdr)) {
    return reject("Nominal refund tidak valid atau melebihi pembayaran.");
  }
  if (!isRefundEvent && payment.status !== "pending") return reject("Payment attempt sudah terminal dan tidak dapat diproses ulang.");
  if (isRefundEvent && !["paid", "refund_pending", "partially_refunded"].includes(payment.status)) {
    return reject("Refund hanya dapat diproses untuk pembayaran yang telah berhasil.");
  }
  const occurredAt = Date.parse(event.occurredAt);
  if (Number.isNaN(occurredAt)) return reject("Waktu event provider tidak valid.");
  if (event.outcome === "paid") {
    if (Date.parse(order.expiresAt) <= occurredAt || Date.parse(order.expiresAt) <= now.getTime()) {
      return reject("Order sudah kedaluwarsa dan tidak dapat dibayar.");
    }
    if (occurredAt > Date.parse(payment.expiresAt)) {
      return reject("Pembayaran kedaluwarsa tidak dapat ditandai paid tanpa rekonsiliasi provider.");
    }
  }

  const statusByOutcome: Record<PaymentWebhookEvent["outcome"], PaymentStatus> = {
    paid: "paid", failed: "failed", expired: "expired", cancelled: "cancelled",
    refund_pending: "refund_pending",
    refunded: payment.refundedAmountIdr + refundAmountIdr === payment.amountIdr ? "refunded" : "partially_refunded",
  };
  const nextStatus = statusByOutcome[event.outcome];
  if (!canTransitionPaymentStatus(payment.status, nextStatus, true, isRefundEvent)) {
    return reject("Transisi status pembayaran tidak diizinkan.");
  }

  const updatedAt = now.toISOString();
  const updatedPayment: PaymentRecord = {
    ...payment,
    status: nextStatus,
    paidAt: nextStatus === "paid" ? event.occurredAt : null,
    refundedAmountIdr: event.outcome === "refunded" ? payment.refundedAmountIdr + refundAmountIdr : payment.refundedAmountIdr,
    updatedAt,
  };
  const orderStatusByOutcome: Partial<Record<PaymentWebhookEvent["outcome"], OrderStatus>> = {
    paid: "paid", failed: "payment_failed", expired: "expired", cancelled: "cancelled",
  };
  return {
    accepted: true,
    duplicate: false,
    payment: updatedPayment,
    orderStatus: orderStatusByOutcome[event.outcome] ?? null,
    error: null,
  };
}

/** Called by a trusted server clock/scheduled job only; never by a browser countdown. */
export function expirePendingPayment(payment: PaymentRecord, serverNow: Date): PaymentRecord | null {
  if (payment.status !== "pending" || Date.parse(payment.expiresAt) > serverNow.getTime()) return null;
  return { ...payment, status: "expired", updatedAt: serverNow.toISOString() };
}
