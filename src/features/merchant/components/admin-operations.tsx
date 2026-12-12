"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";

type Kind = "merchants" | "outlets" | "sourcing" | "products" | "deals" | "availability" | "activity";
type Row = Record<string, unknown>;
const sections: { id: Kind; label: string }[] = [
  { id: "merchants", label: "Merchant" }, { id: "outlets", label: "Outlet" },
  { id: "sourcing", label: "Sourcing" }, { id: "products", label: "Produk" },
  { id: "deals", label: "Deal" }, { id: "availability", label: "Ketersediaan" },
  { id: "activity", label: "Aktivitas" },
];
const labels: Record<string, string> = { business_name: "Bisnis", contact_name: "Kontak", phone: "Telepon", email: "Email", address: "Alamat", category: "Kategori", status: "Status", internal_notes: "Catatan internal", merchant_name: "Merchant", name: "Nama", city: "Kota", province: "Provinsi", contact_person: "Narahubung", contact_channel: "Kanal", proposed_deal: "Penawaran", merchant_response: "Respons merchant", agreed_terms: "Kesepakatan", responsible_admin: "Admin", product_name: "Produk", outlet_name: "Outlet", reference_price_idr: "Harga referensi", merchant_agreed_price_idr: "Harga merchant", selling_price_idr: "Harga jual", grossMarginIdr: "Gross margin", grossMarginPercentage: "Gross margin %", customerSavingsIdr: "Hemat pelanggan", approval_status: "Persetujuan", source: "Sumber", updated_by: "Dicatat oleh", actor: "Aktor", action: "Aksi", entity_type: "Jenis data" };

function Field({ name, title, required = false, type = "text", area = false }: { name: string; title: string; required?: boolean; type?: string; area?: boolean }) {
  return <label className="jq-admin-field"><span>{title}</span>{area ? <textarea name={name} rows={3} /> : <input name={name} type={type} required={required} />}</label>;
}

function Select({ name, title, options, required = true }: { name: string; title: string; options: { id: string; label: string }[]; required?: boolean }) {
  return <label className="jq-admin-field"><span>{title}</span><select name={name} required={required} defaultValue=""><option value="" disabled>Pilih {title.toLowerCase()}</option>{options.map((o)=><option key={o.id} value={o.id}>{o.label}</option>)}</select></label>;
}

function InlineEdit({ fields, onSave }: { fields: { name: string; label: string; value: unknown; area?: boolean }[]; onSave: (data: Record<string, string>) => void }) {
  return <details className="mt-3"><summary className="min-h-11 cursor-pointer py-3 text-sm font-bold text-jq-brand">Edit informasi</summary><form onSubmit={(event)=>{event.preventDefault();onSave(Object.fromEntries(new FormData(event.currentTarget).entries()) as Record<string,string>);}} className="grid gap-3 sm:grid-cols-2">{fields.map((field)=><label key={field.name} className="jq-admin-field"><span>{field.label}</span>{field.area?<textarea name={field.name} rows={3} defaultValue={String(field.value??"")}/>:<input name={field.name} defaultValue={String(field.value??"")}/>}</label>)}<button className="jq-button-primary jq-admin-wide">Simpan perubahan</button></form></details>;
}

