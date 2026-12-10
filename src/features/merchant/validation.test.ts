import assert from "node:assert/strict";
import test from "node:test";
import { calculateDealPrices } from "./pricing.ts";
import { isDealEligibleForApproval, validateDealConfiguration } from "./validation.ts";

const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
const nextWeek = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
const validDeal = {
  name: "Paket Hemat",
  referencePriceIdr: 30_000,
  merchantAgreedPriceIdr: 20_000,
  sellingPriceIdr: 25_000,
  startsAt: tomorrow,
  endsAt: nextWeek,
};

test("pricing returns customer saving and gross margin", () => {
  assert.deepEqual(calculateDealPrices(validDeal), {
    grossMarginIdr: 5_000,
    grossMarginPercentage: 20,
    customerSavingsIdr: 5_000,
  });
});

test("negative, fractional, and unsafe prices are rejected", () => {
  for (const invalid of [-1, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => calculateDealPrices({ ...validDeal, sellingPriceIdr: invalid }));
  assert.match(validateDealConfiguration({ ...validDeal, sellingPriceIdr: invalid }) ?? "", /Harga harus integer/);
  }
});

test("deal name and date range are required and ordered", () => {
  assert.match(validateDealConfiguration({ ...validDeal, name: " " }) ?? "", /Nama deal/);
  assert.match(validateDealConfiguration({ ...validDeal, endsAt: "invalid" }) ?? "", /Periode deal/);
  assert.match(validateDealConfiguration({ ...validDeal, endsAt: validDeal.startsAt }) ?? "", /Periode deal/);
  assert.equal(validateDealConfiguration(validDeal), null);
});

const eligibleDeal = {
  merchantActive: true,
  outletActive: true,
  productActive: true,
  dealName: "Paket Hemat",
  dealEndsAt: nextWeek,
  availability: "available",
  hasActiveVariants: false,
  variantId: null,
  variantBelongsToProduct: false,
  variantReferencePriceIdr: null,
  referencePriceIdr: 30_000,
};

test("approval requires active merchant, outlet, product, and availability", () => {
  assert.equal(isDealEligibleForApproval(eligibleDeal), true);
  for (const key of ["merchantActive", "outletActive", "productActive"] as const) {
    assert.equal(isDealEligibleForApproval({ ...eligibleDeal, [key]: false }), false);
  }
  assert.equal(isDealEligibleForApproval({ ...eligibleDeal, availability: "unavailable" }), false);
  assert.equal(isDealEligibleForApproval({ ...eligibleDeal, dealName: "" }), false);
  assert.equal(isDealEligibleForApproval({ ...eligibleDeal, dealEndsAt: "2020-01-01T00:00:00.000Z" }), false);
});

test("approval requires a valid selected variant when variants exist", () => {
  assert.equal(isDealEligibleForApproval({ ...eligibleDeal, hasActiveVariants: true }), false);
  assert.equal(isDealEligibleForApproval({ ...eligibleDeal, variantId: "v1", variantBelongsToProduct: false }), false);
  assert.equal(isDealEligibleForApproval({ ...eligibleDeal, variantId: "v1", variantBelongsToProduct: true, variantReferencePriceIdr: 25_000 }), false);
  assert.equal(isDealEligibleForApproval({ ...eligibleDeal, hasActiveVariants: true, variantId: "v1", variantBelongsToProduct: true, variantReferencePriceIdr: 30_000 }), true);
});
