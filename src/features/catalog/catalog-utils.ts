import type {
  CatalogFilter,
  DealVariant,
  SimulatedDeal,
} from "./types";
import type { CartLine } from "../cart/types";

const currencyFormatter = new Intl.NumberFormat("id-ID", {
  maximumFractionDigits: 0,
});

export function formatRupiah(amountIdr: number): string {
  return `Rp${currencyFormatter.format(amountIdr)}`;
}

export function getReferencePrice(
  deal: SimulatedDeal,
  variant?: DealVariant,
  customizations?: CartLine["customizations"],
): number {
  return deal.referencePriceIdr + (variant?.priceAdjustmentIdr ?? 0) +
    getCustomizationAdjustment(deal, customizations);
}

export function getDealPrice(
  deal: SimulatedDeal,
  variant?: DealVariant,
  customizations?: CartLine["customizations"],
): number {
  return deal.dealPriceIdr + (variant?.priceAdjustmentIdr ?? 0) +
    getCustomizationAdjustment(deal, customizations);
}

export function getCustomizationAdjustment(
  deal: SimulatedDeal,
  selection?: CartLine["customizations"],
): number {
  if (!selection) return 0;
  return (deal.customizationGroups ?? []).reduce((total, group) => {
    const choice = group.choices.find((item) => item.id === selection[group.id]);
    return total + (choice?.priceAdjustmentIdr ?? 0);
  }, 0);
}

export function getCustomizationLabels(
  deal: SimulatedDeal,
  selection?: CartLine["customizations"],
): string[] {
  if (!selection) return [];
  return (deal.customizationGroups ?? []).flatMap((group) => {
    const choice = group.choices.find((item) => item.id === selection[group.id]);
    return choice ? [`${group.label}: ${choice.label}`] : [];
  });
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

