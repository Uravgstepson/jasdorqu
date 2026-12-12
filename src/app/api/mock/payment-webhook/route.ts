import {
  handleMockPaymentWebhook,
  verifyMockWebhookSignature,
} from "../../../../features/payments/server/payment-webhook-handler";
import { getDatabase } from "../../../../features/merchant/server/database";
import { createDatabasePaymentWebhookRepository } from "../../../../features/payments/server/payment-repository";
import { isPreviewModeEnabled } from "../../../../features/preview/server/preview-mode";

export const runtime = "nodejs";

export async function POST(request: Request): Promise<Response> {
  if (isPreviewModeEnabled()) {
    return Response.json({ error: "Gunakan endpoint simulasi preview; webhook database dinonaktifkan dalam preview." }, { status: 404 });
  }
  if (process.env.NODE_ENV !== "development" || (process.env.PAYMENT_PROVIDER ?? "mock") !== "mock") {
    return Response.json({ error: "Webhook simulasi hanya tersedia di development." }, { status: 404 });
  }

  const secret = process.env.JASDORQU_MOCK_WEBHOOK_SECRET;
  if (!secret || secret.length < 32) {
    return Response.json({ error: "Webhook simulasi dinonaktifkan; secret development belum disetel." }, { status: 503 });
  }

  const rawBody = await request.text();
  if (new TextEncoder().encode(rawBody).byteLength > 32_768) {
    return Response.json({ error: "Payload webhook terlalu besar." }, { status: 413 });
  }
  const signature = request.headers.get("x-jq-mock-signature") ?? "";
  if (!verifyMockWebhookSignature(rawBody, signature, secret)) {
    console.warn(JSON.stringify({ event: "payment_webhook_rejected", provider: "mock", reason: "invalid_signature" }));
    return Response.json({ error: "Signature webhook tidak valid." }, { status: 401 });
  }

  try {
    const repository = createDatabasePaymentWebhookRepository(getDatabase());
    const result = await handleMockPaymentWebhook(rawBody, signature, secret, repository);
    if (!result.accepted) return Response.json({ error: result.error }, { status: 422 });
    return Response.json({ accepted: true, duplicate: result.duplicate });
  } catch {
    console.error(JSON.stringify({ event: "payment_webhook_processing_failed", provider: "mock" }));
    return Response.json({ error: "Webhook belum dapat diproses; status pembayaran tidak diubah." }, { status: 503 });
  }
}