function ProductEditor({ row, onSave }: { row: Row; onSave: (data: Record<string, string>) => void }) {
  return <details className="mt-3"><summary className="min-h-11 cursor-pointer py-3 text-sm font-bold text-jq-brand">Edit produk dan varian</summary>
    <form onSubmit={(event)=>{event.preventDefault();onSave(Object.fromEntries(new FormData(event.currentTarget).entries()) as Record<string,string>);}} className="grid gap-3 sm:grid-cols-2">
      <label className="jq-admin-field"><span>Nama produk</span><input name="name" required maxLength={160} defaultValue={String(row.name??"")}/></label>
      <label className="jq-admin-field"><span>Kategori</span><input name="category" required maxLength={80} defaultValue={String(row.category??"")}/></label>
      <label className="jq-admin-field"><span>URL gambar</span><input name="imageUrl" type="url" defaultValue={String(row.image_url??"")}/></label>
      <label className="jq-admin-field"><span>Status produk</span><select name="status" defaultValue={String(row.status)}><option value="draft">Draft</option><option value="active">Aktif</option><option value="archived">Arsip</option></select></label>
      <label className="jq-admin-field jq-admin-wide"><span>Deskripsi</span><textarea name="description" rows={3} maxLength={5000} defaultValue={String(row.description??"")}/></label>
      <button className="jq-button-primary jq-admin-wide">Simpan produk</button>
    </form>
    <VariantManager productId={String(row.id)} variants={Array.isArray(row.variants)?row.variants.filter((v):v is Row=>typeof v==="object"&&v!==null) as Row[]:[]} onRefresh={()=>window.dispatchEvent(new Event("jq-admin-refresh"))}/>
  </details>;
}

function VariantManager({ productId, variants, onRefresh }: { productId: string; variants: Row[]; onRefresh: () => void }) {
  const [message,setMessage]=useState("");
  async function send(data: Record<string,unknown>, action: string) {
    const res=await fetch("/api/admin/operations",{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({kind:"products",id:productId,action,data})});
    const json=await res.json();setMessage(res.ok?"Varian tersimpan dan tercatat.":json.error);if(res.ok)onRefresh();
  }
  return <div className="jq-admin-wide mt-4 border-t border-jq-border pt-3"><h3 className="font-bold">Varian</h3>{variants.map((variant)=><form key={String(variant.id)} onSubmit={(event)=>{event.preventDefault();const data=Object.fromEntries(new FormData(event.currentTarget).entries());void send({variantId:variant.id,label:data.label,referencePriceIdr:Number(data.referencePriceIdr)},"variant_update");}} className="mt-2 grid gap-2 rounded-xl bg-jq-cream p-3 sm:grid-cols-[1fr_1fr_auto_auto]">
      <input aria-label="Nama varian" name="label" required maxLength={80} defaultValue={String(variant.label)} className="min-h-11 rounded-xl border border-jq-border px-3 text-sm"/><input aria-label="Harga referensi varian" name="referencePriceIdr" type="number" min="0" max="100000000" step="1" required defaultValue={String(variant.reference_price_idr)} className="min-h-11 rounded-xl border border-jq-border px-3 text-sm"/><button className="jq-button-secondary">Simpan</button><button type="button" onClick={()=>void send({variantId:variant.id,status:variant.status==="active"?"inactive":"active"},"variant_status")} className="min-h-11 rounded-full border border-jq-border px-3 text-sm font-bold">{variant.status==="active"?"Nonaktifkan":"Aktifkan"}</button>
    </form>)}
    <form onSubmit={(event)=>{event.preventDefault();const data=Object.fromEntries(new FormData(event.currentTarget).entries());void send({label:data.label,referencePriceIdr:Number(data.referencePriceIdr)},"variant_create");event.currentTarget.reset();}} className="mt-3 grid gap-2 sm:grid-cols-[1fr_1fr_auto]"><input aria-label="Nama varian baru" name="label" required maxLength={80} placeholder="Nama varian" className="min-h-11 rounded-xl border border-jq-border px-3 text-sm"/><input aria-label="Harga varian baru" name="referencePriceIdr" type="number" min="0" max="100000000" step="1" required placeholder="Harga referensi (Rp)" className="min-h-11 rounded-xl border border-jq-border px-3 text-sm"/><button className="jq-button-secondary">Tambah varian</button></form>{message&&<p role="status" className="mt-2 text-xs text-jq-ink-muted">{message}</p>}</div>;
}

