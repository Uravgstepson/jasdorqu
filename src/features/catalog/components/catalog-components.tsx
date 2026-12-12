"use client";

import { useEffect, useState } from "react";
import type { CartSelection } from "../../cart/types";
import {
  formatRupiah,
  getDealPrice,
  getDealSavings,
  getReferencePrice,
} from "../catalog-utils";
import { catalogCategories } from "../data/mock-deals";
import type {
  CatalogFilter,
  DealVariant,
  SimulatedDeal,
} from "../types";

export function SimulationNotice({ previewMode = false }: { previewMode?: boolean }) {
  return (
    <aside className="mx-jq-page mt-4 rounded-jq-card border border-jq-brand-outline/40 bg-jq-brand-tint px-4 py-3 text-xs leading-5 text-jq-ink">
      {previewMode ? (
        <><strong className="font-black">DEVELOPMENT PREVIEW · DATA DEMO.</strong> Checkout dan pembayaran disimulasikan; tidak ada transaksi uang, notifikasi WhatsApp, atau perubahan database produksi.</>
      ) : (
        <><strong className="font-black">Info pesanan.</strong> Menu dan harga mengikuti outlet yang dipilih. Harga serta ketersediaan diperiksa ulang server sebelum order disimpan. Pembayaran sungguhan belum tersedia.</>
      )}
    </aside>
  );
}

export function CatalogHeader({
  search,
  onSearchChange,
  onClearSearch,
}: {
  search: string;
  onSearchChange: (value: string) => void;
  onClearSearch: () => void;
}) {
  return (
    <header className="bg-jq-brand px-jq-page pb-6 pt-7 text-jq-white">
      <p className="text-xs font-medium text-[#c8dfcf]">JasdorQU · pickup deals</p>
      <h1 className="mt-1 text-3xl font-black tracking-[-0.05em]">
        Deal makanan dekat kamu
      </h1>
      <p className="mt-2 max-w-xl text-sm leading-6 text-[#c8dfcf]">
        Jelajahi deal pickup dengan label sumber informasi yang jelas.
      </p>
      <CatalogSearch
        value={search}
        onChange={onSearchChange}
        onClear={onClearSearch}
      />
    </header>
  );
}

function CatalogSearch({
  value,
  onChange,
  onClear,
}: {
  value: string;
  onChange: (value: string) => void;
  onClear: () => void;
}) {
  return (
    <div className="relative mt-5">
      <label htmlFor="catalog-search" className="sr-only">
        Cari produk, merchant contoh, atau outlet contoh
      </label>
      <span
        className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-jq-ink-muted"
        aria-hidden="true"
      >
        ⌕
      </span>
      <input
        id="catalog-search"
        type="search"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder="Cari kopi, teh, camilan..."
        className="min-h-12 w-full rounded-jq-capsule border border-white/70 bg-jq-white px-11 pr-16 text-sm text-jq-ink outline-none placeholder:text-jq-ink-muted focus-visible:ring-2 focus-visible:ring-jq-lime"
      />
      {value && (
        <button
          type="button"
          onClick={onClear}
          className="absolute right-2 top-1/2 min-h-10 -translate-y-1/2 rounded-jq-capsule px-3 text-xs font-bold text-jq-brand-soft hover:bg-jq-mint focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-jq-brand"
        >
          Hapus
        </button>
      )}
    </div>
  );
}

export function CategoryNavigation({
  selected,
  onSelect,
}: {
  selected: CatalogFilter;
  onSelect: (category: CatalogFilter) => void;
}) {
  return (
    <nav aria-label="Kategori produk" className="flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none]">
      {catalogCategories.map((category) => (
        <button
          key={category.id}
          type="button"
          aria-pressed={selected === category.id}
          onClick={() => onSelect(category.id)}
          className={`min-h-11 shrink-0 rounded-jq-capsule px-4 text-xs font-bold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-jq-brand ${
            selected === category.id
              ? "bg-jq-brand text-jq-white"
              : "bg-jq-white text-jq-ink-muted hover:bg-jq-mint"
          }`}
        >
          {category.label}
        </button>
      ))}
    </nav>
  );
}

function AvailabilityBadge({ deal }: { deal: SimulatedDeal }) {
  const available = deal.availability === "available";

  return (
    <span
      className={`inline-flex min-h-7 items-center rounded-jq-capsule px-2.5 text-[10px] font-bold ${
        available
          ? "bg-jq-mint text-jq-brand-dark"
          : "bg-[#f7dfd9] text-[#8a3227]"
      }`}
    >
      {available ? (deal.simulation ? "Tersedia · simulasi" : "Tersedia · dicatat admin") : (deal.simulation ? "Tidak tersedia · simulasi" : "Tidak tersedia")}
    </span>
  );
}

