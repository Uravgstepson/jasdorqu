import { useState } from "react";
import { formatRupiah } from "../catalog-utils";
import { getCartLineKey } from "../../cart/cart-service";
import type {
  CartLine,
  CartSummary,
  CartValidation,
} from "../../cart/types";

export type CartPanelView = "cart" | "checkout-summary";

interface CartPanelProps {
  lines: readonly CartLine[];
  summary: CartSummary | null;
  validation: CartValidation;
  isReady: boolean;
  storageAvailable: boolean;
  view: CartPanelView;
  notice: string;
  onBrowse: () => void;
  onIncrease: (line: CartLine) => void;
  onDecrease: (line: CartLine) => void;
  onRemove: (line: CartLine) => void;
  onClear: () => void;
  onContinue: () => void;
  onIdentify: () => void;
  onBack: () => void;
}

export function CartPanel({
  lines,
  summary,
  validation,
  isReady,
  storageAvailable,
  view,
  notice,
  onBrowse,
  onIncrease,
  onDecrease,
  onRemove,
  onClear,
  onContinue,
  onIdentify,
  onBack,
}: CartPanelProps) {
  const [showClearConfirmation, setShowClearConfirmation] = useState(false);

  if (!isReady) {
    return (
      <>
        <CartHeader />
        <section className="px-jq-page pt-7" aria-live="polite">
          <div className="rounded-jq-card-large border border-jq-border bg-jq-white p-6 text-center text-sm text-jq-ink-muted">
            Memuat keranjang lokal…
          </div>
        </section>
      </>
    );
  }

  if (view === "checkout-summary" && summary) {
    return <CheckoutPreparationSummary summary={summary} onBack={onBack} onIdentify={onIdentify} />;
  }

  return (
    <>
      <CartHeader />

      {!storageAvailable && (
        <p
          role="status"
          className="mx-jq-page mt-4 rounded-jq-card border border-[#e8c5bd] bg-[#f7dfd9] p-3 text-sm leading-5 text-[#8a3227]"
        >
          Penyimpanan lokal browser tidak tersedia. Keranjang hanya tersimpan
          selama tab ini terbuka.
        </p>
      )}

      {notice && (
        <p
          role="status"
          className="mx-jq-page mt-4 rounded-jq-card border border-jq-brand-outline bg-jq-white p-3 text-sm font-semibold text-jq-brand-dark"
        >
          {notice}
        </p>
      )}

      {lines.length === 0 || !summary ? (
        <section className="px-jq-page pt-7">
          <div className="rounded-jq-card-large border border-jq-border bg-jq-white p-6 text-center shadow-sm">
            <span className="text-3xl" aria-hidden="true">
              🛍️
            </span>
            <h2 className="mt-3 text-base font-black">Keranjang masih kosong</h2>
            <p className="mt-2 text-sm leading-6 text-jq-ink-muted">
              Pilih deal simulasi untuk menaruh contoh item di sini.
            </p>
            <button type="button" onClick={onBrowse} className="jq-button-primary mt-4">
              Jelajahi deal
            </button>
          </div>
        </section>
      ) : (
        <section className="space-y-4 px-jq-page pt-7">
          <div className="rounded-jq-card-large border border-jq-border bg-jq-white p-4 shadow-sm">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.12em] text-jq-ink-muted">
                  Satu outlet untuk satu keranjang
                </p>
                <h2 className="mt-1 font-black">{summary.outletName}</h2>
                <p className="mt-1 text-xs font-semibold text-jq-ink-muted">
                  {summary.merchantName}
                </p>
              </div>
              <span className="rounded-jq-capsule bg-jq-mint px-3 py-1 text-xs font-black text-jq-brand-dark">
                {summary.itemCount} item · simulasi
              </span>
            </div>

            <ul className="mt-4 divide-y divide-jq-border border-t border-jq-border">
              {summary.lines.map((line) => (
                <li
                  key={getCartLineKey(line)}
                  className="py-4"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-bold">{line.name}</p>
                      {line.variantLabel && (
                        <p className="text-xs text-jq-ink-muted">
                          Ukuran contoh: {line.variantLabel}
                        </p>
                      )}
                      <p className="mt-1 text-xs text-jq-ink-muted">
                        {formatRupiah(line.unitDealPriceIdr)} / item · harga simulasi
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="text-sm font-black">
                        {formatRupiah(line.dealSubtotalIdr)}
                      </p>
                      <p className="text-xs text-jq-ink-muted">
                        Hemat {formatRupiah(line.savingsIdr)}
                      </p>
                    </div>
                  </div>

                  <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onDecrease(line)}
                        disabled={line.quantity <= 1}
                        className="min-h-11 min-w-11 rounded-jq-capsule border border-jq-border font-bold disabled:cursor-not-allowed disabled:opacity-40"
                        aria-label={`Kurangi jumlah ${line.name}${line.variantLabel ? ` ukuran ${line.variantLabel}` : ""}`}
                      >
                        −
                      </button>
                      <output className="w-8 text-center font-black" aria-live="polite">
                        {line.quantity}
                      </output>
                      <button
                        type="button"
                        onClick={() => onIncrease(line)}
                        disabled={line.quantity >= 99}
                        className="min-h-11 min-w-11 rounded-jq-capsule border border-jq-border font-bold disabled:cursor-not-allowed disabled:opacity-40"
                        aria-label={`Tambah jumlah ${line.name}${line.variantLabel ? ` ukuran ${line.variantLabel}` : ""}`}
                      >
                        +
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => onRemove(line)}
                      className="min-h-11 rounded-jq-capsule px-3 text-sm font-bold text-[#9d3429] hover:bg-[#f7dfd9] focus-visible:outline-2 focus-visible:outline-jq-brand"
                      aria-label={`Hapus ${line.name}${line.variantLabel ? ` ukuran ${line.variantLabel}` : ""}`}
                    >
                      Hapus item
                    </button>
                  </div>
                </li>
              ))}
            </ul>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-jq-border pt-4">
              <button
                type="button"
                onClick={() => setShowClearConfirmation(true)}
                className="min-h-11 rounded-jq-capsule border border-jq-border px-4 text-sm font-bold text-jq-ink-muted hover:bg-jq-cream focus-visible:outline-2 focus-visible:outline-jq-brand"
              >
                Kosongkan keranjang
              </button>
              <div className="text-right">
                <p className="text-xs text-jq-ink-muted">Total deal simulasi</p>
                <p className="text-lg font-black text-jq-brand-dark">
                  {formatRupiah(summary.dealTotalIdr)}
                </p>
              </div>
            </div>
          </div>

          <div
            className={`rounded-jq-card border p-4 text-sm leading-6 ${
              validation.canPrepareCheckout
                ? "border-jq-brand-outline/40 bg-jq-brand-tint text-jq-ink"
                : "border-jq-border bg-jq-white text-jq-ink-muted"
            }`}
          >
            <p className="font-black">
              {validation.canPrepareCheckout
                ? "Minimum pembelian terpenuhi"
                : "Minimum pembelian 2 item"}
            </p>
            <p className="mt-1">{validation.message}</p>
          </div>

          <button
            type="button"
            onClick={onContinue}
            className="jq-button-primary w-full"
          >
            Siapkan ringkasan checkout simulasi
          </button>
          <p className="text-center text-xs leading-5 text-jq-ink-muted">
            Ini hanya persiapan ringkasan. Belum ada checkout, pesanan, atau pembayaran.
          </p>
        </section>
      )}

      {showClearConfirmation && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-jq-ink/60 p-4">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="clear-cart-title"
            className="w-full max-w-sm rounded-jq-card-large bg-jq-white p-5 shadow-2xl"
          >
            <h2 id="clear-cart-title" className="text-xl font-black">
              Kosongkan keranjang?
            </h2>
            <p className="mt-2 text-sm leading-6 text-jq-ink-muted">
              Semua item dan outlet contoh akan dihapus dari keranjang lokal.
            </p>
            <div className="mt-5 grid gap-2">
              <button
                type="button"
                onClick={() => {
                  setShowClearConfirmation(false);
                  onClear();
                }}
                className="jq-button-primary w-full"
              >
                Ya, kosongkan keranjang
              </button>
              <button
                type="button"
                onClick={() => setShowClearConfirmation(false)}
                className="min-h-11 rounded-jq-capsule border border-jq-border px-4 text-sm font-bold text-jq-ink hover:bg-jq-cream focus-visible:outline-2 focus-visible:outline-jq-brand"
              >
                Batal
              </button>
            </div>
          </section>
        </div>
      )}
    </>
  );
}

