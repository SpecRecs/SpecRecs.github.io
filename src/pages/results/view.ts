// Labels and lookups for the results page. Display only: every number shown comes from recommend().
import { recommend, type EngineConfig } from "../../recommendation/index.ts";
import { labelFor, visibleSteps } from "../questionnaire/flow.ts";
import { CATALOG_FILES, type Catalog, type GameFps, type Price } from "../../types/catalog.ts";
import type { PartCategory } from "../../types/common.ts";
import type { Recommendation, RecommendationCategory } from "../../types/recommendation.ts";
import type { CurrentSystem, Resolution, UserRequest } from "../../types/request.ts";
import { usd } from "../../explanations/index.ts";

export const CATEGORY_LABEL: Record<RecommendationCategory, string> = {
  best_fit: "Best fit", best_value: "Best value", performance: "Top performance",
};

export const COMPONENT_LABEL: Record<PartCategory, string> = {
  cpu: "CPU", gpu: "GPU", motherboard: "Motherboard", memory: "Memory",
  psu: "Power supply", case: "Case", cooler: "CPU cooler", storage: "Storage",
};

export const RESOLUTION_LABEL: Record<Resolution, string> = { "1080p": "1080p", "1440p": "1440p", "4k": "4K" };

export const isGaming = (r: UserRequest) => r.purpose === "gaming" || r.purpose === "gaming_streaming";

// Product ID -> display name, for every part in the catalog. Unknown IDs fall back to the ID.
// Reads only the part files by name: a published Snapshot also carries its manifest, which isn't a list.
export function partNames(catalog: Catalog): (id: string) => string {
  const names = new Map<string, string>();
  for (const file of CATALOG_FILES) {
    if (file === "prices") continue;
    for (const p of catalog[file]) names.set(p.id, p.name);
  }
  return (id) => names.get(id) ?? id;
}

export interface Discount { regular_price_usd: number; discount_ends: string; promo_code?: string }

// The discount behind a recommended part's price, if it's on sale. A recommendation part carries the
// offer's product, retailer and price, which together pick out the catalog listing it came from.
export function discounts(prices: Price[]): (part: { part_id: string; retailer: string; price_usd: number }) => Discount | undefined {
  const key = (id: string, retailer: string, usd: number) => `${id}|${retailer}|${usd}`;
  const sales = new Map<string, Discount>();
  for (const p of prices) {
    if (p.regular_price_usd !== undefined && p.discount_ends !== undefined) {
      sales.set(key(p.product_id, p.retailer, p.price_usd), { regular_price_usd: p.regular_price_usd, discount_ends: p.discount_ends, promo_code: p.promo_code });
    }
  }
  return (part) => sales.get(key(part.part_id, part.retailer, part.price_usd));
}

// Why recommend() came back empty, in the engine's own terms (see its doc comment).
// With a catalog, a case size that no in-stock case has gets its own message (a bigger budget won't help).
const SIZE_BOARD = { small: "Mini-ITX", medium: "Micro-ATX", large: "ATX" } as const;
export function emptyMessage(request: UserRequest, config: EngineConfig, catalog?: Catalog): string {
  const budget = request.budget_max_usd !== undefined ? usd(request.budget_max_usd) : "your budget";
  const size = request.size_pref && request.size_pref !== "none" ? request.size_pref : null;
  if (size && catalog && request.mode !== "upgrade") {
    const inStock = new Set(catalog.prices.map((p) => p.product_id));
    if (!catalog.cases.some((c) => c.size_class === size && inStock.has(c.id))) {
      return `We don't have a ${SIZE_BOARD[size]} case in stock right now. Choose another size, or "No preference", to see builds.`;
    }
  }
  return request.mode === "upgrade"
    ? `Nothing in our catalog beats your current system by at least ${config.min_gain_pct}% for ${budget}. Try a bigger budget, or check your current parts.`
    : `No complete build fits in ${budget}. Try a bigger budget.`;
}