function ProductArtwork({ deal }: { deal: SimulatedDeal }) {
  return (
    <div
      role="img"
      aria-label={`Ilustrasi contoh ${deal.name}`}
      className={`flex h-28 items-center justify-center rounded-jq-card ${deal.imageTone} sm:h-32`}
    >
      <span aria-hidden="true" className="text-5xl drop-shadow-sm">
        {deal.imageLabel}
      </span>
    </div>
  );
}

function DealPrice({ deal }: { deal: SimulatedDeal }) {
  const savings = getDealSavings(deal);

  return (
    <div>
      <p className="text-lg font-black tracking-tight text-jq-brand-soft">
        {formatRupiah(deal.dealPriceIdr)}
      </p>
      <p className="mt-0.5 text-xs text-jq-ink-muted">
        {deal.simulation ? "Harga contoh" : "Harga referensi"} <s>{formatRupiah(deal.referencePriceIdr)}</s>
      </p>
      <p className="mt-1 text-xs font-bold text-jq-brand-dark">
        Hemat {formatRupiah(savings.amountIdr)} ({savings.percentage}%){deal.simulation ? " · simulasi" : ""}
      </p>
    </div>
  );
}

function ProductCard({
  deal,
  featured = false,
  onSelect,
}: {
  deal: SimulatedDeal;
  featured?: boolean;
  onSelect: (deal: SimulatedDeal) => void;
}) {
  return (
    <article
      className={`flex flex-col rounded-jq-card-large border border-jq-border bg-jq-white p-3 shadow-sm ${
        featured ? "w-[min(82vw,340px)] shrink-0" : "min-w-0"
      }`}
    >
      <ProductArtwork deal={deal} />
      <div className="flex flex-1 flex-col pt-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="rounded-jq-capsule bg-jq-cream px-2.5 py-1 text-[10px] font-black uppercase tracking-[0.08em] text-jq-brand-dark">
            {deal.simulation ? "Produk DEMO" : "Deal merchant"}
          </span>
          <AvailabilityBadge deal={deal} />
        </div>
        <h3 className="mt-3 text-base font-black leading-5">{deal.name}</h3>
        <p className="mt-1 text-xs font-semibold leading-5 text-jq-ink-muted">
          {deal.merchantName}
        </p>
        <p className="text-xs leading-5 text-jq-ink-muted">{deal.outletName}</p>
        <div className="mt-3 border-t border-jq-border pt-3">
          <DealPrice deal={deal} />
        </div>
        <button
          type="button"
          onClick={() => onSelect(deal)}
          className="jq-button-primary mt-4 w-full"
          aria-label={`Lihat detail simulasi ${deal.name}`}
        >
          Lihat detail deal
        </button>
      </div>
    </article>
  );
}

export function FeaturedDeals({
  deals,
  onSelect,
}: {
  deals: readonly SimulatedDeal[];
  onSelect: (deal: SimulatedDeal) => void;
}) {
  if (deals.length === 0) return null;

  return (
    <section aria-labelledby="featured-title">
      <div className="mb-3 flex items-end justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.12em] text-jq-ink-muted">
            Pilihan contoh
          </p>
          <h2 id="featured-title" className="mt-1 text-xl font-black tracking-tight">
            Deal unggulan
          </h2>
        </div>
        <span className="pb-1 text-[10px] font-bold text-jq-ink-muted">
          Khusus outlet pilihan
        </span>
      </div>
      <div className="flex gap-3 overflow-x-auto pb-2 [scrollbar-width:none]">
        {deals.map((deal) => (
          <ProductCard
            key={deal.id}
            deal={deal}
            featured
            onSelect={onSelect}
          />
        ))}
      </div>
    </section>
  );
}

export function ProductGrid({
  deals,
  onSelect,
}: {
  deals: readonly SimulatedDeal[];
  onSelect: (deal: SimulatedDeal) => void;
}) {
  if (deals.length === 0) {
    return (
      <div className="rounded-jq-card-large border border-dashed border-jq-border bg-jq-white p-6 text-center">
        <p className="font-bold">Belum ada penawaran untuk outlet ini</p>
        <p className="mt-2 text-sm leading-6 text-jq-ink-muted">
          Coba kata pencarian atau kategori lain, atau pilih outlet lain yang menerima pesanan.
        </p>
      </div>
    );
  }

  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {deals.map((deal) => (
        <ProductCard key={deal.id} deal={deal} onSelect={onSelect} />
      ))}
    </div>
  );
}

