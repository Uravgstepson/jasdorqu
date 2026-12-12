import "server-only";
import { getDatabase } from "../../merchant/server/database";
import { listPreviewCatalog, previewOutlets, previewProducts } from "../../preview/server/preview-data";
import { getAvailablePreviewStock } from "../../preview/server/preview-inventory";
import { isPreviewModeEnabled } from "../../preview/server/preview-mode";

export interface CustomerDataProvider {
  readonly previewMode: boolean;
  listOutlets(): Promise<readonly unknown[]>;
  listCatalog(outletId: string): Promise<readonly unknown[]>;
}

const previewCustomerDataProvider: CustomerDataProvider = {
  previewMode: true,
  async listOutlets() {
    return previewOutlets.map((outlet) => ({
      ...outlet,
      availableDealCount: previewProducts.filter((product) =>
        product.outletId === outlet.id && getAvailablePreviewStock(product.id) > 0).length,
    }));
  },
  async listCatalog(outletId) {
    return listPreviewCatalog(outletId).map((row) => {
      const product = previewProducts.find((item) => item.id === row.deal_id);
      const stockQuantity = product ? getAvailablePreviewStock(product.id) : 0;
      return {
        ...row,
        stock_quantity: stockQuantity,
        availability: stockQuantity > 0 ? "available" : "unavailable",
      };
    });
  },
};

const postgresCustomerDataProvider: CustomerDataProvider = {
  previewMode: false,
  async listOutlets() {
    const sql = getDatabase();
    const rows = await sql`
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
    return rows.map((outlet) => ({
      id: String(outlet.id),
      merchantName: String(outlet.merchant_name),
      name: String(outlet.name),
      address: String(outlet.address),
      city: String(outlet.city),
      province: String(outlet.province),
      status: String(outlet.status),
      acceptsOrders: Boolean(outlet.accepts_orders),
      availableDealCount: Number(outlet.available_deal_count),
    }));
  },
  async listCatalog(outletId) {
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
    return deals;
  },
};

export function getCustomerDataProvider(): CustomerDataProvider {
  return isPreviewModeEnabled() ? previewCustomerDataProvider : postgresCustomerDataProvider;
}
