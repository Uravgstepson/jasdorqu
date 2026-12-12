import { getDatabase } from "../../../features/merchant/server/database";
import { getGuestSession, verifyOrderQuote } from "../../../features/orders/server/guest-session";
import { createOrderFromQuote, loadGuestOrders, type SignedOrderQuote } from "../../../features/orders/server/order-service";
import { createPreviewOrder, getPreviewSessionId, loadPreviewOrders } from "../../../features/preview/server/preview-store";
import { isPreviewModeEnabled } from "../../../features/preview/server/preview-mode";

export const runtime = "nodejs";
const MAX_BODY_BYTES = 16_384;

function sameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  try { return new URL(origin).host === request.headers.get("host"); } catch { return false; }
}

export async function GET() {
  try {
    if (isPreviewModeEnabled()) {
      const sessionId = await getPreviewSessionId();
      return Response.json({ orders: loadPreviewOrders(sessionId), available: true, previewMode: true }, { headers: { "Cache-Control": "no-store" } });
    }
    const guestSessionId = await getGuestSession(false);
    if (!guestSessionId) return Response.json({ orders: [], available: true }, { headers: { "Cache-Control": "no-store" } });
    const orders = await loadGuestOrders(getDatabase(), guestSessionId);
    return Response.json({ orders, available: true }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ error: "Riwayat order belum dapat dimuat.", available: false }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}

export async function POST(request: Request) {
  if (!sameOrigin(request)) return Response.json({ error: "Permintaan tidak valid." }, { status: 403 });
  const rawBody = await request.text();
  if (rawBody.length > MAX_BODY_BYTES) return Response.json({ error: "Permintaan order terlalu besar." }, { status: 413 });
  let body: unknown;
  try { body = JSON.parse(rawBody); } catch { return Response.json({ error: "Format order tidak valid." }, { status: 400 }); }
  if (typeof body !== "object" || body === null || Array.isArray(body)) return Response.json({ error: "Format order tidak valid." }, { status: 400 });
  const input = body as Record<string, unknown>;
  if (typeof input.quoteToken !== "string" || input.quoteToken.length > MAX_BODY_BYTES || typeof input.idempotencyKey !== "string") {
    return Response.json({ error: "Kutipan atau kunci order tidak valid." }, { status: 400 });
  }

  try {
    if (isPreviewModeEnabled()) {
      const sessionId = await getPreviewSessionId();
      const result = createPreviewOrder(sessionId, input.quoteToken, input.idempotencyKey);
      if (!result.ok) return Response.json({ error: result.error }, { status: 409, headers: { "Cache-Control": "no-store" } });
      return Response.json({ order: result.order, replayed: result.replayed, previewMode: true }, {
        status: result.replayed ? 200 : 201,
        headers: { "Cache-Control": "no-store" },
      });
    }
    const guestSessionId = await getGuestSession(false);
    if (!guestSessionId) return Response.json({ error: "Sesi checkout tidak ditemukan. Ulangi checkout." }, { status: 401 });
    const quote = verifyOrderQuote<SignedOrderQuote>(input.quoteToken);
    if (!quote) return Response.json({ error: "Kutipan checkout tidak valid atau telah diubah." }, { status: 400 });
    const result = await createOrderFromQuote(getDatabase(), guestSessionId, input.idempotencyKey, quote);
    if (result.kind === "created") return Response.json({ order: result.order }, { status: 201, headers: { "Cache-Control": "no-store" } });
    if (result.kind === "replayed") return Response.json({ order: result.order, replayed: true }, { headers: { "Cache-Control": "no-store" } });
    if (result.kind === "price_changed") return Response.json({ code: "PRICE_CHANGED", error: "Harga berubah. Periksa ringkasan terbaru dan konfirmasi lagi.", quote: result.quote }, { status: 409, headers: { "Cache-Control": "no-store" } });
    if (result.kind === "stale") return Response.json({ code: "QUOTE_STALE", error: result.error }, { status: 409, headers: { "Cache-Control": "no-store" } });
    const status = result.kind === "idempotency_conflict" || result.kind === "expired" ? 409 : 422;
    return Response.json({ error: result.error }, { status, headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ error: "Order belum dapat disimpan. Coba lagi; permintaan yang sama aman untuk diulang." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
