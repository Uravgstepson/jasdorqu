export const catalogCategoryIds = [
  "coffee",
  "non-coffee",
  "tea",
  "food",
  "snacks",
] as const;

export type CatalogCategoryId = (typeof catalogCategoryIds)[number];
export type CatalogFilter = "all" | CatalogCategoryId;
export type DealAvailability = "available" | "unavailable";

export interface CatalogCategory {
  id: CatalogFilter;
  label: string;
}

export interface DealVariant {
  id: string;
  label: string;
  priceAdjustmentIdr: number;
}

export interface DealCustomizationChoice {
  id: string;
  label: string;
  priceAdjustmentIdr: number;
}

export interface DealCustomizationGroup {
  id: string;
  label: string;
  choices: readonly DealCustomizationChoice[];
}

export interface SimulatedDeal {
  id: string;
  name: string;
  merchantName: string;
  outletId: string;
  outletName: string;
  category: CatalogCategoryId;
  description: string;
  imageTone: string;
  imageLabel: string;
  referencePriceIdr: number;
  dealPriceIdr: number;
  availability: DealAvailability;
  featured: boolean;
  simulation: boolean;
  variants: readonly DealVariant[];
  stockQuantity?: number | null;
  customizationGroups?: readonly DealCustomizationGroup[];
}

