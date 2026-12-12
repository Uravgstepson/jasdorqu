import assert from "node:assert/strict";
import test from "node:test";
import type { Order } from "../orders/types";
import { applyVerifiedWebhookEvent, canTransitionPaymentStatus, createPaymentAttempt } from "./payment-service";
import { DOKUPaymentProvider } from "./providers/doku-payment-provider";
import { validateOrderForPayment } from "./payment-validation";
import { mockPaymentProvider } from "./providers/mock-payment-provider";
import {
  createMockWebhookSignature,
  handleMockPaymentWebhook,
  type PaymentWebhookRepository,
} from "./server/payment-webhook-handler";
import type {
  PaymentRecord,
  PaymentTransactionRecord,
  PaymentWebhookEvent,
} from "./types";

const fixedNow = new Date("2026-12-11T00:00:00.000Z");
const order: Order = {
  id: "order-test",
  orderNumber: "JQ-TEST",
  customer: { name: "Test", phone: null },
  outletId: "outlet-test",
  outletName: "Outlet",
  merchantName: "Merchant",
  products: [{
    productId: "product-test", dealId: "deal-test", productName: "Produk", dealName: "Deal",
    variantId: null, variantLabel: null, quantity: 2, unitPriceIdr: 15_000,
    referencePriceIdr: 20_000, subtotalIdr: 30_000, savingsIdr: 10_000,
  }],
  itemCount: 2,
  subtotalIdr: 40_000,
  discountTotalIdr: 10_000,
  referenceTotalIdr: 40_000,
  totalSavingsIdr: 10_000,
  merchantGoodsAmountIdr: 30_000,
  serviceFeeIdr: 0,
  additionalFeeIdr: 0,
  grandTotalIdr: 30_000,
  status: "pending_payment",
  createdAt: fixedNow.toISOString(),
  updatedAt: fixedNow.toISOString(),
  expiresAt: "2026-12-11T00:30:00.000Z",
};

function payment(status: PaymentRecord["status"] = "pending"): PaymentRecord {
  return {
    id: "payment-test",
    orderId: order.id,
    provider: "mock",
    providerReference: "MOCK-idempotency",
    amountIdr: order.grandTotalIdr,
    gatewayFeeIdr: 0,
    currency: "IDR",
    method: "qris",
    status,
    createdAt: fixedNow.toISOString(),
    expiresAt: order.expiresAt,
    paidAt: status === "paid" ? "2026-12-11T00:05:00.000Z" : null,
    updatedAt: fixedNow.toISOString(),
    refundedAmountIdr: 0,
    checkoutUrl: null,
    instructions: [],
  };
}

function event(outcome: PaymentWebhookEvent["outcome"], overrides: Partial<PaymentWebhookEvent> = {}): PaymentWebhookEvent {
  return {
    providerEventReference: `evt-${outcome}`,
    paymentId: payment().id,
    orderId: order.id,
    providerReference: payment().providerReference!,
    outcome,
    amountIdr: payment().amountIdr,
    refundReference: `refund-${outcome}`,
    currency: "IDR",
    occurredAt: "2026-12-11T00:05:00.000Z",
    ...overrides,
  };
}

function repository(
  initialPayment = payment(),
  initialOrder = order,
): PaymentWebhookRepository & { transactions: PaymentTransactionRecord[] } {
  let currentPayment = initialPayment;
  let currentOrder = initialOrder;
  const events = new Set<string>();
  const transactions: PaymentTransactionRecord[] = [];
  return {
    transactions,
    async findPayment(paymentId) { return currentPayment.id === paymentId ? currentPayment : null; },
    async findOrder(orderId) { return currentOrder.id === orderId ? currentOrder : null; },
    async hasProviderEvent(_provider, reference) { return events.has(reference); },
    async commitVerifiedEvent(input) {
      if (events.has(input.providerEventReference)) return "duplicate";
      if (currentPayment.status !== initialPayment.status) return "conflict";
      events.add(input.providerEventReference);
      currentPayment = input.payment;
      if (input.orderStatus) currentOrder = { ...currentOrder, status: input.orderStatus };
      transactions.push(input.transaction);
      return "committed";
    },
  };
}

async function deliver(
  webhookRepository: PaymentWebhookRepository,
  value: PaymentWebhookEvent,
  signatureOverride?: string,
) {
  const rawBody = JSON.stringify(value);
  return handleMockPaymentWebhook(
    rawBody,
    signatureOverride ?? createMockWebhookSignature(rawBody, "test-secret"),
    "test-secret",
    webhookRepository,
    new Date("2026-12-11T00:06:00.000Z"),
  );
}

test("creates pending payment from the saved total and reuses an active duplicate request", async () => {
  const created = await createPaymentAttempt(order, "qris", [], mockPaymentProvider, fixedNow);
  assert.ok(created.payment);
  assert.equal(created.payment.status, "pending");
  assert.equal(created.payment.amountIdr, order.merchantGoodsAmountIdr + order.serviceFeeIdr + order.additionalFeeIdr);
  assert.equal(created.payment.provider, "mock");

  const duplicate = await createPaymentAttempt(order, "qris", [created.payment], mockPaymentProvider, fixedNow);
  assert.equal(duplicate.reused, true);
  assert.equal(duplicate.payment?.id, created.payment.id);
  assert.equal(duplicate.transaction, null);
});

