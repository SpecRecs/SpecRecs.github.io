// M3 live prices from Pangoly: reading the offer table, choosing the offer to publish, and the files.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { isChallenge, pickOffer, promoEndDate, readPangolyPage, readSlugs, writePricesCsv, type Offer } from "../../pipeline/prices/pangoly.ts";
import { mergePrices, readPricesCsv } from "../../pipeline/snapshot/snapshot.ts";

// Offer rows trimmed from a real page (amd-ryzen-5-9600x, 2026-11-30): store logo, stock label, price,
// struck-through price, then the promo row that applies to the offer above it.
const offerRow = (store: string, stock: "In Stock" | "Out of Stock", price: string, was = "") => `
  <tr>
    <td class="text-center"><a class="detail-purchase" data-st="x"><img class="am-logo" alt="${store}" src="x.jpg"></a>
      <div class="visible-xs"><span class="label label-${stock === "In Stock" ? "success" : "danger"}">${stock}</span></div></td>
    <td class="hidden-xs"><span class="label label-${stock === "In Stock" ? "success" : "danger"}">${stock}</span></td>
    <td><a class="detail-purchase" data-st="x"><strong>${price}</strong></a>${was && ` <small><del>${was}</del></small>`}</td>
    <td class="hidden-xs"><small><em>+Free</em></small></td>
  </tr>`;
const promoRow = (text: string) => `<tr><td colspan="5" class="offer-row active"><strong><svg class="feather"></svg> ${text}</strong></td></tr>`;
const page = (rows: string) => `<html><head><title>AMD Ryzen 5 9600X | Pangoly</title>
  <script src="/cdn-cgi/challenge-platform/scripts/jsd/main.js"></script></head>
  <body><table><tbody>${rows}<tr><td colspan="5" class="offer-row"><em> Last updated 39 minutes ago.</em></td></tr></tbody></table></body></html>`;

const real = page(
  offerRow("Newegg", "In Stock", "$169.00", "$219.00") + promoRow("$50.00 off w/ promo code: BFF34, ends 12/5") +
  offerRow("Amazon.com", "In Stock", "$173.73") +
  offerRow("B&amp;H Photo Video", "In Stock", "$173.99") +
  offerRow("Newegg Sellers", "In Stock", "$1,195.99") +
  offerRow("BestBuy", "Out of Stock", "$149.00"),
);

describe("readPangolyPage", () => {
  it("reads each offer's store, price, stock and promo, skipping note rows", () => {
    const offers = readPangolyPage(real);
    assert.deepEqual(offers.map((o) => [o.retailer, o.price_usd, o.in_stock, o.marketplace]), [
      ["Newegg", 169, true, false], ["Amazon", 173.73, true, false], ["B&H Photo", 173.99, true, false],
      ["Newegg Marketplace", 1195.99, true, true], ["Best Buy", 149, false, false],
    ]);
    assert.deepEqual(offers[0].promo, { off_usd: 50, code: "BFF34", ends: "12/5" });
    assert.equal(offers[0].was_usd, 219);
    assert.equal(offers[1].promo, null);
  });

  it("tells a Cloudflare challenge from a normal page, which also loads a Cloudflare script", () => {
    assert.equal(isChallenge(real), false);
    const challenge = "<html><head><title>Just a moment...</title></head><body><script>window._cf_chl_opt={}</script></body></html>";
    assert.equal(isChallenge(challenge), true);
    assert.throws(() => readPangolyPage(challenge), /Cloudflare challenge/);
  });

  it("fails loudly when the offer table is missing", () => {
    assert.throws(() => readPangolyPage("<html><title>Pangoly</title></html>"), /no offer table/);
  });
});

describe("promoEndDate", () => {
  it("puts the month/day in the year that's nearest the check date", () => {
    assert.equal(promoEndDate("12/5", "2026-11-30"), "2026-12-05");
    assert.equal(promoEndDate("1/3", "2026-12-28"), "2027-01-03");
    assert.equal(promoEndDate("12/30", "2027-01-02"), "2026-12-30");
  });
});

