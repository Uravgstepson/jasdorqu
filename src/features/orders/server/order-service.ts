import "server-only";
import { createHash, randomUUID } from "node:crypto";
import type { Sql, TransactionSql } from "postgres";
import type { CartSummary, CartSummaryLine } from "../../cart/types";
import { sanitizeCustomerName, sanitizeCustomerPhone } from "../order-validation";
import type { Order, OrderProductSnapshot, OrderStatus } from "../types";
import { signOrderQuote } from "./guest-session";

export type DatabaseQuery = Sql | TransactionSql;
const MAX_ORDER_LINES = 50;
const QUOTE_TTL_MS = 5 * 60_000;
const ORDER_TTL_MS = 30 * 60_000;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function runInTransaction<T>(query: DatabaseQuery, callback: (tx: TransactionSql) => Promise<T>) {
  if ("end" in query) return query.begin(callback);
  return query.begin(callback);
}

export interface OrderRequestLine {
  dealId: string;
  variantId: string | null;
  quantity: number;
}

export interface QuotedOrderLine {
  dealId: string;
  productId: string;
  variantId: string | null;
  outletId: string;
  quantity: number;
  dealName: string;
  productName: string;
  variantName: string | null;
  unitPriceIdr: number;
  referencePriceIdr: number;
  lineTotalIdr: number;
  referenceTotalIdr: number;
}

export interface SignedOrderQuote {
  version: 1;
  guestSessionId: string;
  issuedAt: number;
  expiresAt: number;
  customerName: string;
  customerPhone: string | null;
  outletId: string;
  outletName: string;
  merchantName: string;
  lines: QuotedOrderLine[];
  subtotalIdr: number;
  referenceTotalIdr: number;
  discountTotalIdr: number;
  grandTotalIdr: number;
}

export interface PublicOrderQuote {
  token: string;
  expiresAt: string;
  summary: CartSummary;
}

export type OrderQuoteResult =
  | { ok: true; quote: PublicOrderQuote; signed: SignedOrderQuote }
  | { ok: false; error: string };

export type CreateOrderResult =
  | { kind: "created"; order: Order }
  | { kind: "replayed"; order: Order }
  | { kind: "price_changed"; quote: PublicOrderQuote }
  | { kind: "invalid" | "expired" | "idempotency_conflict" | "stale"; error: string };

export function parseOrderRequestLines(value: unknown): OrderRequestLine[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_ORDER_LINES) return null;
  const merged = new Map<string, OrderRequestLine>();
  for (const candidate of value) {
    if (typeof candidate !== "object" || candidate === null || Array.isArray(candidate)) return null;
    const row = candidate as Record<string, unknown>;
    if (typeof row.dealId !== "string" || !UUID_PATTERN.test(row.dealId)) return null;
    if (row.variantId !== null && (typeof row.variantId !== "string" || !UUID_PATTERN.test(row.variantId))) return null;
    if (!Number.isInteger(row.quantity) || Number(row.quantity) < 1 || Number(row.quantity) > 99) return null;
    const variantId = row.variantId as string | null;
    const key = `${row.dealId}:${variantId ?? "default"}`;
    const existing = merged.get(key);
    if (existing) {
      existing.quantity += Number(row.quantity);
      if (existing.quantity > 99) return null;
    } else {
      merged.set(key, { dealId: row.dealId, variantId, quantity: Number(row.quantity) });
    }
  }
  const lines = [...merged.values()].sort((a, b) => `${a.dealId}:${a.variantId ?? ""}`.localeCompare(`${b.dealId}:${b.variantId ?? ""}`));
  if (lines.reduce((sum, line) => sum + line.quantity, 0) < 2) return null;
  return lines;
}

function parseCustomer(nameValue: unknown, phoneValue: unknown) {
  if (typeof nameValue !== "string" || nameValue.length > 120) return null;
  const name = sanitizeCustomerName(nameValue);
  if (name.length < 2) return null;
  if (phoneValue !== undefined && phoneValue !== null && (typeof phoneValue !== "string" || phoneValue.length > 32)) return null;
  const rawPhone = typeof phoneValue === "string" ? phoneValue.trim() : "";
  const phone = rawPhone ? sanitizeCustomerPhone(rawPhone) : null;
  if (rawPhone) {
    const digits = phone?.replace(/\D/g, "").length ?? 0;
    if (!phone || !/^\+?[\d()\-\s]+$/.test(phone) || digits < 8 || digits > 15) return null;
  }
  return { name, phone };
}