function DealEditor({ row, rows, onSave }: { row: Row; rows: Record<Kind,Row[]>; onSave: (data: Record<string,string>) => void }) {
  const currentProduct=rows.products.find((item)=>String(item.id)===String(row.product_id));
  const [merchantId,setMerchantId]=useState(String(currentProduct?.merchant_id??row.merchant_id??""));
  const [productId,setProductId]=useState(String(row.product_id??""));
  const products=rows.products.filter((product)=>String(product.merchant_id)===merchantId);
  const selectedProduct=products.find((product)=>String(product.id)===productId);
  const variants=Array.isArray(selectedProduct?.variants)?selectedProduct.variants.filter((v):v is Row=>typeof v==="object"&&v!==null&&v.status==="active") as Row[]:[];
  const outlets=rows.outlets.filter((outlet)=>String(outlet.merchant_id)===merchantId);
  const toLocal=(value: unknown)=>{const date=new Date(String(value??""));if(Number.isNaN(date.getTime()))return "";date.setMinutes(date.getMinutes()-date.getTimezoneOffset());return date.toISOString().slice(0,16);};
  return <details className="mt-3"><summary className="min-h-11 cursor-pointer py-3 text-sm font-bold text-jq-brand">Detail dan edit deal</summary>
    <form onSubmit={(event)=>{event.preventDefault();onSave(Object.fromEntries(new FormData(event.currentTarget).entries()) as Record<string,string>);}} className="grid gap-3 sm:grid-cols-2">
      <label className="jq-admin-field"><span>Merchant</span><select value={merchantId} onChange={(e)=>{setMerchantId(e.target.value);setProductId("");}} required><option value="">Pilih merchant</option>{rows.merchants.filter((m)=>m.status==="active"&&!m.archived_at).map((m)=><option key={String(m.id)} value={String(m.id)}>{String(m.business_name)}</option>)}</select></label>
      <label className="jq-admin-field"><span>Nama deal</span><input name="name" required maxLength={160} defaultValue={String(row.name??"")}/></label>
      <label className="jq-admin-field"><span>Produk</span><select name="productId" value={productId} onChange={(e)=>setProductId(e.target.value)} required><option value="">Pilih produk</option>{products.map((p)=><option key={String(p.id)} value={String(p.id)}>{String(p.name)}</option>)}</select></label>
      <label className="jq-admin-field"><span>Outlet</span><select name="outletId" defaultValue={String(row.outlet_id??"")} required><option value="">Pilih outlet</option>{outlets.map((o)=><option key={String(o.id)} value={String(o.id)}>{String(o.name)}</option>)}</select></label>
      <label className="jq-admin-field"><span>Varian</span><select name="variantId" defaultValue={String(row.variant_id??"")}><option value="">Tanpa varian</option>{variants.map((v)=><option key={String(v.id)} value={String(v.id)}>{String(v.label)}</option>)}</select></label>
      <label className="jq-admin-field"><span>Harga referensi (Rp)</span><input name="referencePriceIdr" type="number" min="0" max="100000000" step="1" required defaultValue={String(row.reference_price_idr??"")}/></label>
      <label className="jq-admin-field"><span>Harga merchant (Rp)</span><input name="merchantAgreedPriceIdr" type="number" min="0" max="100000000" step="1" required defaultValue={String(row.merchant_agreed_price_idr??"")}/></label>
      <label className="jq-admin-field"><span>Harga jual JasdorQU (Rp)</span><input name="sellingPriceIdr" type="number" min="0" max="100000000" step="1" required defaultValue={String(row.selling_price_idr??"")}/></label>
      <label className="jq-admin-field"><span>Mulai</span><input name="startsAt" type="datetime-local" required defaultValue={toLocal(row.starts_at)}/></label>
      <label className="jq-admin-field"><span>Berakhir</span><input name="endsAt" type="datetime-local" required defaultValue={toLocal(row.ends_at)}/></label>
      <label className="jq-admin-field"><span>Status operasional</span><select name="status" defaultValue={String(row.status)}><option value="draft">Draft</option><option value="pending_approval">Menunggu persetujuan</option><option value="paused">Dijeda</option></select></label>
      <button className="jq-button-primary jq-admin-wide">Simpan perubahan</button>
    </form><p className="mt-2 text-xs text-jq-ink-muted">Perubahan informasi penting pada deal yang disetujui akan mengembalikannya ke antrean persetujuan.</p>
  </details>;
}

