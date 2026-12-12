import "server-only";
import { cookies } from "next/headers";
import { randomBytes, randomUUID } from "node:crypto";
import { getDealPrice, getCustomizationLabels, getReferencePrice } from "../../catalog/catalog-utils";
import type { CartSummary, CartSummaryLine } from "../../cart/types";
import { sanitizeCustomerName, sanitizeCustomerPhone } from "../../orders/order-validation";
import type { Order, OrderProductSnapshot, OrderStatus } from "../../orders/types";
import { createPaymentAttempt, createPaymentTransaction } from "../../payments/payment-service";
import { mockPaymentProvider } from "../../payments/providers/mock-payment-provider";
import {
  createMockWebhookSignature,
  handleMockPaymentWebhook,
  type PaymentWebhookRepository,
} from "../../payments/server/payment-webhook-handler";
import type {
  PaymentMethod,
  PaymentRecord,
  PaymentTransactionRecord,
  PaymentWebhookEvent,
} from "../../payments/types";
import { previewOutlets, previewProducts } from "./preview-data";
import { getAvailablePreviewStock, releasePreviewStock, reservePreviewStock } from "./preview-inventory";
import { assertPreviewMode } from "./preview-mode";

const SESSION_COOKIE = "jasdorqu-preview-session";
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const QUOTE_TTL_MS = 5 * 60_000;

interface PreviewQuote {
  token: string;
  expiresAt: number;
  summary: CartSummary;
  customerName: string;
  customerPhone: string | null;
}

interface IdempotentOrder {
  quoteToken: string;
  order: Order;
}

interface PreviewSession {
  quotes: Map<string, PreviewQuote>;
  orders: Map<string, Order>;
  orderIdempotency: Map<string, IdempotentOrder>;
  payments: Map<string, PaymentRecord>;
  transactions: Map<string, PaymentTransactionRecord[]>;
  paymentIdempotency: Map<string, { method: PaymentMethod; paymentId: string }>;
  providerEvents: Set<string>;
}

interface PreviewState {
  sessions: Map<string, PreviewSession>;
  orderSequence: number;
}

const globalForPreview = globalThis as typeof globalThis & {
  jasdorquPreviewState?: PreviewState;
};