function CartHeader() {
  return (
    <header className="bg-jq-brand px-jq-page pb-7 pt-7 text-jq-white">
      <p className="text-xs text-[#c8dfcf]">Keranjang lokal</p>
      <h1 className="mt-1 text-3xl font-black tracking-[-0.05em]">
        Keranjang simulasi
      </h1>
      <p className="mt-2 text-sm leading-6 text-[#c8dfcf]">
        Tidak ada pesanan yang dikirim ke merchant dari halaman ini.
      </p>
    </header>
  );
}

function CheckoutPreparationSummary({
  summary,
  onBack,
  onIdentify,
}: {
  summary: CartSummary;
  onBack: () => void;
  onIdentify: () => void;
}) {
  return (
    <>
      <header className="bg-jq-brand px-jq-page pb-7 pt-7 text-jq-white">
        <p className="text-xs text-[#c8dfcf]">Persiapan checkout · simulasi</p>
        <h1 className="mt-1 text-3xl font-black tracking-[-0.05em]">
          Ringkasan pickup
        </h1>
        <p className="mt-2 text-sm leading-6 text-[#c8dfcf]">
          Ringkasan ini belum membuat pesanan dan tidak memulai pembayaran.
        </p>
      </header>

      <section className="space-y-4 px-jq-page pt-7">
        <div className="rounded-jq-card-large border border-jq-border bg-jq-white p-4 shadow-sm">
          <p className="text-xs font-bold uppercase tracking-[0.12em] text-jq-ink-muted">
            Outlet pickup contoh
          </p>
          <h2 className="mt-1 font-black">{summary.outletName}</h2>
          <p className="mt-1 text-sm text-jq-ink-muted">{summary.merchantName}</p>

          <ul className="mt-4 divide-y divide-jq-border border-t border-jq-border">
            {summary.lines.map((line) => (
              <li
                key={getCartLineKey(line)}
                className="flex items-start justify-between gap-3 py-3"
              >
                <div className="min-w-0">
                  <p className="font-bold">{line.name}</p>
                  {line.variantLabel && (
                    <p className="text-xs text-jq-ink-muted">
                      Ukuran contoh: {line.variantLabel}
                    </p>
                  )}
                  <p className="text-xs text-jq-ink-muted">
                    {line.quantity} × {formatRupiah(line.unitDealPriceIdr)} / item
                  </p>
                  <p className="text-xs font-semibold text-jq-brand-dark">
                    Hemat {formatRupiah(line.savingsIdr)}
                  </p>
                </div>
                <span className="shrink-0 text-sm font-black">
                  {formatRupiah(line.dealSubtotalIdr)}
                </span>
              </li>
            ))}
          </ul>

          <dl className="space-y-2 border-t border-jq-border pt-4 text-sm">
            <div className="flex justify-between gap-3 text-jq-ink-muted">
              <dt>Total item</dt>
              <dd className="font-bold text-jq-ink">{summary.itemCount}</dd>
            </div>
            <div className="flex justify-between gap-3 text-jq-ink-muted">
              <dt>Total harga referensi · simulasi</dt>
              <dd>{formatRupiah(summary.referenceTotalIdr)}</dd>
            </div>
            <div className="flex justify-between gap-3 font-semibold text-jq-brand-dark">
              <dt>Total penghematan · simulasi</dt>
              <dd>{formatRupiah(summary.savingsTotalIdr)}</dd>
            </div>
            <div className="flex justify-between gap-3 border-t border-jq-border pt-3 text-base font-black">
              <dt>Total harga deal · simulasi</dt>
              <dd>{formatRupiah(summary.dealTotalIdr)}</dd>
            </div>
          </dl>
        </div>

        <p className="rounded-jq-card border border-jq-brand-outline/40 bg-jq-brand-tint p-4 text-sm leading-6 text-jq-ink">
          Ketersediaan outlet dan total final perlu dikonfirmasi pada tahap integrasi.
          Belum ada pesanan atau pembayaran yang dibuat.
        </p>
        <div className="grid gap-2 sm:grid-cols-2">
          <button type="button" onClick={onBack} className="min-h-12 rounded-jq-capsule border border-jq-border px-4 text-sm font-bold text-jq-ink">
            Kembali ke keranjang
          </button>
          <button type="button" onClick={onIdentify} className="jq-button-primary w-full">
            Lanjut dengan identitas
          </button>
        </div>
      </section>
    </>
  );
}
