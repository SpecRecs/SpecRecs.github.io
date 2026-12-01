// M5: publishes the candidate catalog (data/candidates/, from M1) plus prices to public/data/catalog/,
// where the results page loads it (docs/agent-plan.md §6). Until M3 exists, prices come from the
// hand-collected data/source/prices_manual.csv.
//
//   npm run snapshot             # build, gate, publish
//   npm run snapshot -- --force  # publish despite count/price gates (never despite invalid data)
//
// The gate refuses to publish when the data is invalid, a file is empty, a file's record count drops
// by more than max_count_drop since the published snapshot, or a part's price moves by more than
// max_price_change (config/snapshot.json). A refused build leaves the published snapshot untouched;
// either way the run report goes to data/snapshot/report.md.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import gateDefaults from "../../config/snapshot.json" with { type: "json" };
import { CATALOG_FILES, type Catalog, type CatalogFile, type Manifest, type Price, type Snapshot } from "../../src/types/catalog.ts";
import { assertValid, num, obj } from "../../src/types/validate.ts";
import { gameFps, validateCatalog } from "../../src/types/validators.ts";
import { PART_FILES } from "../specs/candidates.ts";
import { parseCsv } from "../specs/sources.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");
const CANDIDATES = "data/candidates";
const PRICES_CSV = "data/source/prices_manual.csv";
const SCRAPED_CSV = "data/source/prices_pangoly.csv"; // written by npm run prices (pipeline/prices/pangoly.ts)
const OUT = "public/data/catalog";
const REPORT = "data/snapshot/report.md";

export interface GateConfig {
  max_count_drop: number; // fraction, e.g. 0.25 = refuse if a file loses more than a quarter of its records
  max_price_change: number; // fraction of the published cheapest price, up or down
}
assertValid(obj<GateConfig>({ max_count_drop: num({ min: 0, max: 1 }), max_price_change: num({ min: 0 }) }), gateDefaults, "config/snapshot.json");
export const DEFAULT_GATE: GateConfig = gateDefaults;

// Credited in the manifest and shown in the site footer.
export const SOURCES: Manifest["sources"] = [
  { name: "SpecRecs curated candidate sheets", url: null, license: null },
  { name: "SpecRecs GPU gaming sheet (data/source/gpu-data.csv)", url: null, license: null },
  { name: "GamersNexus CPU benchmarks", url: "https://gamersnexus.net/", license: null },
  { name: "GamersNexus GPU benchmarks", url: "https://gamersnexus.net/", license: null },
  { name: "PassMark single-thread chart", url: "https://www.cpubenchmark.net/single-thread/", license: null },
  { name: "Blender Open Data", url: "https://opendata.blender.org/", license: "public domain" },
  { name: "Prices collected by hand via Pangoly and retailer listings", url: "https://pangoly.com/", license: null },
];

// --- prices_manual.csv --------------------------------------------------------------------------

// Columns are found by header; extra columns (note) are for people and are dropped. Only offers marked
// in_stock "yes" are published, so the engine only recommends a part at a price it can be bought for;
// "no" rows stay in the sheet as a record and are listed in the report. A part can have several rows
// (e.g. an out-of-stock list price and a dearer in-stock offer); the engine uses the cheapest published.
// Optional discount columns (regular_price_usd, discount_ends, promo_code) mark price_usd as a temporary
// sale so the results page can show it; leave them blank for a regular price.
export function readPricesCsv(csv: string, file = PRICES_CSV): { prices: Price[]; outOfStock: Price[] } {
  const [header = [], ...rows] = parseCsv(csv);
  const col = (name: string) => {
    const i = header.indexOf(name);
    if (i < 0) throw new Error(`${file}: no "${name}" column`);
    return i;
  };
  const c = {
    id: col("product_id"), price: col("price_usd"), retailer: col("retailer"), condition: col("condition"),
    checked: col("last_checked"), url: col("url"), stock: col("in_stock"), source: col("source"),
  };
  const optional = { regular: header.indexOf("regular_price_usd"), ends: header.indexOf("discount_ends"), code: header.indexOf("promo_code") };
  const cell = (r: string[], i: number) => (i < 0 ? "" : (r[i] ?? "").trim());
  const prices: Price[] = [], outOfStock: Price[] = [];
  for (const r of rows.filter((r) => r.some((f) => f.trim() !== ""))) {
    const price: Price = {
      product_id: r[c.id].trim(),
      price_usd: Number(r[c.price]),
      retailer: r[c.retailer].trim(),
      condition: r[c.condition].trim() as Price["condition"],
      last_checked: r[c.checked].trim(),
      url: r[c.url].trim() || null,
      source: r[c.source].trim(),
    };
    const regular = cell(r, optional.regular), ends = cell(r, optional.ends), code = cell(r, optional.code);
    if (regular) price.regular_price_usd = Number(regular);
    if (ends) price.discount_ends = ends;
    if (code) price.promo_code = code;
    const stock = r[c.stock].trim();
    if (stock !== "yes" && stock !== "no") throw new Error(`${file}: ${price.product_id}: in_stock must be yes or no, not "${stock}"`);
    (stock === "yes" ? prices : outOfStock).push(price);
  }
  return { prices, outOfStock };
}

