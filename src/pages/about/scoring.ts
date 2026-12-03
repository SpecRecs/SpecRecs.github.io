// The "How scores are weighted" tables on the About page, built from the engine's own config so they
// can't drift from what the engine does when a number is tuned.
import type { EngineConfig, MemoryTier, Term } from "../../recommendation/config.ts";
import type { PerfMetric } from "../../types/recommendation.ts";
import type { Purpose } from "../../types/request.ts";

export const PURPOSE_ORDER: Purpose[] = ["gaming", "gaming_streaming", "productivity", "general"];
export const PURPOSE_NAME: Record<Purpose, string> = {
  gaming: "Gaming",
  gaming_streaming: "Gaming + streaming",
  productivity: "Productivity",
  general: "General use",
};

type Factor = "fps" | "cpu_gaming" | "single" | "multi" | "value" | "vram" | "rt" | "platform";
const FACTORS: { id: Factor; label: string }[] = [
  { id: "fps", label: "Gaming frame rate at your resolution" },
  { id: "cpu_gaming", label: "CPU speed in games (even when the graphics card sets the frame rate)" },
  { id: "single", label: "CPU single-thread speed" },
  { id: "multi", label: "CPU multi-thread speed" },
  { id: "value", label: "Performance per dollar" },
  { id: "vram", label: "Graphics card memory (VRAM)" },
  { id: "rt", label: "Ray tracing" },
  { id: "platform", label: "Upgradeable platform (new builds)" },
];
const METRIC_FACTOR: Record<PerfMetric, Factor> = { gaming_fps: "fps", single: "single", multi: "multi", rt: "rt" };
const TERM_FACTOR: Record<Exclude<Term, "primary">, Factor> = {
  value: "value", rt: "rt", vram: "vram", single: "single", multi: "multi", gaming: "fps", cpu_gaming: "cpu_gaming", platform: "platform",
};

export interface WeightCell { pct: number; main: boolean }
export interface WeightRow { label: string; cells: (WeightCell | null)[] } // cells in PURPOSE_ORDER

// Rounds shares to whole percents that still add up to 100 (largest remainder).
function wholePercents(shares: number[]): number[] {
  const raw = shares.map((s) => s * 100);
  const out = raw.map(Math.floor);
  let left = 100 - out.reduce((a, b) => a + b, 0);
  const order = raw.map((r, i) => [r - Math.floor(r), i] as const).sort((a, b) => b[0] - a[0]);
  for (const [, i] of order) if (left-- > 0) out[i]++;
  return out;
}

// Each factor's share of the best-fit score, per purpose. Weights are relative (only their ratios
// matter), so each purpose's are shown as percentages of its total. Factors no purpose weighs are left out.
export function weightTable(config: EngineConfig): WeightRow[] {
  const columns = PURPOSE_ORDER.map((p) => {
    const { primary, weights } = config.workloads[p];
    const byFactor = new Map<Factor, { w: number; main: boolean }>();
    for (const [term, w] of Object.entries(weights) as [Term, number][]) {
      if (!w) continue;
      const factor = term === "primary" ? METRIC_FACTOR[primary] : TERM_FACTOR[term];
      const cur = byFactor.get(factor) ?? { w: 0, main: false };
      byFactor.set(factor, { w: cur.w + w, main: cur.main || term === "primary" });
    }
    const total = [...byFactor.values()].reduce((s, x) => s + x.w, 0);
    const entries = [...byFactor.entries()];
    const pcts = wholePercents(entries.map(([, x]) => x.w / total));
    return new Map(entries.map(([f, x], i) => [f, { pct: pcts[i], main: x.main }]));
  });
  return FACTORS
    .filter((f) => columns.some((c) => c.has(f.id)))
    .map((f) => ({ label: f.label, cells: columns.map((c) => c.get(f.id) ?? null) }));
}

const pct = (share: number) => `${Math.round(share * 1000) / 10}%`;
const usd = (n: number) => `$${n.toLocaleString("en-US")}`;
const size = (gb: number) => (gb >= 1000 ? `${gb / 1000} TB` : `${gb} GB`);
const tiers = (ts: MemoryTier[]) => ts.map((t) => `${size(t.gb)} at ${pct(t.max_budget_share)}`).join(", ");

export interface RuleRow { rule: string; detail: string }

// The budget rules: not weights, but limits and shares that decide which parts a build gets.
export function budgetRules(config: EngineConfig): RuleRow[] {
  const perPurpose = (f: (p: Purpose) => string) => PURPOSE_ORDER.map((p) => `${PURPOSE_NAME[p]}: ${f(p)}`).join(". ");
  const rows: RuleRow[] = [];
  for (const [p, rule] of Object.entries(config.integrated_graphics) as [Purpose, NonNullable<EngineConfig["integrated_graphics"][Purpose]>][]) {
    rows.push({
      rule: `Graphics card (${PURPOSE_NAME[p].toLowerCase()})`,
      detail: `Below ${usd(rule.card_from_budget_usd)}, the CPU's built-in graphics. From there, the fastest card costing up to ${pct(rule.card_budget_share)} of the budget. Other purposes always get a card.`,
    });
  }
  rows.push(
    {
      rule: "Memory",
      detail: `At least ${size(config.memory.min_gb)}, raised to a larger size once the cheapest kit of that size costs no more than this share of the budget. ${perPurpose((p) => tiers(config.memory.tiers[p]))}.`,
    },
    {
      rule: "Storage",
      detail: `At least ${size(config.storage.min_gb)}, raised the same way: ${tiers(config.storage.tiers)}.`,
    },
    {
      rule: "CPU cooler",
      detail: `The best performer in GamersNexus's cooler tests costing no more than this share of the budget (in brackets: for CPUs of ${config.cooler.hot_cpu_tdp_w} W and up). ${perPurpose((p) => `${pct(config.cooler.budget_share[p])} (${pct(config.cooler.hot_budget_share[p])})`)}. CPUs that come with a cooler keep it.`,
    },
    {
      rule: "Case",
      detail: `The cheapest case in your style that kept the CPU and graphics card at ${config.case_airflow_max_c} °C or less on average in GamersNexus's tests. Showcase style: the priciest showcase case costing up to ${pct(config.style_case_budget_share.showcase ?? 0)} of the budget.`,
    },
    {
      rule: "Gaming CPU",
      detail: `New gaming builds use a CPU at least as fast in games as the fastest one costing up to ${pct(config.cpu_floor_share.gaming ?? 0)} of the budget, so big budgets get a fast gaming CPU even when the graphics card sets the frame rate (as at 4K).`,
    },
    {
      rule: "CPU headroom",
      detail: `New gaming builds only count a CPU as keeping up with the graphics card when it can run ${Math.round((config.cpu_headroom - 1) * 100)}% faster than the card, leaving room for CPU-heavy games and a later card upgrade. Cards show the real estimate.`,
    },
    {
      rule: "Best value",
      detail: `For new builds, the most performance per dollar among builds within ${Math.round((1 - config.value_floor) * 100)}% of the fastest your budget allows.`,
    },
    {
      rule: "Upgrades",
      detail: `Only upgrades at least ${config.min_gain_pct}% faster than your current PC.`,
    },
  );
  return rows;
}
