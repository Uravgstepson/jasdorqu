import { getDatabase } from "../../../features/merchant/server/database";

export const runtime = "nodejs";

export async function GET() {
  try {
    const sql = getDatabase();
    const outlets = await sql`
      SELECT o.id,o.name,o.address,o.city,o.province,o.status,o.accepts_orders,
        m.business_name AS merchant_name,
        offers.available_deal_count
      FROM outlets o
      JOIN merchants m ON m.id=o.merchant_id AND m.status='active' AND m.archived_at IS NULL
      CROSS JOIN LATERAL (
        SELECT COUNT(DISTINCT d.id)::integer AS available_deal_count
        FROM deals d
        JOIN products p ON p.id=d.product_id AND p.status='active'
        LEFT JOIN product_variants v ON v.id=d.variant_id AND v.product_id=p.id AND v.status='active'
        JOIN LATERAL (
          SELECT ar.status FROM availability_records ar
          WHERE ar.product_id=p.id AND ar.outlet_id=o.id
          ORDER BY ar.created_at DESC,ar.id DESC LIMIT 1
        ) a ON a.status='available'
        WHERE d.outlet_id=o.id AND d.merchant_id=m.id
          AND d.status='active' AND d.approval_status='approved'
          AND d.starts_at<=now() AND d.ends_at>now()
          AND (d.variant_id IS NOT NULL OR NOT EXISTS (
            SELECT 1 FROM product_variants pv WHERE pv.product_id=p.id AND pv.status='active'
          ))
          AND (d.variant_id IS NULL OR v.id IS NOT NULL)
      ) offers
      ORDER BY (o.status='active' AND o.accepts_orders AND offers.available_deal_count>0) DESC,
        m.business_name,o.name`;
    const result = outlets.map((outlet) => ({
      id: String(outlet.id), merchantName: String(outlet.merchant_name), name: String(outlet.name),
      address: String(outlet.address), city: String(outlet.city), province: String(outlet.province),
      status: String(outlet.status), acceptsOrders: Boolean(outlet.accepts_orders),
      availableDealCount: Number(outlet.available_deal_count),
    }));
    return Response.json({ outlets: result }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ error: "Daftar outlet belum dapat dimuat." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
