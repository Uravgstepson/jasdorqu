import type { OrderStatus } from "../orders/types";

export type PaymentStatus =
  | "pending"
  | "paid"
  | "failed"
  | "expired"
  | "refunded"
  | "partially_refunded";

export type PaymentMethod = "qris" | "virtual_account" | "ewallet";
export type PaymentProviderId = "mock" | "midtrans" | "xendit";
export type PaymentOutcome = "paid" | "failed" | "expired";

export interface PaymentRecord {
  id: string;
  orderId: string;
  provider: PaymentProviderId;
  providerReference: string | null;
  amountIdr: number;
  currency: "IDR";
  method: PaymentMethod;
  status: PaymentStatus;
  createdAt: string;
  expiresAt: string;
  paidAt: string | null;
  updatedAt: string;
  refundedAmountIdr: number;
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

export interface PaymentLoadResult {
  payments: PaymentRecord[];
  transactions: PaymentTransactionRecord[];
  available: boolean;
  recoveredInvalidData: boolean;
}

export interface PaymentRepository {
  load(): Promise<PaymentLoadResult>;
  addAttempt(payment: PaymentRecord, transaction: PaymentTransactionRecord): Promise<boolean>;
}

export interface PaymentIntentInput {
  paymentId: string;
  orderId: string;
  amountIdr: number;
  method: PaymentMethod;
  expiresAt: string;
}

export interface PaymentIntent {
  providerReference: string;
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