function getState(): PreviewState {
  globalForPreview.jasdorquPreviewState ??= {
    sessions: new Map(),
    orderSequence: 0,
  };
  return globalForPreview.jasdorquPreviewState;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function getProduct(dealId: string) {
  return previewProducts.find((product) => product.id === dealId);
}

function makeSampleOrder(input: {
  id: string;
  orderNumber: string;
  productIndex: number;
  status: OrderStatus;
  createdAt: string;
}): Order {
  const product = previewProducts[input.productIndex];
  const variant = product.variants[0];
  const quantity = 1;
  const unitPriceIdr = getDealPrice(product, variant);
  const referencePriceIdr = getReferencePrice(product, variant);
  const line: OrderProductSnapshot = {
    productId: product.productId,
    dealId: product.id,
    productName: product.name,
    dealName: product.name,
    variantId: variant?.id ?? null,
    variantLabel: variant?.label ?? null,
    quantity,
    unitPriceIdr,
    referencePriceIdr,
    subtotalIdr: unitPriceIdr * quantity,
    savingsIdr: Math.max(0, referencePriceIdr - unitPriceIdr) * quantity,
  };
  const expiresAt = new Date(Date.parse(input.createdAt) + 30 * 60_000).toISOString();
  return {
    id: input.id,
    orderNumber: input.orderNumber,
    customer: { name: "Pelanggan Preview", phone: null },
    outletId: product.outletId,
    outletName: product.outletName,
    merchantName: product.merchantName,
    products: [line],
    itemCount: quantity,
    subtotalIdr: referencePriceIdr,
    discountTotalIdr: referencePriceIdr - unitPriceIdr,
    referenceTotalIdr: referencePriceIdr,
    totalSavingsIdr: referencePriceIdr - unitPriceIdr,
    merchantGoodsAmountIdr: unitPriceIdr,
    serviceFeeIdr: 0,
    additionalFeeIdr: 0,
    grandTotalIdr: unitPriceIdr,
    status: input.status,
    createdAt: input.createdAt,
    updatedAt: input.createdAt,
    expiresAt,
  };
}

function seedSamplePayment(
  session: PreviewSession,
  order: Order,
  status: PaymentRecord["status"],
  reference: string,
) {
  const now = order.createdAt;
  const payment: PaymentRecord = {
    id: `pay_preview_${order.id}`,
    orderId: order.id,
    provider: "mock",
    providerReference: reference,
    amountIdr: order.grandTotalIdr,
    gatewayFeeIdr: 0,
    currency: "IDR",
    method: "qris",
    status,
    createdAt: now,
    expiresAt: order.expiresAt,
    paidAt: status === "paid" ? now : null,
    updatedAt: now,
    refundedAmountIdr: 0,
    checkoutUrl: null,
    instructions: ["DEMO: instruksi pembayaran ini tidak dapat digunakan untuk transaksi."],
  };
  session.payments.set(order.id, payment);
  const initiated = createPaymentTransaction(payment, "payment_initiated", now, "Payment DEMO dibuat; tidak ada uang sungguhan.");
  const transactions = [initiated];
  if (status === "paid") {
    transactions.unshift(createPaymentTransaction(
      { ...payment, status: "paid", paidAt: now },
      "payment_succeeded",
      now,
      "Status contoh DEMO; bukan konfirmasi transaksi sungguhan.",
      `preview-event-${order.id}`,
    ));
  }
  session.transactions.set(order.id, transactions);
}

function getSession(sessionId: string): PreviewSession {
  const state = getState();
  let session = state.sessions.get(sessionId);
  if (session) return session;

  session = {
    quotes: new Map(),
    orders: new Map(),
    orderIdempotency: new Map(),
    payments: new Map(),
    transactions: new Map(),
    paymentIdempotency: new Map(),
    providerEvents: new Set(),
  };
  const paidOrder = makeSampleOrder({
    id: "74000000-0000-4000-8000-000000000001",
    orderNumber: "JQ-DEMO-PAID-001",
    productIndex: 0,
    status: "paid",
    createdAt: new Date(Date.now() - 3_600_000).toISOString(),
  });
  const pendingOrder = makeSampleOrder({
    id: "74000000-0000-4000-8000-000000000002",
    orderNumber: "JQ-DEMO-PENDING-002",
    productIndex: 1,
    status: "pending_payment",
    createdAt: new Date(Date.now() - 5 * 60_000).toISOString(),
  });
  session.orders.set(paidOrder.id, paidOrder);
  session.orders.set(pendingOrder.id, pendingOrder);
  seedSamplePayment(session, paidOrder, "paid", "PREVIEW-PAID-001");
  seedSamplePayment(session, pendingOrder, "pending", "PREVIEW-PENDING-002");
  state.sessions.set(sessionId, session);
  return session;
}

export async function getPreviewSessionId(): Promise<string> {
  assertPreviewMode();
  const cookieStore = await cookies();
  const existing = cookieStore.get(SESSION_COOKIE)?.value;
  if (existing && UUID_PATTERN.test(existing)) return existing;
  const sessionId = randomUUID();
  cookieStore.set(SESSION_COOKIE, sessionId, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24,
  });
  return sessionId;
}

export function loadPreviewOrders(sessionId: string): Order[] {
  return [...getSession(sessionId).orders.values()].sort((left, right) =>
    Date.parse(right.createdAt) - Date.parse(left.createdAt));
}

function validCustomizations(
  product: ReturnType<typeof getProduct>,
  value: unknown,
): Record<string, string> | null {
  if (!product) return null;
  const groups = product.customizationGroups ?? [];
  if (groups.length === 0) return value === undefined || (isRecord(value) && Object.keys(value).length === 0) ? {} : null;
  if (!isRecord(value) || Object.keys(value).length !== groups.length) return null;
  const result: Record<string, string> = {};
  for (const group of groups) {
    const choiceId = value[group.id];
    if (typeof choiceId !== "string" || !group.choices.some((choice) => choice.id === choiceId)) return null;
    result[group.id] = choiceId;
  }
  return result;
}

