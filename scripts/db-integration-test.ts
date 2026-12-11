import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { loadEnvConfig } from "@next/env";
import postgres from "postgres";
import { createOrderFromQuote, createOrderQuote, loadGuestOrders } from "../src/features/orders/server/order-service.ts";

loadEnvConfig(process.cwd());

const url = process.env.DATABASE_TEST_URL;
if (!url) {
  console.log("SKIPPED: isi DATABASE_TEST_URL dengan database PostgreSQL khusus testing untuk menjalankan integration test.");
  process.exit(0);
}
const databaseUrl = url as string;
if (url === process.env.DATABASE_URL) {
  throw new Error("DATABASE_TEST_URL harus berbeda dari DATABASE_URL aplikasi.");
}
const testDatabaseName = new URL(databaseUrl).pathname.replace(/^\//, "").toLowerCase();
if (!/(^|[-_])(test|testing|integration|ci)([-_]|$)/.test(testDatabaseName)) {
  throw new Error("Nama database DATABASE_TEST_URL harus secara eksplisit menandai database test (mis. jasdorqu_test). Tidak ada koneksi yang dibuat.");
}
if (process.env.JASDORQU_RUN_DB_TESTS !== "1") {
  throw new Error("Set JASDORQU_RUN_DB_TESTS=1 setelah memastikan DATABASE_TEST_URL menunjuk database test terpisah, bukan production.");
}

async function runIntegrationTests() {
  const sql = postgres(databaseUrl, { max: 1, connect_timeout: 10, idle_timeout: 5, prepare: false });
  class RollbackFixture extends Error {}
  let checks = 0;
  const check = (condition: unknown, message: string) => { checks++; assert.ok(condition, message); };

  try {
  const ledger = await sql`SELECT version FROM jasdorqu_schema_migrations WHERE version IN ('0001_merchant_operations','0002_order_transactions','0003_order_snapshot_guards','0004_outlet_first_orders')`;
  check(ledger.length === 4, "keempat migration harus sudah diterapkan pada database test");

    try {
    await sql.begin(async (tx) => {
      const guestId = randomUUID();
      const merchant = await tx`INSERT INTO merchants (business_name,contact_name,phone,address,category,status) VALUES ('TEST JasdorQU Merchant','Test Contact','080000000000','Test Address','food','active') RETURNING id`;
      const merchantId = String(merchant[0].id);
      const outlet = await tx`INSERT INTO outlets (merchant_id,name,address,city,province,status) VALUES (${merchantId}::uuid,'Test Outlet','Test Address','Test City','Test Province','active') RETURNING id`;
      const outletId = String(outlet[0].id);
      const product = await tx`INSERT INTO products (merchant_id,name,category,status) VALUES (${merchantId}::uuid,'TEST Product','food','active') RETURNING id`;
      const productId = String(product[0].id);
      const variant = await tx`INSERT INTO product_variants (product_id,label,reference_price_idr,status) VALUES (${productId}::uuid,'Test Variant',20000,'active') RETURNING id`;
      const variantId = String(variant[0].id);
      const secondOutlet = await tx`INSERT INTO outlets (merchant_id,name,address,city,province,status) VALUES (${merchantId}::uuid,'Test Outlet B','Test Address B','Test City','Test Province','active') RETURNING id`;
      const secondOutletId = String(secondOutlet[0].id);
      const deal = await tx`INSERT INTO deals (name,product_id,variant_id,outlet_id,merchant_id,reference_price_idr,merchant_agreed_price_idr,selling_price_idr,starts_at,ends_at,status,approval_status)
        VALUES ('TEST Deal',${productId}::uuid,${variantId}::uuid,${outletId}::uuid,${merchantId}::uuid,20000,12000,15000,now()-interval '1 minute',now()+interval '1 hour','active','approved') RETURNING id`;
      const dealId = String(deal[0].id);
      await tx`INSERT INTO availability_records (product_id,outlet_id,merchant_id,status,source,updated_by) VALUES (${productId}::uuid,${outletId}::uuid,${merchantId}::uuid,'available','admin_recorded','integration test')`;
      await tx`INSERT INTO availability_records (product_id,outlet_id,merchant_id,status,source,updated_by) VALUES (${productId}::uuid,${secondOutletId}::uuid,${merchantId}::uuid,'available','admin_recorded','integration test')`;
      const otherOutletDeal = await tx`INSERT INTO deals (name,product_id,variant_id,outlet_id,merchant_id,reference_price_idr,merchant_agreed_price_idr,selling_price_idr,starts_at,ends_at,status,approval_status)
        VALUES ('TEST Deal B',${productId}::uuid,${variantId}::uuid,${secondOutletId}::uuid,${merchantId}::uuid,20000,12000,15000,now()-interval '1 minute',now()+interval '1 hour','active','approved') RETURNING id`;
      const otherOutletDealId = String(otherOutletDeal[0].id);

      const quoteResult = await createOrderQuote(tx, guestId, {
        outletId,
        items: [{ dealId, variantId, quantity: 2, unitPriceIdr: 1, grandTotalIdr: 1 }],
        customerName: "Test Customer", customerPhone: "081234567890", status: "paid",
      });
      check(quoteResult.ok, "quote untuk deal database aktif berhasil dibuat");
      if (!quoteResult.ok) throw new Error(quoteResult.error);
      check(quoteResult.quote.summary.dealTotalIdr === 30000, "harga quote berasal dari selling_price database, bukan payload client");
      check(quoteResult.quote.summary.savingsTotalIdr === 10000, "penghematan dihitung server-side dengan integer rupiah");
      check(quoteResult.signed.lines[0].productId === productId, "product id dibaca dari relasi database");

      const staleQuote = quoteResult.signed;
      await tx`UPDATE deals SET selling_price_idr=16000 WHERE id=${dealId}::uuid`;
      const staleResult = await createOrderFromQuote(tx, guestId, randomUUID(), staleQuote);
      check(staleResult.kind === "price_changed", "harga deal berubah setelah quote, pembuatan ditolak dengan quote baru untuk konfirmasi ulang");
      if (staleResult.kind !== "price_changed") throw new Error("quote stale tidak ditolak");
      const currentQuoteResult = await createOrderQuote(tx, guestId, {
        outletId, items: [{ dealId, variantId, quantity: 2 }], customerName: "Test Customer", customerPhone: "081234567890",
      });
      check(currentQuoteResult.ok, "quote baru bisa diminta setelah perubahan harga");
      if (!currentQuoteResult.ok) throw new Error(currentQuoteResult.error);
      check(currentQuoteResult.quote.summary.dealTotalIdr === 32000, "quote baru menampilkan harga terbaru dari database");

      await tx`UPDATE outlets SET accepts_orders=false WHERE id=${outletId}::uuid`;
      const closedOutletQuote = await createOrderQuote(tx, guestId, {
        outletId, items: [{ dealId, variantId, quantity: 2 }], customerName: "Test Customer",
      });
      check(!closedOutletQuote.ok, "outlet yang berhenti menerima order tidak dapat dikutip");
      await tx`UPDATE outlets SET accepts_orders=true WHERE id=${outletId}::uuid`;

      await tx`UPDATE deals SET status='paused' WHERE id=${dealId}::uuid`;
      const changedDealResult = await createOrderFromQuote(tx, guestId, randomUUID(), currentQuoteResult.signed);
      check(changedDealResult.kind === "stale", "deal yang berubah setelah quote membuat konfirmasi lama stale");
      await tx`UPDATE deals SET status='active' WHERE id=${dealId}::uuid`;

      const rollbackKey = randomUUID();
      await tx`CREATE FUNCTION integration_fail_order_item() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'forced integration rollback'; END $$`;
      await tx`CREATE TRIGGER integration_fail_order_item BEFORE INSERT ON order_items FOR EACH ROW EXECUTE FUNCTION integration_fail_order_item()`;
      let insertFailed = false;
      try {
        await tx.savepoint(async (savepoint) => createOrderFromQuote(savepoint, guestId, rollbackKey, currentQuoteResult.signed));
      } catch {
        insertFailed = true;
      }
      await tx`DROP TRIGGER integration_fail_order_item ON order_items`;
      await tx`DROP FUNCTION integration_fail_order_item()`;
      const rolledBackOrder = await tx`SELECT id FROM orders WHERE guest_session_id=${guestId}::uuid AND idempotency_key=${rollbackKey}::uuid`;
      check(insertFailed && rolledBackOrder.length === 0, "gagal insert item membatalkan seluruh order dalam transaksi");

      const idempotencyKey = randomUUID();
      const first = await createOrderFromQuote(tx, guestId, idempotencyKey, currentQuoteResult.signed);
      check(first.kind === "created", "order berhasil dibuat");
      if (first.kind !== "created") {
        throw new Error("error" in first ? first.error : "harga berubah");
      }
      const orderId = first.order.id;
      check(first.order.status === "pending_payment", "order baru berstatus pending_payment");
      check(first.order.grandTotalIdr === 32000, "grand total berasal dari quote server");
      check(first.order.products[0].quantity === 2, "order item tersimpan");
      check(first.order.products[0].unitPriceIdr === 16000, "unit price snapshot tersimpan dari database");
      check(first.order.products[0].productName === "TEST Product", "nama product snapshot tersimpan");
      check(first.order.products[0].variantLabel === "Test Variant", "nama variant snapshot tersimpan");
      check(first.order.outletId === outletId, "order terikat ke outlet pilihan");

      const customerLink = await tx`SELECT customer_id FROM orders WHERE id=${orderId}::uuid`;
      check(Boolean(customerLink[0]?.customer_id), "order guest terhubung dengan customer id tanpa menyimpan PII di tabel customers");

      const replay = await createOrderFromQuote(tx, guestId, idempotencyKey, currentQuoteResult.signed);
      check(replay.kind === "replayed" && replay.order.id === orderId, "retry idempotent mengembalikan order yang sama");
      const changedPayload = await createOrderQuote(tx, guestId, {
        outletId, items: [{ dealId, variantId, quantity: 3 }], customerName: "Test Customer", customerPhone: "081234567890",
      });
      check(changedPayload.ok, "payload berbeda dapat memperoleh quote baru");
      if (changedPayload.ok) {
        const collision = await createOrderFromQuote(tx, guestId, idempotencyKey, changedPayload.signed);
        check(collision.kind === "idempotency_conflict", "idempotency key yang sama dengan payload berbeda ditolak");
      }

      await tx`UPDATE deals SET selling_price_idr=17000,updated_at=now() WHERE id=${dealId}::uuid`;
      const history = await loadGuestOrders(tx, guestId);
      check(history.find((item) => item.id === orderId)?.grandTotalIdr === 32000, "snapshot order lama tidak berubah ketika harga deal berubah");
      check(history.find((item) => item.id === orderId)?.products[0]?.unitPriceIdr === 16000, "unit price history tetap sama setelah update deal");
      const changedQuote = await createOrderQuote(tx, guestId, {
        outletId, items: [{ dealId, variantId, quantity: 2 }], customerName: "Test Customer", customerPhone: "081234567890",
      });
      check(changedQuote.ok && changedQuote.quote.summary.dealTotalIdr === 34000, "order baru memakai harga database terbaru");
      if (changedQuote.ok) {
        const newOrder = await createOrderFromQuote(tx, guestId, randomUUID(), changedQuote.signed);
        check(newOrder.kind === "created" && newOrder.order.grandTotalIdr === 34000, "order baru tersimpan memakai harga terbaru");
        if (newOrder.kind === "created") {
          await tx`UPDATE orders SET status='paid' WHERE id=${newOrder.order.id}::uuid`;
          let reverseTransitionRejected = false;
          try {
            await tx.savepoint(async (savepoint) => savepoint`UPDATE orders SET status='pending_payment' WHERE id=${newOrder.order.id}::uuid`);
          } catch { reverseTransitionRejected = true; }
          check(reverseTransitionRejected, "database menolak transisi paid kembali ke pending_payment");
        }
      }

      const mismatch = await createOrderQuote(tx, guestId, {
        outletId, items: [{ dealId, variantId: randomUUID(), quantity: 2 }], customerName: "Test Customer",
      });
      check(!mismatch.ok, "variant yang tidak terikat ke deal ditolak");
      const wrongOutlet = await createOrderQuote(tx, guestId, {
        outletId: secondOutletId, items: [{ dealId, variantId, quantity: 2 }], customerName: "Test Customer",
      });
      check(!wrongOutlet.ok, "deal tidak dapat dikutip dengan outlet pilihan yang berbeda");
      const multipleOutlets = await createOrderQuote(tx, guestId, {
        outletId,
        items: [{ dealId, variantId, quantity: 1 }, { dealId: otherOutletDealId, variantId, quantity: 1 }],
        customerName: "Test Customer",
      });
      check(!multipleOutlets.ok, "keranjang dari beberapa outlet ditolak");
      await tx`UPDATE deals SET status='paused' WHERE id=${dealId}::uuid`;
      const pausedQuote = await createOrderQuote(tx, guestId, { outletId, items: [{ dealId, variantId, quantity: 2 }], customerName: "Test Customer" });
      check(!pausedQuote.ok, "deal paused tidak dapat dikutip");
      await tx`UPDATE deals SET status='active',ends_at=now()-interval '1 second' WHERE id=${dealId}::uuid`;
      const expiredQuote = await createOrderQuote(tx, guestId, { outletId, items: [{ dealId, variantId, quantity: 2 }], customerName: "Test Customer" });
      check(!expiredQuote.ok, "deal kedaluwarsa tidak dapat dikutip");
      await tx`UPDATE deals SET ends_at=now()+interval '1 hour' WHERE id=${dealId}::uuid`;
      await tx`INSERT INTO availability_records (product_id,outlet_id,merchant_id,status,source,updated_by,created_at)
        VALUES (${productId}::uuid,${outletId}::uuid,${merchantId}::uuid,'unavailable','integration','integration test',clock_timestamp())`;
      const unavailableQuote = await createOrderQuote(tx, guestId, { outletId, items: [{ dealId, variantId, quantity: 2 }], customerName: "Test Customer" });
      check(!unavailableQuote.ok, "deal dengan ketersediaan terakhir unavailable tidak dapat dikutip");
      const privateOrders = await loadGuestOrders(tx, randomUUID());
      check(privateOrders.length === 0, "guest lain tidak dapat membaca order sesi ini");

      await tx`INSERT INTO payment_records (order_id,provider,amount_idr,method,status,expires_at)
        VALUES (${orderId}::uuid,'mock',32000,'qris','pending',now()+interval '30 minutes')`;
      const paymentSeparation = await tx`SELECT o.status,p.status AS payment_status FROM orders o JOIN payment_records p ON p.order_id=o.id WHERE o.id=${orderId}::uuid`;
      check(paymentSeparation[0].status === "pending_payment" && paymentSeparation[0].payment_status === "pending", "order dan payment memakai status terpisah");

      await tx`UPDATE orders SET expires_at=now()-interval '1 second' WHERE id=${orderId}::uuid`;
      const expiredOrders = await loadGuestOrders(tx, guestId);
      check(expiredOrders.find((item) => item.id === orderId)?.status === "expired", "expiry diterapkan dengan waktu database saat history dibaca");
      const statusEvents = await tx`SELECT previous_status,new_status FROM order_status_history WHERE order_id=${orderId}::uuid ORDER BY created_at`;
      check(statusEvents.some((event) => event.new_status === "pending_payment"), "status awal dicatat append-only");
      check(statusEvents.some((event) => event.new_status === "expired"), "status expiration dicatat dalam history");

      let itemMutationRejected = false;
      try {
        await tx.savepoint(async (savepoint) => savepoint`UPDATE order_items SET quantity=quantity+1 WHERE order_id=${orderId}::uuid`);
      } catch { itemMutationRejected = true; }
      check(itemMutationRejected, "snapshot item order tidak bisa diubah setelah dibuat");
      let orderSnapshotMutationRejected = false;
      try {
        await tx.savepoint(async (savepoint) => savepoint`UPDATE orders SET grand_total_idr=1 WHERE id=${orderId}::uuid`);
      } catch { orderSnapshotMutationRejected = true; }
      check(orderSnapshotMutationRejected, "snapshot total order tidak bisa diubah setelah dibuat");
      let historyMutationRejected = false;
      try {
        await tx.savepoint(async (savepoint) => savepoint`UPDATE order_status_history SET reason='edited' WHERE order_id=${orderId}::uuid`);
      } catch { historyMutationRejected = true; }
      check(historyMutationRejected, "status history bersifat append-only");

      throw new RollbackFixture("rollback all integration fixtures");
    });
    } catch (error) {
      if (!(error instanceof RollbackFixture)) throw error;
    }
    console.log(`PASS: ${checks} PostgreSQL integration assertions passed; fixture transaction rolled back.`);
  } catch (error) {
    console.error(error instanceof Error ? `FAIL: ${error.message}` : "FAIL: PostgreSQL integration test failed.");
    process.exitCode = 1;
  } finally {
    await sql.end({ timeout: 5 });
  }
}

void runIntegrationTests();