// Scraped prices (data/source/prices_pangoly.csv, from npm run prices) plus the hand-entered sheet.
// A part named anywhere in the hand-entered sheet takes all its rows from there, so the sheet both
// fills gaps (parts Pangoly doesn't list) and corrects the scraper (e.g. a stale listing).
type PriceFile = { prices: Price[]; outOfStock: Price[] };
export function mergePrices(scraped: PriceFile, manual: PriceFile): PriceFile & { overridden: string[] } {
  const named = new Set([...manual.prices, ...manual.outOfStock].map((p) => p.product_id));
  const scrapedIds = new Set([...scraped.prices, ...scraped.outOfStock].map((p) => p.product_id));
  const keep = (p: Price) => !named.has(p.product_id);
  return {
    prices: [...scraped.prices.filter(keep), ...manual.prices],
    outOfStock: [...scraped.outOfStock.filter(keep), ...manual.outOfStock],
    overridden: [...named].filter((id) => scrapedIds.has(id)).sort(),
  };
}

// --- build and gate -----------------------------------------------------------------------------

export interface Inputs {
  parts: Omit<Catalog, "prices">;
  prices: Price[];
  outOfStock?: Price[]; // offers left out because in_stock is "no"; listed in the report only
  previous: Snapshot | null; // the published snapshot, if any
  builtAt: string; // ISO date
  gate?: GateConfig;
  force?: boolean;
  lookup?: Manifest["lookup"]; // My PC search coverage, recorded in the manifest for the home page
}

export interface PriceMove { product_id: string; from: number; to: number; change: number }

export interface Report {
  ok: boolean;
  problems: string[]; // why the gate refused; empty when ok
  forced: string[]; // gate problems overridden by --force
  counts: Record<CatalogFile, number>;
  previousCounts: Record<CatalogFile, number> | null;
  unpriced: string[]; // purchasable parts with no in-stock price (the engine never recommends them)
  outOfStock: Price[];
  moves: PriceMove[]; // cheapest-price changes since the published snapshot, largest first
  version: string;
}

const cheapest = (prices: Price[]) => {
  const m = new Map<string, number>();
  for (const p of prices) {
    const best = m.get(p.product_id);
    if (p.condition === "new" && (best === undefined || p.price_usd < best)) m.set(p.product_id, p.price_usd);
  }
  return m;
};

// One record per line, so diffs show which record changed.
export const toJson = (rows: unknown[]) => `[\n${rows.map((r) => JSON.stringify(r)).join(",\n")}\n]\n`;