describe("pickOffer", () => {
  const url = "https://pangoly.com/en/product/amd-ryzen-5-9600x";
  const offer = (o: Partial<Offer>): Offer => ({ store: "Newegg", retailer: "Newegg", marketplace: false, price_usd: 100, in_stock: true, was_usd: null, promo: null, ...o });

  it("takes the cheapest in-stock store offer over cheaper out-of-stock and marketplace ones", () => {
    const row = pickOffer("ryzen-5-9600x", [{ url, offers: readPangolyPage(real) }], "2026-12-01")!;
    assert.deepEqual([row.price_usd, row.retailer, row.in_stock], [169, "Newegg", true]);
    assert.deepEqual([row.regular_price_usd, row.discount_ends, row.promo_code], [219, "2026-12-05", "BFF34"]);
  });

  it("prices an offer whose promo has ended at its regular price", () => {
    const row = pickOffer("ryzen-5-9600x", [{ url, offers: readPangolyPage(real) }], "2026-12-06")!;
    assert.deepEqual([row.price_usd, row.retailer, row.promo_code], [173.73, "Amazon", null]); // $219 at Newegg now loses
  });

  it("falls back to a marketplace seller, then to the cheapest listed offer marked out of stock", () => {
    const market = pickOffer("x", [{ url, offers: [offer({ in_stock: false, price_usd: 50 }), offer({ marketplace: true, retailer: "Newegg Marketplace", price_usd: 80 })] }], "2026-12-01")!;
    assert.deepEqual([market.price_usd, market.in_stock, market.note], [80, true, "Only in-stock offers are marketplace sellers"]);
    const none = pickOffer("x", [{ url, offers: [offer({ in_stock: false, price_usd: 50 }), offer({ in_stock: false, price_usd: 60 })] }], "2026-12-01")!;
    assert.deepEqual([none.price_usd, none.in_stock], [50, false]);
    assert.equal(pickOffer("x", [{ url, offers: [] }], "2026-12-01"), null);
  });

  it("searches every page of a part, e.g. a second color, and says which one it used", () => {
    const white = "https://pangoly.com/en/product/cooler-master-nr200p-v2-white";
    const row = pickOffer("nr200p", [{ url, offers: [offer({ in_stock: false, price_usd: 90 })] }, { url: white, offers: [offer({ price_usd: 143.4 })] }], "2026-12-01")!;
    assert.deepEqual([row.price_usd, row.url, row.note], [143.4, white, "From cooler-master-nr200p-v2-white"]);
  });

  it("notes a sale with no end date instead of publishing it as a discount", () => {
    const row = pickOffer("x", [{ url, offers: [offer({ price_usd: 80, was_usd: 100 })] }], "2026-12-01")!;
    assert.deepEqual([row.regular_price_usd, row.note], [null, "On sale from $100, no end date given"]);
  });
});

describe("files", () => {
  it("writes rows the snapshot's price reader accepts, discounts included", () => {
    const row = pickOffer("ryzen-5-9600x", [{ url: "https://pangoly.com/en/product/amd-ryzen-5-9600x", offers: readPangolyPage(real) }], "2026-12-01")!;
    const { prices } = readPricesCsv(writePricesCsv([row], "2026-12-01"));
    assert.deepEqual(prices, [{
      product_id: "ryzen-5-9600x", price_usd: 169, retailer: "Newegg", condition: "new", last_checked: "2026-12-01",
      url: "https://pangoly.com/en/product/amd-ryzen-5-9600x", source: "Pangoly price comparison (pangoly.com)",
      regular_price_usd: 219, discount_ends: "2026-12-05", promo_code: "BFF34",
    }]);
  });

  it("maps each part to its pages in order", () => {
    const slugs = readSlugs("product_id,pangoly_slug\nnr200p,cooler-master-nr200p-v2\nnr200p,cooler-master-nr200p-v2-white\ncpu,amd-ryzen-5-9600x\n");
    assert.deepEqual([...slugs], [["nr200p", ["cooler-master-nr200p-v2", "cooler-master-nr200p-v2-white"]], ["cpu", ["amd-ryzen-5-9600x"]]]);
  });

  it("every part in the committed slug map has a published-format price row", () => {
    const read = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");
    const slugs = readSlugs(read("data/source/pangoly_slugs.csv"));
    const { prices, outOfStock } = readPricesCsv(read("data/source/prices_pangoly.csv"));
    assert.deepEqual(new Set([...prices, ...outOfStock].map((p) => p.product_id)), new Set(slugs.keys()));
  });
});

describe("mergePrices", () => {
  const p = (product_id: string, price_usd: number) =>
    ({ product_id, price_usd, retailer: "Newegg", condition: "new", last_checked: "2026-12-01", url: null, source: "x" }) as const;

  it("lets the hand-entered sheet replace every scraped row for a part it names, and fill gaps", () => {
    const merged = mergePrices(
      { prices: [p("a", 100), p("b", 200)], outOfStock: [p("b", 150)] },
      { prices: [p("b", 649.99), p("c", 300)], outOfStock: [] },
    );
    assert.deepEqual(merged.prices.map((x) => [x.product_id, x.price_usd]), [["a", 100], ["b", 649.99], ["c", 300]]);
    assert.deepEqual(merged.outOfStock, []);
    assert.deepEqual(merged.overridden, ["b"]);
  });
});
