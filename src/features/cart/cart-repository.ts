import { simulatedDeals } from "../catalog/data/mock-deals";
import { MAX_CART_LINE_QUANTITY } from "./cart-service";
import type { CartLine } from "./types";

const STORAGE_KEY = "jasdorqu.cart";
const STORAGE_VERSION = 1;

export interface CartLoadResult {
  lines: CartLine[];
  available: boolean;
  recoveredInvalidData: boolean;
}

export interface CartRepository {
  load(): Promise<CartLoadResult>;
  save(lines: readonly CartLine[]): Promise<boolean>;
}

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

function sanitizeCartLines(value: unknown): {
  lines: CartLine[];
  recoveredInvalidData: boolean;
} {
  if (!Array.isArray(value)) {
    return { lines: [], recoveredInvalidData: true };
  }

  const lines: CartLine[] = [];
  let recoveredInvalidData = false;

  for (const entry of value as unknown[]) {
    if (!isRecord(entry)) {
      recoveredInvalidData = true;
      continue;
    }

    const deal = simulatedDeals.find((item) => item.id === entry.productId);
    const validVariant =
      entry.variantId === null ||
      (typeof entry.variantId === "string" &&
        deal?.variants.some((variant) => variant.id === entry.variantId));
    const validQuantity =
      typeof entry.quantity === "number" &&
      Number.isInteger(entry.quantity) &&
      entry.quantity >= 1 &&
      entry.quantity <= MAX_CART_LINE_QUANTITY;

    if (
      !deal ||
      deal.availability !== "available" ||
      entry.outletId !== deal.outletId ||
      !validVariant ||
      !validQuantity
    ) {
      recoveredInvalidData = true;
      continue;
    }

    const line: CartLine = {
      productId: deal.id,
      outletId: deal.outletId,
      variantId: entry.variantId as string | null,
      quantity: entry.quantity as number,
    };
    const existingLine = lines.find(
      (item) =>
        item.productId === line.productId && item.variantId === line.variantId,
    );

    if (existingLine) {
      if (existingLine.quantity + line.quantity > MAX_CART_LINE_QUANTITY) {
        recoveredInvalidData = true;
        continue;
      }
      existingLine.quantity += line.quantity;
    } else {
      lines.push(line);
    }
  }

  if (new Set(lines.map((line) => line.outletId)).size > 1) {
    return { lines: [], recoveredInvalidData: true };
  }

  return { lines, recoveredInvalidData };
}

function removeStoredCart(storage: Storage): void {
  try {
    storage.removeItem(STORAGE_KEY);
  } catch {
    // Storage cleanup is best-effort; invalid data is still ignored in memory.
  }
}

export const localCartRepository: CartRepository = {
  load() {
    const storage = getBrowserStorage();
    if (!storage) {
      return Promise.resolve({ lines: [], available: false, recoveredInvalidData: false });
    }

    let storedValue: string | null;
    try {
      storedValue = storage.getItem(STORAGE_KEY);
    } catch {
      return Promise.resolve({ lines: [], available: false, recoveredInvalidData: false });
    }

    if (storedValue === null) {
      return Promise.resolve({ lines: [], available: true, recoveredInvalidData: false });
    }

    try {
      const parsed: unknown = JSON.parse(storedValue);
      if (!isRecord(parsed) || parsed.version !== STORAGE_VERSION) {
        removeStoredCart(storage);
        return Promise.resolve({ lines: [], available: true, recoveredInvalidData: true });
      }

      const result = sanitizeCartLines(parsed.lines);
      if (result.recoveredInvalidData) {
        if (result.lines.length === 0) removeStoredCart(storage);
        else this.save(result.lines);
      }

      return Promise.resolve({ ...result, available: true });
    } catch {
      removeStoredCart(storage);
      return Promise.resolve({ lines: [], available: true, recoveredInvalidData: true });
    }
  },

  save(lines) {
    const storage = getBrowserStorage();
    if (!storage) return Promise.resolve(false);

    const sanitized = sanitizeCartLines(lines);
    if (sanitized.recoveredInvalidData) return Promise.resolve(false);

    try {
      storage.setItem(
        STORAGE_KEY,
        JSON.stringify({ version: STORAGE_VERSION, lines: sanitized.lines }),
      );
      return Promise.resolve(true);
    } catch {
      return Promise.resolve(false);
    }
  },
};
