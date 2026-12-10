import { transitionOrderStatus } from "./order-service";
import type {
  Order,
  OrderLoadResult,
  OrderRepository,
  OrderStatus,
} from "./types";

const STORAGE_KEY = "jasdorqu.orders";
const STORAGE_VERSION = 1;

function getBrowserStorage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isOrderStatus(value: unknown): value is OrderStatus {
  return ["pending_payment", "paid", "payment_failed", "expired", "cancelled"].includes(String(value));
}

function isOrder(value: unknown): value is Order {
  if (!isRecord(value) || !isRecord(value.customer) || !Array.isArray(value.products)) return false;
  const customer = value.customer;
  const validProducts = value.products.every((product) => {
    if (!isRecord(product)) return false;
    return (
      typeof product.productId === "string" &&
      typeof product.productName === "string" &&
      (typeof product.variantId === "string" || product.variantId === null) &&
      (typeof product.variantLabel === "string" || product.variantLabel === null) &&
      Number.isInteger(product.quantity) && (product.quantity as number) > 0 &&
      Number.isInteger(product.unitPriceIdr) && (product.unitPriceIdr as number) >= 0 &&
      Number.isInteger(product.referencePriceIdr) && (product.referencePriceIdr as number) >= 0 &&
      Number.isInteger(product.subtotalIdr) && (product.subtotalIdr as number) >= 0 &&
      Number.isInteger(product.savingsIdr) && (product.savingsIdr as number) >= 0
    );
  });

  return (
    typeof value.id === "string" &&
    typeof value.orderNumber === "string" &&
    typeof customer.name === "string" &&
    (typeof customer.phone === "string" || customer.phone === null) &&
    typeof value.outletId === "string" &&
    typeof value.outletName === "string" &&
    typeof value.merchantName === "string" &&
    validProducts &&
    Number.isInteger(value.itemCount) && (value.itemCount as number) > 0 &&
    Number.isInteger(value.referenceTotalIdr) &&
    Number.isInteger(value.totalSavingsIdr) &&
    Number.isInteger(value.grandTotalIdr) &&
    isOrderStatus(value.status) &&
    typeof value.createdAt === "string" && !Number.isNaN(Date.parse(value.createdAt)) &&
    typeof value.updatedAt === "string" && !Number.isNaN(Date.parse(value.updatedAt))
  );
}

function readOrders(storage: Storage): OrderLoadResult {
  let raw: string | null;
  try {
    raw = storage.getItem(STORAGE_KEY);
  } catch {
    return { orders: [], available: false, recoveredInvalidData: false };
  }
  if (raw === null) return { orders: [], available: true, recoveredInvalidData: false };

  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed) || parsed.version !== STORAGE_VERSION || !Array.isArray(parsed.orders)) {
      storage.removeItem(STORAGE_KEY);
      return { orders: [], available: true, recoveredInvalidData: true };
    }
    const ids = new Set<string>();
    const orders = parsed.orders.filter((item): item is Order => {
      if (!isOrder(item) || ids.has(item.id)) return false;
      ids.add(item.id);
      return true;
    });
    const recoveredInvalidData = orders.length !== parsed.orders.length;
    if (recoveredInvalidData) {
      storage.setItem(STORAGE_KEY, JSON.stringify({ version: STORAGE_VERSION, orders }));
    }
    return { orders, available: true, recoveredInvalidData };
  } catch {
    try {
      storage.removeItem(STORAGE_KEY);
    } catch {
      // Invalid data remains ignored in memory if cleanup is blocked.
    }
    return { orders: [], available: true, recoveredInvalidData: true };
  }
}

function writeOrders(storage: Storage, orders: readonly Order[]): boolean {
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify({ version: STORAGE_VERSION, orders }));
    return true;
  } catch {
    return false;
  }
}

export const localOrderRepository: OrderRepository = {
  load() {
    const storage = getBrowserStorage();
    return Promise.resolve(storage
      ? readOrders(storage)
      : { orders: [], available: false, recoveredInvalidData: false });
  },

  add(order) {
    const storage = getBrowserStorage();
    if (!storage) return Promise.resolve(false);
    const current = readOrders(storage);
    if (!current.available || current.orders.some((item) => item.id === order.id || item.orderNumber === order.orderNumber)) {
      return Promise.resolve(false);
    }
    return Promise.resolve(writeOrders(storage, [order, ...current.orders]));
  },

  updateStatus(orderId, nextStatus, updatedAt = new Date().toISOString()) {
    const storage = getBrowserStorage();
    if (!storage) return Promise.resolve(null);
    const current = readOrders(storage);
    if (!current.available) return Promise.resolve(null);
    const order = current.orders.find((item) => item.id === orderId);
    if (!order) return Promise.resolve(null);
    const updated = transitionOrderStatus(order, nextStatus, updatedAt);
    if (!updated || !writeOrders(storage, current.orders.map((item) => item.id === orderId ? updated : item))) {
      return Promise.resolve(null);
    }
    return Promise.resolve(updated);
  },
};
