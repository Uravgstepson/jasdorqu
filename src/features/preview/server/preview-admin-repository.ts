import "server-only";
import { randomUUID } from "node:crypto";
import { previewMerchantId, previewOutlets, previewProducts } from "./preview-data";
import { assertPreviewMode } from "./preview-mode";

export type PreviewAdminKind =
  | "merchants"
  | "outlets"
  | "sourcing"
  | "products"
  | "deals"
  | "availability"
  | "activity";

type AdminRow = Record<string, unknown>;
type AdminRows = Record<PreviewAdminKind, AdminRow[]>;

const globalForAdminPreview = globalThis as typeof globalThis & {
  jasdorquPreviewAdminRows?: AdminRows;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(value: unknown, limit = 5000): string {
  return typeof value === "string" && value.length <= limit ? value.trim() : "";
}

function now(): string {
  return new Date().toISOString();
}

function buildInitialRows(): AdminRows {
  const timestamp = now();
  const merchant = {
    id: previewMerchantId,
    business_name: "Kedai Rimbun · DEMO",
    legal_name: "Kedai Rimbun Demo",
    contact_name: "Kontak Demo",
    phone: "080000000000",
    email: "demo@example.invalid",
    address: "Depok · data pratinjau",
    category: "Kafe",
    status: "active",
    internal_notes: "Data fiktif untuk Development Preview Mode.",
    archived_at: null,
    created_at: timestamp,
    updated_at: timestamp,
  };
  const outlets = previewOutlets.map((outlet) => ({
    id: outlet.id,
    merchant_id: previewMerchantId,
    merchant_name: outlet.merchantName,
    name: outlet.name,
    address: outlet.address,
    city: outlet.city,
    province: outlet.province,
    postal_code: "16424",
    contact_info: "Kontak DEMO",
    status: outlet.status,
    accepts_orders: outlet.acceptsOrders,
    created_at: timestamp,
    updated_at: timestamp,
  }));
  const products = previewProducts.map((product) => ({
    id: product.productId,
    merchant_id: previewMerchantId,
    merchant_name: "Kedai Rimbun · DEMO",
    name: product.name,
    description: product.description,
    category: product.category,
    image_url: null,
    status: "active",
    variants: product.variants.map((variant) => ({
      id: variant.id,
      label: variant.label,
      reference_price_idr: product.referencePriceIdr + variant.priceAdjustmentIdr,
      status: "active",
    })),
    stock_quantity: product.stockQuantity,
    created_at: timestamp,
    updated_at: timestamp,
  }));
  const deals = previewProducts.map((product) => ({
    id: product.id,
    product_id: product.productId,
    product_name: product.name,
    merchant_id: previewMerchantId,
    merchant_name: "Kedai Rimbun · DEMO",
    outlet_id: product.outletId,
    outlet_name: product.outletName,
    variant_id: product.variants[0]?.id ?? null,
    name: product.name,
    reference_price_idr: product.referencePriceIdr,
    merchant_agreed_price_idr: Math.max(0, product.dealPriceIdr - 2_000),
    selling_price_idr: product.dealPriceIdr,
    grossMarginIdr: 2_000,
    grossMarginPercentage: 10,
    customerSavingsIdr: Math.max(0, product.referencePriceIdr - product.dealPriceIdr),
    starts_at: timestamp,
    ends_at: new Date(Date.now() + 30 * 24 * 60 * 60_000).toISOString(),
    status: product.stockQuantity > 0 ? "active" : "paused",
    approval_status: "approved",
    stock_quantity: product.stockQuantity,
    created_at: timestamp,
    updated_at: timestamp,
  }));
  const availability = previewProducts.map((product) => ({
    id: randomUUID(),
    product_id: product.productId,
    outlet_id: product.outletId,
    merchant_id: previewMerchantId,
    product_name: product.name,
    outlet_name: product.outletName,
    merchant_name: "Kedai Rimbun · DEMO",
    status: product.stockQuantity > 0 ? "available" : "unavailable",
    source: "admin_recorded",
    updated_by: "Preview Admin",
    note: `Stok simulasi: ${product.stockQuantity}`,
    created_at: timestamp,
  }));
  const sourcing = [{
    id: randomUUID(),
    merchant_id: previewMerchantId,
    prospect_name: "Prospek Kedai Contoh",
    contact_person: "Kontak Demo",
    contact_channel: "Preview",
    status: "negotiating",
    proposed_deal: "Contoh catatan sourcing",
    merchant_response: "Data demo",
    agreed_terms: "",
    internal_notes: "Tidak mewakili merchant nyata.",
    responsible_admin: "Preview Admin",
    timeline: [],
    created_at: timestamp,
    updated_at: timestamp,
  }];
  const activity = [{
    id: randomUUID(),
    entity_type: "preview",
    actor: "Preview Admin",
    action: "seeded",
    new_value: { notice: "Aktivitas demo; tidak disimpan ke database." },
    created_at: timestamp,
  }];
  return { merchants: [merchant], outlets, sourcing, products, deals, availability, activity };
}

function rows(): AdminRows {
  globalForAdminPreview.jasdorquPreviewAdminRows ??= buildInitialRows();
  return globalForAdminPreview.jasdorquPreviewAdminRows;
}

function logActivity(kind: PreviewAdminKind, id: string, action: string, newValue: AdminRow) {
  rows().activity.unshift({
    id: randomUUID(),
    entity_type: kind,
    entity_id: id,
    actor: "Preview Admin",
    action,
    new_value: { ...newValue },
    created_at: now(),
  });
}

export function listPreviewAdminRows(kind: PreviewAdminKind): AdminRow[] {
  assertPreviewMode();
  return rows()[kind].map((row) => structuredClone(row));
}

export function createPreviewAdminRow(kind: PreviewAdminKind, value: unknown): AdminRow {
  assertPreviewMode();
  if (!isRecord(value)) throw new Error("Data formulir tidak valid.");
  const data = value;
  const timestamp = now();
  const id = randomUUID();
  const current = rows();
  let created: AdminRow;

  if (kind === "merchants") {
    const businessName = text(data.businessName, 160);
    const contactName = text(data.contactName, 120);
    if (!businessName || !contactName || !text(data.phone, 32) || !text(data.address, 300) || !text(data.category, 80)) {
      throw new Error("Lengkapi nama bisnis, kontak, telepon, alamat, dan kategori.");
    }
    created = {
      id, business_name: businessName, legal_name: text(data.legalName, 160) || null,
      contact_name: contactName, phone: text(data.phone, 32), email: text(data.email, 160) || null,
      address: text(data.address, 300), category: text(data.category, 80),
      status: text(data.status, 30) || "prospect", internal_notes: text(data.internalNotes),
      archived_at: null, created_at: timestamp, updated_at: timestamp,
    };
  } else if (kind === "outlets") {
    const merchant = current.merchants.find((row) => row.id === data.merchantId);
    const name = text(data.name, 160);
    if (!merchant || !name || !text(data.address, 300) || !text(data.city, 100) || !text(data.province, 100)) {
      throw new Error("Merchant, nama outlet, alamat, kota, dan provinsi wajib diisi.");
    }
    created = {
      id, merchant_id: merchant.id, merchant_name: merchant.business_name, name,
      address: text(data.address, 300), city: text(data.city, 100), province: text(data.province, 100),
      postal_code: text(data.postalCode, 16) || null, contact_info: text(data.contactInfo, 200),
      status: text(data.status, 40) || "pending_verification", accepts_orders: false,
      created_at: timestamp, updated_at: timestamp,
    };
  } else if (kind === "sourcing") {
    const prospectName = text(data.prospectName, 160);
    const contactPerson = text(data.contactPerson, 120);
    if (!prospectName || !contactPerson || !text(data.contactChannel, 80) || !text(data.responsibleAdmin, 120)) {
      throw new Error("Lengkapi prospek, narahubung, kanal, dan admin penanggung jawab.");
    }
    created = {
      id, merchant_id: text(data.merchantId, 50) || null, prospect_name: prospectName,
      contact_person: contactPerson, contact_channel: text(data.contactChannel, 80),
      status: text(data.status, 30) || "prospect", proposed_deal: text(data.proposedDeal),
      merchant_response: text(data.merchantResponse), agreed_terms: text(data.agreedTerms),
      internal_notes: text(data.internalNotes), responsible_admin: text(data.responsibleAdmin, 120),
      timeline: [{ at: timestamp, channel: text(data.contactChannel, 80), note: text(data.internalNotes) }],
      created_at: timestamp, updated_at: timestamp,
    };
  } else if (kind === "products") {
    const merchant = current.merchants.find((row) => row.id === data.merchantId);
    const name = text(data.name, 160);
    const category = text(data.category, 80);
    if (!merchant || !name || !category) throw new Error("Merchant, nama, dan kategori produk wajib diisi.");
    const variants = Array.isArray(data.variants) ? data.variants.filter(isRecord).map((variant) => ({
      id: randomUUID(),
      label: text(variant.label, 80),
      reference_price_idr: Number.isSafeInteger(variant.referencePriceIdr) ? Number(variant.referencePriceIdr) : 0,
      status: "active",
    })) : [];
    created = {
      id, merchant_id: merchant.id, merchant_name: merchant.business_name, name,
      description: text(data.description), category, image_url: text(data.imageUrl, 1000) || null,
      status: text(data.status, 20) || "draft", variants, stock_quantity: null,
      created_at: timestamp, updated_at: timestamp,
    };
  } else if (kind === "deals") {
    const product = current.products.find((row) => row.id === data.productId);
    const outlet = current.outlets.find((row) => row.id === data.outletId);
    if (!product || !outlet || product.merchant_id !== outlet.merchant_id || !text(data.name, 160)) {
      throw new Error("Produk, outlet, dan merchant harus memiliki relasi yang valid.");
    }
    const reference = Number(data.referencePriceIdr);
    const agreed = Number(data.merchantAgreedPriceIdr);
    const selling = Number(data.sellingPriceIdr);
    if (![reference, agreed, selling].every((amount) => Number.isSafeInteger(amount) && amount >= 0)) {
      throw new Error("Harga harus berupa integer rupiah non-negatif.");
    }
    created = {
      id, name: text(data.name, 160), product_id: product.id, product_name: product.name,
      merchant_id: product.merchant_id, merchant_name: product.merchant_name,
      outlet_id: outlet.id, outlet_name: outlet.name, variant_id: text(data.variantId, 50) || null,
      reference_price_idr: reference, merchant_agreed_price_idr: agreed, selling_price_idr: selling,
      grossMarginIdr: selling - agreed, grossMarginPercentage: agreed ? ((selling - agreed) / agreed) * 100 : 0,
      customerSavingsIdr: Math.max(0, reference - selling),
      starts_at: text(data.startsAt, 40) || timestamp,
      ends_at: text(data.endsAt, 40) || new Date(Date.now() + 30 * 24 * 60 * 60_000).toISOString(),
      status: "pending_approval", approval_status: "pending", stock_quantity: null,
      created_at: timestamp, updated_at: timestamp,
    };
  } else if (kind === "availability") {
    const product = current.products.find((row) => row.id === data.productId);
    const outlet = current.outlets.find((row) => row.id === data.outletId);
    if (!product || !outlet || product.merchant_id !== outlet.merchant_id) throw new Error("Produk dan outlet tidak cocok.");
    created = {
      id, product_id: product.id, product_name: product.name, outlet_id: outlet.id,
      outlet_name: outlet.name, merchant_id: product.merchant_id, merchant_name: product.merchant_name,
      status: text(data.status, 40), source: text(data.source, 40), updated_by: "Preview Admin",
      note: text(data.note), created_at: timestamp,
    };
  } else {
    throw new Error("Activity log dibuat otomatis.");
  }

  current[kind].unshift(created);
  logActivity(kind, id, "created", created);
  return structuredClone(created);
}

export function updatePreviewAdminRow(
  kind: PreviewAdminKind,
  id: string,
  action: string,
  value: unknown,
): AdminRow {
  assertPreviewMode();
  const current = rows();
  const target = current[kind].find((row) => row.id === id);
  if (!target) throw new Error("Data demo tidak ditemukan.");
  const data = isRecord(value) ? value : {};
  const updated = { ...target };

  if (kind === "merchants") {
    if (action === "archive") updated.archived_at = now();
    else if (action === "status") updated.status = text(data.status, 30);
    else if (action === "update") {
      const fields: Record<string, string> = {
        businessName: "business_name", legalName: "legal_name", contactName: "contact_name",
        phone: "phone", email: "email", address: "address", category: "category", internalNotes: "internal_notes",
      };
      for (const [source, destination] of Object.entries(fields)) {
        if (source in data) updated[destination] = text(data[source], 5000);
      }
    } else throw new Error("Perubahan merchant tidak didukung.");
  } else if (kind === "outlets") {
    if (action === "status") updated.status = text(data.status, 40);
    else if (action === "order_acceptance" && typeof data.acceptsOrders === "boolean") updated.accepts_orders = data.acceptsOrders;
    else if (action === "update") {
      const fields: Record<string, string> = {
        name: "name", address: "address", city: "city", province: "province",
        postalCode: "postal_code", contactInfo: "contact_info",
      };
      for (const [source, destination] of Object.entries(fields)) {
        if (source in data) updated[destination] = text(data[source], 500);
      }
    } else throw new Error("Perubahan outlet tidak didukung.");
  } else if (kind === "products") {
    if (action === "status") updated.status = text(data.status, 20);
    else if (action === "update") {
      const fields: Record<string, string> = {
        name: "name", category: "category", description: "description", imageUrl: "image_url", status: "status",
      };
      for (const [source, destination] of Object.entries(fields)) {
        if (source in data) updated[destination] = text(data[source], 5000);
      }
    } else if (["variant_create", "variant_update", "variant_status"].includes(action)) {
      const variants = Array.isArray(target.variants) ? target.variants.filter(isRecord).map((row) => ({ ...row })) : [];
      if (action === "variant_create") {
        variants.push({
          id: randomUUID(), label: text(data.label, 80),
          reference_price_idr: Number(data.referencePriceIdr), status: "active",
        });
      } else {
        const index = variants.findIndex((variant) => variant.id === data.variantId);
        if (index < 0) throw new Error("Varian demo tidak ditemukan.");
        if (action === "variant_update") {
          variants[index].label = text(data.label, 80);
          variants[index].reference_price_idr = Number(data.referencePriceIdr);
        } else variants[index].status = text(data.status, 20);
      }
      updated.variants = variants;
    } else throw new Error("Perubahan produk tidak didukung.");
  } else if (kind === "deals") {
    if (action === "approve" && target.approval_status === "pending") {
      updated.approval_status = "approved";
      updated.status = "active";
    } else if (action === "reject" && target.approval_status === "pending") {
      updated.approval_status = "rejected";
      updated.status = "rejected";
    } else if (action === "pause" && target.approval_status === "approved") updated.status = "paused";
    else if (action === "update") {
      const fields: Record<string, string> = {
        name: "name", productId: "product_id", outletId: "outlet_id", variantId: "variant_id",
        startsAt: "starts_at", endsAt: "ends_at", status: "status",
      };
      for (const [source, destination] of Object.entries(fields)) {
        if (source in data) updated[destination] = text(data[source], 500);
      }
      const moneyFields: Record<string, string> = {
        referencePriceIdr: "reference_price_idr",
        merchantAgreedPriceIdr: "merchant_agreed_price_idr",
        sellingPriceIdr: "selling_price_idr",
      };
      for (const [source, destination] of Object.entries(moneyFields)) {
        if (source in data) updated[destination] = Number(data[source]);
      }
      updated.approval_status = "pending";
      updated.status = "pending_approval";
    } else throw new Error("Transisi deal demo tidak valid.");
  } else if (kind === "sourcing" && action === "update") {
    const fields: Record<string, string> = {
      contactPerson: "contact_person", contactChannel: "contact_channel", status: "status",
      proposedDeal: "proposed_deal", merchantResponse: "merchant_response", agreedTerms: "agreed_terms",
      internalNotes: "internal_notes", responsibleAdmin: "responsible_admin", nextFollowUp: "next_follow_up",
    };
    for (const [source, destination] of Object.entries(fields)) {
      if (source in data) updated[destination] = text(data[source], 5000);
    }
    const timeline = Array.isArray(updated.timeline) ? [...updated.timeline] : [];
    if (text(data.timelineNote, 2000)) timeline.push({ at: now(), note: text(data.timelineNote, 2000), channel: text(data.contactChannel, 80) });
    updated.timeline = timeline;
  } else {
    throw new Error("Perubahan data ini tidak didukung.");
  }

  updated.updated_at = now();
  current[kind] = current[kind].map((row) => row.id === id ? updated : row);
  logActivity(kind, id, action, updated);
  return structuredClone(updated);
}
