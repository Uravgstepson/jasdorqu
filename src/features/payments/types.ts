import type { OrderStatus } from "../orders/types";

export type PaymentStatus =
  | "pending"
  | "paid"
  | "failed"
  | "expired"
  | "cancelled"
  | "refund_pending"
  | "refunded"
  | "partially_refunded";

export type PaymentMethod = "qris" | "virtual_account" | "ewallet";
export type PaymentProviderId = "mock" | "doku" | "midtrans" | "xendit";
export type PaymentOutcome = "paid" | "failed" | "expired" | "cancelled" | "refund_pending" | "refunded";

export interface PaymentRecord {
  id: string;
  orderId: string;
  provider: PaymentProviderId;
  providerReference: string | null;
  amountIdr: number;
  gatewayFeeIdr: number;
  currency: "IDR";
  method: PaymentMethod;
  status: PaymentStatus;
  createdAt: string;
  expiresAt: string;
  paidAt: string | null;
  updatedAt: string;
  refundedAmountIdr: number;
  checkoutUrl: string | null;
  instructions: string[];
}

export type PaymentTransactionType =
  | "payment_initiated"
  | "payment_succeeded"
  | "payment_failed"
  | "payment_expired"
  | "refund"
  | "partial_refund"
  | "webhook_rejected";

export interface PaymentTransactionRecord {
  id: string;
  paymentId: string;
  orderId: string;
  provider: PaymentProviderId;
  providerReference: string | null;
  providerEventReference: string | null;
  type: PaymentTransactionType;
  status: PaymentStatus;
  amountIdr: number;
  currency: "IDR";
  createdAt: string;
  note: string;
}

export interface PaymentIntentInput {
  paymentId: string;
  orderId: string;
  amountIdr: number;
  idempotencyKey: string;
  method: PaymentMethod;
  expiresAt: string;
}

export interface PaymentIntent {
  providerReference: string;
  checkoutUrl?: string | null;
  instructions?: string[];
}

export interface PaymentProvider {
  readonly id: PaymentProviderId;
  createIntent(input: PaymentIntentInput): Promise<PaymentIntent>;
}

export interface PaymentWebhookEvent {
  providerEventReference: string;
  paymentId: string;
  orderId: string;
  providerReference: string;
  outcome: PaymentOutcome;
  amountIdr: number;
  refundAmountIdr?: number;
  refundReference?: string;
  currency: "IDR";
  occurredAt: string;
}

export interface PaymentWebhookResult {
  accepted: boolean;
  duplicate: boolean;
  payment: PaymentRecord | null;
  orderStatus: OrderStatus | null;
  error: string | null;
}