// The CPU and GPU family a recommended build ends up with: the ones it buys, else the user's current ones
// (upgrades). null when unknown.
export function systemParts(rec: Recommendation, catalog: Catalog, current?: CurrentSystem): { cpu: string | null; gpu: string | null } {
  const bought = (c: string) => rec.parts.find((p) => p.component === c)?.part_id;
  const variant = bought("gpu");
  const family = variant ? catalog.gpu_variants.find((v) => v.id === variant)?.family_id : undefined;
  return {
    cpu: bought("cpu") ?? current?.cpu?.candidate_id ?? null,
    gpu: family ?? current?.gpu?.candidate_id ?? null,
  };
}

export interface GameRow {
  game: string;
  settings: string; // the GPU chart's settings, without the resolution: "Ultra"
  fps: number; // the lower of the GPU's FPS and, when measured, the CPU's FPS in that game
  limitedBy: "cpu" | "gpu";
  cpuMeasured: boolean; // false: GN has no CPU result for this game and CPU, so fps is the GPU result alone
}

// Per-game estimates for one CPU + GPU at a resolution, from GN's measured FPS. Games the GPU wasn't
// tested in at that resolution are left out.
export function perGameFps(data: GameFps, cpu: string | null, gpu: string | null, resolution: Resolution): GameRow[] {
  if (!gpu) return [];
  const rows: GameRow[] = [];
  for (const g of data.games) {
    const chart = g.gpu[resolution];
    const gpuFps = chart?.fps.find((e) => e.id === gpu)?.fps;
    if (!chart || gpuFps === undefined) continue;
    const cpuFps = cpu ? g.cpu?.fps.find((e) => e.id === cpu)?.fps : undefined;
    const cpuLimited = cpuFps !== undefined && cpuFps < gpuFps;
    rows.push({
      game: g.name,
      settings: chart.settings.replace(/^[^/]*\//, "").replace(/ \| /g, ", "),
      fps: Math.round(cpuLimited ? cpuFps : gpuFps),
      limitedBy: cpuLimited ? "cpu" : "gpu",
      cpuMeasured: cpuFps !== undefined,
    });
  }
  return rows;
}

export interface OfferLink { url: string; site: string }

// Where to see a part's offers: the listing page its price came from (a price-comparison page that
// lists every store's price). Prefers the exact offer (product, retailer, price); otherwise any listing
// for the product. Only http(s) links are used.
export function offerLinks(prices: Price[]): (part: { part_id: string; retailer?: string; price_usd?: number }) => OfferLink | undefined {
  const exact = new Map<string, string>(), any = new Map<string, string>();
  for (const p of prices) {
    if (!p.url || !/^https?:\/\//.test(p.url)) continue;
    exact.set(`${p.product_id}|${p.retailer}|${p.price_usd}`, p.url);
    if (!any.has(p.product_id)) any.set(p.product_id, p.url);
  }
  return (part) => {
    const url = exact.get(`${part.part_id}|${part.retailer}|${part.price_usd}`) ?? any.get(part.part_id);
    if (!url) return undefined;
    const site = new URL(url).hostname.replace(/^www\./, "");
    return { url, site };
  };
}

export interface CatalogStats {
  gpuCards: number; // graphics cards with an in-stock price (what builds are made from)
  cpus: number; // CPUs with an in-stock price
  gpuModels: number; // GPU models with performance data (for comparing against a current card)
  cpuModels: number; // CPUs with performance data
}

// What the catalog recommends from today vs. what it can compare against. A published price is an
// in-stock offer (the snapshot leaves out-of-stock ones out).
export function catalogStats(catalog: Catalog): CatalogStats {
  const priced = new Set(catalog.prices.filter((p) => p.condition === "new").map((p) => p.product_id));
  return {
    gpuCards: catalog.gpu_variants.filter((v) => priced.has(v.id)).length,
    cpus: catalog.cpus.filter((c) => priced.has(c.id)).length,
    gpuModels: catalog.gpu_families.length,
    cpuModels: catalog.cpus.length,
  };
}

// Plain-language frame-rate bands, for people who don't know what "128 FPS" feels like.
export function fpsTier(fps: number): { label: string; tone: "low" | "ok" | "good" | "great" } {
  if (fps >= 165) return { label: "Competitive (165+)", tone: "great" };
  if (fps >= 120) return { label: "High refresh (120+)", tone: "great" };
  if (fps >= 60) return { label: "Smooth (60+)", tone: "good" };
  if (fps >= 30) return { label: "Playable (30+)", tone: "ok" };
  return { label: "Choppy (under 30)", tone: "low" };
}

// Rounded down, so the claim never overstates: 961 -> "960+", 2,445 -> "2,400+".
export const atLeast = (n: number) => {
  const step = n >= 1000 ? 100 : n >= 100 ? 10 : 1;
  const r = Math.floor(n / step) * step;
  return r === n ? r.toLocaleString("en-US") : `${r.toLocaleString("en-US")}+`;
};

// The user's answers as short labels for the results page's summary bar ("New build", "Gaming",
// "Up to $2,000", "1440p"). "No preference" answers are left out.
export function answerChips(request: UserRequest): string[] {
  return visibleSteps(request)
    .filter((s) => s.kind !== "review")
    .filter((s) => !(s.kind === "choice" && labelFor(s, request) === "No preference"))
    .map((s) => labelFor(s, request))
    .filter((l) => l && l !== "—");
}

// The smallest budget (to the nearest $10, up to `ceiling`) at which the engine finds any build for
// these answers, and the cheapest build's total there. null when nothing fits even at the ceiling.
// Each engine run takes milliseconds, so a binary search is cheap enough to run on the page.
export function cheapestBudget(request: UserRequest, catalog: Catalog, ceiling = 15000): { budget: number; total: number } | null {
  const totals = (budget: number) => recommend({ ...request, budget_max_usd: budget, budget_preferred_usd: undefined }, catalog).map((r) => r.total_cost_usd);
  if (totals(ceiling).length === 0) return null;
  let lo = 0, hi = ceiling; // nothing fits at lo; something fits at hi
  while (hi - lo > 10) {
    const mid = Math.round((lo + hi) / 2);
    if (totals(mid).length) hi = mid; else lo = mid;
  }
  return { budget: hi, total: Math.min(...totals(hi)) };
}

// A round budget at or above a total, for the "Show builds at $X" button: the next $50.
export const roundBudgetUp = (total: number) => Math.ceil(total / 50) * 50;

// What a budget preset buys, for the survey's budget step: the top-performance build's FPS, rounded
// to the nearest 10 (gaming), or its CPU: the most that budget gets. null when nothing fits.
export function presetHint(request: UserRequest, catalog: Catalog, budget: number): string | null {
  const gaming = isGaming(request);
  const resolution = request.resolution ?? "1440p";
  const recs = recommend({ mode: "new", purpose: request.purpose ?? "gaming", resolution, budget_max_usd: budget }, catalog);
  const best = recs.find((r) => r.categories.includes("performance")) ?? recs[0];
  if (!best) return null;
  const nameOf = partNames(catalog);
  const part = (c: string) => best.parts.find((p) => p.component === c)?.part_id;
  // Gaming: just the frame rate, rounded to the nearest 10 (it's an estimate; part names come later).
  if (gaming && best.perf_estimate.gaming) {
    return `About ${Math.round(best.perf_estimate.gaming.fps / 10) * 10} FPS at ${RESOLUTION_LABEL[resolution]}`;
  }
  const cpu = part("cpu");
  return cpu ? nameOf(cpu).replace(/^(AMD|Intel) /, "") : null;
}

// The "check bundles" note above the cards: Micro Center and Newegg bundle a CPU, motherboard and memory,
// which the engine doesn't price yet (a logged future feature). New builds always buy all three; an upgrade
// only when a card changes platform (buys a motherboard). Not when nothing fits.
export function showBundleNote(request: UserRequest, recs: Recommendation[]): boolean {
  if (!recs.length) return false;
  return request.mode === "new" || recs.some((r) => r.parts.some((p) => p.component === "motherboard"));
}
