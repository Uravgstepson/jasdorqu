import { calculateDealPrices } from "./pricing.ts";

export function validateDealConfiguration(input: {
  name: string;
  referencePriceIdr: unknown;
  merchantAgreedPriceIdr: unknown;
  sellingPriceIdr: unknown;
  startsAt: string;
  endsAt: string;
}) {
  if (!input.name.trim()) return "Nama deal wajib diisi.";
  try {
    calculateDealPrices({
      referencePriceIdr: input.referencePriceIdr as number,
      merchantAgreedPriceIdr: input.merchantAgreedPriceIdr as number,
      sellingPriceIdr: input.sellingPriceIdr as number,
    });
  } catch {
    return "Harga harus integer rupiah non-negatif.";
  }
  const starts = Date.parse(input.startsAt);
  const ends = Date.parse(input.endsAt);
  if (!Number.isFinite(starts) || !Number.isFinite(ends) || ends <= starts) {
    return "Periode deal tidak valid; waktu berakhir harus setelah waktu mulai.";
  }
  return null;
}

export function isDealEligibleForApproval(input: {
  merchantActive: boolean;
  outletActive: boolean;
  productActive: boolean;
  dealName: string;
  dealEndsAt: string;
  availability: string | null;
  hasActiveVariants: boolean;
  variantId: string | null;
  variantBelongsToProduct: boolean;
  variantReferencePriceIdr: number | null;
  referencePriceIdr: number;
}) {
  if (!input.merchantActive || !input.outletActive || !input.productActive) return false;
  if (!input.dealName.trim() || !Number.isFinite(Date.parse(input.dealEndsAt)) || Date.parse(input.dealEndsAt) <= Date.now() || input.availability !== "available") return false;
  if (input.hasActiveVariants && !input.variantId) return false;
  if (input.variantId && (!input.variantBelongsToProduct || input.variantReferencePriceIdr !== input.referencePriceIdr)) return false;
  return true;
}
