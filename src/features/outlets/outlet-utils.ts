import type { CustomerOutlet } from "./types";

export function isOutletOrderable(outlet: Pick<CustomerOutlet, "status" | "acceptsOrders" | "availableDealCount">) {
  return outlet.status === "active" && outlet.acceptsOrders && outlet.availableDealCount > 0;
}

export function filterDealsByOutlet<T extends { outletId: string }>(deals: readonly T[], outletId: string | null) {
  return outletId ? deals.filter((deal) => deal.outletId === outletId) : [];
}

export function cartNeedsOutletSwitchConfirmation(cartItemCount: number, currentOutletId: string | null, nextOutletId: string, cartOutletIds: readonly string[] = []) {
  return cartItemCount > 0 && (currentOutletId !== nextOutletId || cartOutletIds.some((id) => id !== nextOutletId));
}

export function cartMatchesOutlet(lines: readonly { outletId: string }[], outletId: string) {
  return lines.every((line) => line.outletId === outletId);
}
