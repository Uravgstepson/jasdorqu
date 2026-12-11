import { getDatabase } from "../../../features/merchant/server/database";

export const runtime = "nodejs";
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function GET(request: Request) {
  const outletId = new URL(request.url).searchParams.get("outletId");
  if (!outletId || !UUID_PATTERN.test(outletId)) {
    return Response.json({ error: "Pilih outlet yang valid terlebih dahulu.", deals: [] }, { status: 400, headers: { "Cache-Control": "no-store" } });
  }
  try {
    const sql = getDatabase();
    const deals = await sql`
      SELECT d.id AS deal_id,p.id AS product_id,d.name,p.description,p.category,p.image_url,
        m.business_name AS merchant_name,o.id AS outlet_id,o.name AS outlet_name,
        d.reference_price_idr,d.selling_price_idr,d.starts_at,d.ends_at,
        COALESCE(a.status,'unavailable') AS availability,
        CASE WHEN v.id IS NULL THEN '[]'::json ELSE json_build_array(json_build_object('id',v.id,'label',v.label,'referencePriceIdr',d.reference_price_idr)) END AS variants
      FROM deals d
      JOIN products p ON p.id=d.product_id AND p.status='active'
      JOIN merchants m ON m.id=p.merchant_id AND m.status='active' AND m.archived_at IS NULL
      JOIN outlets o ON o.id=d.outlet_id AND o.merchant_id=m.id AND o.status='active'
        AND o.accepts_orders=true AND o.id=${outletId}::uuid
      LEFT JOIN product_variants v ON v.id=d.variant_id AND v.product_id=p.id AND v.status='active'
      LEFT JOIN LATERAL (SELECT status FROM availability_records ar WHERE ar.product_id=p.id AND ar.outlet_id=o.id ORDER BY ar.created_at DESC,ar.id DESC LIMIT 1) a ON true
      WHERE d.status='active' AND d.approval_status='approved' AND d.starts_at<=now() AND d.ends_at>now()
        AND COALESCE(a.status,'unavailable')='available'
        AND (d.variant_id IS NOT NULL OR NOT EXISTS (SELECT 1 FROM product_variants pv WHERE pv.product_id=p.id AND pv.status='active'))
        AND (d.variant_id IS NULL OR v.id IS NOT NULL)
      GROUP BY d.id,p.id,m.id,o.id,a.status,v.id
      ORDER BY d.starts_at DESC`;
    // Only this accepting outlet's customer-safe deal fields are returned.
    return Response.json({ deals }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ error: "Menu outlet belum dapat dimuat.", deals: [] }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