test("validates the combined goods, service, and additional-fee total", async () => {
  const feeOrder = {
    ...order,
    serviceFeeIdr: 1_000,
    additionalFeeIdr: 500,
    grandTotalIdr: 31_500,
  };
  assert.deepEqual(validateOrderForPayment(feeOrder, fixedNow), []);
  const created = await createPaymentAttempt(feeOrder, "qris", [], mockPaymentProvider, fixedNow);
  assert.equal(created.payment?.amountIdr, 31_500);

  const mismatched = { ...feeOrder, grandTotalIdr: 31_501 };
  assert.ok(validateOrderForPayment(mismatched, fixedNow).some((error) => /Komponen tagihan/i.test(error)));
});

test("mock provider creates only a deterministic non-payable reference", async () => {
  const intent = await mockPaymentProvider.createIntent({
    paymentId: "payment-1",
    orderId: order.id,
    amountIdr: order.grandTotalIdr,
    idempotencyKey: "request-key",
    method: "qris",
    expiresAt: order.expiresAt,
  });
  assert.equal(intent.providerReference, "MOCK-request-key");
  assert.equal(intent.checkoutUrl, undefined);
  assert.equal(intent.instructions, undefined);
});

test("DOKU provider fails closed until an approved sandbox adapter is implemented", async () => {
  const provider = new DOKUPaymentProvider();
  await assert.rejects(
    provider.createIntent(),
    /dokumentasi resmi, persetujuan akun, dan kredensial sandbox/i,
  );
});

test("rejects invalid webhook signatures without changing payment state", async () => {
  const repo = repository();
  const result = await deliver(repo, event("paid"), "invalid-signature");
  assert.equal(result.accepted, false);
  assert.equal(result.error, "Signature mock webhook tidak valid.");
  assert.equal(repo.transactions.length, 0);

  const rawBody = JSON.stringify(event("paid"));
  const trailingGarbage = await deliver(
    repo,
    event("paid"),
    `${createMockWebhookSignature(rawBody, "test-secret")}garbage`,
  );
  assert.equal(trailingGarbage.accepted, false);
});

test("a verified payment webhook is the source of paid status", async () => {
  const repo = repository();
  const result = await deliver(repo, event("paid"));
  assert.equal(result.accepted, true);
  assert.equal(result.payment?.status, "paid");
  assert.equal(result.orderStatus, "paid");
  assert.equal(repo.transactions.length, 1);
});

test("records failed and expired outcomes from verified provider events", async () => {
  const failedRepo = repository();
  const failed = await deliver(failedRepo, event("failed"));
  assert.equal(failed.payment?.status, "failed");
  assert.equal(failed.orderStatus, "payment_failed");

  const expiredRepo = repository();
  const expired = await deliver(expiredRepo, event("expired"));
  assert.equal(expired.payment?.status, "expired");
  assert.equal(expired.orderStatus, "expired");
});

test("duplicate provider events are idempotent", async () => {
  const repo = repository();
  const payload = event("paid", { providerEventReference: "evt-duplicate" });
  assert.equal((await deliver(repo, payload)).accepted, true);
  const duplicate = await deliver(repo, payload);
  assert.equal(duplicate.accepted, true);
  assert.equal(duplicate.duplicate, true);
  assert.equal(repo.transactions.length, 1);
});

test("rejects incorrect amounts and unknown transaction references", async () => {
  const mismatch = await deliver(repository(), event("paid", { amountIdr: 30_001 }));
  assert.equal(mismatch.accepted, false);
  assert.match(mismatch.error ?? "", /Nominal|currency/i);

  const unknown = await deliver(repository(), event("paid", { paymentId: "unknown-payment" }));
  assert.equal(unknown.accepted, false);
  assert.match(unknown.error ?? "", /tidak ditemukan/i);
});

test("records refund-pending and refunded statuses only from verified events", async () => {
  assert.equal(canTransitionPaymentStatus("paid", "refund_pending", true, true), true);
  assert.equal(canTransitionPaymentStatus("refund_pending", "refunded", true, true), true);

  const paidOrder = { ...order, status: "paid" as const };
  const paidPayment = payment("paid");
  const pendingRefund = applyVerifiedWebhookEvent(
    paidPayment,
    paidOrder,
    event("refund_pending", { refundAmountIdr: paidPayment.amountIdr }),
    true,
    new Date("2026-12-11T00:06:00.000Z"),
  );
  assert.equal(pendingRefund.payment?.status, "refund_pending");

  const refund = event("refunded", { refundAmountIdr: paidPayment.amountIdr });
  const result = applyVerifiedWebhookEvent(paidPayment, paidOrder, refund, true, new Date("2026-12-11T00:06:00.000Z"));
  assert.equal(result.accepted, true);
  assert.equal(result.payment?.status, "refunded");
  assert.equal(result.payment?.refundedAmountIdr, paidPayment.amountIdr);

  const invalidRefund = applyVerifiedWebhookEvent(
    paidPayment,
    paidOrder,
    event("refunded", { refundAmountIdr: paidPayment.amountIdr + 1 }),
    true,
    new Date("2026-12-11T00:06:00.000Z"),
  );
  assert.equal(invalidRefund.accepted, false);

  const refundRepo = repository(paidPayment, paidOrder);
  const deliveredRefund = await deliver(refundRepo, event("refunded", { refundAmountIdr: paidPayment.amountIdr }));
  assert.equal(deliveredRefund.accepted, true);
  assert.equal(deliveredRefund.payment?.status, "refunded");
});

test("keeps an event with a mismatched provider reference from changing status", async () => {
  const result = await deliver(repository(), event("paid", { providerReference: "another-payment" }));
  assert.equal(result.accepted, false);
  assert.match(result.error ?? "", /reference tidak cocok/i);
});
