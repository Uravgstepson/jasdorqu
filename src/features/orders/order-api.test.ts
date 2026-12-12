import assert from "node:assert/strict";
import test from "node:test";
import { canTransitionOrderStatus } from "./order-service";
import { parseOrderRequestLines } from "./server/order-service";
import { createPaymentAttempt } from "../payments/payment-service";
import { mockPaymentProvider } from "../payments/providers/mock-payment-provider";
import type { Order } from "./types";
import type { PaymentRecord } from "../payments/types";
import { POST as createOrderPost } from "../../app/api/orders/route";
import { POST as createQuotePost } from "../../app/api/orders/quote/route";

const dealId = "1d5d2b8e-9a65-4a9f-8a30-79225273110d";
const variantId = "335144de-3baf-4de5-9b37-855365c402ea";

test("parses and merges duplicate order lines while enforcing minimum quantity", () => {
  assert.deepEqual(parseOrderRequestLines([
    { dealId, variantId, quantity: 1 },
    { dealId, variantId, quantity: 1 },
  ]), [{ dealId, variantId, quantity: 2 }]);
  assert.equal(parseOrderRequestLines([{ dealId, variantId, quantity: 1 }]), null);
});

test("rejects malformed, excessive, or unbounded cart requests", () => {
  assert.equal(parseOrderRequestLines([{ dealId: "not-a-uuid", variantId: null, quantity: 2 }]), null);
  assert.equal(parseOrderRequestLines([{ dealId: "sim-deal-kopi", variantId: null, quantity: 2 }]), null);
  assert.equal(parseOrderRequestLines([{ dealId, variantId: "wrong", quantity: 2 }]), null);
  assert.equal(parseOrderRequestLines([{ dealId, variantId: null, quantity: 100 }]), null);
  assert.equal(parseOrderRequestLines(Array.from({ length: 51 }, (_, index) => ({
    dealId: `00000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`,
    variantId: null,
    quantity: 1,
  }))), null);
});

test("order status transitions only leave pending_payment once", () => {
  assert.equal(canTransitionOrderStatus("pending_payment", "paid"), true);
  assert.equal(canTransitionOrderStatus("paid", "pending_payment"), false);
  assert.equal(canTransitionOrderStatus("expired", "paid"), false);
});

test("order endpoints reject cross-origin browser requests before database work", async () => {
  const makeRequest = (path: string) => new Request(`http://localhost:3000${path}`, {
    method: "POST",
    headers: { host: "localhost:3000", origin: "https://untrusted.example", "content-type": "application/json" },
    body: "{}",
  });
  const [quoteResponse, orderResponse] = await Promise.all([
    createQuotePost(makeRequest("/api/orders/quote")),
    createOrderPost(makeRequest("/api/orders")),
  ]);
  assert.equal(quoteResponse.status, 403);
  assert.equal(orderResponse.status, 403);
});

const order: Order = {
  id: "order-test",
  orderNumber: "JQ-TEST",
  customer: { name: "Test Customer", phone: null },
  outletId: "outlet-test",
  outletName: "Outlet Test",
  merchantName: "Merchant Test",
  products: [{
    productId: "product-test", dealId: "deal-test", productName: "Produk", dealName: "Deal",
    variantId: null, variantLabel: null, quantity: 2, unitPriceIdr: 15000,
    referencePriceIdr: 20000, subtotalIdr: 30000, savingsIdr: 10000,
  }],
  itemCount: 2,
  subtotalIdr: 40000,
  discountTotalIdr: 10000,
  referenceTotalIdr: 40000,
  totalSavingsIdr: 10000,
  merchantGoodsAmountIdr: 30000,
  serviceFeeIdr: 0,
  additionalFeeIdr: 0,
  grandTotalIdr: 30000,
  status: "pending_payment",
  createdAt: "2026-12-11T00:00:00.000Z",
  updatedAt: "2026-12-11T00:00:00.000Z",
  expiresAt: "2026-12-11T00:30:00.000Z",
};

function payment(status: PaymentRecord["status"]): PaymentRecord {
  return {
    id: "payment-test", orderId: order.id, provider: "mock", providerReference: "MOCK-TEST",
    amountIdr: 30000, currency: "IDR", method: "qris", status,
    gatewayFeeIdr: 0,
    createdAt: "2026-12-11T00:00:00.000Z", expiresAt: "2026-12-11T00:30:00.000Z",
    paidAt: null, updatedAt: "2026-12-11T00:00:00.000Z", refundedAmountIdr: 0,
    checkoutUrl: null, instructions: [],
  };
}

test("does not start payment for an expired order", async () => {
  const expiredOrder = { ...order, expiresAt: "2026-12-10T23:59:59.000Z" };
  const result = await createPaymentAttempt(expiredOrder, "qris", [], mockPaymentProvider, new Date("2026-12-11T00:00:00.000Z"));
  assert.equal(result.payment, null);
  assert.match(result.errors.join(" "), /kedaluwarsa/i);
});

test("does not reuse failed payment attempts", async () => {
  const result = await createPaymentAttempt(order, "qris", [payment("failed")], mockPaymentProvider, new Date("2026-12-11T00:05:00.000Z"));
  assert.equal(result.payment, null);
  assert.equal(result.reused, false);
  assert.match(result.errors.join(" "), /attempt/i);
});

test("reuses an active pending attempt but never an expired one", async () => {
  const active = payment("pending");
  const activeResult = await createPaymentAttempt(order, "qris", [active], mockPaymentProvider, new Date("2026-12-11T00:05:00.000Z"));
  assert.equal(activeResult.payment?.id, active.id);
  assert.equal(activeResult.reused, true);

  const expiredResult = await createPaymentAttempt(order, "qris", [active], mockPaymentProvider, new Date("2026-12-11T00:31:00.000Z"));
  assert.equal(expiredResult.payment, null);
  assert.equal(expiredResult.reused, false);
});
