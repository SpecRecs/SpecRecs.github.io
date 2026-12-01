// Live prices from Pangoly (pangoly.com), a price comparison site that lists each US store's current
// price, stock status and promo codes for a part. This is the M3 price source (docs/agent-plan.md §6).
//
//   npm run prices             # fetch every page in PANGOLY_SLUGS, write PANGOLY_CSV
//   npm run prices -- --cached # re-read the pages saved by the last run (data/raw/pangoly/), no network
//
// Each part gets one row: its cheapest in-stock offer from a regular store, else from a marketplace
// seller, else (nothing in stock) its cheapest listed offer marked in_stock "no", which the snapshot
// leaves out. A promo-code offer carries its regular price, code and end date, so the results page can
// show the discount. npm run snapshot reads PANGOLY_CSV plus data/source/prices_manual.csv, whose rows
// replace the scraped ones for any part they name.
//
// A run that can't read every page (a network error, a page Pangoly doesn't have, or a Cloudflare
// challenge) writes nothing, so the previous prices stay. It never tries to get past a challenge.
// Only main() does I/O.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseCsv } from "../specs/sources.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");
const SITE = "https://pangoly.com/en/product/";
export const PANGOLY_SLUGS = "data/source/pangoly_slugs.csv";
export const PANGOLY_CSV = "data/source/prices_pangoly.csv";
const RAW_DIR = "data/raw/pangoly";
const DELAY_MS = 2000; // between page downloads
const USER_AGENT = "SpecRecs price check (Colorado School of Mines class project; github.com/SpecRecs)";
const SOURCE = "Pangoly price comparison (pangoly.com)";

export interface Offer {
  store: string; // as the page shows it, e.g. "Amazon.com", "Newegg Sellers"
  retailer: string; // display name, e.g. "Amazon", "Newegg Marketplace"
  marketplace: boolean; // a third-party seller rather than the store itself
  price_usd: number; // what you pay, after any promo code
  in_stock: boolean;
  was_usd: number | null; // a struck-through price next to the offer, if any
  promo: { off_usd: number; code: string; ends: string } | null; // ends as written, "12/5"
}

// Pangoly's store names -> the names used in prices_manual.csv and on the results page.
const RETAILERS: Record<string, string> = {
  "Amazon.com": "Amazon", BestBuy: "Best Buy", "B&H Photo Video": "B&H Photo", "Newegg Sellers": "Newegg Marketplace",
};

const unescape = (s: string) => s.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#039;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
const dollars = (s: string) => Number(s.replace(/[$,]/g, ""));

// Cloudflare's interstitial ("Just a moment...") instead of the product page. Normal pages also load a
// Cloudflare script from /cdn-cgi/challenge-platform/, so that path alone means nothing.
export const isChallenge = (html: string) => /<title>Just a moment\.\.\.<\/title>|window\._cf_chl_opt/.test(html);

// The offer table on one product page. A promo is its own row right after the offer it applies to.
export function readPangolyPage(html: string): Offer[] {
  if (isChallenge(html)) throw new Error("Pangoly returned a Cloudflare challenge instead of the page");
  const body = /<tbody>([\s\S]*?)<\/tbody>/.exec(html)?.[1];
  if (body === undefined) throw new Error("Pangoly page: no offer table (has the page layout changed?)");
  const offers: Offer[] = [];
  for (const row of body.split(/<tr[\s>]/).slice(1)) {
    const promo = /offer-row active[\s\S]*?\$([\d,.]+) off w\/ promo code: ([^,<]+), ends (\d{1,2}\/\d{1,2})/.exec(row);
    if (promo) {
      const last = offers.at(-1);
      if (last) last.promo = { off_usd: dollars(promo[1]), code: promo[2].trim(), ends: promo[3] };
      continue;
    }
    const store = /class="am-logo" alt="([^"]+)"/.exec(row)?.[1];
    const price = /<strong>\s*(\$[\d,.]+)\s*<\/strong>/.exec(row)?.[1];
    if (!store || !price) continue; // "Last updated ..." and other note rows
    const name = unescape(store).trim();
    offers.push({
      store: name,
      retailer: RETAILERS[name] ?? name,
      marketplace: /sellers|marketplace/i.test(name),
      price_usd: dollars(price),
      in_stock: /label-success">\s*In Stock/.test(row),
      was_usd: (() => { const w = /<del>\s*(\$[\d,.]+)\s*<\/del>/.exec(row)?.[1]; return w ? dollars(w) : null; })(),
      promo: null,
    });
  }
  return offers;
}

