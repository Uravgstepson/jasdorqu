import { formatRupiah } from "../../catalog/catalog-utils";
import type { Order } from "../types";
import { PaymentPanel } from "../../payments/components/payment-panel";
import type { PaymentMethod, PaymentRecord, PaymentTransactionRecord } from "../../payments/types";

interface OrderHistoryPanelProps {
  orders: readonly Order[];
  isReady: boolean;
  storageAvailable: boolean;
  selectedOrderId: string | null;
  onSelectOrder: (id: string) => void;
  onBackToHistory: () => void;
  onBrowse: () => void;
  successNotice: string;
  payments: readonly PaymentRecord[];
  paymentTransactions: readonly PaymentTransactionRecord[];
  paymentsReady: boolean;
  paymentStorageAvailable: boolean;
  isCreatingPayment: boolean;
  paymentNotice: string;
  previewMode?: boolean;
  onCreatePayment: (orderId: string, method: PaymentMethod) => void;
  onSimulatePayment?: (orderId: string, outcome: "paid" | "failed" | "expired") => void;
  onStartNewCheckout: () => void;
}

const statusLabels: Record<Order["status"], string> = {
  pending_payment: "Menunggu pembayaran",
  paid: "Dibayar",
  payment_failed: "Pembayaran gagal",
  expired: "Kedaluwarsa",
  cancelled: "Dibatalkan",
};