function FormFields({ kind, rows }: { kind: Kind; rows: Record<Kind, Row[]> }) {
  const statuses = (values: string[]) => values.map((v)=>({id:v,label:v}));
  if (kind === "merchants") return <><Field name="businessName" title="Nama bisnis" required/><Field name="legalName" title="Nama legal"/><Field name="contactName" title="Nama kontak" required/><Field name="phone" title="Telepon" required/><Field name="email" title="Email" type="email"/><Field name="address" title="Alamat" required/><Field name="category" title="Kategori" required/><Select name="status" title="Status" options={statuses(["prospect","contacted","negotiating","active","paused","rejected","terminated"])}/><Field name="internalNotes" title="Catatan internal" area/></>;
  if (kind === "outlets") return <><Select name="merchantId" title="Merchant" options={rows.merchants.filter((r)=>!r.archived_at).map((r)=>({id:String(r.id),label:String(r.business_name)}))}/><Field name="name" title="Nama outlet" required/><Field name="address" title="Alamat" required/><Field name="city" title="Kota" required/><Field name="province" title="Provinsi" required/><Field name="postalCode" title="Kode pos"/><Field name="contactInfo" title="Kontak"/><Select name="status" title="Status" options={statuses(["pending_verification","active","temporarily_closed","permanently_closed"])}/><p className="jq-admin-wide text-xs text-jq-ink-muted">Alamat dan jam operasional belum dianggap terverifikasi.</p></>;
  if (kind === "sourcing") return <><Field name="prospectName" title="Nama prospek" required/><Select name="merchantId" title="Merchant terkait (opsional)" required={false} options={rows.merchants.map((r)=>({id:String(r.id),label:String(r.business_name)}))}/><Field name="contactPerson" title="Narahubung" required/><Field name="contactChannel" title="Kanal kontak" required/><Field name="responsibleAdmin" title="Admin penanggung jawab" required/><Field name="nextFollowUp" title="Tindak lanjut" type="date"/><Select name="status" title="Tahap" options={statuses(["prospect","contacted","negotiating","agreed","rejected","paused"])}/><Field name="proposedDeal" title="Penawaran" area/><Field name="merchantResponse" title="Respons merchant" area/><Field name="agreedTerms" title="Kesepakatan" area/><Field name="internalNotes" title="Catatan internal" area/></>;
  if (kind === "products") return <><Select name="merchantId" title="Merchant aktif" options={rows.merchants.filter((r)=>r.status==="active"&&!r.archived_at).map((r)=>({id:String(r.id),label:String(r.business_name)}))}/><Field name="name" title="Nama produk" required/><Field name="category" title="Kategori" required/><Field name="imageUrl" title="URL gambar" type="url"/><Select name="status" title="Status" options={statuses(["draft","active","archived"])}/><Field name="description" title="Deskripsi" area/><Field name="variants" title="Varian harga (Nama:Rp, pisahkan koma)"/></>;
  if (kind === "deals") return <><Field name="name" title="Nama deal" required/><Select name="productId" title="Produk" options={rows.products.filter((r)=>r.status==="active").map((r)=>({id:String(r.id),label:String(r.name)}))}/><Select name="variantId" title="Varian (jika ada)" required={false} options={rows.products.flatMap((p)=>Array.isArray(p.variants)?p.variants.filter((v):v is Record<string,unknown>=>typeof v==="object"&&v!==null&&v.status==="active").map((v)=>({id:String(v.id),label:`${p.name} · ${v.label}`})):[])}/><Select name="outletId" title="Outlet" options={rows.outlets.filter((r)=>r.status==="active").map((r)=>({id:String(r.id),label:`${r.name} · ${r.merchant_name}`}))}/><Field name="referencePriceIdr" title="Harga referensi varian (Rp)" type="number" required/><Field name="merchantAgreedPriceIdr" title="Harga merchant (Rp)" type="number" required/><Field name="sellingPriceIdr" title="Harga jual JasdorQU (Rp)" type="number" required/><Field name="startsAt" title="Mulai" type="datetime-local" required/><Field name="endsAt" title="Berakhir" type="datetime-local" required/><p className="jq-admin-wide text-xs text-jq-ink-muted">Buat deal terpisah untuk tiap varian. Deal baru menunggu persetujuan admin.</p></>;
  if (kind === "availability") return <><Select name="productId" title="Produk" options={rows.products.map((r)=>({id:String(r.id),label:String(r.name)}))}/><Select name="outletId" title="Outlet" options={rows.outlets.map((r)=>({id:String(r.id),label:`${r.name} · ${r.merchant_name}`}))}/><Select name="status" title="Ketersediaan" options={statuses(["available","unavailable","temporarily_unavailable","scheduled"])}/><Select name="source" title="Sumber" options={[{id:"admin_recorded",label:"Dicatat admin"},{id:"merchant_confirmed",label:"Dikonfirmasi merchant"},{id:"integration",label:"Integrasi"}]}/><Field name="note" title="Catatan" area/></>;
  return <p className="jq-admin-wide text-sm text-jq-ink-muted">Log dibuat otomatis oleh server dan hanya dapat dibaca.</p>;
}

