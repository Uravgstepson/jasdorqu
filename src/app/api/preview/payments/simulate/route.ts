import { getPreviewSessionId, simulatePreviewPayment } from "../../../../../features/preview/server/preview-store";
import { isPreviewModeEnabled } from "../../../../../features/preview/server/preview-mode";

export const runtime = "nodejs";
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_BODY_BYTES = 4_096;

function sameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  try { return new URL(origin).host === request.headers.get("host"); } catch { return false; }
}

export async function POST(request: Request) {
  if (!isPreviewModeEnabled()) return Response.json({ error: "Simulasi pembayaran tidak tersedia." }, { status: 404 });
  if (!sameOrigin(request)) return Response.json({ error: "Permintaan tidak valid." }, { status: 403 });
  const rawBody = await request.text();
  if (new TextEncoder().encode(rawBody).byteLength > MAX_BODY_BYTES) {
    return Response.json({ error: "Permintaan simulasi terlalu besar." }, { status: 413 });
  }
  let body: unknown;
  try { body = JSON.parse(rawBody); } catch { return Response.json({ error: "Format simulasi tidak valid." }, { status: 400 }); }
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return Response.json({ error: "Format simulasi tidak valid." }, { status: 400 });
  }
  const input = body as Record<string, unknown>;
  if (typeof input.orderId !== "string" || !UUID_PATTERN.test(input.orderId) ||
    !["paid", "failed", "expired"].includes(String(input.outcome))) {
    return Response.json({ error: "Order atau hasil simulasi tidak valid." }, { status: 400 });
  }
  try {
    const sessionId = await getPreviewSessionId();
    const result = await simulatePreviewPayment(sessionId, input.orderId, input.outcome as "paid" | "failed" | "expired");
    return Response.json({ ...result, previewMode: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Simulasi payment gagal.";
    return Response.json({ error: message }, { status: 409, headers: { "Cache-Control": "no-store" } });
  }
}
