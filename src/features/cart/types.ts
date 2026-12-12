export interface CartLine {
  productId: string;
  outletId: string;
  variantId: string | null;
  quantity: number;
  customizations?: Record<string, string>;
  isPreview?: boolean;
}

export type CartSelection = CartLine;

export interface CartSummaryLine extends CartLine {
  name: string;
  variantLabel: string | null;
  unitDealPriceIdr: number;
  unitReferencePriceIdr: number;
  dealSubtotalIdr: number;
  referenceSubtotalIdr: number;
  savingsIdr: number;
}

export interface CartSummary {
  outletId: string;
  outletName: string;
  merchantName: string;
  lines: CartSummaryLine[];
  itemCount: number;
  dealTotalIdr: number;
  referenceTotalIdr: number;
  savingsTotalIdr: number;
}

export interface CartValidation {
  canPrepareCheckout: boolean;
  itemCount: number;
  message: string;
}
