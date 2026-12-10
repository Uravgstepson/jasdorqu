export interface DealPriceBreakdown {
  grossMarginIdr: number;
  grossMarginPercentage: number;
  customerSavingsIdr: number;
}

export function calculateDealPrices(input: {
  referencePriceIdr: number;
  merchantAgreedPriceIdr: number;
  sellingPriceIdr: number;
}): DealPriceBreakdown {
  const { referencePriceIdr, merchantAgreedPriceIdr, sellingPriceIdr } = input;
  for (const value of [referencePriceIdr, merchantAgreedPriceIdr, sellingPriceIdr]) {
    if (!Number.isSafeInteger(value) || value < 0) {
      throw new Error("Harga harus integer rupiah non-negatif.");
    }
  }
  const grossMarginIdr = sellingPriceIdr - merchantAgreedPriceIdr;
  return {
    grossMarginIdr,
    grossMarginPercentage: sellingPriceIdr > 0 ? (grossMarginIdr / sellingPriceIdr) * 100 : 0,
    customerSavingsIdr: referencePriceIdr - sellingPriceIdr,
  };
}
