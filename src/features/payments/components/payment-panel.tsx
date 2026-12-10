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
  onCreateAttempt: (method: PaymentMethod) => void;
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

  return (
    <section className="rounded-jq-card-large border border-jq-border bg-jq-white p-5 shadow-sm">
      <p className="text-xs font-bold uppercase tracking-[0.12em] text-jq-ink-muted">Payment lifecycle · simulasi</p>
      <h2 className="mt-1 text-lg font-black">Pembayaran</h2>
      <p className="mt-2 text-sm leading-6 text-jq-ink-muted">Nominal diambil dari snapshot order tersimpan: <strong className="text-jq-ink">{formatRupiah(props.order.grandTotalIdr)}</strong>. Belum ada transaksi uang sungguhan.</p>

      {!props.storageAvailable && <p role="status" className="mt-3 text-sm text-[#8a3227]">Penyimpanan payment lokal tidak tersedia.</p>}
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
            <div className="flex justify-between gap-3"><dt>Referensi mock provider</dt><dd className="break-all text-right font-mono">{latestPayment.providerReference}</dd></div>
            <div className="flex justify-between gap-3"><dt>Dibuat</dt><dd className="text-right">{formatDate(latestPayment.createdAt)}</dd></div>
            <div className="flex justify-between gap-3"><dt>Kedaluwarsa</dt><dd className="text-right">{formatDate(latestPayment.expiresAt)}</dd></div>
            <div className="flex justify-between gap-3"><dt>Nominal</dt><dd className="text-right font-bold text-jq-ink">{formatRupiah(latestPayment.amountIdr)}</dd></div>
          </dl>
          <p role="status" className="mt-3 text-xs leading-5 text-jq-ink-muted">
            Status tetap menunggu sampai server menerima konfirmasi provider. Jam perangkat tidak mengubah expiry. Kode QR dan nomor virtual account tidak dibuat oleh mock provider ini.
          </p>
          {(latestPayment.status === "failed" || latestPayment.status === "expired") && (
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
            Metode simulasi
            <select id="payment-method" value={method} onChange={(event) => setMethod(event.target.value as PaymentMethod)} className="mt-2 min-h-12 w-full rounded-jq-card border border-jq-border bg-jq-cream px-3 font-normal">
              <option value="qris">QRIS · simulasi</option>
              <option value="virtual_account">Virtual account · simulasi</option>
              <option value="ewallet">E-wallet · simulasi</option>
            </select>
          </label>
          <button type="button" disabled={props.isCreating || !props.storageAvailable} onClick={() => props.onCreateAttempt(method)} className="jq-button-primary w-full disabled:opacity-60">
            {props.isCreating ? "Membuat payment simulasi…" : "Buat payment attempt simulasi"}
          </button>
          <p className="text-xs leading-5 text-jq-ink-muted">Mock provider hanya membuat catatan pending. Tidak menghasilkan QR, VA, deep link, atau instruksi untuk membayar.</p>
        </div>
      )}

      {props.notice && <p role="status" className="mt-3 rounded-jq-card border border-jq-brand-outline bg-jq-brand-tint p-3 text-sm text-jq-brand-dark">{props.notice}</p>}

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