function buildPreviewQuote(body: Record<string, unknown>): {
  summary: CartSummary;
  customerName: string;
  customerPhone: string | null;
} | null {
  if (typeof body.outletId !== "string" || !previewOutlets.some((outlet) => outlet.id === body.outletId && outlet.acceptsOrders)) return null;
  if (typeof body.customerName !== "string" || body.customerName.length > 120) return null;
  const customerName = sanitizeCustomerName(body.customerName);
  if (customerName.length < 2) return null;
  if (body.customerPhone !== undefined && body.customerPhone !== null &&
    (typeof body.customerPhone !== "string" || body.customerPhone.length > 32)) return null;
  const rawPhone = typeof body.customerPhone === "string" ? body.customerPhone.trim() : "";
  const customerPhone = rawPhone ? sanitizeCustomerPhone(rawPhone) : null;
  if (rawPhone) {
    const digitCount = customerPhone?.replace(/\D/g, "").length ?? 0;
    if (!customerPhone || !/^\+?[\d()\-\s]+$/.test(customerPhone) || digitCount < 8 || digitCount > 15) return null;
  }
  if (!Array.isArray(body.items) || body.items.length === 0 || body.items.length > 50) return null;

  const lines: CartSummaryLine[] = [];
  const stockTotals = new Map<string, number>();
  for (const item of body.items) {
    if (!isRecord(item) || typeof item.dealId !== "string" || !UUID_PATTERN.test(item.dealId) ||
      (item.variantId !== null && (typeof item.variantId !== "string" || !UUID_PATTERN.test(item.variantId))) ||
      !Number.isInteger(item.quantity) || Number(item.quantity) < 1 || Number(item.quantity) > 99) return null;
    const product = getProduct(item.dealId);
    if (!product || product.outletId !== body.outletId || product.stockQuantity < 1 ||
      (product.variants.length > 0 && item.variantId === null) ||
      (item.variantId !== null && !product.variants.some((variant) => variant.id === item.variantId))) return null;
    const customizations = validCustomizations(product, item.customizations);
    if (!customizations) return null;
    const quantity = Number(item.quantity);
    stockTotals.set(product.id, (stockTotals.get(product.id) ?? 0) + quantity);
    const variant = product.variants.find((candidate) => candidate.id === item.variantId);
    const unitDealPriceIdr = getDealPrice(product, variant, customizations);
    const unitReferencePriceIdr = getReferencePrice(product, variant, customizations);
    const lineSavingsIdr = Math.max(0, unitReferencePriceIdr - unitDealPriceIdr) * quantity;
    const selectedLabels = getCustomizationLabels(product, customizations);
    lines.push({
      productId: product.id,
      outletId: product.outletId,
      variantId: variant?.id ?? null,
      quantity,
      customizations,
      name: product.name,
      variantLabel: [variant?.label, ...selectedLabels].filter(Boolean).join(" · ") || null,
      unitDealPriceIdr,
      unitReferencePriceIdr,
      dealSubtotalIdr: unitDealPriceIdr * quantity,
      referenceSubtotalIdr: unitReferencePriceIdr * quantity,
      savingsIdr: lineSavingsIdr,
    });
  }
  if ([...stockTotals].some(([dealId, quantity]) => quantity > getAvailablePreviewStock(dealId))) return null;
  const itemCount = lines.reduce((sum, line) => sum + line.quantity, 0);
  if (itemCount < 2) return null;
  const firstProduct = getProduct(lines[0].productId);
  if (!firstProduct) return null;
  const dealTotalIdr = lines.reduce((sum, line) => sum + line.dealSubtotalIdr, 0);
  const referenceTotalIdr = lines.reduce((sum, line) => sum + line.referenceSubtotalIdr, 0);
  const savingsTotalIdr = lines.reduce((sum, line) => sum + line.savingsIdr, 0);
  if (![dealTotalIdr, referenceTotalIdr, savingsTotalIdr].every(Number.isSafeInteger)) return null;

  return {
    customerName,
    customerPhone,
    summary: {
      outletId: firstProduct.outletId,
      outletName: firstProduct.outletName,
      merchantName: firstProduct.merchantName,
      lines,
      itemCount,
      dealTotalIdr,
      referenceTotalIdr,
      savingsTotalIdr,
    },
  };
}

