import { useState, type FormEvent } from "react";
import { formatRupiah } from "../../catalog/catalog-utils";
import type { CartSummary } from "../../cart/types";
import type { CustomerSnapshot } from "../types";

export type CheckoutStep = "identity" | "review";

interface CheckoutPanelProps {
  step: CheckoutStep;
  summary: CartSummary;
  customerName: string;
  customerPhone: string;
  errors: string[];
  isSaving: boolean;
  onNameChange: (value: string) => void;
  onPhoneChange: (value: string) => void;
  onIdentitySubmit: () => Promise<void>;
  onConfirm: () => Promise<boolean>;
  onBack: () => void;
  customer: CustomerSnapshot | null;
}

export function CheckoutPanel(props: CheckoutPanelProps) {
  const [showConfirmation, setShowConfirmation] = useState(false);

  if (props.step === "identity") {
    return (
      <>
        <CheckoutHeader eyebrow="Checkout · 1 dari 2" title="Identitas pelanggan" />
        <section className="space-y-4 px-jq-page pt-6">
          <div className="rounded-jq-card-large border border-jq-border bg-jq-white p-5 shadow-sm">
            <p className="text-sm leading-6 text-jq-ink-muted">
              Nama dipakai sebagai identitas pemanggilan pesanan oleh kasir. Kamu dapat lanjut tanpa membuat akun.
            </p>
            <form
              className="mt-5 space-y-4"
              onSubmit={(event: FormEvent<HTMLFormElement>) => {
                event.preventDefault();
                void props.onIdentitySubmit();
              }}
            >
              <label className="block text-sm font-bold" htmlFor="customer-name">
                Nama pelanggan <span className="text-[#9d3429]">*</span>
                <input
                  id="customer-name"
                  name="customerName"
                  autoComplete="name"
                  maxLength={120}
                  aria-required="true"
                  value={props.customerName}
                  onChange={(event) => props.onNameChange(event.target.value)}
                  className="mt-2 min-h-12 w-full rounded-jq-card border border-jq-border bg-jq-cream px-4 font-normal outline-none focus:border-jq-brand"
                  placeholder="Contoh: Rei"
                />
              </label>
              <label className="block text-sm font-bold" htmlFor="customer-phone">
                Nomor telepon <span className="font-normal text-jq-ink-muted">(opsional)</span>
                <input
                  id="customer-phone"
                  name="customerPhone"
                  type="tel"
                  autoComplete="tel"
                  inputMode="tel"
                  maxLength={32}
                  value={props.customerPhone}
                  onChange={(event) => props.onPhoneChange(event.target.value)}
                  className="mt-2 min-h-12 w-full rounded-jq-card border border-jq-border bg-jq-cream px-4 font-normal outline-none focus:border-jq-brand"
                  placeholder="Contoh: 0812 3456 7890"
                />
              </label>
              {props.errors.length > 0 && <ValidationErrors errors={props.errors} />}
              <button type="submit" disabled={props.isSaving} className="jq-button-primary w-full disabled:opacity-60">
                {props.isSaving ? "Memeriksa harga terbaru…" : "Lanjut ke review pesanan"}
              </button>
            </form>
          </div>
          <p className="rounded-jq-card border border-jq-border bg-jq-white p-4 text-xs leading-5 text-jq-ink-muted">
            Harga dan ketersediaan akan diperiksa ulang server sebelum order dibuat. Riwayat order guest hanya dapat dibuka dari sesi browser ini.
          </p>
          <button type="button" onClick={props.onBack} className="min-h-11 w-full rounded-jq-capsule font-bold text-jq-ink-muted">
            Kembali ke ringkasan
          </button>
        </section>
      </>
    );
  }

  return (
    <>
      <CheckoutHeader eyebrow="Checkout · 2 dari 2" title="Review pesanan" />
      <section className="space-y-4 px-jq-page pt-6">
        <div className="rounded-jq-card-large border border-jq-border bg-jq-white p-5 shadow-sm">
          <p className="text-xs font-bold uppercase tracking-[0.12em] text-jq-ink-muted">Identitas pemanggilan</p>
          <p className="mt-2 text-lg font-black">{props.customer?.name}</p>
          {props.customer?.phone && <p className="mt-1 text-sm text-jq-ink-muted">{props.customer.phone}</p>}
        </div>

        <div className="rounded-jq-card-large border border-jq-border bg-jq-white p-5 shadow-sm">
          <p className="text-xs font-bold uppercase tracking-[0.12em] text-jq-ink-muted">Outlet pickup</p>
          <h2 className="mt-1 text-lg font-black">{props.summary.outletName}</h2>
          <p className="mt-1 text-sm text-jq-ink-muted">{props.summary.merchantName}</p>
          <ul className="mt-4 divide-y divide-jq-border border-t border-jq-border">
            {props.summary.lines.map((line) => (
              <li key={`${line.productId}:${line.variantId ?? "default"}`} className="py-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-bold">{line.name}</p>
                    {line.variantLabel && <p className="text-xs text-jq-ink-muted">Varian: {line.variantLabel}</p>}
                    <p className="mt-1 text-xs text-jq-ink-muted">{line.quantity} × {formatRupiah(line.unitDealPriceIdr)} / item</p>
                  </div>
                  <p className="shrink-0 text-sm font-black">{formatRupiah(line.dealSubtotalIdr)}</p>
                </div>
                <p className="mt-1 text-xs text-jq-brand-dark">Hemat {formatRupiah(line.savingsIdr)}</p>
              </li>
            ))}
          </ul>
          <dl className="space-y-2 border-t border-jq-border pt-4 text-sm">
            <div className="flex justify-between gap-3 text-jq-ink-muted"><dt>Total item</dt><dd>{props.summary.itemCount}</dd></div>
            <div className="flex justify-between gap-3 text-jq-ink-muted"><dt>Total penghematan</dt><dd>{formatRupiah(props.summary.savingsTotalIdr)}</dd></div>
            <div className="flex justify-between gap-3 border-t border-jq-border pt-3 text-base font-black"><dt>Total pembayaran</dt><dd>{formatRupiah(props.summary.dealTotalIdr)}</dd></div>
          </dl>
        </div>

        {props.errors.length > 0 && <ValidationErrors errors={props.errors} />}
        <button type="button" disabled={props.isSaving} onClick={() => setShowConfirmation(true)} className="jq-button-primary w-full disabled:opacity-60">
          Konfirmasi order
        </button>
        <button type="button" onClick={props.onBack} className="min-h-11 w-full rounded-jq-capsule font-bold text-jq-ink-muted">
          Kembali ke identitas
        </button>
        <p className="text-center text-xs leading-5 text-jq-ink-muted">Harga di atas adalah kutipan server yang berlaku singkat. Belum ada pembayaran sungguhan.</p>
      </section>

      {showConfirmation && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-jq-ink/60 p-4">
          <section role="dialog" aria-modal="true" aria-labelledby="confirm-order-title" className="w-full max-w-sm rounded-jq-card-large bg-jq-white p-5 shadow-2xl">
            <h2 id="confirm-order-title" className="text-xl font-black">Buat order?</h2>
            <p className="mt-2 text-sm leading-6 text-jq-ink-muted">Server akan memeriksa ulang harga sebelum menyimpan order dengan status Menunggu pembayaran. Belum ada pembayaran sungguhan.</p>
            <div className="mt-5 grid gap-2">
              <button type="button" disabled={props.isSaving} onClick={async () => { await props.onConfirm(); setShowConfirmation(false); }} className="jq-button-primary w-full disabled:opacity-60">
                {props.isSaving ? "Menyimpan order…" : "Ya, buat order"}
              </button>
              <button type="button" disabled={props.isSaving} onClick={() => setShowConfirmation(false)} className="min-h-11 rounded-jq-capsule border border-jq-border px-4 text-sm font-bold">Batal</button>
            </div>
          </section>
        </div>
      )}
    </>
  );
}

function CheckoutHeader({ eyebrow, title }: { eyebrow: string; title: string }) {
  return (
    <header className="bg-jq-brand px-jq-page pb-7 pt-7 text-jq-white">
      <p className="text-xs text-[#c8dfcf]">{eyebrow}</p>
      <h1 className="mt-1 text-3xl font-black tracking-[-0.05em]">{title}</h1>
      <p className="mt-2 text-sm leading-6 text-[#c8dfcf]">Checkout tamu · tanpa akun</p>
    </header>
  );
}

function ValidationErrors({ errors }: { errors: string[] }) {
  return (
    <div role="alert" className="rounded-jq-card border border-[#e8c5bd] bg-[#f7dfd9] p-3 text-sm leading-5 text-[#8a3227]">
      <ul className="list-disc space-y-1 pl-5">{errors.map((error) => <li key={error}>{error}</li>)}</ul>
    </div>
  );
}
