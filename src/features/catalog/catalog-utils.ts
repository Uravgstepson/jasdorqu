import type {
  CatalogFilter,
  DealVariant,
  SimulatedDeal,
} from "./types";

const currencyFormatter = new Intl.NumberFormat("id-ID", {
  maximumFractionDigits: 0,
});

export function formatRupiah(amountIdr: number): string {
  return `Rp${currencyFormatter.format(amountIdr)}`;
}

export function getReferencePrice(
  deal: SimulatedDeal,
  variant?: DealVariant,
): number {
  return deal.referencePriceIdr + (variant?.priceAdjustmentIdr ?? 0);
}

export function getDealPrice(
  deal: SimulatedDeal,
  variant?: DealVariant,
): number {
  return deal.dealPriceIdr + (variant?.priceAdjustmentIdr ?? 0);
}

export function getDealSavings(deal: SimulatedDeal): {
  amountIdr: number;
  percentage: number;
} {
  const amountIdr = Math.max(0, deal.referencePriceIdr - deal.dealPriceIdr);
  const percentage =
    deal.referencePriceIdr > 0
      ? Math.round((amountIdr / deal.referencePriceIdr) * 100)
      : 0;

  return { amountIdr, percentage };
}

export function filterDeals(
  deals: readonly SimulatedDeal[],
  category: CatalogFilter,
  search: string,
): SimulatedDeal[] {
  const query = search.trim().toLocaleLowerCase("id-ID");

  return deals.filter((deal) => {
    const matchesCategory = category === "all" || deal.category === category;
    const searchableText = [
      deal.name,
      deal.merchantName,
      deal.outletName,
      deal.description,
    ]
      .join(" ")
      .toLocaleLowerCase("id-ID");

    return matchesCategory && (!query || searchableText.includes(query));
  });
}