export default function AdminOperations() {
  const [authenticated, setAuthenticated] = useState(false);
  const [previewMode, setPreviewMode] = useState(false);
  const [password, setPassword] = useState("");
  const [kind, setKind] = useState<Kind>("merchants");
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [rows, setRows] = useState<Record<Kind, Row[]>>({ merchants: [], outlets: [], sourcing: [], products: [], deals: [], availability: [], activity: [] });
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(false);
  const statusOptions = [...new Set(rows[kind].map((row)=>String(row.status??row.approval_status??"")).filter(Boolean))];
  const visibleRows = rows[kind].filter((row) => JSON.stringify(row).toLocaleLowerCase("id-ID").includes(query.trim().toLocaleLowerCase("id-ID")) && (statusFilter==="all"||String(row.status??row.approval_status??"")===statusFilter));
  const grossMargin = rows.deals.reduce((total, row) => total + Number(row.selling_price_idr) - Number(row.merchant_agreed_price_idr), 0);
  const customerSavings = rows.deals.reduce((total, row) => total + Number(row.reference_price_idr) - Number(row.selling_price_idr), 0);
  const load = useCallback(async () => {
    try {
      const pairs = await Promise.all(sections.map(async (s) => { const res=await fetch(`/api/admin/operations?kind=${s.id}`,{cache:"no-store"}); const json=await res.json(); if(!res.ok) throw new Error(json.error||"Gagal memuat."); return [s.id,json.rows as Row[]] as const; }));
      setRows(Object.fromEntries(pairs) as Record<Kind,Row[]>);
    } finally { setLoading(false); }
  }, []);
  useEffect(() => { void fetch("/api/admin/session").then((r)=>r.json()).then((v)=>{setAuthenticated(v.authenticated);setPreviewMode(v.previewMode===true);}); }, []);
  useEffect(() => { if(authenticated) void load().catch((e:unknown)=>setNotice(e instanceof Error?e.message:"Gagal memuat.")); },[authenticated,load]);
  useEffect(() => { const refresh=()=>void load();window.addEventListener("jq-admin-refresh",refresh);return()=>window.removeEventListener("jq-admin-refresh",refresh); },[load]);

  async function login(event: React.FormEvent<HTMLFormElement>) { event.preventDefault(); const res=await fetch("/api/admin/session",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({password})}); const json=await res.json(); if(!res.ok){setNotice(json.error);return;} setAuthenticated(true);setPreviewMode(json.previewMode===true);setPassword(""); }
  async function create(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); const data:Record<string,unknown>=Object.fromEntries(new FormData(event.currentTarget).entries());
    if(kind==="products") data.variants=String(data.variants||"").split(",").filter(Boolean).map((s)=>{const [label,price]=s.split(":");return{label:label?.trim(),referencePriceIdr:Number(price)};});
    if(kind==="deals") {
      for(const key of ["referencePriceIdr","merchantAgreedPriceIdr","sellingPriceIdr"]) data[key]=Number(data[key]);
      for(const key of ["startsAt","endsAt"]) data[key]=new Date(String(data[key])).toISOString();
    }
    if(kind==="deals") for(const key of ["referencePriceIdr","merchantAgreedPriceIdr","sellingPriceIdr"]) data[key]=Number(data[key]);
    const res=await fetch("/api/admin/operations",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({kind,data})});const json=await res.json();setNotice(res.ok?"Data tersimpan dan aktivitas tercatat.":json.error);if(res.ok){event.currentTarget.reset();await load();}
  }
  async function logout(){await fetch("/api/admin/session",{method:"DELETE"});setAuthenticated(false);}
  async function mutate(row: Row, action: string, extra: Record<string, unknown> = {}) {
    const entityKind = kind === "merchants" || kind === "outlets" || kind === "deals" || kind === "products" ? kind : "";
    if (!entityKind || typeof row.id !== "string") return;
    const res = await fetch("/api/admin/operations",{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({kind:entityKind,id:row.id,action,...extra})});
    const json=await res.json(); setNotice(res.ok?"Perubahan status tersimpan dan tercatat.":json.error); if(res.ok) await load();
  }
  async function saveEdit(row: Row, data: Record<string,string>) {
    if(typeof row.id!=="string") return;
    const requestData: Record<string,unknown>={...data};
    if(kind==="deals") {
      for(const key of ["referencePriceIdr","merchantAgreedPriceIdr","sellingPriceIdr"]) requestData[key]=Number(data[key]);
      for(const key of ["startsAt","endsAt"]) requestData[key]=new Date(String(data[key])).toISOString();
    }
    const res=await fetch("/api/admin/operations",{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({kind,id:row.id,action:"update",data:requestData})});
    const json=await res.json();setNotice(res.ok?"Informasi diperbarui dan perubahan dicatat.":json.error);if(res.ok)await load();
  }

  if(!authenticated) return <main className="jq-admin-shell"><section className="jq-admin-login"><Link href="/" className="text-sm font-bold text-jq-brand">← Kembali ke katalog</Link><p className="mt-8 text-xs font-black uppercase tracking-widest text-jq-brand">JasdorQU · Internal</p><h1 className="mt-2 text-3xl font-black">Operasi merchant</h1><p className="mt-3 text-sm leading-6 text-jq-ink-muted">Masuk memakai kredensial admin dari environment server.</p><form onSubmit={login} className="mt-6 space-y-4"><label className="jq-admin-field"><span>Kata sandi admin</span><input type="password" value={password} onChange={(e)=>setPassword(e.target.value)} autoComplete="current-password" required/></label><button className="jq-button-primary w-full">Masuk</button></form>{notice&&<p role="alert" className="mt-4 text-sm text-jq-danger">{notice}</p>}</section></main>;

  return <main className="jq-admin-shell"><div className="mx-auto max-w-7xl px-4 py-6 sm:px-8">{previewMode&&<p role="status" className="mb-4 rounded-xl border border-[#d6b780] bg-[#fff4dd] p-3 text-sm font-bold text-[#704300]">DEVELOPMENT PREVIEW · Semua perubahan dashboard hanya berada di memori proses dan tidak menyentuh database.</p>}<header className="flex flex-wrap items-start justify-between gap-4"><div><Link href="/" className="text-sm font-bold text-jq-brand">← Katalog pelanggan</Link><p className="mt-5 text-xs font-black uppercase tracking-widest text-jq-brand">JasdorQU · {previewMode?"DEMO":"Internal"}</p><h1 className="mt-1 text-3xl font-black">Merchant operations</h1><p className="mt-2 text-sm text-jq-ink-muted">JasdorQU adalah platform pihak ketiga; catatan operasional bukan kontrol atas merchant.</p></div><button onClick={logout} className="jq-button-secondary">Keluar</button></header>
  <div className="mt-6 grid gap-3 sm:grid-cols-3"><div className="jq-admin-stat"><span>Merchant aktif</span><strong>{rows.merchants.filter((r)=>r.status==="active"&&!r.archived_at).length}</strong></div><div className="jq-admin-stat"><span>Deal menunggu persetujuan</span><strong>{rows.deals.filter((r)=>r.approval_status==="pending").length}</strong></div><div className="jq-admin-stat"><span>Gross margin / penghematan deal (satuan)</span><strong className="text-base">Rp{grossMargin.toLocaleString("id-ID")} / Rp{customerSavings.toLocaleString("id-ID")}</strong><small>Gross margin belum dikurangi payment gateway dan biaya operasional.</small></div></div>
  <div className="mt-6 flex gap-2 overflow-x-auto pb-2">{sections.map((s)=><button key={s.id} onClick={()=>setKind(s.id)} className={`jq-admin-tab ${kind===s.id?"is-active":""}`}>{s.label}<span>{rows[s.id].length}</span></button>)}</div>
  {notice&&<p role="status" className="mt-3 rounded-xl bg-jq-brand-tint p-3 text-sm">{notice}</p>}
  <div className="mt-4 grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(340px,.8fr)]"><section className="jq-admin-card"><div className="flex items-center justify-between"><h2 className="text-lg font-black">Data {sections.find((s)=>s.id===kind)?.label}</h2><button onClick={()=>void load()} className="text-sm font-bold text-jq-brand">Perbarui</button></div><div className="mt-3 grid gap-2 sm:grid-cols-2"><input aria-label="Cari data" value={query} onChange={(e)=>setQuery(e.target.value)} placeholder="Cari data…" className="min-h-11 w-full rounded-xl border border-jq-border px-3 text-sm"/><select aria-label="Filter status" value={statusFilter} onChange={(e)=>setStatusFilter(e.target.value)} className="min-h-11 w-full rounded-xl border border-jq-border bg-white px-3 text-sm"><option value="all">Semua status</option>{statusOptions.map((s)=><option key={s} value={s}>{s}</option>)}</select></div><div className="mt-4 space-y-3">{loading?<p className="text-sm text-jq-ink-muted">Memuat data…</p>:visibleRows.length===0?<p className="rounded-xl bg-jq-cream p-4 text-sm text-jq-ink-muted">Belum ada hasil. Jangan isi merchant fiktif sebagai data terverifikasi.</p>:visibleRows.map((row,i)=><article key={String(row.id??i)} className="rounded-xl border border-jq-border p-4"><div className="flex flex-wrap justify-between gap-2"><h3 className="font-bold">{String(row.business_name??row.name??row.prospect_name??row.product_name??row.action??"Catatan")}</h3><span className="rounded-full bg-jq-mint px-3 py-1 text-xs font-bold">{String(row.status??row.approval_status??row.action??"")}</span></div><div className="mt-2 grid gap-x-4 gap-y-1 text-xs text-jq-ink-muted sm:grid-cols-2">{Object.entries(row).filter(([k,v])=>!["id","timeline","operating_hours","previous_value","new_value","created_at","updated_at"].includes(k)&&v!==null&&typeof v!=="object").slice(0,10).map(([k,v])=><p key={k} className="break-words"><b>{labels[k]??k}:</b> {String(v)}</p>)}</div>
  {kind==="merchants"&&<div className="mt-3 flex flex-wrap gap-2"><button onClick={()=>void mutate(row,"status",{status:"active"})} className="jq-button-secondary">Setujui kerja sama</button><button onClick={()=>void mutate(row,"archive")} className="min-h-11 rounded-full border border-jq-border px-4 text-sm font-bold">Arsipkan</button></div>}
  {kind==="merchants"&&<InlineEdit onSave={(data)=>void saveEdit(row,data)} fields={[{name:"businessName",label:"Nama bisnis",value:row.business_name},{name:"legalName",label:"Nama legal",value:row.legal_name},{name:"contactName",label:"Nama kontak",value:row.contact_name},{name:"phone",label:"Telepon",value:row.phone},{name:"email",label:"Email",value:row.email},{name:"address",label:"Alamat",value:row.address},{name:"category",label:"Kategori",value:row.category},{name:"internalNotes",label:"Catatan internal",value:row.internal_notes,area:true}]}/>}
  {kind==="outlets"&&row.status==="pending_verification"&&<button onClick={()=>void mutate(row,"status",{status:"active"})} className="jq-button-secondary mt-3">Tandai diverifikasi</button>}
  {kind==="outlets"&&row.status==="active"&&<button onClick={()=>void mutate(row,"order_acceptance",{acceptsOrders:!Boolean(row.accepts_orders)})} className="min-h-11 rounded-full border border-jq-border px-4 text-sm font-bold">{row.accepts_orders?"Jeda penerimaan order":"Buka penerimaan order"}</button>}
  {kind==="outlets"&&<InlineEdit onSave={(data)=>void saveEdit(row,data)} fields={[{name:"name",label:"Nama outlet",value:row.name},{name:"address",label:"Alamat",value:row.address},{name:"city",label:"Kota",value:row.city},{name:"province",label:"Provinsi",value:row.province},{name:"postalCode",label:"Kode pos",value:row.postal_code},{name:"contactInfo",label:"Kontak",value:row.contact_info}]}/>}
  {kind==="sourcing"&&<InlineEdit onSave={(data)=>void saveEdit(row,data)} fields={[{name:"contactPerson",label:"Narahubung",value:row.contact_person},{name:"contactChannel",label:"Kanal kontak",value:row.contact_channel},{name:"lastContactAt",label:"Kontak terakhir (YYYY-MM-DD)",value:row.last_contact_at},{name:"nextFollowUp",label:"Tindak lanjut (YYYY-MM-DD)",value:row.next_follow_up},{name:"responsibleAdmin",label:"Admin penanggung jawab",value:row.responsible_admin},{name:"status",label:"Tahap negosiasi",value:row.status},{name:"timelineNote",label:"Catatan kontak baru (internal)",value:"",area:true},{name:"proposedDeal",label:"Penawaran",value:row.proposed_deal,area:true},{name:"merchantResponse",label:"Respons merchant",value:row.merchant_response,area:true},{name:"agreedTerms",label:"Kesepakatan",value:row.agreed_terms,area:true},{name:"internalNotes",label:"Catatan internal",value:row.internal_notes,area:true}]}/>}
  {kind==="deals"&&<DealEditor row={row} rows={rows} onSave={(data)=>void saveEdit(row,data)}/>}
  {kind==="deals"&&Number(row.grossMarginIdr)<0&&<p role="alert" className="mt-3 rounded-xl bg-[#f7dfd9] p-3 text-sm font-bold text-[#8a3227]">Peringatan: gross margin negatif Rp{Math.abs(Number(row.grossMarginIdr)).toLocaleString("id-ID")} per item.</p>}
  {kind==="deals"&&row.approval_status==="pending"&&<div className="mt-3 flex flex-wrap gap-2"><button onClick={()=>void mutate(row,"approve")} className="jq-button-secondary">Setujui</button><button onClick={()=>void mutate(row,"reject")} className="min-h-11 rounded-full border border-jq-border px-4 text-sm font-bold">Tolak</button></div>}
  {kind==="deals"&&row.approval_status==="approved"&&row.status==="active"&&<button onClick={()=>void mutate(row,"pause")} className="min-h-11 rounded-full border border-jq-border px-4 text-sm font-bold">Jeda deal</button>}
  {kind==="products"&&<ProductEditor row={row} onSave={(data)=>void saveEdit(row,data)}/>}
  </article>)}</div></section>
  <section className="jq-admin-card"><h2 className="text-lg font-black">Tambah {sections.find((s)=>s.id===kind)?.label}</h2><p className="mt-1 text-xs leading-5 text-jq-ink-muted">{previewMode?"Data hanya tersimpan sementara di preview store.":"Data disimpan ke database; catatan internal hanya tersedia pada API admin."}</p><form onSubmit={create} className="mt-4 grid gap-3 sm:grid-cols-2"><FormFields kind={kind} rows={rows}/>{kind!=="activity"&&<button className="jq-button-primary jq-admin-wide mt-1">Simpan catatan</button>}</form></section></div></div></main>;
}
