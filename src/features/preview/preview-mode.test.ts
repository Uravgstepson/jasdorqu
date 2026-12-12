import assert from "node:assert/strict";
import test from "node:test";
import { getCustomerDataProvider } from "../customer/server/customer-data-provider";
import { createPreviewAdminRow, listPreviewAdminRows, updatePreviewAdminRow } from "./server/preview-admin-repository";
import { previewOutlets, previewProducts } from "./server/preview-data";
import { getAvailablePreviewStock } from "./server/preview-inventory";
import { isPreviewModeEnabled } from "./server/preview-mode";
import {
  createPreviewOrder,
  createPreviewPayment,
  createPreviewQuote,
  loadPreviewOrders,
  loadPreviewPayment,
  simulatePreviewPayment,
} from "./server/preview-store";

test("preview provider, checkout, payment simulation, admin data, and environment guards work without a database", async () => {
  const savedEnvironment = {
    nodeEnv: process.env.NODE_ENV,
    previewMode: process.env.JASDORQU_PREVIEW_MODE,
    appEnv: process.env.JASDORQU_APP_ENV,
    stagingApproved: process.env.JASDORQU_PREVIEW_STAGING_APPROVED,
  };
  Reflect.set(process.env, "NODE_ENV", "development");
  Reflect.set(process.env, "JASDORQU_PREVIEW_MODE", "enabled");
  Reflect.set(process.env, "JASDORQU_APP_ENV", "development");
  Reflect.set(process.env, "JASDORQU_PREVIEW_STAGING_APPROVED", "false");

  try {
    assert.equal(isPreviewModeEnabled(), true);
    const provider = getCustomerDataProvider();
    assert.equal(provider.previewMode, true);
    assert.equal((await provider.listOutlets()).length, 2);
    assert.equal((await provider.listCatalog(previewOutlets[0].id)).length, 4);
    assert.equal(previewProducts.length, 8);

    const sessionId = "75000000-0000-4000-8000-000000000001";
    const quote = createPreviewQuote(sessionId, {
      outletId: previewOutlets[0].id,
      customerName: "Preview Customer",
      customerPhone: "",
      items: [
        {
          dealId: previewProducts[0].id,
          variantId: previewProducts[0].variants[1].id,
          quantity: 1,
          customizations: { sugar: "less", "add-on": "extra-shot" },
        },
        {
          dealId: previewProducts[1].id,
          variantId: null,
          quantity: 1,
          customizations: { ice: "less" },
        },
      ],
    });
    if (!quote.ok) throw new Error(quote.error);
    assert.equal(quote.quote.summary.dealTotalIdr, 47_000);
    const overStock = createPreviewQuote(sessionId, {
      outletId: previewOutlets[0].id,
      customerName: "Preview Customer",
      items: [{
        dealId: previewProducts[0].id,
        variantId: previewProducts[0].variants[0].id,
        quantity: previewProducts[0].stockQuantity + 1,
        customizations: { sugar: "regular", "add-on": "none" },
      }],
    });
    assert.equal(overStock.ok, false);

    const idempotencyKey = "76000000-0000-4000-8000-000000000001";
    const created = createPreviewOrder(sessionId, quote.quote.token, idempotencyKey);
    if (!created.ok) throw new Error(created.error);
    assert.equal(created.replayed, false);
    assert.equal(getAvailablePreviewStock(previewProducts[0].id), previewProducts[0].stockQuantity - 1);
    const replay = createPreviewOrder(sessionId, quote.quote.token, idempotencyKey);
    if (!replay.ok) throw new Error(replay.error);
    assert.equal(replay.replayed, true);
    assert.equal(replay.order.id, created.order.id);

    const paymentKey = "77000000-0000-4000-8000-000000000001";
    const payment = await createPreviewPayment(sessionId, created.order.id, paymentKey, "qris");
    assert.equal(payment.payment.provider, "mock");
    assert.equal(payment.payment.amountIdr, created.order.grandTotalIdr);
    const duplicatePayment = await createPreviewPayment(sessionId, created.order.id, paymentKey, "qris");
    assert.equal(duplicatePayment.reused, true);
    assert.equal(duplicatePayment.payment.id, payment.payment.id);

    const simulated = await simulatePreviewPayment(sessionId, created.order.id, "paid");
    assert.equal(simulated.payment?.status, "paid");
    assert.equal(simulated.orderStatus, "paid");
    assert.ok((loadPreviewPayment(sessionId, created.order.id)?.transactions.length ?? 0) >= 2);
    assert.equal(loadPreviewOrders("78000000-0000-4000-8000-000000000001").length, 2);

    const failedQuote = createPreviewQuote(sessionId, {
      outletId: previewOutlets[0].id,
      customerName: "Preview Customer",
      items: [{
        dealId: previewProducts[1].id,
        variantId: null,
        quantity: 2,
        customizations: { ice: "regular" },
      }],
    });
    if (!failedQuote.ok) throw new Error(failedQuote.error);
    const failedOrder = createPreviewOrder(
      sessionId,
      failedQuote.quote.token,
      "76000000-0000-4000-8000-000000000002",
    );
    if (!failedOrder.ok) throw new Error(failedOrder.error);
    await createPreviewPayment(sessionId, failedOrder.order.id, "77000000-0000-4000-8000-000000000002", "qris");
    await simulatePreviewPayment(sessionId, failedOrder.order.id, "failed");
    assert.equal(getAvailablePreviewStock(previewProducts[1].id), previewProducts[1].stockQuantity - 1);

    const merchant = createPreviewAdminRow("merchants", {
      businessName: "Admin Demo CRUD",
      contactName: "Preview Admin",
      phone: "080000000000",
      address: "Alamat demo",
      category: "Kafe",
      status: "prospect",
    });
    const updated = updatePreviewAdminRow("merchants", String(merchant.id), "status", { status: "active" });
    assert.equal(updated.status, "active");
    assert.ok(listPreviewAdminRows("activity").length >= 3);

    Reflect.set(process.env, "NODE_ENV", "production");
    Reflect.set(process.env, "JASDORQU_APP_ENV", "staging");
    Reflect.set(process.env, "JASDORQU_PREVIEW_STAGING_APPROVED", "true");
    assert.equal(isPreviewModeEnabled(), true);
    Reflect.set(process.env, "JASDORQU_PREVIEW_STAGING_APPROVED", "false");
    assert.equal(isPreviewModeEnabled(), false);
    Reflect.set(process.env, "JASDORQU_PREVIEW_STAGING_APPROVED", "true");
    Reflect.set(process.env, "JASDORQU_APP_ENV", "production");
    assert.equal(isPreviewModeEnabled(), false);
    Reflect.set(process.env, "JASDORQU_APP_ENV", "development");
    Reflect.set(process.env, "NODE_ENV", "development");
    Reflect.set(process.env, "JASDORQU_PREVIEW_MODE", "disabled");
    assert.equal(isPreviewModeEnabled(), false);
    assert.equal(getCustomerDataProvider().previewMode, false);
  } finally {
    if (savedEnvironment.nodeEnv === undefined) Reflect.deleteProperty(process.env, "NODE_ENV");
    else Reflect.set(process.env, "NODE_ENV", savedEnvironment.nodeEnv);
    if (savedEnvironment.previewMode === undefined) Reflect.deleteProperty(process.env, "JASDORQU_PREVIEW_MODE");
    else Reflect.set(process.env, "JASDORQU_PREVIEW_MODE", savedEnvironment.previewMode);
    if (savedEnvironment.appEnv === undefined) Reflect.deleteProperty(process.env, "JASDORQU_APP_ENV");
    else Reflect.set(process.env, "JASDORQU_APP_ENV", savedEnvironment.appEnv);
    if (savedEnvironment.stagingApproved === undefined) Reflect.deleteProperty(process.env, "JASDORQU_PREVIEW_STAGING_APPROVED");
    else Reflect.set(process.env, "JASDORQU_PREVIEW_STAGING_APPROVED", savedEnvironment.stagingApproved);
  }
});
