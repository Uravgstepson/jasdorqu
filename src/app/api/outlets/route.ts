import { getCustomerDataProvider } from "../../../features/customer/server/customer-data-provider";

export const runtime = "nodejs";

export async function GET() {
  try {
    const provider = getCustomerDataProvider();
    const outlets = await provider.listOutlets();
    return Response.json({ outlets, previewMode: provider.previewMode }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ error: "Daftar outlet belum dapat dimuat." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