export function buildSnapshot({ parts, prices, outOfStock = [], previous, builtAt, gate = DEFAULT_GATE, force = false, lookup }: Inputs): { snapshot: Snapshot | null; report: Report } {
  const catalog: Catalog = { ...parts, prices };
  const counts = Object.fromEntries(CATALOG_FILES.map((f) => [f, catalog[f]?.length ?? 0])) as Record<CatalogFile, number>;
  const hard: string[] = []; // never overridable
  const soft: string[] = []; // overridable with --force

  for (const i of validateCatalog(catalog)) hard.push(`invalid: ${i.path}: ${i.message}`);
  for (const f of CATALOG_FILES) if (counts[f] === 0) hard.push(`${f} is empty`);
  // A discount that has already ended means price_usd is no longer what the part costs.
  for (const p of prices) {
    if (p.discount_ends && p.discount_ends < builtAt) soft.push(`${p.product_id}: discount ended ${p.discount_ends}; use the regular price`);
  }

  const prevCounts = previous?.manifest.counts ?? null;
  if (prevCounts) {
    for (const f of CATALOG_FILES) {
      const before = prevCounts[f], now = counts[f];
      if (before > 0 && (before - now) / before > gate.max_count_drop) {
        soft.push(`${f}: ${before} -> ${now} records (more than ${gate.max_count_drop * 100}% fewer)`);
      }
    }
  }

  const moves: PriceMove[] = [];
  if (previous) {
    const before = cheapest(previous.prices);
    for (const [id, to] of cheapest(prices)) {
      const from = before.get(id);
      if (from === undefined || from === to) continue;
      moves.push({ product_id: id, from, to, change: (to - from) / from });
    }
    moves.sort((a, b) => Math.abs(b.change) - Math.abs(a.change));
    for (const m of moves.filter((m) => Math.abs(m.change) > gate.max_price_change)) {
      soft.push(`${m.product_id}: $${m.from} -> $${m.to} (${m.change > 0 ? "+" : ""}${Math.round(m.change * 100)}%, limit ${gate.max_price_change * 100}%)`);
    }
  }

  const families = new Set((parts.gpu_families ?? []).map((g) => g.id));
  const priced = new Set(prices.map((p) => p.product_id));
  // CPUs and GPU families without a price are comparison-only on purpose; list the rest.
  const unpriced = PART_FILES.filter((f) => f !== "gpu_families" && f !== "cpus")
    .flatMap((f) => (parts[f] ?? []) as { id: string }[])
    .filter((p) => !families.has(p.id) && !priced.has(p.id))
    .map((p) => p.id);

  const version = createHash("sha256").update(CATALOG_FILES.map((f) => toJson(catalog[f] ?? [])).join("")).digest("hex").slice(0, 12);
  const ok = hard.length === 0 && (soft.length === 0 || force);
  const report: Report = {
    ok, problems: ok ? [] : [...hard, ...soft], forced: ok && force ? soft : [], counts, previousCounts: prevCounts, unpriced, outOfStock, moves, version,
  };
  if (!ok) return { snapshot: null, report };
  const manifest: Manifest = { version, built_at: builtAt, counts, sources: SOURCES, ...(lookup ? { lookup } : {}) };
  return { snapshot: { ...catalog, manifest }, report };
}

export function reportMarkdown(r: Report, builtAt: string): string {
  const list = (xs: string[]) => (xs.length ? xs.map((x) => `- ${x}`) : ["none"]);
  return [
    "# Snapshot report",
    "",
    `Generated by \`npm run snapshot\` (pipeline/snapshot/snapshot.ts) on ${builtAt}. Do not edit by hand.`,
    "",
    r.ok ? `**Published** version \`${r.version}\` to \`${OUT}/\`.` : `**Refused.** \`${OUT}/\` was left as it was.`,
    "",
    "## Gate",
    "",
    ...(r.ok ? (r.forced.length ? ["Passed with --force, overriding:", "", ...list(r.forced)] : ["Passed."]) : list(r.problems)),
    "",
    "## Counts",
    "",
    "| File | Records | Previous |",
    "|---|---|---|",
    ...CATALOG_FILES.map((f) => `| ${f} | ${r.counts[f]} | ${r.previousCounts?.[f] ?? "—"} |`),
    "",
    "## Purchasable parts without an in-stock price",
    "",
    "The engine never recommends these:",
    "",
    ...list(r.unpriced.map((id) => `\`${id}\``)),
    "",
    "## Out-of-stock offers (not published)",
    "",
    ...list(r.outOfStock.map((p) => `\`${p.product_id}\`: $${p.price_usd} at ${p.retailer}`)),
    "",
    "## Price changes since the previous snapshot",
    "",
    ...(r.moves.length
      ? ["| Part | From | To | Change |", "|---|---|---|---|", ...r.moves.map((m) => `| \`${m.product_id}\` | $${m.from} | $${m.to} | ${m.change > 0 ? "+" : ""}${Math.round(m.change * 100)}% |`)]
      : ["none"]),
    "",
  ].join("\n");
}

