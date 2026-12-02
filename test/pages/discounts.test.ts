// Sales that have ended (src/pages/results/catalog.ts expireDiscounts): the site uses the regular price again.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { expireDiscounts } from "../../src/pages/results/catalog.ts";
import type { Price } from "../../src/types/catalog.ts";

const base: Price = { product_id: "x", price_usd: 80, retailer: "Newegg", condition: "new", last_checked: "2026-11-20", url: null, source: "manual" };
const sale: Price = { ...base, regular_price_usd: 100, discount_ends: "2026-11-30", promo_code: "SAVE20" };

describe("expired discounts", () => {
  it("keeps a sale through its last day", () => {
    assert.deepEqual(expireDiscounts([sale], "2026-11-30"), [sale]);
  });

  it("reverts to the regular price the day after, without the sale fields", () => {
    const [p] = expireDiscounts([sale], "2026-12-01");
    assert.equal(p.price_usd, 100);
    assert.equal(p.regular_price_usd, undefined);
    assert.equal(p.discount_ends, undefined);
    assert.equal(p.promo_code, undefined);
    assert.equal(p.retailer, "Newegg");
  });

  it("leaves regular prices alone", () => {
    assert.deepEqual(expireDiscounts([base], "2030-01-01"), [base]);
  });
});
