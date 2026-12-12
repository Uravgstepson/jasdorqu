import { summarizeCart } from "../cart/cart-service";
import type { CartLine } from "../cart/types";
import { simulatedDeals } from "../catalog/data/mock-deals";
import type { SimulatedDeal } from "../catalog/types";
import type { Order, OrderStatus } from "./types";
import { validateOrderInput } from "./order-validation";

export interface CreateOrderResult {
  order: Order | null;
  errors: string[];
}

export function canTransitionOrderStatus(
  current: OrderStatus,
  next: OrderStatus,
): boolean {
  if (current !== "pending_payment") return false;
  return ["paid", "payment_failed", "expired", "cancelled"].includes(next);
}

export function transitionOrderStatus(
  order: Order,
  next: OrderStatus,
  updatedAt = new Date().toISOString(),
): Order | null {
  if (!canTransitionOrderStatus(order.status, next)) return null;
  return { ...order, status: next, updatedAt };
}

function createUniqueId(now: Date): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `order-${now.getTime()}-${Math.random().toString(36).slice(2, 12)}`;
}

function createOrderNumber(now: Date): string {
  const date = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getDate()).padStart(2, "0")}`;
  const suffix = Math.random().toString(36).slice(2, 7).toUpperCase();
  return `JQ-${date}-${suffix}`;
}

export function createOrderFromCart(
  input: {
    lines: readonly CartLine[];
    customerName: string;
    customerPhone: string;
  },
  options: {
    catalog?: readonly SimulatedDeal[];
    now?: Date;
    id?: string;
    orderNumber?: string;
  } = {},
): CreateOrderResult {
  const catalog = options.catalog ?? simulatedDeals;
  const validation = validateOrderInput(
    input.lines,
    input.customerName,
    input.customerPhone,
    catalog,
  );
  if (!validation.isValid || !validation.customer) {
    return { order: null, errors: validation.errors };
  }

  // Prices and product data are rebuilt from the catalog at creation time.
  const summary = summarizeCart(input.lines, catalog);
  if (!summary) {
    return { order: null, errors: ["Harga keranjang tidak dapat dihitung."] };
  }

  const now = options.now ?? new Date();
  const timestamp = now.toISOString();
  const order: Order = {
    id: options.id ?? createUniqueId(now),
    orderNumber: options.orderNumber ?? createOrderNumber(now),
    customer: validation.customer,
    outletId: summary.outletId,
    outletName: summary.outletName,
    merchantName: summary.merchantName,
    products: summary.lines.map((line) => ({
      productId: line.productId,
      dealId: line.productId,
      productName: line.name,
      dealName: line.name,
      variantId: line.variantId,
      variantLabel: line.variantLabel,
      quantity: line.quantity,
      unitPriceIdr: line.unitDealPriceIdr,
      referencePriceIdr: line.unitReferencePriceIdr,
      subtotalIdr: line.dealSubtotalIdr,
      savingsIdr: line.savingsIdr,
    })),
    itemCount: summary.itemCount,
    subtotalIdr: summary.dealTotalIdr + summary.savingsTotalIdr,
    discountTotalIdr: summary.savingsTotalIdr,
    referenceTotalIdr: summary.referenceTotalIdr,
    totalSavingsIdr: summary.savingsTotalIdr,
    merchantGoodsAmountIdr: summary.dealTotalIdr,
    serviceFeeIdr: 0,
    additionalFeeIdr: 0,
    grandTotalIdr: summary.dealTotalIdr,
    status: "pending_payment",
    createdAt: timestamp,
    updatedAt: timestamp,
    expiresAt: new Date(now.getTime() + 30 * 60_000).toISOString(),
  };

  return { order, errors: [] };
}