// "12/5" seen on 2026-11-30 -> "2026-12-05". A promo date always lies near the check date, so a month
// far behind it means next year (a January end date read in December).
export function promoEndDate(ends: string, checked: string): string {
  const [m, d] = ends.split("/").map(Number);
  const year = Number(checked.slice(0, 4)), month = Number(checked.slice(5, 7));
  const y = m < month - 6 ? year + 1 : m > month + 6 ? year - 1 : year;
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

export interface PriceRow {
  product_id: string;
  price_usd: number;
  retailer: string;
  url: string;
  in_stock: boolean;
  note: string;
  regular_price_usd: number | null;
  discount_ends: string | null;
  promo_code: string | null;
}

// The one offer to publish for a part, across all its pages (e.g. two colors of the same case).
// A promo that has already ended no longer applies, so that offer is priced at its regular price.
export function pickOffer(productId: string, pages: { url: string; offers: Offer[] }[], checked: string): PriceRow | null {
  const all = pages.flatMap((p) => p.offers.map((o) => ({ ...o, url: p.url }))).map((o) => {
    if (!o.promo) return o;
    const ends = promoEndDate(o.promo.ends, checked);
    if (ends >= checked) return o;
    return { ...o, price_usd: o.was_usd ?? Math.round((o.price_usd + o.promo.off_usd) * 100) / 100, promo: null, was_usd: null };
  });
  const cheapest = (xs: typeof all) => xs.reduce<(typeof all)[number] | undefined>((best, o) => (!best || o.price_usd < best.price_usd ? o : best), undefined);
  const inStock = all.filter((o) => o.in_stock);
  const pick = cheapest(inStock.filter((o) => !o.marketplace)) ?? cheapest(inStock) ?? cheapest(all);
  if (!pick) return null;

  const notes: string[] = [];
  if (!pick.in_stock) notes.push("No store has it in stock; cheapest listed price");
  else if (pick.marketplace) notes.push("Only in-stock offers are marketplace sellers");
  if (pages.length > 1 && pick.url !== pages[0].url) notes.push(`From ${pick.url.slice(SITE.length)}`);
  let regular: number | null = null, ends: string | null = null, code: string | null = null;
  if (pick.promo) {
    regular = pick.was_usd ?? Math.round((pick.price_usd + pick.promo.off_usd) * 100) / 100;
    ends = promoEndDate(pick.promo.ends, checked);
    code = pick.promo.code;
  } else if (pick.was_usd && pick.was_usd > pick.price_usd) {
    notes.push(`On sale from $${pick.was_usd}, no end date given`);
  }
  return {
    product_id: productId, price_usd: pick.price_usd, retailer: pick.retailer, url: pick.url, in_stock: pick.in_stock,
    note: notes.join("; "), regular_price_usd: regular, discount_ends: ends, promo_code: code,
  };
}

// --- files ---------------------------------------------------------------------------------------

// product_id -> its Pangoly page slugs, in order of preference (a part can have several color pages).
export function readSlugs(csv: string): Map<string, string[]> {
  const [header = [], ...rows] = parseCsv(csv);
  const id = header.indexOf("product_id"), slug = header.indexOf("pangoly_slug");
  if (id < 0 || slug < 0) throw new Error(`${PANGOLY_SLUGS}: needs product_id and pangoly_slug columns`);
  const out = new Map<string, string[]>();
  for (const r of rows) {
    if (!r[id]?.trim()) continue;
    out.set(r[id].trim(), [...(out.get(r[id].trim()) ?? []), r[slug].trim()]);
  }
  return out;
}

// Same columns as prices_manual.csv, so the snapshot reads both with one reader.
const HEADER = ["product_id", "price_usd", "retailer", "condition", "last_checked", "url", "in_stock", "source", "note", "regular_price_usd", "discount_ends", "promo_code"];

export function writePricesCsv(rows: PriceRow[], checked: string): string {
  const quote = (s: string) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  return [HEADER.join(","), ...rows.map((r) => [
    r.product_id, r.price_usd, quote(r.retailer), "new", checked, r.url, r.in_stock ? "yes" : "no", quote(SOURCE), quote(r.note),
    r.regular_price_usd ?? "", r.discount_ends ?? "", r.promo_code ?? "",
  ].join(","))].join("\n") + "\n";
}

// --- I/O -----------------------------------------------------------------------------------------

async function fetchPage(slug: string): Promise<string> {
  const res = await fetch(SITE + slug, { headers: { "user-agent": USER_AGENT, accept: "text/html" } });
  const html = await res.text();
  if (isChallenge(html)) throw new Error(`${slug}: Cloudflare challenge (HTTP ${res.status}); try again later or use prices_manual.csv`);
  // Cloudflare refuses some networks outright (e.g. GitHub Actions' data centers, 2026-12-01).
  if (res.status === 403) throw new Error(`${slug}: blocked by Cloudflare (HTTP 403); run npm run prices from another network`);
  if (!res.ok) throw new Error(`${slug}: HTTP ${res.status}`);
  return html;
}

async function main() {
  const cached = process.argv.includes("--cached");
  const checked = new Date().toISOString().slice(0, 10);
  const slugs = readSlugs(readFileSync(join(ROOT, PANGOLY_SLUGS), "utf8"));
  mkdirSync(join(ROOT, RAW_DIR), { recursive: true });

  const rows: PriceRow[] = [];
  const failures: string[] = [];
  let first = true;
  for (const [productId, list] of slugs) {
    const pages: { url: string; offers: Offer[] }[] = [];
    for (const slug of list) {
      const file = join(ROOT, RAW_DIR, `${slug}.html`);
      try {
        let html: string;
        if (cached) {
          if (!existsSync(file)) throw new Error(`${slug}: not cached; run without --cached`);
          html = readFileSync(file, "utf8");
        } else {
          if (!first) await new Promise((r) => setTimeout(r, DELAY_MS));
          first = false;
          html = await fetchPage(slug);
          writeFileSync(file, html);
        }
        pages.push({ url: SITE + slug, offers: readPangolyPage(html) });
      } catch (e) {
        failures.push(`${productId}: ${e instanceof Error ? e.message : e}`);
        if (/Cloudflare/.test(String(e))) break; // more requests would only get more challenges
      }
    }
    if (failures.some((f) => /Cloudflare/.test(f))) break;
    const row = pickOffer(productId, pages, checked);
    if (row) rows.push(row);
    else if (pages.length) failures.push(`${productId}: no offers on its page`); // (an unreadable page is already listed)
    process.stdout.write(".");
  }
  process.stdout.write("\n");

  if (failures.length) {
    console.error(`Prices not written; ${PANGOLY_CSV} is unchanged:\n${failures.map((f) => `  ${f}`).join("\n")}`);
    process.exitCode = 1;
    return;
  }
  writeFileSync(join(ROOT, PANGOLY_CSV), writePricesCsv(rows, checked));
  const out = rows.filter((r) => !r.in_stock).length, deals = rows.filter((r) => r.promo_code).length;
  console.log(`Wrote ${rows.length} prices to ${PANGOLY_CSV}: ${rows.length - out} in stock, ${out} out of stock, ${deals} with a promo code.`);
  console.log("Next: npm run snapshot (its gate checks the new prices against the published ones).");
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((e) => { console.error(e); process.exitCode = 1; });
}
