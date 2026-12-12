import "server-only";
import { previewProducts } from "./preview-data";

export interface PreviewStockRequest {
  dealId: string;
  quantity: number;
}

interface PreviewInventoryState {
  reserved: Map<string, number>;
  orderReservations: Map<string, Map<string, number>>;
}

const globalForInventory = globalThis as typeof globalThis & {
  jasdorquPreviewInventory?: PreviewInventoryState;
};

function getState(): PreviewInventoryState {
  globalForInventory.jasdorquPreviewInventory ??= {
    reserved: new Map(),
    orderReservations: new Map(),
  };
  return globalForInventory.jasdorquPreviewInventory;
}

export function getAvailablePreviewStock(dealId: string): number {
  const product = previewProducts.find((item) => item.id === dealId);
  if (!product) return 0;
  return Math.max(0, product.stockQuantity - (getState().reserved.get(dealId) ?? 0));
}

export function reservePreviewStock(orderId: string, lines: readonly PreviewStockRequest[]): boolean {
  const state = getState();
  if (state.orderReservations.has(orderId)) return true;
  const requested = new Map<string, number>();
  for (const line of lines) {
    if (!Number.isInteger(line.quantity) || line.quantity < 1) return false;
    requested.set(line.dealId, (requested.get(line.dealId) ?? 0) + line.quantity);
  }
  for (const [dealId, quantity] of requested) {
    if (quantity > getAvailablePreviewStock(dealId)) return false;
  }
  for (const [dealId, quantity] of requested) {
    state.reserved.set(dealId, (state.reserved.get(dealId) ?? 0) + quantity);
  }
  state.orderReservations.set(orderId, requested);
  return true;
}

export function releasePreviewStock(orderId: string): void {
  const state = getState();
  const reservation = state.orderReservations.get(orderId);
  if (!reservation) return;
  for (const [dealId, quantity] of reservation) {
    const remaining = Math.max(0, (state.reserved.get(dealId) ?? 0) - quantity);
    if (remaining === 0) state.reserved.delete(dealId);
    else state.reserved.set(dealId, remaining);
  }
  state.orderReservations.delete(orderId);
}