export function OrderHistoryPanel(props: OrderHistoryPanelProps) {
  const selectedOrder = props.orders.find((order) => order.id === props.selectedOrderId);

  if (!props.isReady) {
    return <><OrderHeader /><section className="px-jq-page pt-6"><p className="rounded-jq-card bg-jq-white p-5 text-center text-sm text-jq-ink-muted" aria-live="polite">Memuat riwayat order dari server…</p></section></>;
  }

  if (selectedOrder) {
    return (
      <>
        <OrderHeader />
        <section className="space-y-4 px-jq-page pt-6">
          {props.successNotice && <p role="status" className="rounded-jq-card border border-jq-brand-outline bg-jq-brand-tint p-4 text-sm font-semibold text-jq-brand-dark">{props.successNotice}</p>}
          {!props.storageAvailable && <StorageNotice />}
          <div className="rounded-jq-card-large border border-jq-border bg-jq-white p-5 shadow-sm">
            <p className="text-xs font-bold uppercase tracking-[0.12em] text-jq-ink-muted">Nomor order</p>
            <h2 className="mt-1 break-all text-2xl font-black text-jq-brand-dark">{selectedOrder.orderNumber}</h2>
            <span className="mt-3 inline-flex rounded-jq-capsule bg-jq-mint px-3 py-1.5 text-xs font-black text-jq-brand-dark">{statusLabels[selectedOrder.status]}</span>
            <p className="mt-3 text-sm leading-6 text-jq-ink-muted">{props.previewMode ? "Order DEMO tersimpan sementara di server development. Tidak ada pembayaran sungguhan." : "Order tersimpan di server. Pembayaran sungguhan belum tersedia."}</p>
          </div>

          <div className="rounded-jq-card-large border border-jq-border bg-jq-white p-5 shadow-sm">
            <h2 className="font-black">Detail order</h2>
            <dl className="mt-3 space-y-2 text-sm">
              <div className="flex justify-between gap-3"><dt className="text-jq-ink-muted">Pelanggan</dt><dd className="text-right font-semibold">{selectedOrder.customer.name}</dd></div>
              {selectedOrder.customer.phone && <div className="flex justify-between gap-3"><dt className="text-jq-ink-muted">Telepon</dt><dd className="text-right">{selectedOrder.customer.phone}</dd></div>}
              <div className="flex justify-between gap-3"><dt className="text-jq-ink-muted">Outlet</dt><dd className="text-right">{selectedOrder.outletName}</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-jq-ink-muted">Dibuat</dt><dd className="text-right">{formatDate(selectedOrder.createdAt)}</dd></div>
            </dl>
            <ul className="mt-4 divide-y divide-jq-border border-t border-jq-border">
              {selectedOrder.products.map((product, index) => (
                <li key={`${product.productId}:${product.variantId ?? "default"}:${index}`} className="py-3">
                  <div className="flex justify-between gap-3"><div><p className="font-bold">{product.productName}</p>{product.variantLabel && <p className="text-xs text-jq-ink-muted">Varian: {product.variantLabel}</p>}<p className="text-xs text-jq-ink-muted">{product.quantity} × {formatRupiah(product.unitPriceIdr)}</p></div><span className="shrink-0 font-bold">{formatRupiah(product.subtotalIdr)}</span></div>
                </li>
              ))}
            </ul>
            <div className="flex justify-between gap-3 border-t border-jq-border pt-3 text-sm"><span>Total item</span><strong>{selectedOrder.itemCount}</strong></div>
            <div className="mt-2 flex justify-between gap-3 text-sm text-jq-brand-dark"><span>Total penghematan</span><strong>{formatRupiah(selectedOrder.totalSavingsIdr)}</strong></div>
            <div className="mt-2 flex justify-between gap-3 border-t border-jq-border pt-3 font-black"><span>Total order</span><strong>{formatRupiah(selectedOrder.grandTotalIdr)}</strong></div>
          </div>
          <PaymentPanel
            order={selectedOrder}
            payments={props.payments}
            transactions={props.paymentTransactions}
            isReady={props.paymentsReady}
            storageAvailable={props.paymentStorageAvailable}
            isCreating={props.isCreatingPayment}
            notice={props.paymentNotice}
            onCreateAttempt={(method) => props.onCreatePayment(selectedOrder.id, method)}
            previewMode={props.previewMode}
            onSimulatePayment={props.onSimulatePayment ? (outcome) => props.onSimulatePayment?.(selectedOrder.id, outcome) : undefined}
            onStartNewCheckout={props.onStartNewCheckout}
          />
          <button type="button" onClick={props.onBackToHistory} className="min-h-12 w-full rounded-jq-capsule border border-jq-border font-bold">Kembali ke riwayat</button>
        </section>
      </>
    );
  }

  return (
    <>
      <OrderHeader />
      <section className="space-y-4 px-jq-page pt-6">
        {!props.storageAvailable && <StorageNotice />}
        {props.orders.length === 0 ? (
          <div className="rounded-jq-card-large border border-jq-border bg-jq-white p-6 text-center shadow-sm">
            <h2 className="text-lg font-black">Belum ada riwayat order</h2>
            <p className="mt-2 text-sm leading-6 text-jq-ink-muted">Order yang dibuat dari sesi guest ini akan muncul di sini.</p>
            <button type="button" onClick={props.onBrowse} className="jq-button-primary mt-4">Jelajahi deal</button>
          </div>
        ) : (
          <ul className="space-y-3">
            {props.orders.map((order) => (
              <li key={order.id}>
                <button type="button" onClick={() => props.onSelectOrder(order.id)} className="w-full rounded-jq-card-large border border-jq-border bg-jq-white p-4 text-left shadow-sm hover:border-jq-brand-outline">
                  <span className="flex flex-wrap items-start justify-between gap-2"><span className="font-black text-jq-brand-dark">{order.orderNumber}</span><span className="rounded-jq-capsule bg-jq-mint px-2.5 py-1 text-[11px] font-bold">{statusLabels[order.status]}</span></span>
                  <span className="mt-2 block text-sm font-semibold">{order.customer.name} · {order.outletName}</span>
                  <span className="mt-1 block text-xs text-jq-ink-muted">{order.itemCount} item · {formatDate(order.createdAt)}</span>
                  <span className="mt-2 block font-black">{formatRupiah(order.grandTotalIdr)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

function OrderHeader() {
  return <header className="bg-jq-brand px-jq-page pb-7 pt-7 text-jq-white"><p className="text-xs text-[#c8dfcf]">Pesanan guest</p><h1 className="mt-1 text-3xl font-black tracking-[-0.05em]">Riwayat order</h1><p className="mt-2 text-sm leading-6 text-[#c8dfcf]">Riwayat privat di sesi browser ini.</p></header>;
}

function StorageNotice() {
  return <p role="status" className="rounded-jq-card border border-[#e8c5bd] bg-[#f7dfd9] p-3 text-sm leading-5 text-[#8a3227]">Riwayat server belum dapat dimuat. Periksa koneksi dan coba lagi.</p>;
}

function formatDate(value: string): string {
  return new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}
