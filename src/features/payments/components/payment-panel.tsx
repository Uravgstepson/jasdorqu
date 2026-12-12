import { useMemo, useState } from "react";
import { formatRupiah } from "../../catalog/catalog-utils";
import type { Order } from "../../orders/types";
import type { PaymentMethod, PaymentRecord, PaymentTransactionRecord } from "../types";

interface PaymentPanelProps {
  order: Order;
  payments: readonly PaymentRecord[];
  transactions: readonly PaymentTransactionRecord[];
  isReady: boolean;
  storageAvailable: boolean;
  isCreating: boolean;
  notice: string;
  previewMode?: boolean;
  onCreateAttempt: (method: PaymentMethod) => void;
  onSimulatePayment?: (outcome: "paid" | "failed" | "expired") => void;
  onStartNewCheckout: () => void;
}

const methodLabels: Record<PaymentMethod, string> = {
  qris: "QRIS (simulasi)",
  virtual_account: "Virtual account (simulasi)",
  ewallet: "E-wallet (simulasi)",
};

const statusLabels: Record<PaymentRecord["status"], string> = {
  pending: "Menunggu konfirmasi provider",
  paid: "Dibayar terverifikasi",
  failed: "Pembayaran gagal",
  expired: "Kedaluwarsa",
  cancelled: "Dibatalkan",
  refund_pending: "Refund diproses",
  refunded: "Dikembalikan",
  partially_refunded: "Dikembalikan sebagian",
};

const transactionLabels: Record<PaymentTransactionRecord["type"], string> = {
  payment_initiated: "Payment attempt dibuat",
  payment_succeeded: "Pembayaran terkonfirmasi provider",
  payment_failed: "Pembayaran gagal",
  payment_expired: "Pembayaran kedaluwarsa",
  refund: "Catatan refund",
  partial_refund: "Catatan refund sebagian",
  webhook_rejected: "Webhook ditolak",
};

function safeCheckoutUrl(value: string | null): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}

