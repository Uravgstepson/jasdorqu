import { getDatabase } from "../../../../features/merchant/server/database";
import { isAdminSessionValid } from "../../../../features/merchant/server/session";
import { calculateDealPrices } from "../../../../features/merchant/pricing";
import { isDealEligibleForApproval, validateDealConfiguration } from "../../../../features/merchant/validation";
import { createPreviewAdminRow, listPreviewAdminRows, updatePreviewAdminRow } from "../../../../features/preview/server/preview-admin-repository";
import { isPreviewModeEnabled } from "../../../../features/preview/server/preview-mode";

export const runtime = "nodejs";

type Kind = "merchants" | "outlets" | "sourcing" | "products" | "deals" | "availability" | "activity";
const kinds = new Set<Kind>(["merchants", "outlets", "sourcing", "products", "deals", "availability", "activity"]);
const statuses: Record<string, readonly string[]> = {
  merchants: ["prospect", "contacted", "negotiating", "active", "paused", "rejected", "terminated"],
  outlets: ["active", "temporarily_closed", "permanently_closed", "pending_verification"],
  sourcing: ["prospect", "contacted", "negotiating", "agreed", "rejected", "paused"],
  products: ["draft", "active", "archived"],
  deals: ["draft", "pending_approval", "scheduled", "active", "paused", "expired", "rejected"],
  availability: ["available", "unavailable", "temporarily_unavailable", "scheduled"],
};
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
class DomainError extends Error {}
const str = (v: unknown, max = 5000) => typeof v === "string" && v.length <= max ? v.trim() : "";
const money = (v: unknown) => Number.isSafeInteger(v) && Number(v) >= 0 && Number(v) <= 100_000_000;

export async function GET(request: Request) {
  const previewMode = isPreviewModeEnabled();
  if (!previewMode && !await isAdminSessionValid()) return Response.json({ error: "Akses admin diperlukan." }, { status: 401 });
  const kind = new URL(request.url).searchParams.get("kind") as Kind | null;
  if (!kind || !kinds.has(kind)) return Response.json({ error: "Jenis data tidak dikenal." }, { status: 400 });
  if (previewMode) {
    return Response.json({ rows: listPreviewAdminRows(kind), previewMode: true }, { headers: { "Cache-Control": "no-store" } });
  }
  try {
    const sql = getDatabase();
    const rows = kind === "activity"
      ? await sql`SELECT * FROM activity_logs ORDER BY created_at DESC LIMIT 300`
      : kind === "sourcing"
        ? await sql`SELECT * FROM sourcing_records ORDER BY updated_at DESC`
        : kind === "availability"
          ? await sql`SELECT * FROM availability_records ORDER BY created_at DESC LIMIT 300`
          : kind === "deals"
            ? await sql`SELECT d.*, p.name AS product_name, p.merchant_id, o.name AS outlet_name, m.business_name AS merchant_name FROM deals d JOIN products p ON p.id=d.product_id JOIN outlets o ON o.id=d.outlet_id JOIN merchants m ON m.id=p.merchant_id ORDER BY d.updated_at DESC`
            : kind === "outlets"
              ? await sql`SELECT o.*, m.business_name AS merchant_name FROM outlets o JOIN merchants m ON m.id=o.merchant_id ORDER BY o.created_at DESC`
              : kind === "products"
                ? await sql`SELECT p.*, m.business_name AS merchant_name, COALESCE(json_agg(json_build_object('id',v.id,'label',v.label,'reference_price_idr',v.reference_price_idr,'status',v.status)) FILTER (WHERE v.id IS NOT NULL),'[]'::json) AS variants FROM products p JOIN merchants m ON m.id=p.merchant_id LEFT JOIN product_variants v ON v.product_id=p.id GROUP BY p.id,m.business_name ORDER BY p.created_at DESC`
                : await sql`SELECT * FROM merchants ORDER BY updated_at DESC`;
    const safeRows = kind === "deals" ? rows.map((row) => ({
      ...row,
      ...calculateDealPrices({
        referencePriceIdr: Number(row.reference_price_idr),
        merchantAgreedPriceIdr: Number(row.merchant_agreed_price_idr),
        sellingPriceIdr: Number(row.selling_price_idr),
      }),
    })) : rows;
    return Response.json({ rows: safeRows });
  } catch {
    console.error("Admin operations GET failed.");
    return Response.json({ error: "Data belum dapat dimuat. Periksa konfigurasi database dan schema." }, { status: 503 });
  }
}