export function ProductDetailDialog({
  deal,
  allowSimulationCheckout = false,
  onClose,
  onAddToCart,
}: {
  deal: SimulatedDeal;
  allowSimulationCheckout?: boolean;
  onClose: () => void;
  onAddToCart: (selection: CartSelection) => boolean;
}) {
  const [selectedVariantId, setSelectedVariantId] = useState<string | null>(
    deal.variants[0]?.id ?? null,
  );
  const [quantity, setQuantity] = useState(1);
  const [selectedCustomizations, setSelectedCustomizations] = useState<Record<string, string>>(
    () => Object.fromEntries((deal.customizationGroups ?? []).map((group) => [group.id, group.choices[0]?.id ?? ""])),
  );
  const selectedVariant = deal.variants.find(
    (variant) => variant.id === selectedVariantId,
  );
  const unavailable = deal.availability !== "available";
  const dealPrice = getDealPrice(deal, selectedVariant, selectedCustomizations);
  const referencePrice = getReferencePrice(deal, selectedVariant, selectedCustomizations);
  const savingsAmount = Math.max(0, referencePrice - dealPrice);
  const savingsPercentage =
    referencePrice > 0 ? Math.round((savingsAmount / referencePrice) * 100) : 0;
  const maxQuantity = Math.min(99, deal.stockQuantity ?? 99);

  useEffect(() => {
    function handleEscape(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }

    window.addEventListener("keydown", handleEscape);
    return () => window.removeEventListener("keydown", handleEscape);
  }, [onClose]);

  const addSelection = () => {
    if (unavailable || quantity < 1 || quantity > 99) return;

    const added = onAddToCart({
      productId: deal.id,
      outletId: deal.outletId,
      variantId: selectedVariantId,
      quantity,
      customizations: selectedCustomizations,
    });
    if (added) onClose();
  };

  return (
    <div
      className="fixed inset-0 z-40 flex items-end justify-center bg-jq-ink/55 sm:items-center sm:p-4"
      onClick={onClose}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="product-detail-title"
        className="max-h-[92dvh] w-full max-w-xl overflow-y-auto rounded-t-[1.75rem] bg-jq-cream p-4 shadow-2xl sm:rounded-jq-card-large sm:p-6"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="mb-3 flex items-center justify-between gap-3">
          <p className="text-xs font-bold uppercase tracking-[0.12em] text-jq-brand-soft">
            {deal.simulation ? "Detail deal simulasi" : "Penawaran merchant"}
          </p>
          <button
            type="button"
            onClick={onClose}
            className="min-h-11 min-w-11 rounded-jq-capsule bg-jq-white text-lg font-bold text-jq-ink hover:bg-jq-mint focus-visible:outline-2 focus-visible:outline-jq-brand"
            aria-label="Tutup detail produk"
          >
            ×
          </button>
        </div>

        <ProductArtwork deal={deal} />
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
          <h2 id="product-detail-title" className="text-2xl font-black tracking-tight">
            {deal.name}
          </h2>
          <AvailabilityBadge deal={deal} />
        </div>
        <p className="mt-2 text-sm font-bold">{deal.merchantName}</p>
        <p className="text-sm text-jq-ink-muted">{deal.outletName}</p>
        <p className="mt-3 text-sm leading-6 text-jq-ink-muted">
          {deal.description}
        </p>

        <div className="mt-4 rounded-jq-card border border-jq-border bg-jq-white p-4">
          <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-jq-ink-muted">
            {deal.simulation ? "Harga contoh · simulasi" : "Harga penawaran"}
          </p>
          <p className="mt-1 text-2xl font-black text-jq-brand-soft">
            {formatRupiah(dealPrice)}
          </p>
          <p className="mt-1 text-sm text-jq-ink-muted">
            Harga referensi <s>{formatRupiah(referencePrice)}</s>
          </p>
          <p className="mt-1 text-sm font-bold text-jq-brand-dark">
            Hemat {formatRupiah(savingsAmount)} ({savingsPercentage}%){deal.simulation ? " · simulasi" : ""}
          </p>
        </div>

        {deal.variants.length > 0 && (
          <fieldset className="mt-4">
            <legend className="mb-2 text-sm font-bold">Pilihan varian</legend>
            <div className="grid grid-cols-2 gap-2">
              {deal.variants.map((variant: DealVariant) => (
                <label
                  key={variant.id}
                  className={`flex min-h-12 cursor-pointer items-center gap-2 rounded-jq-card border px-3 text-sm font-semibold ${
                    selectedVariantId === variant.id
                      ? "border-jq-brand bg-jq-mint text-jq-brand-dark"
                      : "border-jq-border bg-jq-white"
                  }`}
                >
                  <input
                    type="radio"
                    name="deal-variant"
                    value={variant.id}
                    checked={selectedVariantId === variant.id}
                    onChange={() => setSelectedVariantId(variant.id)}
                    disabled={unavailable}
                    className="accent-[#006241]"
                  />
                  <span className="flex-1">{variant.label}</span>
                  {variant.priceAdjustmentIdr > 0 && (
                    <span className="text-xs text-jq-ink-muted">
                      +{formatRupiah(variant.priceAdjustmentIdr)}
                    </span>
                  )}
                </label>
              ))}
            </div>
            {deal.simulation && <p className="mt-2 text-xs text-jq-ink-muted">Varian ini hanya contoh simulasi.</p>}
          </fieldset>
        )}

        {(deal.customizationGroups ?? []).map((group) => (
          <fieldset key={group.id} className="mt-4">
            <legend className="mb-2 text-sm font-bold">{group.label}</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {group.choices.map((choice) => (
                <label key={choice.id} className={`flex min-h-12 cursor-pointer items-center gap-2 rounded-jq-card border px-3 text-sm font-semibold ${
                  selectedCustomizations[group.id] === choice.id
                    ? "border-jq-brand bg-jq-mint text-jq-brand-dark"
                    : "border-jq-border bg-jq-white"
                }`}>
                  <input
                    type="radio"
                    name={`customization-${group.id}`}
                    value={choice.id}
                    checked={selectedCustomizations[group.id] === choice.id}
                    onChange={() => setSelectedCustomizations((current) => ({ ...current, [group.id]: choice.id }))}
                    disabled={unavailable}
                    className="accent-[#006241]"
                  />
                  <span className="flex-1">{choice.label}</span>
                  {choice.priceAdjustmentIdr > 0 && <span className="text-xs text-jq-ink-muted">+{formatRupiah(choice.priceAdjustmentIdr)}</span>}
                </label>
              ))}
            </div>
          </fieldset>
        ))}

        <div className="mt-4 flex items-center justify-between rounded-jq-card border border-jq-border bg-jq-white p-3">
          <span>
            <span className="block text-sm font-bold">Jumlah</span>
            <span className="text-xs text-jq-ink-muted">{deal.stockQuantity === null || deal.stockQuantity === undefined ? "1–99 item" : `Stok simulasi: ${deal.stockQuantity}`}</span>
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setQuantity((current) => Math.max(1, current - 1))}
              disabled={quantity <= 1 || unavailable}
              className="min-h-11 min-w-11 rounded-jq-capsule border border-jq-border font-bold disabled:opacity-40"
              aria-label="Kurangi jumlah"
            >
              −
            </button>
            <output className="w-8 text-center font-black" aria-live="polite">
              {quantity}
            </output>
            <button
              type="button"
              onClick={() => setQuantity((current) => Math.min(99, current + 1))}
              disabled={quantity >= maxQuantity || unavailable}
              className="min-h-11 min-w-11 rounded-jq-capsule border border-jq-border font-bold disabled:opacity-40"
              aria-label="Tambah jumlah"
            >
              +
            </button>
          </div>
        </div>

        {deal.simulation && !allowSimulationCheckout ? (
          <p className="mt-4 rounded-jq-card border border-jq-border bg-jq-white p-3 text-sm font-semibold text-jq-ink-muted">
            Deal contoh hanya untuk pratinjau. Checkout tersedia untuk penawaran merchant yang tersimpan di database.
          </p>
        ) : unavailable ? (
          <p className="mt-4 rounded-jq-card border border-[#e8c5bd] bg-[#f7dfd9] p-3 text-sm font-semibold text-[#8a3227]">
            Deal contoh ini sedang tidak tersedia di simulasi. Tombol tambah
            dinonaktifkan.
          </p>
        ) : (
          <button
            type="button"
            onClick={addSelection}
            className="jq-button-primary mt-4 w-full"
          >
            Tambah {quantity} ke keranjang · {formatRupiah(dealPrice * quantity)}
          </button>
        )}
      </section>
    </div>
  );
}