export function createPreviewQuote(sessionId: string, value: unknown) {
  if (!isRecord(value)) return { ok: false as const, error: "Format checkout tidak valid." };
  const built = buildPreviewQuote(value);
  if (!built) return { ok: false as const, error: "Keranjang, stok simulasi, outlet, atau data pelanggan tidak valid." };
  const token = randomUUID();
  const expiresAt = Date.now() + QUOTE_TTL_MS;
  getSession(sessionId).quotes.set(token, {
    token,
    expiresAt,
    summary: built.summary,
    customerName: built.customerName,
    customerPhone: built.customerPhone,
  });
  return {
    ok: true as const,
    quote: { token, expiresAt: new Date(expiresAt).toISOString(), summary: built.summary },
  };
}

function orderFromQuote(quote: PreviewQuote): Order {
  const state = getState();
  state.orderSequence += 1;
  const now = new Date().toISOString();
  const products: OrderProductSnapshot[] = quote.summary.lines.map((line) => {
    const product = getProduct(line.productId);
    if (!product) throw new Error("Produk preview tidak ditemukan.");
    return {
      productId: product.productId,
      dealId: product.id,
      productName: product.name,
      dealName: product.name,
      variantId: line.variantId,
      variantLabel: line.variantLabel,
      quantity: line.quantity,
      unitPriceIdr: line.unitDealPriceIdr,
      referencePriceIdr: line.unitReferencePriceIdr,
      subtotalIdr: line.dealSubtotalIdr,
      savingsIdr: line.savingsIdr,
    };
  });
  return {
    id: randomUUID(),
    orderNumber: `JQ-DEMO-${String(state.orderSequence).padStart(6, "0")}`,
    customer: { name: quote.customerName, phone: quote.customerPhone },
    outletId: quote.summary.outletId,
    outletName: quote.summary.outletName,
    merchantName: quote.summary.merchantName,
    products,
    itemCount: quote.summary.itemCount,
    subtotalIdr: quote.summary.referenceTotalIdr,
    discountTotalIdr: quote.summary.savingsTotalIdr,
    referenceTotalIdr: quote.summary.referenceTotalIdr,
    totalSavingsIdr: quote.summary.savingsTotalIdr,
    merchantGoodsAmountIdr: quote.summary.dealTotalIdr,
    serviceFeeIdr: 0,
    additionalFeeIdr: 0,
    grandTotalIdr: quote.summary.dealTotalIdr,
    status: "pending_payment",
    createdAt: now,
    updatedAt: now,
    expiresAt: new Date(Date.now() + 30 * 60_000).toISOString(),
  };
}

export function createPreviewOrder(sessionId: string, quoteToken: string, idempotencyKey: string) {
  if (!UUID_PATTERN.test(idempotencyKey)) return { ok: false as const, error: "Kunci idempotensi tidak valid." };
  const session = getSession(sessionId);
  const quote = session.quotes.get(quoteToken);
  if (!quote || quote.expiresAt <= Date.now()) return { ok: false as const, error: "Kutipan checkout tidak valid atau telah kedaluwarsa." };
  const previous = session.orderIdempotency.get(idempotencyKey);
  if (previous) {
    if (previous.quoteToken !== quoteToken) return { ok: false as const, error: "Kunci order sudah digunakan untuk permintaan berbeda." };
    return { ok: true as const, order: previous.order, replayed: true };
  }
  const order = orderFromQuote(quote);
  const reserved = reservePreviewStock(order.id, quote.summary.lines.map((line) => ({
    dealId: line.productId,
    quantity: line.quantity,
  })));
  if (!reserved) return { ok: false as const, error: "Stok demo berubah sebelum order dibuat. Periksa katalog dan minta quote baru." };
  session.orders.set(order.id, order);
  session.orderIdempotency.set(idempotencyKey, { quoteToken, order });
  return { ok: true as const, order, replayed: false };
}

export function loadPreviewPayment(sessionId: string, orderId: string) {
  const session = getSession(sessionId);
  const order = session.orders.get(orderId);
  if (!order) return null;
  return {
    payment: session.payments.get(orderId) ?? null,
    transactions: session.transactions.get(orderId) ?? [],
    orderStatus: order.status,
  };
}