async function loadCurrentPrices(query: DatabaseQuery, lines: readonly OrderRequestLine[], outletId: string) {
  const requested = JSON.stringify(lines.map((line) => ({ deal_id: line.dealId, variant_id: line.variantId, quantity: line.quantity })));
  return query`
    WITH requested AS (
      SELECT * FROM jsonb_to_recordset(${requested}::jsonb) AS x(deal_id uuid, variant_id uuid, quantity integer)
    )
    SELECT r.deal_id, r.quantity, d.product_id, d.variant_id, d.outlet_id, d.name AS deal_name,
      p.name AS product_name, v.label AS variant_name, m.business_name AS merchant_name,
      o.name AS outlet_name, d.selling_price_idr, d.reference_price_idr
    FROM requested r
    JOIN deals d ON d.id=r.deal_id AND d.variant_id IS NOT DISTINCT FROM r.variant_id
      AND d.status='active' AND d.approval_status='approved'
      AND d.starts_at<=now() AND d.ends_at>now()
    JOIN products p ON p.id=d.product_id AND p.status='active'
    JOIN merchants m ON m.id=p.merchant_id AND m.status='active' AND m.archived_at IS NULL
    JOIN outlets o ON o.id=d.outlet_id AND o.merchant_id=m.id AND o.status='active'
      AND o.accepts_orders=true AND o.id=${outletId}::uuid
    LEFT JOIN LATERAL (
      SELECT pv.id,pv.label FROM product_variants pv
      WHERE pv.id=d.variant_id AND pv.product_id=p.id AND pv.status='active'
      FOR SHARE
    ) v ON true
    JOIN LATERAL (
      SELECT ar.id,ar.status FROM availability_records ar
      WHERE ar.product_id=p.id AND ar.outlet_id=o.id
      ORDER BY ar.created_at DESC, ar.id DESC LIMIT 1 FOR SHARE
    ) a ON a.status='available'
    WHERE (d.variant_id IS NULL OR v.id IS NOT NULL)
      AND (d.variant_id IS NOT NULL OR NOT EXISTS (
        SELECT 1 FROM product_variants pv WHERE pv.product_id=p.id AND pv.status='active'
      ))
    ORDER BY r.deal_id FOR SHARE OF d,p,m,o`;
}

async function quoteWithQuery(
  query: DatabaseQuery,
  guestSessionId: string,
  lines: readonly OrderRequestLine[],
  customer: { name: string; phone: string | null },
  outletId: string,
): Promise<OrderQuoteResult> {
  const rows = await loadCurrentPrices(query, lines, outletId);
  if (rows.length !== lines.length) {
    return { ok: false, error: "Ada deal yang sudah tidak tersedia atau berubah. Muat ulang katalog lalu periksa keranjang." };
  }
  const outletIds = new Set(rows.map((row) => String(row.outlet_id)));
  if (outletIds.size !== 1) return { ok: false, error: "Satu order hanya dapat berisi deal dari satu outlet." };

  const quotedLines = rows.map((row): QuotedOrderLine => {
    const quantity = Number(row.quantity);
    const unitPriceIdr = Number(row.selling_price_idr);
    const referencePriceIdr = Number(row.reference_price_idr);
    const lineTotalIdr = unitPriceIdr * quantity;
    const referenceTotalIdr = referencePriceIdr * quantity;
    if (![unitPriceIdr, referencePriceIdr, lineTotalIdr, referenceTotalIdr].every(Number.isSafeInteger)) {
      throw new Error("Harga order melampaui batas aman integer.");
    }
    return {
      dealId: String(row.deal_id), productId: String(row.product_id), variantId: row.variant_id ? String(row.variant_id) : null,
      outletId: String(row.outlet_id), quantity, dealName: String(row.deal_name), productName: String(row.product_name),
      variantName: row.variant_name ? String(row.variant_name) : null, unitPriceIdr, referencePriceIdr, lineTotalIdr, referenceTotalIdr,
    };
  });
  const referenceTotalIdr = quotedLines.reduce((sum, line) => sum + line.referenceTotalIdr, 0);
  const grandTotalIdr = quotedLines.reduce((sum, line) => sum + line.lineTotalIdr, 0);
  const discountTotalIdr = quotedLines.reduce((sum, line) => sum + Math.max(0, line.referenceTotalIdr - line.lineTotalIdr), 0);
  const subtotalIdr = grandTotalIdr + discountTotalIdr;
  if (![subtotalIdr, referenceTotalIdr, discountTotalIdr, grandTotalIdr].every(Number.isSafeInteger)) {
    throw new Error("Total order melampaui batas aman integer.");
  }
  const signed: SignedOrderQuote = {
    version: 1, guestSessionId, issuedAt: Date.now(), expiresAt: Date.now() + QUOTE_TTL_MS,
    customerName: customer.name, customerPhone: customer.phone,
    outletId: String(rows[0].outlet_id), outletName: String(rows[0].outlet_name), merchantName: String(rows[0].merchant_name),
    lines: quotedLines, subtotalIdr, referenceTotalIdr, discountTotalIdr, grandTotalIdr,
  };
  const token = signOrderQuote(signed);
  const summaryLines: CartSummaryLine[] = quotedLines.map((line) => ({
    productId: line.dealId, outletId: line.outletId, variantId: line.variantId, quantity: line.quantity,
    name: line.dealName, variantLabel: line.variantName, unitDealPriceIdr: line.unitPriceIdr,
    unitReferencePriceIdr: line.referencePriceIdr, dealSubtotalIdr: line.lineTotalIdr,
    referenceSubtotalIdr: line.referenceTotalIdr, savingsIdr: Math.max(0, line.referenceTotalIdr - line.lineTotalIdr),
  }));
  return {
    ok: true,
    signed,
    quote: {
      token,
      expiresAt: new Date(signed.expiresAt).toISOString(),
      summary: {
        outletId: signed.outletId, outletName: signed.outletName, merchantName: signed.merchantName,
        lines: summaryLines, itemCount: quotedLines.reduce((sum, line) => sum + line.quantity, 0),
        dealTotalIdr: grandTotalIdr, referenceTotalIdr, savingsTotalIdr: signed.discountTotalIdr,
      },
    },
  };
}