export async function POST(request: Request) {
  const previewMode = isPreviewModeEnabled();
  if (!previewMode && !await isAdminSessionValid()) return Response.json({ error: "Akses admin diperlukan." }, { status: 401 });
  const body = await request.json().catch(() => null);
  if (!isRecord(body) || typeof body.kind !== "string" || !kinds.has(body.kind as Kind)) return Response.json({ error: "Payload tidak valid." }, { status: 400 });
  const { kind } = body as { kind: Kind };
  if (previewMode) {
    try {
      return Response.json({ row: createPreviewAdminRow(kind, body.data), previewMode: true }, { status: 201 });
    } catch (error) {
      return Response.json({ error: error instanceof Error ? error.message : "Data demo tidak dapat dibuat." }, { status: 400 });
    }
  }
  const d = isRecord(body.data) ? body.data : {};
  const actor = "Admin";
  try {
    const sql = getDatabase();
    const created = await sql.begin(async (tx) => {
      let result: Record<string, unknown>[];
      const entityType = kind;
      if (kind === "merchants") {
        const name = str(d.businessName, 160), contact = str(d.contactName, 120), phone = str(d.phone, 32), address = str(d.address, 300), category = str(d.category, 80);
        const status = str(d.status, 30) || "prospect";
        if (!name || !contact || !phone || !address || !category || !statuses.merchants.includes(status)) throw new DomainError("Lengkapi nama bisnis, kontak, telepon, alamat, kategori, dan status yang valid.");
        result = await tx`INSERT INTO merchants (business_name,legal_name,contact_name,phone,email,address,category,status,internal_notes) VALUES (${name},${str(d.legalName,160)||null},${contact},${phone},${str(d.email,160)||null},${address},${category},${status},${str(d.internalNotes)}) RETURNING *`;
      } else if (kind === "outlets") {
        const merchantId = str(d.merchantId, 50), name = str(d.name, 160), address = str(d.address, 300), city = str(d.city, 100), province = str(d.province, 100), status = str(d.status, 40) || "pending_verification";
        if (!merchantId || !name || !address || !city || !province || !statuses.outlets.includes(status)) throw new DomainError("Lengkapi merchant, nama outlet, alamat, kota, provinsi, dan status.");
        result = await tx`INSERT INTO outlets (merchant_id,name,address,city,province,postal_code,latitude,longitude,contact_info,operating_hours,status) SELECT id,${name},${address},${city},${province},${str(d.postalCode,16)||null},${typeof d.latitude === "number"?d.latitude:null},${typeof d.longitude === "number"?d.longitude:null},${str(d.contactInfo,200)},${JSON.stringify(isRecord(d.operatingHours)?d.operatingHours:{})}::jsonb,${status} FROM merchants WHERE id=${merchantId} RETURNING *`;
        if (!result.length) throw new DomainError("Merchant tidak ditemukan.");
      } else if (kind === "sourcing") {
        const name = str(d.prospectName, 160), contact = str(d.contactPerson,120), channel = str(d.contactChannel,80), responsible = str(d.responsibleAdmin,120), status = str(d.status,30)||"prospect";
        if (!name || !contact || !channel || !responsible || !statuses.sourcing.includes(status)) throw new DomainError("Lengkapi prospek, kontak, kanal, admin penanggung jawab, dan status.");
        result = await tx`INSERT INTO sourcing_records (merchant_id,prospect_name,contact_person,contact_channel,first_contact_at,last_contact_at,status,proposed_deal,merchant_response,agreed_terms,internal_notes,next_follow_up,responsible_admin,timeline) VALUES (${str(d.merchantId,50)||null},${name},${contact},${channel},${str(d.firstContactAt,10)||null},${str(d.lastContactAt,10)||null},${status},${str(d.proposedDeal)},${str(d.merchantResponse)},${str(d.agreedTerms)},${str(d.internalNotes)},${str(d.nextFollowUp,10)||null},${responsible},${JSON.stringify([{at:new Date().toISOString(),channel,note:str(d.internalNotes)}])}::jsonb) RETURNING *`;
      } else if (kind === "products") {
        const merchantId = str(d.merchantId,50), name = str(d.name,160), category = str(d.category,80);
        const status = str(d.status,20)||"draft", imageUrl = str(d.imageUrl,1000)||null;
        if (!merchantId || !name || !category || !statuses.products.includes(status) || (imageUrl && !/^https?:\/\//i.test(imageUrl))) throw new DomainError("Merchant, nama, kategori, status, atau URL gambar produk tidak valid.");
        result = await tx`INSERT INTO products (merchant_id,name,description,category,image_url,status) SELECT id,${name},${str(d.description)},${category},${imageUrl},${status} FROM merchants WHERE id=${merchantId} AND status='active' AND archived_at IS NULL RETURNING *`;
        if (!result.length) throw new DomainError("Merchant tidak ditemukan.");
        const variants = Array.isArray(d.variants) ? d.variants.filter(isRecord) : [];
        for (const v of variants) {
          if (!str(v.label,80) || !money(v.referencePriceIdr)) throw new DomainError("Setiap varian perlu label dan harga referensi rupiah integer non-negatif.");
          await tx`INSERT INTO product_variants (product_id,label,reference_price_idr,status) VALUES (${String(result[0].id)},${str(v.label,80)},${Number(v.referencePriceIdr)},'active')`;
        }
      } else if (kind === "deals") {
        const name = str(d.name,160), productId = str(d.productId,50), outletId = str(d.outletId,50), reference = d.referencePriceIdr, agreed = d.merchantAgreedPriceIdr, selling = d.sellingPriceIdr;
        const starts = str(d.startsAt,40), ends = str(d.endsAt,40);
        const configurationError = validateDealConfiguration({name,referencePriceIdr:reference,merchantAgreedPriceIdr:agreed,sellingPriceIdr:selling,startsAt:starts,endsAt:ends});
        if (!productId || !outletId || configurationError) throw new DomainError(configurationError ?? "Produk dan outlet wajib dipilih.");
        calculateDealPrices({referencePriceIdr:Number(reference),merchantAgreedPriceIdr:Number(agreed),sellingPriceIdr:Number(selling)});
        const productVariants = await tx`SELECT id,reference_price_idr FROM product_variants WHERE product_id=${productId} AND status='active'`;
        if (productVariants.length && !str(d.variantId,50)) throw new DomainError("Produk dengan varian memerlukan deal dan harga tersendiri untuk varian yang dipilih.");
        if (str(d.variantId,50)) {
          const variant = productVariants.find((item) => String(item.id) === str(d.variantId,50));
          if (!variant) throw new DomainError("Varian tidak terhubung ke produk yang dipilih.");
          if (Number(variant.reference_price_idr) !== Number(reference)) throw new DomainError("Harga referensi harus sama dengan harga varian yang dicatat.");
        }
        result = await tx`INSERT INTO deals (name,product_id,variant_id,outlet_id,merchant_id,reference_price_idr,merchant_agreed_price_idr,selling_price_idr,starts_at,ends_at,status,approval_status) SELECT ${name},p.id,v.id,o.id,p.merchant_id,${Number(reference)},${Number(agreed)},${Number(selling)},${new Date(starts).toISOString()}::timestamptz,${new Date(ends).toISOString()}::timestamptz,'pending_approval','pending' FROM products p JOIN outlets o ON o.id=${outletId} AND o.merchant_id=p.merchant_id LEFT JOIN product_variants v ON v.id=${str(d.variantId,50)||null} AND v.product_id=p.id AND v.status='active' JOIN merchants m ON m.id=p.merchant_id AND m.status='active' AND m.archived_at IS NULL WHERE p.id=${productId} AND p.status='active' AND (${str(d.variantId,50)||null} IS NULL OR v.id IS NOT NULL) RETURNING *`;
        if (!result.length) throw new DomainError("Produk/outlet tidak cocok dengan merchant yang sama.");
      } else if (kind === "availability") {
        const productId = str(d.productId,50), outletId = str(d.outletId,50), status = str(d.status,40), source = str(d.source,40);
        if (!productId || !outletId || !statuses.availability.includes(status) || !["admin_recorded","merchant_confirmed","integration"].includes(source)) throw new DomainError("Status atau sumber ketersediaan tidak valid.");
        result = await tx`INSERT INTO availability_records (product_id,outlet_id,merchant_id,status,source,updated_by,note) SELECT p.id,o.id,p.merchant_id,${status},${source},${actor},${str(d.note)} FROM products p JOIN outlets o ON o.id=${outletId} AND o.merchant_id=p.merchant_id WHERE p.id=${productId} RETURNING *`;
        if (!result.length) throw new DomainError("Produk/outlet tidak cocok.");
      } else throw new DomainError("Gunakan endpoint persetujuan untuk menulis activity log.");

      const row = result[0];
      const entityId = String(row.id);
      await tx`INSERT INTO activity_logs (entity_type,entity_id,actor,action,new_value) VALUES (${entityType},${entityId}::uuid,${actor},'created',${JSON.stringify(row)}::jsonb)`;
      return row;
    });
    return Response.json({ row: created }, { status: 201 });
  } catch (error) {
    console.error("Admin operations POST failed.");
    return Response.json({ error: error instanceof DomainError ? error.message : "Perubahan gagal karena database belum siap." }, { status: error instanceof DomainError ? 400 : 503 });
  }
}

export async function PATCH(request: Request) {
  const previewMode = isPreviewModeEnabled();
  if (!previewMode && !await isAdminSessionValid()) return Response.json({ error: "Akses admin diperlukan." }, { status: 401 });
  const body = await request.json().catch(() => null);
  if (!isRecord(body) || typeof body.kind !== "string" || typeof body.id !== "string" || typeof body.action !== "string") return Response.json({ error: "Permintaan tidak valid." }, { status: 400 });
  const id = body.id;
  const kind = body.kind;
  const action = body.action;
  if (previewMode) {
    if (!kinds.has(kind as Kind) || !id || !action) return Response.json({ error: "Permintaan tidak valid." }, { status: 400 });
    try {
      return Response.json({ row: updatePreviewAdminRow(kind as Kind, id, action, body.data ?? body), previewMode: true });
    } catch (error) {
      return Response.json({ error: error instanceof Error ? error.message : "Data demo tidak dapat diperbarui." }, { status: 400 });
    }
  }
  const actor = "Admin";
  try {
    const sql = getDatabase();
    const result = await sql.begin(async (tx) => {
      if (kind === "merchants" && action === "archive") {
        const before = await tx`SELECT * FROM merchants WHERE id=${id}::uuid FOR UPDATE`;
        if (!before.length) throw new DomainError("Merchant tidak ditemukan.");
        const updated = await tx`UPDATE merchants SET archived_at=now(),updated_at=now() WHERE id=${id}::uuid RETURNING *`;
        await tx`INSERT INTO activity_logs (entity_type,entity_id,actor,action,previous_value,new_value) VALUES ('merchants',${id}::uuid,${actor},'archived',${JSON.stringify(before[0])}::jsonb,${JSON.stringify(updated[0])}::jsonb)`;
        const approvedDeals = await tx`SELECT d.* FROM deals d JOIN products p ON p.id=d.product_id WHERE p.merchant_id=${id}::uuid AND d.approval_status='approved' FOR UPDATE OF d`;
        for (const deal of approvedDeals) {
          const reset = await tx`UPDATE deals SET status='pending_approval',approval_status='pending',approved_by=NULL,approved_at=NULL,updated_at=now() WHERE id=${String(deal.id)}::uuid RETURNING *`;
          await tx`INSERT INTO activity_logs (entity_type,entity_id,actor,action,previous_value,new_value) VALUES ('deals',${String(deal.id)}::uuid,${actor},'approval_revoked_merchant_archived',${JSON.stringify(deal)}::jsonb,${JSON.stringify(reset[0])}::jsonb)`;
        }
        return updated[0];
      }
      if (kind === "merchants" && action === "status") {
        const status = str(body.status,30);
        if (!statuses.merchants.includes(status)) throw new DomainError("Status merchant tidak valid.");
        const before = await tx`SELECT * FROM merchants WHERE id=${id}::uuid FOR UPDATE`;
        if (!before.length) throw new DomainError("Merchant tidak ditemukan.");
        const updated = await tx`UPDATE merchants SET status=${status},updated_at=now() WHERE id=${id}::uuid RETURNING *`;
        await tx`INSERT INTO activity_logs (entity_type,entity_id,actor,action,previous_value,new_value) VALUES ('merchants',${id}::uuid,${actor},'status_changed',${JSON.stringify(before[0])}::jsonb,${JSON.stringify(updated[0])}::jsonb)`;
        if (status !== "active") {
          const approvedDeals = await tx`SELECT d.* FROM deals d JOIN products p ON p.id=d.product_id WHERE p.merchant_id=${id}::uuid AND d.approval_status='approved' FOR UPDATE OF d`;
          for (const deal of approvedDeals) {
            const reset = await tx`UPDATE deals SET status='pending_approval',approval_status='pending',approved_by=NULL,approved_at=NULL,updated_at=now() WHERE id=${String(deal.id)}::uuid RETURNING *`;
            await tx`INSERT INTO activity_logs (entity_type,entity_id,actor,action,previous_value,new_value) VALUES ('deals',${String(deal.id)}::uuid,${actor},'approval_revoked_merchant_status_changed',${JSON.stringify(deal)}::jsonb,${JSON.stringify(reset[0])}::jsonb)`;
          }
        }
        return updated[0];
      }
      if (kind === "merchants" && action === "update") {
        const data = isRecord(body.data) ? body.data : {};
        const businessName = str(data.businessName,160), contactName = str(data.contactName,120), phone = str(data.phone,32), address = str(data.address,300), category = str(data.category,80);
        if (!businessName || !contactName || !phone || !address || !category) throw new DomainError("Nama bisnis, kontak, telepon, alamat, dan kategori wajib diisi.");
        const before = await tx`SELECT * FROM merchants WHERE id=${id}::uuid FOR UPDATE`;
        if (!before.length) throw new DomainError("Merchant tidak ditemukan.");
        const updated = await tx`UPDATE merchants SET business_name=${businessName},legal_name=${str(data.legalName,160)||null},contact_name=${contactName},phone=${phone},email=${str(data.email,160)||null},address=${address},category=${category},internal_notes=${str(data.internalNotes)},updated_at=now() WHERE id=${id}::uuid RETURNING *`;
        await tx`INSERT INTO activity_logs (entity_type,entity_id,actor,action,previous_value,new_value) VALUES ('merchants',${id}::uuid,${actor},'updated',${JSON.stringify(before[0])}::jsonb,${JSON.stringify(updated[0])}::jsonb)`;
        return updated[0];
      }
      if (kind === "deals" && ["approve","reject","pause"].includes(action)) {
        const before = await tx`SELECT * FROM deals WHERE id=${id}::uuid FOR UPDATE`;
        if (!before.length) throw new DomainError("Deal tidak ditemukan.");
        const current = before[0];
        if (action === "approve" && (current.status !== "pending_approval" || current.approval_status !== "pending")) throw new DomainError("Hanya deal yang menunggu persetujuan dapat disetujui.");
        if (action === "reject" && (current.status !== "pending_approval" || current.approval_status !== "pending")) throw new DomainError("Hanya deal yang menunggu persetujuan dapat ditolak.");
        if (action === "pause" && (current.approval_status !== "approved" || !["active","scheduled"].includes(String(current.status)))) throw new DomainError("Hanya deal yang telah disetujui dapat dijeda.");
        if (action === "approve") {
          const eligible = await tx`SELECT d.*,p.name AS product_name,v.id AS valid_variant_id,v.reference_price_idr AS variant_reference_price,
            (SELECT ar.status FROM availability_records ar WHERE ar.product_id=p.id AND ar.outlet_id=o.id ORDER BY ar.created_at DESC LIMIT 1) AS availability_status,
            EXISTS(SELECT 1 FROM product_variants pv WHERE pv.product_id=p.id AND pv.status='active') AS has_active_variants
            FROM deals d JOIN products p ON p.id=d.product_id AND p.status='active'
            JOIN merchants m ON m.id=p.merchant_id AND m.status='active' AND m.archived_at IS NULL
            JOIN outlets o ON o.id=d.outlet_id AND o.merchant_id=m.id AND o.status='active'
            LEFT JOIN product_variants v ON v.id=d.variant_id AND v.product_id=p.id AND v.status='active'
            WHERE d.id=${id}::uuid`;
          const candidate = eligible[0];
          if (!candidate || !isDealEligibleForApproval({merchantActive:true,outletActive:true,productActive:true,dealName:String(candidate.name??""),dealEndsAt:String(candidate.ends_at??""),availability:String(candidate.availability_status??"")||null,hasActiveVariants:Boolean(candidate.has_active_variants),variantId:candidate.variant_id?String(candidate.variant_id):null,variantBelongsToProduct:Boolean(candidate.valid_variant_id),variantReferencePriceIdr:candidate.variant_reference_price==null?null:Number(candidate.variant_reference_price),referencePriceIdr:Number(candidate.reference_price_idr)})) throw new DomainError("Deal harus lengkap, tersedia, belum berakhir, dan memiliki konfigurasi varian yang valid.");
          try {
            calculateDealPrices({ referencePriceIdr: Number(candidate.reference_price_idr), merchantAgreedPriceIdr: Number(candidate.merchant_agreed_price_idr), sellingPriceIdr: Number(candidate.selling_price_idr) });
          } catch {
            throw new DomainError("Konfigurasi harga deal tidak valid.");
          }
        }
        const status = action === "approve" ? (Date.parse(String(current.starts_at)) > Date.now() ? "scheduled" : "active") : action === "reject" ? "rejected" : "paused";
        const approval = action === "approve" ? "approved" : action === "reject" ? "rejected" : current.approval_status;
        const updated = await tx`UPDATE deals SET status=${status},approval_status=${approval},approved_by=${action === "approve" ? actor : current.approved_by},approved_at=${action === "approve" ? new Date().toISOString() : current.approved_at},updated_at=now() WHERE id=${id}::uuid RETURNING *`;
        await tx`INSERT INTO activity_logs (entity_type,entity_id,actor,action,previous_value,new_value) VALUES ('deals',${id}::uuid,${actor},${action},${JSON.stringify(current)}::jsonb,${JSON.stringify(updated[0])}::jsonb)`;
        return updated[0];
      }
      if (kind === "outlets" && action === "status") {
        const status = str(body.status,40);
        if (!statuses.outlets.includes(status)) throw new DomainError("Status outlet tidak valid.");
        const before = await tx`SELECT * FROM outlets WHERE id=${id}::uuid FOR UPDATE`;
        if (!before.length) throw new DomainError("Outlet tidak ditemukan.");
        const updated = await tx`UPDATE outlets SET status=${status},updated_at=now() WHERE id=${id}::uuid RETURNING *`;
        await tx`INSERT INTO activity_logs (entity_type,entity_id,actor,action,previous_value,new_value) VALUES ('outlets',${id}::uuid,${actor},'status_changed',${JSON.stringify(before[0])}::jsonb,${JSON.stringify(updated[0])}::jsonb)`;
        if (status !== "active") {
          const approvedDeals = await tx`SELECT * FROM deals WHERE outlet_id=${id}::uuid AND approval_status='approved' FOR UPDATE`;
          for (const deal of approvedDeals) {
            const reset = await tx`UPDATE deals SET status='pending_approval',approval_status='pending',approved_by=NULL,approved_at=NULL,updated_at=now() WHERE id=${String(deal.id)}::uuid RETURNING *`;
            await tx`INSERT INTO activity_logs (entity_type,entity_id,actor,action,previous_value,new_value) VALUES ('deals',${String(deal.id)}::uuid,${actor},'approval_revoked_outlet_status_changed',${JSON.stringify(deal)}::jsonb,${JSON.stringify(reset[0])}::jsonb)`;
          }
        }
        return updated[0];
      }
      if (kind === "outlets" && action === "order_acceptance") {
        if (typeof body.acceptsOrders !== "boolean") throw new DomainError("Pilihan penerimaan order tidak valid.");
        const before = await tx`SELECT * FROM outlets WHERE id=${id}::uuid FOR UPDATE`;
        if (!before.length) throw new DomainError("Outlet tidak ditemukan.");
        const updated = await tx`UPDATE outlets SET accepts_orders=${body.acceptsOrders},updated_at=now() WHERE id=${id}::uuid RETURNING *`;
        await tx`INSERT INTO activity_logs (entity_type,entity_id,actor,action,previous_value,new_value) VALUES ('outlets',${id}::uuid,${actor},'order_acceptance_changed',${JSON.stringify(before[0])}::jsonb,${JSON.stringify(updated[0])}::jsonb)`;
        return updated[0];
      }
      if (kind === "outlets" && action === "update") {
        const data = isRecord(body.data) ? body.data : {};
        const name = str(data.name,160), address = str(data.address,300), city = str(data.city,100), province = str(data.province,100);
        if (!name || !address || !city || !province) throw new DomainError("Nama outlet, alamat, kota, dan provinsi wajib diisi.");
        const before = await tx`SELECT * FROM outlets WHERE id=${id}::uuid FOR UPDATE`;
        if (!before.length) throw new DomainError("Outlet tidak ditemukan.");
        const updated = await tx`UPDATE outlets SET name=${name},address=${address},city=${city},province=${province},postal_code=${str(data.postalCode,16)||null},contact_info=${str(data.contactInfo,200)},updated_at=now() WHERE id=${id}::uuid RETURNING *`;
        await tx`INSERT INTO activity_logs (entity_type,entity_id,actor,action,previous_value,new_value) VALUES ('outlets',${id}::uuid,${actor},'updated',${JSON.stringify(before[0])}::jsonb,${JSON.stringify(updated[0])}::jsonb)`;
        return updated[0];
      }
      if (kind === "sourcing" && action === "update") {
        const data = isRecord(body.data) ? body.data : {};
        const status = str(data.status,30);
        if (!statuses.sourcing.includes(status)) throw new DomainError("Tahap sourcing tidak valid.");
        const before = await tx`SELECT * FROM sourcing_records WHERE id=${id}::uuid FOR UPDATE`;
        if (!before.length) throw new DomainError("Catatan sourcing tidak ditemukan.");
        const current = before[0];
        const event = { at: new Date().toISOString(), note: str(data.timelineNote,2000), channel: str(data.contactChannel,80) || String(current.contact_channel) };
        const timeline = Array.isArray(current.timeline) ? [...current.timeline, event] : [event];
        const updated = await tx`UPDATE sourcing_records SET contact_person=${str(data.contactPerson,120)||String(current.contact_person)},contact_channel=${event.channel},last_contact_at=${str(data.lastContactAt,10)||String(current.last_contact_at ?? "")||null},status=${status},proposed_deal=${str(data.proposedDeal)},merchant_response=${str(data.merchantResponse)},agreed_terms=${str(data.agreedTerms)},internal_notes=${str(data.internalNotes)},next_follow_up=${str(data.nextFollowUp,10)||null},responsible_admin=${str(data.responsibleAdmin,120)||String(current.responsible_admin)},timeline=${JSON.stringify(timeline)}::jsonb,updated_at=now() WHERE id=${id}::uuid RETURNING *`;
        await tx`INSERT INTO activity_logs (entity_type,entity_id,actor,action,previous_value,new_value) VALUES ('sourcing',${id}::uuid,${actor},'contact_updated',${JSON.stringify(current)}::jsonb,${JSON.stringify(updated[0])}::jsonb)`;
        return updated[0];
      }
      if (kind === "products" && action === "update") {
        const data = isRecord(body.data) ? body.data : {};
        const name = str(data.name,160), description = str(data.description,5000), category = str(data.category,80);
        const imageUrl = str(data.imageUrl,1000) || null, status = str(data.status,20);
        if (!name || !category || !statuses.products.includes(status) || (imageUrl && !/^https?:\/\//i.test(imageUrl))) throw new DomainError("Nama, kategori, status, atau URL gambar produk tidak valid.");
        const before = await tx`SELECT p.* FROM products p WHERE p.id=${id}::uuid FOR UPDATE`;
        if (!before.length) throw new DomainError("Produk tidak ditemukan.");
        if (status === "active") {
          const merchant = await tx`SELECT 1 FROM merchants WHERE id=${String(before[0].merchant_id)} AND status='active' AND archived_at IS NULL`;
          if (!merchant.length) throw new DomainError("Produk hanya dapat diaktifkan jika merchant aktif.");
        }
        const updated = await tx`UPDATE products SET name=${name},description=${description},category=${category},image_url=${imageUrl},status=${status},updated_at=now() WHERE id=${id}::uuid RETURNING *`;
        await tx`INSERT INTO activity_logs (entity_type,entity_id,actor,action,previous_value,new_value) VALUES ('products',${id}::uuid,${actor},'updated',${JSON.stringify(before[0])}::jsonb,${JSON.stringify(updated[0])}::jsonb)`;
        const approvedDeals = await tx`SELECT * FROM deals WHERE product_id=${id}::uuid AND approval_status='approved' FOR UPDATE`;
        for (const deal of approvedDeals) {
          const reset = await tx`UPDATE deals SET status='pending_approval',approval_status='pending',approved_by=NULL,approved_at=NULL,updated_at=now() WHERE id=${String(deal.id)}::uuid RETURNING *`;
          await tx`INSERT INTO activity_logs (entity_type,entity_id,actor,action,previous_value,new_value) VALUES ('deals',${String(deal.id)}::uuid,${actor},'approval_revoked_product_changed',${JSON.stringify(deal)}::jsonb,${JSON.stringify(reset[0])}::jsonb)`;
        }
        return updated[0];
      }
      if (kind === "products" && action === "variant_create") {
        const data = isRecord(body.data) ? body.data : {};
        const label = str(data.label,80), price = data.referencePriceIdr;
        if (!label || !money(price)) throw new DomainError("Nama varian wajib diisi dan harga harus integer rupiah non-negatif.");
        const product = await tx`SELECT id FROM products WHERE id=${id}::uuid FOR UPDATE`;
        if (!product.length) throw new DomainError("Produk tidak ditemukan.");
        const created = await tx`INSERT INTO product_variants (product_id,label,reference_price_idr,status) VALUES (${id}::uuid,${label},${Number(price)},'active') RETURNING *`;
        await tx`INSERT INTO activity_logs (entity_type,entity_id,actor,action,new_value) VALUES ('product_variants',${created[0].id},${actor},'created',${JSON.stringify(created[0])}::jsonb)`;
        return created[0];
      }
      if (kind === "products" && ["variant_update","variant_status"].includes(action)) {
        const data = isRecord(body.data) ? body.data : {};
        const variantId = str(data.variantId,50);
        if (!variantId) throw new DomainError("Varian tidak valid.");
        const before = await tx`SELECT * FROM product_variants WHERE id=${variantId}::uuid AND product_id=${id}::uuid FOR UPDATE`;
        if (!before.length) throw new DomainError("Varian tidak ditemukan pada produk ini.");
        let updated: Record<string, unknown>[];
        if (action === "variant_update") {
          const label = str(data.label,80), price = data.referencePriceIdr;
          if (!label || !money(price)) throw new DomainError("Nama varian wajib diisi dan harga harus integer rupiah non-negatif.");
          updated = await tx`UPDATE product_variants SET label=${label},reference_price_idr=${Number(price)} WHERE id=${variantId}::uuid AND product_id=${id}::uuid RETURNING *`;
        } else {
          const status = str(data.status,20);
          if (!["active","inactive"].includes(status)) throw new DomainError("Status varian tidak valid.");
          updated = await tx`UPDATE product_variants SET status=${status} WHERE id=${variantId}::uuid AND product_id=${id}::uuid RETURNING *`;
        }
        await tx`INSERT INTO activity_logs (entity_type,entity_id,actor,action,previous_value,new_value) VALUES ('product_variants',${variantId}::uuid,${actor},${action},${JSON.stringify(before[0])}::jsonb,${JSON.stringify(updated[0])}::jsonb)`;
        const approvedDeals = await tx`SELECT * FROM deals WHERE variant_id=${variantId}::uuid AND approval_status='approved' FOR UPDATE`;
        for (const deal of approvedDeals) {
          const reset = await tx`UPDATE deals SET status='pending_approval',approval_status='pending',approved_by=NULL,approved_at=NULL,updated_at=now() WHERE id=${String(deal.id)}::uuid RETURNING *`;
          await tx`INSERT INTO activity_logs (entity_type,entity_id,actor,action,previous_value,new_value) VALUES ('deals',${String(deal.id)}::uuid,${actor},'approval_revoked_variant_changed',${JSON.stringify(deal)}::jsonb,${JSON.stringify(reset[0])}::jsonb)`;
        }
        return updated[0];
      }
      if (kind === "deals" && action === "update") {
        const data = isRecord(body.data) ? body.data : {};
        const name = str(data.name,160), productId = str(data.productId,50), outletId = str(data.outletId,50);
        const variantId = str(data.variantId,50) || null;
        const reference = data.referencePriceIdr, agreed = data.merchantAgreedPriceIdr, selling = data.sellingPriceIdr;
        const starts = str(data.startsAt,40), ends = str(data.endsAt,40), status = str(data.status,30);
        const configurationError = validateDealConfiguration({name,referencePriceIdr:reference,merchantAgreedPriceIdr:agreed,sellingPriceIdr:selling,startsAt:starts,endsAt:ends});
        if (!productId || !outletId || configurationError || !["draft","pending_approval","paused"].includes(status)) throw new DomainError(configurationError ?? "Produk, outlet, atau status operasional deal tidak valid.");
        calculateDealPrices({referencePriceIdr:Number(reference),merchantAgreedPriceIdr:Number(agreed),sellingPriceIdr:Number(selling)});
        const beforeRows = await tx`SELECT * FROM deals WHERE id=${id}::uuid FOR UPDATE`;
        if (!beforeRows.length) throw new DomainError("Deal tidak ditemukan.");
        const before = beforeRows[0];
        const relation = await tx`SELECT p.merchant_id,p.status AS product_status,m.status AS merchant_status,m.archived_at,o.status AS outlet_status
          FROM products p JOIN merchants m ON m.id=p.merchant_id JOIN outlets o ON o.id=${outletId}::uuid AND o.merchant_id=m.id WHERE p.id=${productId}::uuid`;
        if (!relation.length) throw new DomainError("Produk, merchant, dan outlet tidak memiliki relasi yang valid.");
        const variants = await tx`SELECT id,reference_price_idr FROM product_variants WHERE product_id=${productId}::uuid AND status='active'`;
        if (variants.length && !variantId) throw new DomainError("Pilih varian aktif untuk produk ini.");
        if (variantId) {
          const variant = variants.find((item) => String(item.id) === variantId);
          if (!variant) throw new DomainError("Varian tidak berasal dari produk yang dipilih atau sudah nonaktif.");
          if (Number(variant.reference_price_idr) !== Number(reference)) throw new DomainError("Harga referensi harus sama dengan harga varian.");
        }
        const changedMaterially = ["name","product_id","variant_id","outlet_id","reference_price_idr","merchant_agreed_price_idr","selling_price_idr","starts_at","ends_at"].some((key) => {
          const next = ({name,product_id:productId,variant_id:variantId,outlet_id:outletId,reference_price_idr:Number(reference),merchant_agreed_price_idr:Number(agreed),selling_price_idr:Number(selling),starts_at:starts,ends_at:ends} as Record<string,unknown>)[key];
          return String(before[key] ?? "") !== String(next ?? "");
        });
        const resetApproval = changedMaterially || before.approval_status === "approved";
        const nextStatus = resetApproval ? "pending_approval" : status;
        const updated = await tx`UPDATE deals SET name=${name},product_id=${productId}::uuid,variant_id=${variantId}::uuid,outlet_id=${outletId}::uuid,merchant_id=${String(relation[0].merchant_id)},reference_price_idr=${Number(reference)},merchant_agreed_price_idr=${Number(agreed)},selling_price_idr=${Number(selling)},starts_at=${new Date(starts).toISOString()}::timestamptz,ends_at=${new Date(ends).toISOString()}::timestamptz,status=${nextStatus},approval_status=${resetApproval ? "pending" : String(before.approval_status)},approved_by=${resetApproval ? null : before.approved_by},approved_at=${resetApproval ? null : before.approved_at},updated_at=now() WHERE id=${id}::uuid RETURNING *`;
        await tx`INSERT INTO activity_logs (entity_type,entity_id,actor,action,previous_value,new_value) VALUES ('deals',${id}::uuid,${actor},'updated',${JSON.stringify(before)}::jsonb,${JSON.stringify(updated[0])}::jsonb)`;
        return updated[0];
      }
      if (kind === "products" && action === "status") {
        const status = str(body.status,20);
        if (!statuses.products.includes(status)) throw new DomainError("Status produk tidak valid.");
        const before = await tx`SELECT * FROM products WHERE id=${id}::uuid FOR UPDATE`;
        if (!before.length) throw new DomainError("Produk tidak ditemukan.");
        if (status === "active") {
          const merchant = await tx`SELECT 1 FROM merchants WHERE id=${String(before[0].merchant_id)} AND status='active' AND archived_at IS NULL`;
          if (!merchant.length) throw new DomainError("Produk hanya dapat diaktifkan jika merchant aktif.");
        }
        const updated = await tx`UPDATE products SET status=${status},updated_at=now() WHERE id=${id}::uuid RETURNING *`;
        await tx`INSERT INTO activity_logs (entity_type,entity_id,actor,action,previous_value,new_value) VALUES ('products',${id}::uuid,${actor},'status_changed',${JSON.stringify(before[0])}::jsonb,${JSON.stringify(updated[0])}::jsonb)`;
        if (status !== "active") {
          const approvedDeals = await tx`SELECT * FROM deals WHERE product_id=${id}::uuid AND approval_status='approved' FOR UPDATE`;
          for (const deal of approvedDeals) {
            const reset = await tx`UPDATE deals SET status='pending_approval',approval_status='pending',approved_by=NULL,approved_at=NULL,updated_at=now() WHERE id=${String(deal.id)}::uuid RETURNING *`;
            await tx`INSERT INTO activity_logs (entity_type,entity_id,actor,action,previous_value,new_value) VALUES ('deals',${String(deal.id)}::uuid,${actor},'approval_revoked_product_status_changed',${JSON.stringify(deal)}::jsonb,${JSON.stringify(reset[0])}::jsonb)`;
          }
        }
        return updated[0];
      }
      throw new DomainError("Perubahan ini belum didukung.");
    });
    return Response.json({ row: result });
  } catch (error) {
    console.error("Admin operations PATCH failed.");
    return Response.json({ error: error instanceof DomainError ? error.message : "Perubahan gagal karena database belum siap." }, { status: error instanceof DomainError ? 400 : 503 });
  }
}
