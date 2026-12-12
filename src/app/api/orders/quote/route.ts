import { getDatabase } from "../../../../features/merchant/server/database";
import { getGuestSession } from "../../../../features/orders/server/guest-session";
import { createOrderQuote } from "../../../../features/orders/server/order-service";
import { createPreviewQuote, getPreviewSessionId } from "../../../../features/preview/server/preview-store";
import { isPreviewModeEnabled } from "../../../../features/preview/server/preview-mode";

export const runtime = "nodejs";
const MAX_BODY_BYTES = 16_384;

function sameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  try {
    return new URL(origin).host === request.headers.get("host");
  } catch {
    return false;
  }
}

export async function POST(request: Request) {
  if (!sameOrigin(request)) return Response.json({ error: "Permintaan tidak valid." }, { status: 403 });
  const rawBody = await request.text();
  if (rawBody.length > MAX_BODY_BYTES) return Response.json({ error: "Keranjang terlalu besar." }, { status: 413 });
  let body: unknown;
  try { body = JSON.parse(rawBody); } catch { return Response.json({ error: "Format checkout tidak valid." }, { status: 400 }); }
  if (typeof body !== "object" || body === null || Array.isArray(body)) return Response.json({ error: "Format checkout tidak valid." }, { status: 400 });

  try {
    if (isPreviewModeEnabled()) {
      const sessionId = await getPreviewSessionId();
      const result = createPreviewQuote(sessionId, body);
      if (!result.ok) return Response.json({ error: result.error }, { status: 422, headers: { "Cache-Control": "no-store" } });
      return Response.json({ quote: result.quote, previewMode: true }, { headers: { "Cache-Control": "no-store" } });
    }
    const guestSessionId = await getGuestSession();
    if (!guestSessionId) return Response.json({ error: "Sesi guest tidak tersedia." }, { status: 503 });
    const result = await createOrderQuote(getDatabase(), guestSessionId, body as Record<string, unknown>);
    if (!result.ok) return Response.json({ error: result.error }, { status: 422, headers: { "Cache-Control": "no-store" } });
    return Response.json({ quote: result.quote }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ error: "Kutipan checkout belum dapat dibuat. Pastikan database dan secret guest sudah dikonfigurasi." }, { status: 503 });
  }
}
