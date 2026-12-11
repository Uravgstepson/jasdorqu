import assert from "node:assert/strict";
import test from "node:test";
import { cartMatchesOutlet, cartNeedsOutletSwitchConfirmation, filterDealsByOutlet, isOutletOrderable } from "./outlet-utils";
import type { CustomerOutlet } from "./types";

const outlet: CustomerOutlet = {
  id: "outlet-a", merchantName: "Merchant", name: "Cabang A", address: "Jalan A", city: "Depok",
  province: "Jawa Barat", status: "active", acceptsOrders: true, availableDealCount: 2,
};

test("only active, accepting outlets with available offers can be selected", () => {
  assert.equal(isOutletOrderable(outlet), true);
  assert.equal(isOutletOrderable({ ...outlet, status: "temporarily_closed" }), false);
  assert.equal(isOutletOrderable({ ...outlet, acceptsOrders: false }), false);
  assert.equal(isOutletOrderable({ ...outlet, availableDealCount: 0 }), false);
});

test("catalog filtering returns only deals from the selected outlet", () => {
  const deals = [{ id: "a", outletId: "outlet-a" }, { id: "b", outletId: "outlet-b" }];
  assert.deepEqual(filterDealsByOutlet(deals, "outlet-a"), [deals[0]]);
  assert.deepEqual(filterDealsByOutlet(deals, null), []);
});

test("a populated cart requires confirmation before switching outlets", () => {
  assert.equal(cartNeedsOutletSwitchConfirmation(2, "outlet-a", "outlet-b", ["outlet-a"]), true);
  assert.equal(cartNeedsOutletSwitchConfirmation(0, "outlet-a", "outlet-b"), false);
  assert.equal(cartNeedsOutletSwitchConfirmation(2, "outlet-a", "outlet-a", ["outlet-a"]), false);
  assert.equal(cartNeedsOutletSwitchConfirmation(2, "outlet-a", "outlet-a", ["outlet-b"]), true);
});

test("cart invariant rejects mixed outlet lines", () => {
  assert.equal(cartMatchesOutlet([{ outletId: "outlet-a" }, { outletId: "outlet-a" }], "outlet-a"), true);
  assert.equal(cartMatchesOutlet([{ outletId: "outlet-a" }, { outletId: "outlet-b" }], "outlet-a"), false);
});