export async function createOrderQuote(
  sql: DatabaseQuery,
  guestSessionId: string,
  body: Record<string, unknown>,
): Promise<OrderQuoteResult> {
  const lines = parseOrderRequestLines(body.items);
  const customer = parseCustomer(body.customerName, body.customerPhone);
  if (!lines) return { ok: false, error: "Keranjang tidak valid atau minimum pembelian dua item belum terpenuhi." };
  if (!customer) return { ok: false, error: "Nama wajib diisi; nomor telepon opsional harus berisi 8–15 angka." };
  if (typeof body.outletId !== "string" || !UUID_PATTERN.test(body.outletId)) {
    return { ok: false, error: "Pilih outlet yang valid sebelum meminta kutipan." };
  }
  return quoteWithQuery(sql, guestSessionId, lines, customer, body.outletId);
}

function quoteComparisonKey(quote: SignedOrderQuote) {
  return JSON.stringify({
    guestSessionId: quote.guestSessionId, customerName: quote.customerName, customerPhone: quote.customerPhone,
    outletId: quote.outletId, outletName: quote.outletName, merchantName: quote.merchantName,
    subtotalIdr: quote.subtotalIdr, referenceTotalIdr: quote.referenceTotalIdr,
    discountTotalIdr: quote.discountTotalIdr, grandTotalIdr: quote.grandTotalIdr,
    lines: quote.lines,
  });
}

function requestFingerprint(quote: SignedOrderQuote) {
  return createHash("sha256").update(JSON.stringify({
    guestSessionId: quote.guestSessionId, customerName: quote.customerName, customerPhone: quote.customerPhone,
    outletId: quote.outletId,
    items: quote.lines.map((line) => ({ dealId: line.dealId, variantId: line.variantId, quantity: line.quantity })),
  })).digest("hex");
}

function toOrder(row: Record<string, unknown>): Order {
  const rawItems = Array.isArray(row.items) ? row.items as Record<string, unknown>[] : [];
  const products: OrderProductSnapshot[] = rawItems.map((item) => {
    const quantity = Number(item.quantity);
    const unitPriceIdr = Number(item.unit_price_snapshot_idr);
    const referencePriceIdr = Number(item.reference_price_snapshot_idr);
    const subtotalIdr = Number(item.line_total_snapshot_idr);
    const referenceSubtotalIdr = Number(item.reference_total_snapshot_idr);
    return {
      productId: String(item.product_id_snapshot), dealId: String(item.deal_id_snapshot),
      productName: String(item.product_name_snapshot), dealName: String(item.deal_name_snapshot),
      variantId: item.variant_id_snapshot ? String(item.variant_id_snapshot) : null,
      variantLabel: item.variant_name_snapshot ? String(item.variant_name_snapshot) : null,
      quantity, unitPriceIdr, referencePriceIdr, subtotalIdr,
      savingsIdr: Math.max(0, referenceSubtotalIdr - subtotalIdr),
    };
  });
  const createdAt = new Date(String(row.created_at)).toISOString();
  return {
    id: String(row.id), orderNumber: String(row.order_number),
    customer: { name: String(row.customer_name_snapshot), phone: row.customer_phone_snapshot ? String(row.customer_phone_snapshot) : null },
    outletId: String(row.outlet_id), outletName: String(row.outlet_name_snapshot), merchantName: String(row.merchant_name_snapshot),
    products, itemCount: products.reduce((sum, product) => sum + product.quantity, 0),
    subtotalIdr: Number(row.subtotal_idr), discountTotalIdr: Number(row.discount_total_idr),
    referenceTotalIdr: products.reduce((sum, product) => sum + product.referencePriceIdr * product.quantity, 0),
    totalSavingsIdr: Number(row.discount_total_idr),
    merchantGoodsAmountIdr: Number(row.merchant_goods_amount_idr ?? row.total_amount_idr ?? row.grand_total_idr),
    serviceFeeIdr: Number(row.service_fee_idr ?? 0),
    additionalFeeIdr: Number(row.additional_fee_idr ?? 0),
    grandTotalIdr: Number(row.total_amount_idr ?? row.grand_total_idr), status: String(row.status) as OrderStatus,
    createdAt, updatedAt: new Date(String(row.updated_at)).toISOString(), expiresAt: new Date(String(row.expires_at)).toISOString(),
  };
}