export function PaymentPanel(props: PaymentPanelProps) {
  const [method, setMethod] = useState<PaymentMethod>("qris");
  const orderPayments = useMemo(
    () => props.payments.filter((payment) => payment.orderId === props.order.id),
    [props.payments, props.order.id],
  );
  const orderTransactions = useMemo(
    () => props.transactions.filter((transaction) => transaction.orderId === props.order.id),
    [props.transactions, props.order.id],
  );
  const latestPayment = orderPayments[0];
  const checkoutUrl = safeCheckoutUrl(latestPayment?.checkoutUrl ?? null);

  return (
    <section className="rounded-jq-card-large border border-jq-border bg-jq-white p-5 shadow-sm">
      <p className="text-xs font-bold uppercase tracking-[0.12em] text-jq-ink-muted">Payment lifecycle · server</p>
      <h2 className="mt-1 text-lg font-black">Pembayaran</h2>
      <p className="mt-2 text-sm leading-6 text-jq-ink-muted">Tagihan diambil dari snapshot server. Belum ada transaksi uang sungguhan.</p>
      <dl className="mt-3 space-y-1 text-sm">
        <div className="flex justify-between gap-3"><dt className="text-jq-ink-muted">Subtotal barang</dt><dd>{formatRupiah(props.order.merchantGoodsAmountIdr)}</dd></div>
        <div className="flex justify-between gap-3"><dt className="text-jq-ink-muted">Service fee JasdorQU</dt><dd>{formatRupiah(props.order.serviceFeeIdr)}</dd></div>
        <div className="flex justify-between gap-3"><dt className="text-jq-ink-muted">Biaya tambahan</dt><dd>{formatRupiah(props.order.additionalFeeIdr)}</dd></div>
        <div className="flex justify-between gap-3 border-t border-jq-border pt-2 font-black"><dt>Total pembayaran</dt><dd>{formatRupiah(props.order.grandTotalIdr)}</dd></div>
      </dl>

      {!props.storageAvailable && <p role="status" className="mt-3 text-sm text-[#8a3227]">Layanan payment server belum tersedia.</p>}
      {!props.isReady ? (
        <p className="mt-4 text-sm text-jq-ink-muted" aria-live="polite">Memuat catatan payment lokal…</p>
      ) : latestPayment ? (
        <div className="mt-4 rounded-jq-card border border-jq-border bg-jq-cream p-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <p className="font-black">{statusLabels[latestPayment.status]}</p>
            <span className="rounded-jq-capsule bg-jq-mint px-2.5 py-1 text-[11px] font-bold">{methodLabels[latestPayment.method]}</span>
          </div>
          <dl className="mt-3 space-y-1.5 text-xs leading-5 text-jq-ink-muted">
            <div className="flex justify-between gap-3"><dt>Payment ID</dt><dd className="break-all text-right font-mono">{latestPayment.id}</dd></div>
            <div className="flex justify-between gap-3"><dt>Provider</dt><dd className="text-right font-mono">{latestPayment.provider.toUpperCase()}</dd></div>
            <div className="flex justify-between gap-3"><dt>Referensi provider</dt><dd className="break-all text-right font-mono">{latestPayment.providerReference ?? "Menunggu provider"}</dd></div>
            <div className="flex justify-between gap-3"><dt>Dibuat</dt><dd className="text-right">{formatDate(latestPayment.createdAt)}</dd></div>
            <div className="flex justify-between gap-3"><dt>Kedaluwarsa</dt><dd className="text-right">{formatDate(latestPayment.expiresAt)}</dd></div>
            <div className="flex justify-between gap-3"><dt>Nominal</dt><dd className="text-right font-bold text-jq-ink">{formatRupiah(latestPayment.amountIdr)}</dd></div>
            <div className="flex justify-between gap-3"><dt>Biaya gateway</dt><dd className="text-right">{formatRupiah(latestPayment.gatewayFeeIdr)}</dd></div>
            {latestPayment.refundedAmountIdr > 0 && <div className="flex justify-between gap-3"><dt>Refund tercatat</dt><dd className="text-right">{formatRupiah(latestPayment.refundedAmountIdr)}</dd></div>}
          </dl>
          {checkoutUrl && (
            <a href={checkoutUrl} target="_blank" rel="noopener noreferrer" className="jq-button-primary mt-3 block text-center">
              Lanjutkan ke pembayaran provider
            </a>
          )}
          {latestPayment.instructions.length > 0 && (
            <ul className="mt-3 list-disc space-y-1 pl-5 text-xs leading-5 text-jq-ink-muted">
              {latestPayment.instructions.map((instruction, index) => <li key={`${index}:${instruction}`}>{instruction}</li>)}
            </ul>
          )}
          <p role="status" className="mt-3 text-xs leading-5 text-jq-ink-muted">
            Status hanya berubah setelah server memverifikasi webhook provider. Jam perangkat tidak mengubah expiry. Provider mock tidak menghasilkan instruksi pembayaran.
          </p>
          {(latestPayment.status === "failed" || latestPayment.status === "expired" || latestPayment.status === "cancelled") && (
            <button type="button" onClick={props.onStartNewCheckout} className="mt-3 min-h-11 rounded-jq-capsule border border-jq-border px-4 text-sm font-bold">
              Mulai checkout baru
            </button>
          )}
        </div>
      ) : props.order.status !== "pending_payment" ? (
        <p className="mt-4 text-sm text-jq-ink-muted">Order tidak tersedia untuk membuat payment attempt.</p>
      ) : (
        <div className="mt-4 space-y-3">
          <label htmlFor="payment-method" className="block text-sm font-bold">
            Metode pembayaran
            <select id="payment-method" value={method} onChange={(event) => setMethod(event.target.value as PaymentMethod)} className="mt-2 min-h-12 w-full rounded-jq-card border border-jq-border bg-jq-cream px-3 font-normal">
              <option value="qris">QRIS</option>
              <option value="virtual_account">Virtual account</option>
              <option value="ewallet">E-wallet</option>
            </select>
          </label>
          <button type="button" disabled={props.isCreating || !props.storageAvailable} onClick={() => props.onCreateAttempt(method)} className="jq-button-primary w-full disabled:opacity-60">
            {props.isCreating ? "Membuat payment…" : "Buat payment attempt"}
          </button>
          <p className="text-xs leading-5 text-jq-ink-muted">Provider aktif mengikuti konfigurasi server. Mock hanya membuat catatan pending dan tidak menerima uang.</p>
        </div>
      )}

      {props.notice && <p role="status" className="mt-3 rounded-jq-card border border-jq-brand-outline bg-jq-brand-tint p-3 text-sm text-jq-brand-dark">{props.notice}</p>}

      {props.previewMode && latestPayment?.status === "pending" && props.onSimulatePayment && (
        <div className="mt-4 rounded-jq-card border border-[#d6b780] bg-[#fff4dd] p-3">
          <p className="text-xs font-black uppercase tracking-wide text-[#704300]">Simulasi DEMO · tanpa uang sungguhan</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" onClick={() => props.onSimulatePayment?.("paid")} className="min-h-11 rounded-jq-capsule bg-jq-brand px-4 text-sm font-bold text-white">Simulasikan berhasil</button>
            <button type="button" onClick={() => props.onSimulatePayment?.("failed")} className="min-h-11 rounded-jq-capsule border border-jq-border px-4 text-sm font-bold">Gagal</button>
            <button type="button" onClick={() => props.onSimulatePayment?.("expired")} className="min-h-11 rounded-jq-capsule border border-jq-border px-4 text-sm font-bold">Kedaluwarsa</button>
          </div>
        </div>
      )}

      {orderTransactions.length > 0 && (
        <div className="mt-5 border-t border-jq-border pt-4">
          <h3 className="text-sm font-black">Catatan transaksi</h3>
          <ul className="mt-2 space-y-2">
            {orderTransactions.map((transaction) => (
              <li key={transaction.id} className="rounded-jq-card border border-jq-border p-3 text-xs leading-5">
                <div className="flex justify-between gap-3"><strong>{transactionLabels[transaction.type]}</strong><span>{formatDate(transaction.createdAt)}</span></div>
                <p className="mt-1 text-jq-ink-muted">{transaction.note}</p>
                {transaction.providerEventReference && <p className="mt-1 break-all font-mono text-jq-ink-muted">Event: {transaction.providerEventReference}</p>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

function formatDate(value: string): string {
  return new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}
