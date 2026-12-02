// The M4 contract: recommend(request, snapshot) -> Recommendation[], and explain(reason) -> string.
// The frontend only renders these; it never computes scores (docs/agent-plan.md §3).
import type { MemoryType, Id, IsoDate, PartCategory, Socket } from "./common.ts";
import type { RuleId } from "./compatibility.ts";
import type { Mode, Purpose, Resolution, StylePref } from "./request.ts";

export type RecommendationCategory = "best_fit" | "best_value" | "performance";

// A part to buy. A GPU's part_id is a GpuVariant ID.
export interface RecommendedPart {
  component: PartCategory;
  part_id: Id;
  price_usd: number;
  retailer: string;
  last_checked: IsoDate;
  // Upgrades only: the current part's name, when this replaces one.
  replaces: string | null;
}

export type PerfMetric = "gaming_fps" | "single" | "multi" | "rt";

export interface GamingEstimate {
  resolution: Resolution;
  // min(cpu_cap_fps, gpu_cap_fps). No bottleneck percentage is derived from these.
  fps: number;
  cpu_cap_fps: number;
  gpu_cap_fps: number;
  limited_by: "cpu" | "gpu";
}

export interface PerfEstimate {
  gaming: GamingEstimate | null; // null for non-gaming purposes or missing scores
  single: number | null; // index
  multi: number | null; // index
}

export type Reason =
  | { type: "performance_gain"; component: PartCategory | "system"; metric: PerfMetric; old_value: number; new_value: number; percent_gain: number }
  | { type: "price_performance"; component: PartCategory; metric: PerfMetric; value: number; price_usd: number }
  | { type: "upgrade_value"; component: PartCategory; percent_gain: number; cost_usd: number }
  // A CPU change that needs a new board and/or memory; cost_usd is the full cascading cost.
  | { type: "platform_change"; requires: PartCategory[]; cost_usd: number }
  // becomes_limit: after the upgrade, this kept part is what limits gaming FPS.
  | { type: "keep_part"; component: PartCategory; part_name: string; becomes_limit?: boolean }
  | { type: "budget_fit"; total_cost_usd: number; budget_max_usd: number }
  | { type: "preference_match"; preference: "size" | "style"; component: PartCategory; value: string }
  // The build uses the cooler that ships with its new CPU instead of buying one.
  | { type: "bundled_cooler"; cpu_name: string }
  // A new general-use build with no graphics card: the CPU's integrated graphics drive the display
  // (config.integrated_graphics). card_from_budget_usd: the budget from which builds add a card.
  | { type: "integrated_graphics"; cpu_name: string; card_from_budget_usd: number }
  // A new gaming build under the CPU floor (config.cpu_floor_share) whose CPU is faster than today's FPS
  // needs (the graphics card limits it).
  | { type: "cpu_floor"; cpu_name: string; budget_max_usd: number }
  // The cooler allowance (config.cooler) bought a better cooler than the cheapest that fits: how much cooler
  // it keeps the CPU than that one (null when GN didn't test it), and the extra cost.
  | { type: "cooler_upgrade"; cooler_name: string; rank: number; of: number; compared_to: { cooler_name: string; delta_c: number; extra_usd: number } | null }
  // The case is among the best-cooling in GamersNexus's tests (config.case_airflow_max_c).
  | { type: "case_airflow"; case_name: string; rank: number; of: number }
  // The new CPU's socket will get new CPUs (config/platforms.json): it can be upgraded in place later.
  | { type: "platform_upgradeable"; socket: Socket };

export type ReasonType = Reason["type"];

export type Warning =
  // The engine needs a field the user didn't give, e.g. { component: "psu", field: "wattage_w" }.
  | { type: "missing_info"; component: PartCategory; field: string }
  | { type: "compatibility_unknown"; rule: RuleId; components: PartCategory[] }
  | { type: "imbalance"; limited_by: "cpu" | "gpu" }
  | { type: "over_preferred_budget"; total_cost_usd: number; budget_preferred_usd: number }
  | { type: "price_stale"; product_id: Id; last_checked: IsoDate }
  // New memory below the preferred size because that size costs more than its share of the budget
  // (EngineConfig.memory). preferred_price_usd: the cheapest kit at the preferred size, if any is priced.
  | { type: "memory_below_preferred"; purpose: Purpose; capacity_gb: number; preferred_gb: number; preferred_price_usd: number | null }
  // The same for the new build's drive (EngineConfig.storage).
  | { type: "storage_below_preferred"; purpose: Purpose; capacity_gb: number; preferred_gb: number; preferred_price_usd: number | null }
  // The new CPU's socket gets no new CPUs: a later CPU upgrade also needs a new board and memory.
  | { type: "platform_dead_end"; socket: Socket }
  // The case ships without fans (Case.fans_included false).
  | { type: "case_no_fans"; case_name: string }
  // The RGB style was asked for, but this build's memory isn't RGB.
  | { type: "rgb_memory_unavailable"; memory_type: MemoryType }
  // An upgrade from a CPU with no gaming benchmark: estimates assume it keeps up with the GPU.
  | { type: "cpu_fps_unknown"; cpu_name: string | null }
  // No case in the style asked for fits, so the build uses another (style: the preference).
  | { type: "style_unmet"; style: Exclude<StylePref, "none">; case_name: string };

// recommend() returns only distinct builds (1-3). A build that wins several categories is returned
// once, with every category it won, in best_fit, best_value, performance order.
export interface Recommendation {
  categories: RecommendationCategory[];
  mode: Mode;
  parts: RecommendedPart[];
  total_cost_usd: number;
  perf_estimate: PerfEstimate;
  // Upgrades: gain over the current system on the request's main metric. null for new builds.
  gain_pct: number | null;
  // At least one per recommendation.
  reasons: Reason[];
  // Includes compatibility_unknown for every rule that came back "unknown": such parts are allowed,
  // but flagged.
  warnings: Warning[];
}
