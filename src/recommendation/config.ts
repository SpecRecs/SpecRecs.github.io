// Tunable numbers for the engine, from config/. Validated on load so a bad edit fails loudly.
import general from "../../config/recommendation.json" with { type: "json" };
import workloads from "../../config/workload_weights.json" with { type: "json" };
import platforms from "../../config/platforms.json" with { type: "json" };
import { SOCKETS, STYLE_TAGS, type Socket, type StyleTag } from "../types/common.ts";
import type { PerfMetric } from "../types/recommendation.ts";
import type { Purpose, Resolution } from "../types/request.ts";
import { arr, assertValid, bool, num, obj, oneOf, record, str, type Shape } from "../types/validate.ts";

// Score terms. Each is normalized to 0-1 across the builds being compared (1 = best of them).
//   primary  the workload's main metric (FPS at the target resolution, or a CPU index)
//   value    new builds: primary per dollar; upgrades: % gain per dollar
//   rt, vram GPU ray-tracing index and VRAM
//   single, multi, gaming  CPU indexes and FPS, as secondary terms
//   cpu_gaming  the CPU's own gaming FPS limit (Cpu.perf.gaming_fps), whatever the graphics card: once
//            the card sets the frame rate every CPU ties on FPS, and this still favors the faster gaming
//            CPU (X3D chips), for CPU-heavy games, 1% lows and a later card upgrade
//   platform 1 when a new build's CPU socket will get new CPUs (config/platforms.json), so the CPU can be
//            upgraded later without a new board and memory; 0 otherwise, and always 0 for upgrades (not
//            worth paying to switch platforms for). Small weight: it tilts Best fit and breaks Top
//            performance ties; Best value stays pure price/performance.
export const TERMS = ["primary", "value", "rt", "vram", "single", "multi", "gaming", "cpu_gaming", "platform"] as const;
export type Term = (typeof TERMS)[number];

export interface Workload {
  primary: PerfMetric;
  weights: Partial<Record<Term, number>>;
}

export interface MemoryTier {
  gb: number;
  max_budget_share: number;
}

// Per socket: whether new CPUs are coming for it (hand-maintained; update as roadmaps change).
export interface PlatformInfo {
  future_cpus: boolean;
  note: string;
}

export interface EngineConfig {
  workloads: Record<Purpose, Workload>;
  platforms: Partial<Record<Socket, PlatformInfo>>;
  default_purpose: Purpose;
  default_resolution: Resolution;
  // Upgrades below this gain on the primary metric are not recommended (docs/archive/plan.md §19: "negligible").
  min_gain_pct: number;
  // CPU cap below GPU FPS by this ratio or more gets an imbalance warning.
  imbalance_ratio: number;
  // New gaming builds are ranked as if the CPU could only drive its average FPS cap divided by this, so
  // a build only counts as reaching a frame rate when its CPU has this much headroom over it (for
  // CPU-heavy games, 1% lows, and a later GPU upgrade). Cards still show the real estimate.
  cpu_headroom: number;
  // New builds: best value is the most performance per dollar among builds within this fraction of the
  // best (ranked) performance the budget allows, so a big budget gets a near-top build for less, not
  // the cheapest build in the catalog.
  value_floor: number;
  // A case "cools well" when the mean of its GamersNexus CPU and GPU temperatures over room temperature
  // (CaseThermals) is at most this; 46 is about the best third of the cases GN has tested. Builds use
  // the cheapest such case that fits, and fall back to any case only when none does.
  case_airflow_max_c: number;
  // For these styles, a case isn't just the cheapest that matches: the build gets the priciest matching
  // case that costs at most this share of the budget (or the cheapest, if none does), so a bigger budget
  // gets a bigger showcase case. RGB showcase cases differ a lot in size, glass and fans; others don't.
  style_case_budget_share: Partial<Record<StyleTag, number>>;
  // New builds buying a cooler get the best-cooling one (GamersNexus result, Cooler.thermals) that costs at
  // most the purpose's budget_share of the budget (hot_budget_share for CPUs of hot_cpu_tdp_w and up), and
  // still fits the case and the budget; otherwise the cheapest cooler that fits. Per purpose because
  // rendering and streaming load the CPU for long stretches, gaming much less. RGB and Showcase builds try
  // RGB coolers first, then liquid ones. CPUs that come with a cooler keep it.
  // New builds for these purposes use the CPU's integrated graphics (CPUs without them are skipped) below
  // card_from_budget_usd; from there they buy a graphics card costing at most card_budget_share of the
  // budget. Either way, when nothing fits, the other choice is tried. Purposes not listed always buy a card.
  integrated_graphics: Partial<Record<Purpose, { card_from_budget_usd: number; card_budget_share: number }>>;
  // A CPU bought for these purposes (new builds, and upgrades that replace the CPU) is at least as fast in
  // games (gaming_fps) as the fastest priced CPU costing at most this share of the budget, so a big budget
  // gets a fast gaming CPU even when the graphics card limits today's FPS (at 4K every CPU ties): for 1%
  // lows, CPU-heavy games and a later card upgrade. When no build fits with such a CPU, any CPU is allowed.
  cpu_floor_share: Partial<Record<Purpose, number>>;
  cooler: { hot_cpu_tdp_w: number; budget_share: Record<Purpose, number>; hot_budget_share: Record<Purpose, number> };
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
  obj<Omit<EngineConfig, "workloads" | "platforms">>({
    default_purpose: oneOf(PURPOSES),
    default_resolution: oneOf(["1080p", "1440p", "4k"]),
    min_gain_pct: num({ min: 0 }),
    imbalance_ratio: num({ min: 1 }),
    cpu_headroom: num({ min: 1 }),
    value_floor: num({ min: 0, max: 1 }),
    case_airflow_max_c: num({ min: 0 }),
    style_case_budget_share: record(STYLE_TAGS, num({ min: 0, max: 1 })),
    cpu_floor_share: record(PURPOSES, num({ min: 0, max: 1 })),
    integrated_graphics: record(PURPOSES, obj<{ card_from_budget_usd: number; card_budget_share: number }>({ card_from_budget_usd: num({ min: 0 }), card_budget_share: num({ min: 0, max: 1 }) })),
    cooler: obj<EngineConfig["cooler"]>({
      hot_cpu_tdp_w: num({ min: 0 }),
      budget_share: obj<Record<Purpose, number>>(Object.fromEntries(PURPOSES.map((p) => [p, num({ min: 0, max: 1 })])) as Shape<Record<Purpose, number>>),
      hot_budget_share: obj<Record<Purpose, number>>(Object.fromEntries(PURPOSES.map((p) => [p, num({ min: 0, max: 1 })])) as Shape<Record<Purpose, number>>),
    }),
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

assertValid(record(SOCKETS, obj<PlatformInfo>({ future_cpus: bool(), note: str() })), platforms, "config/platforms.json");

export const DEFAULT_ENGINE_CONFIG: EngineConfig = { ...general, workloads, platforms } as EngineConfig;
