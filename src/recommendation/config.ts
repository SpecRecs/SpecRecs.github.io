// Tunable numbers for the engine, from config/. Validated on load so a bad edit fails loudly.
import general from "../../config/recommendation.json" with { type: "json" };
import workloads from "../../config/workload_weights.json" with { type: "json" };
import type { PerfMetric } from "../types/recommendation.ts";
import type { Purpose, Resolution } from "../types/request.ts";
import { arr, assertValid, num, obj, oneOf, record, type Shape } from "../types/validate.ts";

// Score terms. Each is normalized to 0-1 across the builds being compared (1 = best of them).
//   primary  the workload's main metric (FPS at the target resolution, or a CPU index)
//   value    new builds: primary per dollar; upgrades: % gain per dollar
//   rt, vram GPU ray-tracing index and VRAM
//   single, multi, gaming  CPU indexes and FPS, as secondary terms
export const TERMS = ["primary", "value", "rt", "vram", "single", "multi", "gaming"] as const;
export type Term = (typeof TERMS)[number];

export interface Workload {
  primary: PerfMetric;
  weights: Partial<Record<Term, number>>;
}

export interface MemoryTier {
  gb: number;
  max_budget_share: number;
}

export interface EngineConfig {
  workloads: Record<Purpose, Workload>;
  default_purpose: Purpose;
  default_resolution: Resolution;
  // Upgrades below this gain on the primary metric are not recommended (plan.md §19: "negligible").
  min_gain_pct: number;
  // CPU cap below GPU FPS by this ratio or more gets an imbalance warning.
  imbalance_ratio: number;
  // Prices older than this, relative to the newest price in the catalog, get a price_stale warning.
  stale_price_days: number;
  // Storage for new builds: at least min_gb, raised to the largest tier whose cheapest drive costs at
  // most that tier's max_budget_share of the budget (same idea as memory, one ladder for every
  // purpose). The first tier is the recommended size (below it, a storage_below_preferred warning).
  storage: { min_gb: number; tiers: MemoryTier[] };
  // Memory for new purchases: at least min_gb, raised to the largest of the purpose's tiers whose
  // cheapest kit (for the platform's memory type) costs at most that tier's max_budget_share of the
  // budget. Tiers are per purpose (gaming gains nothing past 32 GB; productivity does) and in ascending
  // gb; the first is the recommended size (below it, builds get a memory_below_preferred warning). So
  // bigger kits come in on their own as prices fall, and a tight budget goes to the GPU.
  memory: { min_gb: number; tiers: Record<Purpose, MemoryTier[]> };
  // Each "unknown" compatibility result multiplies a build's score and value by (1 - penalty).
  unknown_penalty: number;
}

const PURPOSES = ["gaming", "gaming_streaming", "general", "productivity"] as const;
const tiers = arr(obj<MemoryTier>({ gb: num({ min: 0 }), max_budget_share: num({ min: 0, max: 1 }) }), { nonEmpty: true });
const workload = obj<Workload>({
  primary: oneOf(["gaming_fps", "single", "multi", "rt"]),
  weights: record(TERMS, num({ min: 0, max: 1 })),
});

assertValid(obj<Record<Purpose, Workload>>({ gaming: workload, gaming_streaming: workload, general: workload, productivity: workload }), workloads, "config/workload_weights.json");
assertValid(
  obj<Omit<EngineConfig, "workloads">>({
    default_purpose: oneOf(PURPOSES),
    default_resolution: oneOf(["1080p", "1440p", "4k"]),
    min_gain_pct: num({ min: 0 }),
    imbalance_ratio: num({ min: 1 }),
    stale_price_days: num({ min: 0 }),
    storage: obj<EngineConfig["storage"]>({ min_gb: num({ min: 0 }), tiers }),
    memory: obj<EngineConfig["memory"]>({
      min_gb: num({ min: 0 }),
      tiers: obj<Record<Purpose, MemoryTier[]>>(Object.fromEntries(PURPOSES.map((p) => [p, tiers])) as Shape<Record<Purpose, MemoryTier[]>>),
    }),
    unknown_penalty: num({ min: 0, max: 1 }),
  }),
  general,
  "config/recommendation.json",
);

export const DEFAULT_ENGINE_CONFIG: EngineConfig = { ...general, workloads } as EngineConfig;