const ORDER_SELECT = `SELECT o.*, COALESCE((
  SELECT json_agg(json_build_object(
    'product_id_snapshot',oi.product_id_snapshot,'deal_id_snapshot',oi.deal_id_snapshot,
    'product_name_snapshot',oi.product_name_snapshot,'deal_name_snapshot',oi.deal_name_snapshot,
    'variant_id_snapshot',oi.variant_id_snapshot,'variant_name_snapshot',oi.variant_name_snapshot,
    'quantity',oi.quantity,'unit_price_snapshot_idr',oi.unit_price_snapshot_idr,
    'reference_price_snapshot_idr',oi.reference_price_snapshot_idr,
    'line_total_snapshot_idr',oi.line_total_snapshot_idr,'reference_total_snapshot_idr',oi.reference_total_snapshot_idr
  ) ORDER BY oi.created_at,oi.id) FROM order_items oi WHERE oi.order_id=o.id
), '[]'::json) AS items FROM orders o`;

async function loadOrder(query: DatabaseQuery, orderId: string, guestSessionId: string): Promise<Order | null> {
  const rows = await query`${query.unsafe(ORDER_SELECT)} WHERE o.id=${orderId}::uuid AND o.guest_session_id=${guestSessionId}::uuid`;
  return rows[0] ? toOrder(rows[0]) : null;
}

export async function loadGuestOrderById(
  query: DatabaseQuery,
  orderId: string,
  guestSessionId: string,
): Promise<Order | null> {
  return loadOrder(query, orderId, guestSessionId);
}

export async function loadOrderById(query: DatabaseQuery, orderId: string): Promise<Order | null> {
  const rows = await query`${query.unsafe(ORDER_SELECT)} WHERE o.id=${orderId}::uuid`;
  return rows[0] ? toOrder(rows[0]) : null;
}