export async function createPreviewPayment(
  sessionId: string,
  orderId: string,
  idempotencyKey: string,
  method: PaymentMethod,
) {
  if (!UUID_PATTERN.test(idempotencyKey)) throw new Error("INVALID_PAYMENT_REQUEST");
  const session = getSession(sessionId);
  const order = session.orders.get(orderId);
  if (!order) throw new Error("ORDER_NOT_FOUND");
  const key = `${orderId}:${idempotencyKey}`;
  const previousKey = session.paymentIdempotency.get(key);
  if (previousKey && previousKey.method !== method) throw new Error("PAYMENT_IDEMPOTENCY_CONFLICT");
  if (previousKey) {
    const payment = session.payments.get(orderId);
    if (!payment || payment.id !== previousKey.paymentId) throw new Error("PAYMENT_IDEMPOTENCY_CONFLICT");
    return { payment, transactions: session.transactions.get(orderId) ?? [], orderStatus: order.status, reused: true };
  }
  const result = await createPaymentAttempt(
    order,
    method,
    [...session.payments.values()],
    mockPaymentProvider,
  );
  if (!result.payment) throw new Error("PAYMENT_NOT_RETRYABLE");
  if (result.transaction) {
    session.payments.set(orderId, result.payment);
    session.transactions.set(orderId, [result.transaction, ...(session.transactions.get(orderId) ?? [])]);
  }
  session.paymentIdempotency.set(key, { method, paymentId: result.payment.id });
  return {
    payment: result.payment,
    transactions: session.transactions.get(orderId) ?? [],
    orderStatus: order.status,
    reused: result.reused,
  };
}

function createSessionWebhookRepository(session: PreviewSession): PaymentWebhookRepository {
  return {
    async findPayment(paymentId) {
      return [...session.payments.values()].find((payment) => payment.id === paymentId) ?? null;
    },
    async findOrder(orderId) {
      return session.orders.get(orderId) ?? null;
    },
    async hasProviderEvent(_provider, eventReference) {
      return session.providerEvents.has(eventReference);
    },
    async commitVerifiedEvent(input) {
      if (session.providerEvents.has(input.providerEventReference)) return "duplicate";
      const current = session.payments.get(input.orderId);
      if (!current || current.id !== input.payment.id) return "conflict";
      session.payments.set(input.orderId, input.payment);
      const order = session.orders.get(input.orderId);
      if (order && input.orderStatus) {
        session.orders.set(input.orderId, {
          ...order,
          status: input.orderStatus,
          updatedAt: new Date().toISOString(),
        });
        if (["payment_failed", "expired", "cancelled"].includes(input.orderStatus)) {
          releasePreviewStock(order.id);
        }
      }
      session.transactions.set(input.orderId, [
        input.transaction,
        ...(session.transactions.get(input.orderId) ?? []),
      ]);
      session.providerEvents.add(input.providerEventReference);
      return "committed";
    },
  };
}

export async function simulatePreviewPayment(
  sessionId: string,
  orderId: string,
  outcome: PaymentWebhookEvent["outcome"],
) {
  if (!["paid", "failed", "expired"].includes(outcome)) throw new Error("INVALID_PAYMENT_REQUEST");
  const session = getSession(sessionId);
  const order = session.orders.get(orderId);
  const payment = session.payments.get(orderId);
  if (!order || !payment) throw new Error("ORDER_NOT_FOUND");
  const event: PaymentWebhookEvent = {
    providerEventReference: `preview-${randomUUID()}`,
    paymentId: payment.id,
    orderId,
    providerReference: payment.providerReference ?? "",
    outcome,
    amountIdr: payment.amountIdr,
    currency: payment.currency,
    occurredAt: new Date().toISOString(),
  };
  const rawBody = JSON.stringify(event);
  const secret = randomBytes(32).toString("hex");
  const signature = createMockWebhookSignature(rawBody, secret);
  const result = await handleMockPaymentWebhook(
    rawBody,
    signature,
    secret,
    createSessionWebhookRepository(session),
  );
  if (!result.accepted) throw new Error(result.error ?? "PREVIEW_PAYMENT_REJECTED");
  const details = loadPreviewPayment(sessionId, orderId);
  if (!details) throw new Error("ORDER_NOT_FOUND");
  return { ...details, duplicate: result.duplicate };
}
