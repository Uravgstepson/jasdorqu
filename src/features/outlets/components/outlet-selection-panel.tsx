import type { CustomerOutlet } from "../types";
import { isOutletOrderable } from "../outlet-utils";

const statusLabels: Record<CustomerOutlet["status"], string> = {
  active: "Beroperasi",
  temporarily_closed: "Tutup sementara",
  permanently_closed: "Tidak beroperasi",
  pending_verification: "Menunggu verifikasi",
};

export function OutletSelectionPanel(props: {
  outlets: readonly CustomerOutlet[];
  isLoading: boolean;
  error: string;
  currentOutletId: string | null;
  onSelect: (outlet: CustomerOutlet) => void;
  onBack: () => void;
}) {
  return (
    <>
      <header className="bg-jq-brand px-jq-page pb-7 pt-8 text-jq-white">
        <p className="text-xs font-semibold text-[#c8dfcf]">JasdorQU · layanan pemesanan</p>
        <h1 className="mt-2 text-3xl font-black tracking-[-0.05em]">Pilih outlet</h1>
        <p className="mt-2 max-w-lg text-sm leading-6 text-[#c8dfcf]">
          Pilih cabang terlebih dahulu. Menu, harga, ketersediaan, dan keranjang akan mengikuti outlet ini.
        </p>
      </header>

      <section className="space-y-3 px-jq-page pt-6" aria-labelledby="outlet-list-title">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.12em] text-jq-ink-muted">Lokasi pickup</p>
          <h2 id="outlet-list-title" className="mt-1 text-xl font-black">Outlet yang tersedia</h2>
        </div>

        {props.error && <p role="alert" className="rounded-jq-card border border-[#e8c5bd] bg-[#f7dfd9] p-4 text-sm text-[#8a3227]">{props.error}</p>}
        {props.isLoading ? (
          <p className="rounded-jq-card border border-jq-border bg-jq-white p-5 text-sm text-jq-ink-muted" role="status">Memuat outlet…</p>
        ) : props.outlets.length === 0 && !props.error ? (
          <p className="rounded-jq-card border border-jq-border bg-jq-white p-5 text-sm leading-6 text-jq-ink-muted">
            Belum ada outlet dengan data katalog. Menu akan muncul setelah outlet, deal, dan ketersediaannya diaktifkan oleh admin.
          </p>
        ) : (
          <ul className="space-y-3">
            {props.outlets.map((outlet) => {
              const available = isOutletOrderable(outlet);
              const selected = props.currentOutletId === outlet.id;
              return (
                <li key={outlet.id}>
                  <article className={`rounded-jq-card-large border bg-jq-white p-4 shadow-sm ${selected ? "border-jq-brand ring-1 ring-jq-brand" : "border-jq-border"}`}>
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-jq-ink-muted">{outlet.merchantName}</p>
                        <h3 className="mt-1 text-lg font-black">{outlet.name}</h3>
                        <p className="mt-1 text-sm leading-5 text-jq-ink-muted">{outlet.address}, {outlet.city}, {outlet.province}</p>
                      </div>
                      <span className={`shrink-0 rounded-jq-capsule px-3 py-1 text-[11px] font-bold ${available ? "bg-jq-mint text-jq-brand-dark" : "bg-jq-cream text-jq-ink-muted"}`}>
                        {statusLabels[outlet.status]}
                      </span>
                    </div>
                    <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-jq-border pt-3">
                      <p className="text-xs text-jq-ink-muted">
                        {outlet.acceptsOrders && outlet.status === "active"
                          ? available ? `${outlet.availableDealCount} penawaran dapat dipesan` : "Belum ada penawaran tersedia"
                          : "Belum menerima pesanan"}
                      </p>
                      <button type="button" disabled={!available} onClick={() => props.onSelect(outlet)} className="jq-button-primary min-h-11 disabled:cursor-not-allowed disabled:opacity-45">
                        {selected ? "Outlet dipilih" : available ? "Pilih outlet" : "Tidak tersedia"}
                      </button>
                    </div>
                  </article>
                </li>
              );
            })}
          </ul>
        )}

        {props.currentOutletId && <button type="button" onClick={props.onBack} className="min-h-11 w-full rounded-jq-capsule font-bold text-jq-ink-muted">Kembali ke outlet saat ini</button>}
      </section>
    </>
  );
}