export async function createOrderFromQuote(
  sql: DatabaseQuery,
  guestSessionId: string,
  idempotencyKey: string,
  quote: SignedOrderQuote,
): Promise<CreateOrderResult> {
  if (!UUID_PATTERN.test(idempotencyKey)) return { kind: "invalid", error: "Kunci permintaan tidak valid." };
  if (quote.version !== 1 || quote.guestSessionId !== guestSessionId || !Array.isArray(quote.lines)) {
    return { kind: "invalid", error: "Kutipan checkout tidak valid. Ulangi checkout." };
  }
  const fingerprint = requestFingerprint(quote);
  return runInTransaction(sql, async (tx) => {
    const prior = await tx`SELECT id,request_fingerprint FROM orders WHERE guest_session_id=${guestSessionId}::uuid AND idempotency_key=${idempotencyKey}::uuid`;
    if (prior.length) {
      if (prior[0].request_fingerprint !== fingerprint) return { kind: "idempotency_conflict", error: "Kunci checkout sudah dipakai untuk isi keranjang berbeda." };
      const order = await loadOrder(tx, String(prior[0].id), guestSessionId);
      return order ? { kind: "replayed", order } : { kind: "invalid", error: "Order sebelumnya tidak dapat dimuat." };
    }
    if (quote.expiresAt <= Date.now()) return { kind: "expired", error: "Kutipan harga kedaluwarsa. Periksa harga terbaru lalu konfirmasi kembali." };

    if (!UUID_PATTERN.test(quote.outletId)) return { kind: "invalid", error: "Outlet kutipan tidak valid." };
    const current = await quoteWithQuery(tx, guestSessionId, quote.lines.map((line) => ({ dealId: line.dealId, variantId: line.variantId, quantity: line.quantity })), { name: quote.customerName, phone: quote.customerPhone }, quote.outletId);
    if (!current.ok) return { kind: "stale", error: current.error };
    if (quoteComparisonKey(current.signed) !== quoteComparisonKey(quote)) {
      return { kind: "price_changed", quote: current.quote };
    }

    const orderId = randomUUID();
    const orderNumber = `JQ-${new Date().toISOString().slice(0, 10).replaceAll("-", "")}-${orderId.slice(0, 8).toUpperCase()}`;
    const expiresAt = new Date(Date.now() + ORDER_TTL_MS).toISOString();
    const customerRows = await tx`INSERT INTO customers (guest_session_id)
      VALUES (${guestSessionId}::uuid)
      ON CONFLICT (guest_session_id) DO UPDATE SET updated_at=now()
      RETURNING id`;
    const inserted = await tx`INSERT INTO orders (
      id,order_number,guest_session_id,customer_id,idempotency_key,request_fingerprint,outlet_id,
      outlet_name_snapshot,merchant_name_snapshot,status,subtotal_idr,discount_total_idr,
      grand_total_idr,merchant_goods_amount_idr,service_fee_idr,additional_fee_idr,total_amount_idr,
      currency,customer_name_snapshot,customer_phone_snapshot,expires_at
    ) VALUES (
      ${orderId}::uuid,${orderNumber},${guestSessionId}::uuid,${String(customerRows[0].id)}::uuid,${idempotencyKey}::uuid,${fingerprint},
      ${quote.outletId}::uuid,${quote.outletName},${quote.merchantName},'pending_payment',
      ${quote.subtotalIdr},${quote.discountTotalIdr},${quote.grandTotalIdr},${quote.grandTotalIdr},0,0,${quote.grandTotalIdr},'IDR',
      ${quote.customerName},${quote.customerPhone},${expiresAt}::timestamptz
    ) ON CONFLICT (guest_session_id,idempotency_key) DO NOTHING RETURNING id`;
    if (!inserted.length) {
      const raced = await tx`SELECT id,request_fingerprint FROM orders WHERE guest_session_id=${guestSessionId}::uuid AND idempotency_key=${idempotencyKey}::uuid`;
      if (!raced.length || raced[0].request_fingerprint !== fingerprint) return { kind: "idempotency_conflict", error: "Kunci checkout sudah dipakai untuk isi keranjang berbeda." };
      const order = await loadOrder(tx, String(raced[0].id), guestSessionId);
      return order ? { kind: "replayed", order } : { kind: "invalid", error: "Order sebelumnya tidak dapat dimuat." };
    }

    for (const line of quote.lines) {
      await tx`INSERT INTO order_items (
        order_id,product_id,product_id_snapshot,variant_id,variant_id_snapshot,deal_id_snapshot,
        deal_name_snapshot,product_name_snapshot,variant_name_snapshot,quantity,
        unit_price_snapshot_idr,reference_price_snapshot_idr,line_total_snapshot_idr,reference_total_snapshot_idr
      ) VALUES (
        ${orderId}::uuid,${line.productId}::uuid,${line.productId}::uuid,${line.variantId}::uuid,${line.variantId}::uuid,
        ${line.dealId}::uuid,${line.dealName},${line.productName},${line.variantName},${line.quantity},
        ${line.unitPriceIdr},${line.referencePriceIdr},${line.lineTotalIdr},${line.referenceTotalIdr}
      )`;
    }
    await tx`INSERT INTO order_status_history (order_id,previous_status,new_status,actor_type,actor_id,reason)
      VALUES (${orderId}::uuid,NULL,'pending_payment','guest',${guestSessionId},'Order dibuat dari kutipan server')`;
    const order = await loadOrder(tx, orderId, guestSessionId);
    return order ? { kind: "created", order } : { kind: "invalid", error: "Order berhasil ditulis tetapi ringkasannya gagal dimuat." };
  });
}

export async function loadGuestOrders(sql: DatabaseQuery, guestSessionId: string): Promise<Order[]> {
  await runInTransaction(sql, async (tx) => {
    await tx`UPDATE orders SET status='expired' WHERE guest_session_id=${guestSessionId}::uuid AND status='pending_payment' AND expires_at<=now()`;
  });
  const rows = await sql`${sql.unsafe(ORDER_SELECT)} WHERE o.guest_session_id=${guestSessionId}::uuid ORDER BY o.created_at DESC LIMIT 100`;
  return rows.map((row) => toOrder(row));
}
