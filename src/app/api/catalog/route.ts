import { getDatabase } from "../../../features/merchant/server/database";

export const runtime = "nodejs";

export async function GET() {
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
      LEFT JOIN product_variants v ON v.id=d.variant_id AND v.product_id=p.id AND v.status='active'
      LEFT JOIN LATERAL (SELECT status FROM availability_records ar WHERE ar.product_id=p.id AND ar.outlet_id=o.id ORDER BY ar.created_at DESC LIMIT 1) a ON true
      WHERE d.status='active' AND d.approval_status='approved' AND d.starts_at<=now() AND d.ends_at>now()
        AND COALESCE(a.status,'unavailable')='available'
        AND (d.variant_id IS NOT NULL OR NOT EXISTS (SELECT 1 FROM product_variants pv WHERE pv.product_id=p.id AND pv.status='active'))
        AND (d.variant_id IS NULL OR v.id IS NOT NULL)
      GROUP BY d.id,p.id,m.id,o.id,a.status,v.id
      ORDER BY d.starts_at DESC`;
    // Only customer-safe deal fields are returned; agreed merchant prices and margin stay server-side.
    return Response.json({ deals }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    // No database or no migration: retain the explicitly labeled simulation catalog.
    return Response.json({ deals: [], source: "simulation_fallback" }, { headers: { "Cache-Control": "no-store" } });
  }
}
