import { getDatabase } from "../../../../../features/merchant/server/database";
import { getGuestSession } from "../../../../../features/orders/server/guest-session";
import { createPersistentPaymentAttempt, loadGuestPayment } from "../../../../../features/payments/server/payment-repository";
import { getPaymentProvider } from "../../../../../features/payments/server/payment-provider";
import type { PaymentMethod } from "../../../../../features/payments/types";
import { createPreviewPayment, getPreviewSessionId, loadPreviewPayment } from "../../../../../features/preview/server/preview-store";
import { isPreviewModeEnabled } from "../../../../../features/preview/server/preview-mode";

export const runtime = "nodejs";
const MAX_BODY_BYTES = 4_096;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const METHODS: readonly PaymentMethod[] = ["qris", "virtual_account", "ewallet"];

function isPaymentMethod(value: unknown): value is PaymentMethod {
  return METHODS.some((method) => method === value);
}

function sameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  try { return new URL(origin).host === request.headers.get("host"); } catch { return false; }
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ orderId: string }> },
) {
  const { orderId } = await params;
  if (!UUID_PATTERN.test(orderId)) return Response.json({ error: "Order tidak ditemukan." }, { status: 404 });

  try {
    if (isPreviewModeEnabled()) {
      const sessionId = await getPreviewSessionId();
      const result = loadPreviewPayment(sessionId, orderId);
      if (!result) return Response.json({ error: "Order tidak ditemukan." }, { status: 404 });
      return Response.json(result, { headers: { "Cache-Control": "no-store" } });
    }
    const guestSessionId = await getGuestSession(false);
    if (!guestSessionId) return Response.json({ error: "Sesi order tidak ditemukan." }, { status: 401 });
    const result = await loadGuestPayment(getDatabase(), guestSessionId, orderId);
    if (!result.orderStatus) return Response.json({ error: "Order tidak ditemukan." }, { status: 404 });
    return Response.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ error: "Status pembayaran belum dapat dimuat." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ orderId: string }> },
) {
  if (!sameOrigin(request)) return Response.json({ error: "Permintaan tidak valid." }, { status: 403 });
  const rawBody = await request.text();
  if (new TextEncoder().encode(rawBody).byteLength > MAX_BODY_BYTES) {
    return Response.json({ error: "Permintaan pembayaran terlalu besar." }, { status: 413 });
  }
  let body: unknown;
  try { body = JSON.parse(rawBody); } catch { return Response.json({ error: "Format pembayaran tidak valid." }, { status: 400 }); }
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return Response.json({ error: "Format pembayaran tidak valid." }, { status: 400 });
  }
  const input = body as Record<string, unknown>;
  if (
    typeof input.idempotencyKey !== "string" || !UUID_PATTERN.test(input.idempotencyKey) ||
    !isPaymentMethod(input.method)
  ) return Response.json({ error: "Metode atau kunci idempotensi pembayaran tidak valid." }, { status: 400 });

  const { orderId } = await params;
  if (!UUID_PATTERN.test(orderId)) return Response.json({ error: "Order tidak ditemukan." }, { status: 404 });

  try {
    if (isPreviewModeEnabled()) {
      const sessionId = await getPreviewSessionId();
      const result = await createPreviewPayment(sessionId, orderId, input.idempotencyKey, input.method);
      return Response.json({ ...result, previewMode: true }, {
        status: result.reused ? 200 : 201,
        headers: { "Cache-Control": "no-store" },
      });
    }
    const guestSessionId = await getGuestSession(false);
    if (!guestSessionId) return Response.json({ error: "Sesi order tidak ditemukan." }, { status: 401 });
    const result = await createPersistentPaymentAttempt(
      getDatabase(),
      guestSessionId,
      orderId,
      input.idempotencyKey,
      input.method,
      getPaymentProvider(),
    );
    const details = await loadGuestPayment(getDatabase(), guestSessionId, orderId);
    return Response.json({
      payment: result.payment,
      transactions: details.transactions,
      orderStatus: details.orderStatus,
      reused: result.reused,
    }, {
      status: result.reused ? 200 : 201,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    const code = error instanceof Error ? error.message : "";
    if (code === "INVALID_PAYMENT_REQUEST") return Response.json({ error: "Permintaan pembayaran tidak valid." }, { status: 400 });
    if (code === "ORDER_NOT_FOUND") return Response.json({ error: "Order tidak ditemukan." }, { status: 404 });
    if (code === "ORDER_NOT_PAYABLE") return Response.json({ error: "Order tidak dapat dibayar atau nominalnya tidak valid." }, { status: 409 });
    if (code === "PAYMENT_IDEMPOTENCY_CONFLICT") return Response.json({ error: "Kunci pembayaran sudah digunakan untuk permintaan berbeda." }, { status: 409 });
    if (code === "PAYMENT_NOT_RETRYABLE") return Response.json({ error: "Payment attempt ini sudah terminal atau kedaluwarsa." }, { status: 409 });
    if (code === "PAYMENT_IDEMPOTENCY_CONFLICT") return Response.json({ error: "Kunci pembayaran sudah digunakan untuk permintaan berbeda." }, { status: 409 });
    console.error(JSON.stringify({ event: "payment_creation_failed" }));
    return Response.json({ error: "Pembayaran belum dapat dibuat. Permintaan yang sama aman untuk dicoba ulang." }, { status: 503 });
  }
}
