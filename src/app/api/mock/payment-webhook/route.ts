import {
  handleMockPaymentWebhook,
  verifyMockWebhookSignature,
  type PaymentWebhookRepository,
} from "../../../../features/payments/server/payment-webhook-handler";

export const runtime = "nodejs";

// Intentionally unconfigured: payment attempts remain local simulations, so
// this route cannot persist provider events or change the database order status.
function getPaymentWebhookRepository(): PaymentWebhookRepository | null {
  return null;
}

export async function POST(request: Request): Promise<Response> {
  if (process.env.NODE_ENV !== "development") {
    return Response.json({ error: "Webhook simulasi hanya tersedia di development." }, { status: 404 });
  }

  const secret = process.env.JASDORQU_MOCK_WEBHOOK_SECRET;
  if (!secret) {
    return Response.json({ error: "Webhook simulasi dinonaktifkan; secret development belum disetel." }, { status: 503 });
  }

  const rawBody = await request.text();
  if (rawBody.length > 32_768) {
    return Response.json({ error: "Payload webhook terlalu besar." }, { status: 413 });
  }
  const signature = request.headers.get("x-jq-mock-signature") ?? "";
  if (!verifyMockWebhookSignature(rawBody, signature, secret)) {
    return Response.json({ error: "Signature webhook tidak valid." }, { status: 401 });
  }

  const repository = getPaymentWebhookRepository();
  if (!repository) {
    return Response.json({
      error: "Repository server belum tersedia. Event terverifikasi tidak diterapkan dan tidak mengubah status order/payment.",
    }, { status: 503 });
  }

  const result = await handleMockPaymentWebhook(rawBody, signature, secret, repository);
  if (!result.accepted) return Response.json({ error: result.error }, { status: 422 });
  return Response.json({ accepted: true, duplicate: result.duplicate });
}