// --- I/O ----------------------------------------------------------------------------------------

function readPublished(dir: string): Snapshot | null {
  if (!existsSync(join(dir, "manifest.json"))) return null;
  const read = (f: string) => JSON.parse(readFileSync(join(dir, `${f}.json`), "utf8"));
  return { ...(Object.fromEntries(CATALOG_FILES.map((f) => [f, read(f)])) as unknown as Catalog), manifest: read("manifest") };
}

function main() {
  const force = process.argv.includes("--force");
  const builtAt = new Date().toISOString().slice(0, 10);
  const read = (p: string) => readFileSync(join(ROOT, p), "utf8");
  const parts = Object.fromEntries(PART_FILES.map((f) => [f, JSON.parse(read(`${CANDIDATES}/${f}.json`))])) as Omit<Catalog, "prices">;
  const out = join(ROOT, OUT);
  const manual = readPricesCsv(read(PRICES_CSV));
  const scraped = existsSync(join(ROOT, SCRAPED_CSV)) ? readPricesCsv(read(SCRAPED_CSV), SCRAPED_CSV) : { prices: [], outOfStock: [] };
  const { overridden, ...prices } = mergePrices(scraped, manual);
  console.log(`Prices: ${scraped.prices.length + scraped.outOfStock.length} rows from ${SCRAPED_CSV}, ${manual.prices.length + manual.outOfStock.length} from ${PRICES_CSV}${overridden.length ? ` (replacing the scraped rows for ${overridden.join(", ")})` : ""}`);
  const lookupCount = (f: string) => (JSON.parse(read(`public/data/${f}.json`)) as unknown[]).length;
  const lookup = { cpus: lookupCount("cpu"), gpus: lookupCount("gpu") };
  const { snapshot, report } = buildSnapshot({ parts, ...prices, previous: readPublished(out), builtAt, force, lookup });

  mkdirSync(join(ROOT, dirname(REPORT)), { recursive: true });
  writeFileSync(join(ROOT, REPORT), reportMarkdown(report, builtAt));
  if (!snapshot) {
    console.error(`Snapshot refused (see ${REPORT}):\n${report.problems.map((p) => `  ${p}`).join("\n")}`);
    process.exitCode = 1;
    return;
  }

  // Write everything to a sibling folder, then swap it in, so a crash midway never leaves a mix.
  const tmp = `${out}.tmp`, old = `${out}.old`;
  rmSync(tmp, { recursive: true, force: true });
  mkdirSync(tmp, { recursive: true });
  for (const f of CATALOG_FILES) writeFileSync(join(tmp, `${f}.json`), toJson(snapshot[f]));
  writeFileSync(join(tmp, "manifest.json"), `${JSON.stringify(snapshot.manifest, null, 2)}\n`);
  // Per-game FPS for the results page (display only, so not part of the catalog or its version).
  const games = join(ROOT, CANDIDATES, "game_fps.json");
  if (existsSync(games)) {
    const data: unknown = JSON.parse(readFileSync(games, "utf8"));
    assertValid(gameFps, data, `${CANDIDATES}/game_fps.json`);
    writeFileSync(join(tmp, "game_fps.json"), `${JSON.stringify(data)}\n`);
  }
  rmSync(old, { recursive: true, force: true });
  if (existsSync(out)) renameSync(out, old);
  renameSync(tmp, out);
  rmSync(old, { recursive: true, force: true });
  console.log(`Published ${OUT}/ version ${report.version}: ${CATALOG_FILES.map((f) => `${report.counts[f]} ${f}`).join(", ")}`);
  if (report.forced.length) console.log(`Forced past: ${report.forced.join("; ")}`);
  if (report.unpriced.length) console.log(`Unpriced: ${report.unpriced.join(", ")}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
