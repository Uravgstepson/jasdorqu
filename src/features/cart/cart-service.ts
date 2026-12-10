import { getDealPrice, getReferencePrice } from "../catalog/catalog-utils";
import { simulatedDeals } from "../catalog/data/mock-deals";
import type { SimulatedDeal } from "../catalog/types";
import type { CartLine, CartSummary, CartValidation } from "./types";

export const MINIMUM_CART_ITEMS = 2;
export const MAX_CART_LINE_QUANTITY = 99;

export function getCartLineKey(line: CartLine): string {
  return `${line.productId}:${line.variantId ?? "default"}`;
}

export function setCartLineQuantity(
  lines: readonly CartLine[],
  lineKey: string,
  quantity: number,
): CartLine[] {
  if (
    !Number.isInteger(quantity) ||
    quantity < 1 ||
    quantity > MAX_CART_LINE_QUANTITY
  ) {
    return [...lines];
  }

  return lines.map((line) =>
    getCartLineKey(line) === lineKey ? { ...line, quantity } : line,
  );
}

export function removeCartLine(
  lines: readonly CartLine[],
  lineKey: string,
): CartLine[] {
  return lines.filter((line) => getCartLineKey(line) !== lineKey);
}

export function clearCart(): CartLine[] {
  return [];
}

export function summarizeCart(
  lines: readonly CartLine[],
  catalog: readonly SimulatedDeal[] = simulatedDeals,
): CartSummary | null {
  if (lines.length === 0) return null;

  const firstDeal = catalog.find(
    (deal) => deal.id === lines[0].productId,
  );
  if (!firstDeal) return null;

  const summaryLines = lines.flatMap((line) => {
    const deal = catalog.find((item) => item.id === line.productId);
    if (!deal) return [];

    const variant = deal.variants.find((item) => item.id === line.variantId);
    const unitDealPriceIdr = getDealPrice(deal, variant);
    const unitReferencePriceIdr = getReferencePrice(deal, variant);
    const dealSubtotalIdr = unitDealPriceIdr * line.quantity;
    const referenceSubtotalIdr = unitReferencePriceIdr * line.quantity;

    return [
      {
        ...line,
        name: deal.name,
        variantLabel: variant?.label ?? null,
        unitDealPriceIdr,
        unitReferencePriceIdr,
        dealSubtotalIdr,
        referenceSubtotalIdr,
        savingsIdr: Math.max(0, referenceSubtotalIdr - dealSubtotalIdr),
      },
    ];
  });

  if (summaryLines.length !== lines.length) return null;

  return {
    outletId: firstDeal.outletId,
    outletName: firstDeal.outletName,
    merchantName: firstDeal.merchantName,
    lines: summaryLines,
    itemCount: lines.reduce((total, line) => total + line.quantity, 0),
    dealTotalIdr: summaryLines.reduce(
      (total, line) => total + line.dealSubtotalIdr,
      0,
    ),
    referenceTotalIdr: summaryLines.reduce(
      (total, line) => total + line.referenceSubtotalIdr,
      0,
    ),
    savingsTotalIdr: summaryLines.reduce(
      (total, line) => total + line.savingsIdr,
      0,
    ),
  };
}

export function validateCartForCheckout(
  lines: readonly CartLine[],
  catalog: readonly SimulatedDeal[] = simulatedDeals,
): CartValidation {
  const itemCount = lines.reduce((total, line) => total + line.quantity, 0);

  if (lines.length === 0) {
    return {
      canPrepareCheckout: false,
      itemCount,
      message: "Keranjang masih kosong. Pilih deal simulasi terlebih dahulu.",
    };
  }

  const outletIds = new Set(lines.map((line) => line.outletId));
  if (outletIds.size !== 1) {
    return {
      canPrepareCheckout: false,
      itemCount,
      message: "Satu keranjang hanya dapat berisi produk dari satu outlet.",
    };
  }

  const hasInvalidLine = lines.some((line) => {
    const deal = catalog.find((item) => item.id === line.productId);
    return (
      !deal ||
      deal.availability !== "available" ||
      deal.outletId !== line.outletId ||
      !Number.isInteger(line.quantity) ||
      line.quantity < 1 ||
      line.quantity > MAX_CART_LINE_QUANTITY ||
      (line.variantId !== null &&
        !deal.variants.some((variant) => variant.id === line.variantId))
    );
  });

  if (hasInvalidLine) {
    return {
      canPrepareCheckout: false,
      itemCount,
      message: "Ada item keranjang simulasi yang sudah tidak valid. Periksa kembali pilihanmu.",
    };
  }

  if (itemCount < MINIMUM_CART_ITEMS) {
    const remaining = MINIMUM_CART_ITEMS - itemCount;
    return {
      canPrepareCheckout: false,
      itemCount,
      message: `Minimum pembelian 2 item. Tambahkan ${remaining} item lagi untuk menyiapkan ringkasan checkout.`,
    };
  }

  return {
    canPrepareCheckout: true,
    itemCount,
    message: "Minimum pembelian terpenuhi. Ringkasan ini masih simulasi lokal.",
  };
}
