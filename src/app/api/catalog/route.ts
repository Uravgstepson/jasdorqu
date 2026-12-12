import { getCustomerDataProvider } from "../../../features/customer/server/customer-data-provider";

export const runtime = "nodejs";
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function GET(request: Request) {
  const outletId = new URL(request.url).searchParams.get("outletId");
  if (!outletId || !UUID_PATTERN.test(outletId)) {
    return Response.json({ error: "Pilih outlet yang valid terlebih dahulu.", deals: [] }, { status: 400, headers: { "Cache-Control": "no-store" } });
  }
  try {
    const provider = getCustomerDataProvider();
    const deals = await provider.listCatalog(outletId);
    return Response.json({ deals, previewMode: provider.previewMode }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ error: "Menu outlet belum dapat dimuat.", deals: [] }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
