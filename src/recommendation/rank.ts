// Scoring and selection. Each candidate gets a weighted score (config/workload_weights.json) whose
// terms are normalized across the candidates, so 1 means "best of these". Then:
//   best_fit     highest score
//   best_value   most primary metric (new) or % gain (upgrade) per dollar; for new builds, only among
//                builds within config.value_floor of the best ranked primary metric
//   performance  highest primary metric within budget. Ties go to fewer unknown compatibility
//                results, then to higher secondary scores (the purpose's other weighted terms, so a
//                big gaming budget buys a faster RT or bigger-VRAM GPU even when FPS is capped, but no
//                CPU that only scores better on a benchmark the purpose doesn't weigh), then to price.
// New gaming builds are ranked on FPS with CPU headroom (config.cpu_headroom): the CPU's cap counts
// for less, so a CPU that barely keeps up with its GPU doesn't rank as if it fully did.
// Each unknown compatibility result costs a build config.unknown_penalty of its score and value.
// Remaining ties go to the cheaper build, then to the sorted part IDs, so results are deterministic.
import type { PartCategory } from "../types/common.ts";
import type { Cpu } from "../types/parts.ts";
import type { Reason, Recommendation, RecommendationCategory, RecommendedPart, Warning } from "../types/recommendation.ts";
import { coolsWell, cpuFloor, type Candidate, type Context, type Slot } from "./builds.ts";
import { TERMS, type Term } from "./config.ts";
import { gainPct, gamingEstimate, metric, perfEstimate, type System } from "./perf.ts";

export interface Scored {
  c: Candidate;
  system: System;
  primary: number; // shown on the card
  rank: number; // what ranking uses: primary, or FPS with CPU headroom for new gaming builds
  baseline: number | null; // the current system's primary metric (upgrades)
  gain: number | null; // upgrades only
  value: number;
  score: number;
  // Unweighted sum of the normalized terms, other than primary and value, that the purpose weighs.
  secondary: number;
  unknowns: number;
}

// Display order: performance first (CPU, GPU), then the platform (board, memory), storage, and the parts
// sized to the rest (PSU, case, cooler). My PC (src/build/sources.ts) uses the same order.
const ORDER: PartCategory[] = ["cpu", "gpu", "motherboard", "memory", "storage", "psu", "case", "cooler"];

// Whether new CPUs are coming for this socket (config/platforms.json).
const upgradeable = (ctx: Context, socket: string | undefined) =>
  !!socket && ctx.config.platforms[socket as keyof typeof ctx.config.platforms]?.future_cpus === true;

// New gaming builds: FPS as if the CPU's cap were config.cpu_headroom times lower. Upgrades keep the
// plain estimate, so "keep your CPU, replace the GPU" is judged on what it actually delivers.
function rankedPrimary(ctx: Context, system: System, primaryMetric: string, primary: number): number {
  if (ctx.mode !== "new" || primaryMetric !== "gaming_fps") return primary;
  const g = gamingEstimate(system, ctx.resolution);
  return g ? Math.min(g.gpu_cap_fps, g.cpu_cap_fps / ctx.config.cpu_headroom) : primary;
}

// Upgrades for gaming from a CPU with no gaming benchmark (or one not in the catalog): its FPS limit is
// unknown, so the estimates assume it keeps up with the graphics card. Without this, every build that
// keeps the CPU had no FPS and was dropped, so every card bought a new CPU, with no gain to check.
// Cards say so (cpu_fps_unknown).
export function cpuFpsAssumed(ctx: Context): boolean {
  return ctx.mode === "upgrade" && ctx.config.workloads[ctx.purpose].primary === "gaming_fps" && (ctx.current.cpu?.perf.gaming_fps ?? null) === null;
}
const ASSUMED_CPU_CAP_FPS = 1000; // above any GPU's FPS: the GPU sets the estimate
const assumedCpu = (cpu: Cpu | undefined): Cpu =>
  ({ ...(cpu ?? {}), perf: { single: null, multi: null, source: "", ...(cpu?.perf ?? {}), gaming_fps: ASSUMED_CPU_CAP_FPS } }) as Cpu;

export function score(ctx: Context, cands: Candidate[]): Scored[] {
  const { primary: primaryMetric, weights } = ctx.config.workloads[ctx.purpose];
  const assume = cpuFpsAssumed(ctx);
  const currentCpu = assume ? assumedCpu(ctx.current.cpu) : ctx.current.cpu;
  const baseline = ctx.mode === "upgrade" ? metric({ cpu: currentCpu, gpu: ctx.current.gpu }, primaryMetric, ctx.resolution) : null;

  const rows: (Omit<Scored, "score" | "secondary" | "unknowns"> & { raw: Record<Term, number> })[] = [];
  for (const c of cands) {
    // A kept CPU (no price) is the user's current one, with the assumed FPS limit when it has none.
    const system: System = { cpu: assume && !c.cpu?.price ? currentCpu : c.cpu?.part, gpu: c.gpuFamily };
    const primary = metric(system, primaryMetric, ctx.resolution);
    if (primary === null) continue;
    const gain = ctx.mode === "upgrade" ? gainPct(baseline, primary) : null;
    if (gain !== null && gain < ctx.config.min_gain_pct) continue;
    const rank = rankedPrimary(ctx, system, primaryMetric, primary);
    const value = (gain ?? rank) / c.cost_usd;
    const raw: Record<Term, number> = {
      primary: rank,
      value,
      rt: system.gpu?.perf.rt ?? 0,
      vram: system.gpu?.vram_gb ?? 0,
      single: system.cpu?.perf.single ?? 0,
      multi: system.cpu?.perf.multi ?? 0,
      gaming: gamingEstimate(system, ctx.resolution)?.fps ?? 0,
      // The CPU's own gaming limit (the real one: not the assumed limit of an unbenchmarked current CPU).
      cpu_gaming: c.cpu?.part.perf.gaming_fps ?? 0,
      // New builds only: in an upgrade, switching platforms just to be upgradeable later isn't worth paying for.
      platform: ctx.mode === "new" && upgradeable(ctx, system.cpu?.socket) ? 1 : 0,
    };
    rows.push({ c, system, primary, rank, baseline, gain, value, raw });
  }

  const max = Object.fromEntries(TERMS.map((t) => [t, Math.max(0, ...rows.map((r) => r.raw[t]))])) as Record<Term, number>;
  const norm = (raw: Record<Term, number>, t: Term) => (max[t] > 0 ? raw[t] / max[t] : 0);
  return rows.map(({ raw, ...r }) => {
    const unknowns = r.c.report.unknown.length;
    const trust = (1 - ctx.config.unknown_penalty) ** unknowns;
    return {
      ...r,
      value: r.value * trust,
      score: trust * TERMS.reduce((s, t) => s + (weights[t] ?? 0) * norm(raw, t), 0),
      secondary: TERMS.filter((t) => t !== "primary" && t !== "value" && (weights[t] ?? 0) > 0).reduce((s, t) => s + norm(raw, t), 0),
      unknowns,
    };
  });
}

type Compare = (a: Scored, b: Scored) => number;
const desc = (f: (s: Scored) => number): Compare => (a, b) => f(b) - f(a);
const tieBreak: Compare = (a, b) => a.c.cost_usd - b.c.cost_usd || (a.c.key < b.c.key ? -1 : a.c.key > b.c.key ? 1 : 0);
const by = (...cmps: Compare[]): Compare => (a, b) => {
  for (const cmp of cmps) {
    const d = cmp(a, b);
    if (d !== 0) return d;
  }
  return 0;
};

const PICKS: [RecommendationCategory, Compare][] = [
  ["best_fit", by(desc((s) => s.score), tieBreak)],
  ["best_value", by(desc((s) => s.value), desc((s) => s.rank), tieBreak)],
  ["performance", by(desc((s) => s.rank), (a, b) => a.unknowns - b.unknowns, desc((s) => s.secondary), tieBreak)],
];

// The winning build per category, merged when two categories pick the same build. valueFloor: best
// value only considers builds within this fraction of the best ranked primary metric (0: all builds).
export function select(scored: Scored[], valueFloor = 0): { s: Scored; categories: RecommendationCategory[] }[] {
  if (scored.length === 0) return [];
  const best = Math.max(...scored.map((s) => s.rank));
  const out: { s: Scored; categories: RecommendationCategory[] }[] = [];
  for (const [category, cmp] of PICKS) {
    const pool = category === "best_value" ? scored.filter((s) => s.rank >= valueFloor * best) : scored;
    const winner = [...pool].sort(cmp)[0];
    const existing = out.find((o) => o.s.c.key === winner.c.key);
    if (existing) existing.categories.push(category);
    else out.push({ s: winner, categories: [category] });
  }
  return out;
}

function bought(c: Candidate): [PartCategory, Slot<{ id: string }>][] {
  return ORDER.flatMap((k) => {
    const slot = c[k as keyof Candidate] as Slot<{ id: string }> | undefined;
    return slot?.price ? [[k, slot] as [PartCategory, Slot<{ id: string }>]] : [];
  });
}

export function toRecommendation(ctx: Context, s: Scored, categories: RecommendationCategory[]): Recommendation {
  const { c } = s;
  const { request } = ctx;
  const upgrade = ctx.mode === "upgrade";
  const buys = bought(c);
  const has = (k: PartCategory) => buys.some(([b]) => b === k);
  const current = request.current_system ?? {};
  const primaryMetric = ctx.config.workloads[ctx.purpose].primary;

  const parts: RecommendedPart[] = buys.map(([component, slot]) => {
    const kept = current[component as keyof typeof current];
    return {
      component,
      part_id: slot.part.id,
      price_usd: slot.price!.price_usd,
      retailer: slot.price!.retailer,
      last_checked: slot.price!.last_checked,
      replaces: upgrade && kept && !Array.isArray(kept) ? kept.name : null,
    };
  });

  const reasons: Reason[] = [];
  if (upgrade && s.gain !== null && s.baseline !== null) {
    const changedCpu = has("cpu") || has("motherboard");
    const component = has("gpu") && !changedCpu ? "gpu" : changedCpu && !has("gpu") ? "cpu" : "system";
    reasons.push({ type: "performance_gain", component, metric: primaryMetric, old_value: s.baseline, new_value: s.primary, percent_gain: s.gain });
  }
  if (upgrade && has("motherboard")) {
    const platform = buys.filter(([k]) => ["cpu", "motherboard", "memory", "cooler"].includes(k));
    reasons.push({
      type: "platform_change",
      requires: platform.map(([k]) => k).filter((k) => k !== "cpu"),
      cost_usd: platform.reduce((t, [, slot]) => t + slot.price!.price_usd, 0),
    });
  }
  // A kept part that ends up limiting gaming FPS is called out as such, not as "not the bottleneck".
  // Only when the purpose is judged on FPS: for productivity, the frame-rate limit isn't the point.
  const limitedBy = primaryMetric === "gaming_fps" ? gamingEstimate(s.system, ctx.resolution)?.limited_by : undefined;
  const keep = (component: "cpu" | "gpu", part_name: string) =>
    reasons.push({ type: "keep_part", component, part_name, ...(limitedBy === component ? { becomes_limit: true } : {}) });
  // With an assumed CPU limit we can't say whether the kept CPU holds the build back.
  if (upgrade && has("gpu") && !has("cpu") && current.cpu && !cpuFpsAssumed(ctx)) keep("cpu", current.cpu.name);
  if (upgrade && has("cpu") && !has("gpu") && current.gpu) keep("gpu", current.gpu.name);
  if (upgrade && s.gain !== null && categories.includes("best_value")) {
    const main = has("gpu") ? "gpu" : has("cpu") ? "cpu" : buys[0][0];
    reasons.push({ type: "upgrade_value", component: main, percent_gain: s.gain, cost_usd: c.cost_usd });
  }
  if (!upgrade) {
    const component = primaryMetric === "gaming_fps" || primaryMetric === "rt" ? "gpu" : "cpu";
    const slot = c[component];
    if (slot?.price) reasons.push({ type: "price_performance", component, metric: primaryMetric, value: s.primary, price_usd: slot.price.price_usd });
  }
  if (Number.isFinite(ctx.budget)) reasons.push({ type: "budget_fit", total_cost_usd: c.cost_usd, budget_max_usd: ctx.budget });
  if (c.cpu?.price && upgradeable(ctx, c.cpu.part.socket)) {
    reasons.push({ type: "platform_upgradeable", socket: c.cpu.part.socket });
  }
  if (c.cooler?.price && c.coolerUpgradedFrom && c.cooler.part.thermals) {
    const to = c.cooler.part, from = c.coolerUpgradedFrom.part;
    reasons.push({
      type: "cooler_upgrade", cooler_name: to.name, rank: to.thermals!.rank, of: to.thermals!.of,
      compared_to: from.thermals
        ? { cooler_name: from.name, delta_c: Math.round((from.thermals.cpu_c - to.thermals!.cpu_c) * 10) / 10, extra_usd: Math.round((c.cooler.price.price_usd - c.coolerUpgradedFrom.price!.price_usd) * 100) / 100 }
        : null,
    });
  }
  if (c.cooler?.price && request.style_pref === "rgb" && c.cooler.part.rgb === true) {
    reasons.push({ type: "preference_match", preference: "style", component: "cooler", value: "rgb" });
  }
  if (c.case?.price && coolsWell(c.case.part, ctx.config.case_airflow_max_c)) {
    const t = c.case.part.thermals!;
    reasons.push({ type: "case_airflow", case_name: c.case.part.name, rank: t.rank, of: t.of });
  }
  if (c.cpu?.price && c.cpu.part.bundled_cooler === true && !has("cooler") && (!upgrade || !current.cooler)) {
    reasons.push({ type: "bundled_cooler", cpu_name: c.cpu.part.name });
  }
  // The CPU floor bought more CPU than today's FPS needs: say why (only when the card is the limit, which
  // is when a cheaper CPU would have shown the same frame rate).
  const floor = cpuFloor(ctx);
  const est = gamingEstimate(s.system, ctx.resolution);
  if (floor && c.cpu?.price && est?.limited_by === "gpu" && (c.cpu.part.perf.gaming_fps ?? 0) >= floor.perf.gaming_fps!) {
    reasons.push({ type: "cpu_floor", cpu_name: c.cpu.part.name, budget_max_usd: ctx.budget });
  }
  const igpu = ctx.mode === "new" ? ctx.config.integrated_graphics[ctx.purpose] : undefined;
  if (igpu && !c.gpu && c.cpu?.price) {
    reasons.push({ type: "integrated_graphics", cpu_name: c.cpu.part.name, card_from_budget_usd: igpu.card_from_budget_usd });
  }
  if (c.case?.price && request.size_pref && request.size_pref !== "none" && c.case.part.size_class === request.size_pref) {
    reasons.push({ type: "preference_match", preference: "size", component: "case", value: request.size_pref });
  }
  if (c.case?.price && request.style_pref && request.style_pref !== "none" && c.case.part.style_tags.includes(request.style_pref)) {
    reasons.push({ type: "preference_match", preference: "style", component: "case", value: request.style_pref });
  }
  if (c.memory?.price && request.style_pref === "rgb" && c.memory.part.rgb === true) {
    reasons.push({ type: "preference_match", preference: "style", component: "memory", value: "rgb" });
  }

  return {
    categories,
    mode: ctx.mode,
    parts,
    total_cost_usd: c.cost_usd,
    perf_estimate: perfEstimate(s.system, ctx.resolution),
    gain_pct: upgrade ? s.gain : null,
    reasons,
    warnings: warnings(ctx, s, has),
  };
}

function warnings(ctx: Context, s: Scored, has: (k: PartCategory) => boolean): Warning[] {
  const { c } = s;
  const out: Warning[] = c.report.unknown.map((u) => ({ type: "compatibility_unknown", rule: u.rule, components: u.components }));

  // Upgrades assume an unknown current part is adequate, and ask for what would confirm it.
  if (ctx.mode === "upgrade") {
    const cur = ctx.current;
    const cpuChanged = has("cpu");
    if (!cur.cpu) out.push({ type: "missing_info", component: "cpu", field: "model" });
    if (!cur.gpu) out.push({ type: "missing_info", component: "gpu", field: "model" });
    if (!cur.motherboard && cpuChanged) out.push({ type: "missing_info", component: "motherboard", field: "socket" });
    // The old memory only matters when it's kept, and its type is only unknown when the board it sits in is
    // unknown or replaced: a kept board's memory type is the memory's (a B550 board means DDR4).
    const boardKnownAndKept = !!cur.motherboard && !has("motherboard");
    if (!cur.memory && !has("memory") && (has("motherboard") || (cpuChanged && !boardKnownAndKept))) {
      out.push({ type: "missing_info", component: "memory", field: "memory_type" });
    }
    // The old cooler only needs checking when the socket changes (a new board): on the same board it's
    // already mounted on that socket. A new CPU with a box cooler brings its own.
    const boxed = cpuChanged && c.cpu?.part.bundled_cooler === true;
    if (!cur.cooler && cpuChanged && has("motherboard") && !boxed && !has("cooler")) {
      out.push({ type: "missing_info", component: "cooler", field: "supported_sockets" });
    }
    if (!cur.psu && (cpuChanged || has("gpu"))) out.push({ type: "missing_info", component: "psu", field: "wattage_w" });
    if (!cur.case && (has("gpu") || has("motherboard"))) out.push({ type: "missing_info", component: "case", field: "max_gpu_length_mm" });
  }

  const gaming = gamingEstimate(s.system, ctx.resolution);
  if (gaming && gaming.limited_by === "cpu" && gaming.gpu_cap_fps / gaming.cpu_cap_fps >= ctx.config.imbalance_ratio) {
    out.push({ type: "imbalance", limited_by: "cpu" });
  }

  // New memory below the preferred size: say why (the rule in config.memory) and what 32 GB would cost.
  const kit = c.memory?.price ? c.memory.part : undefined;
  const recommended = ctx.config.memory.tiers[ctx.purpose][0].gb;
  if (kit && kit.capacity_gb < recommended) {
    const target = ctx.memory.get(kit.memory_type);
    out.push({ type: "memory_below_preferred", purpose: ctx.purpose, capacity_gb: kit.capacity_gb, preferred_gb: recommended, preferred_price_usd: target?.preferred_price_usd ?? null });
  }

  if (cpuFpsAssumed(ctx)) out.push({ type: "cpu_fps_unknown", cpu_name: ctx.request.current_system?.cpu?.name ?? null });

  // A style preference no matching case could meet (see candidates(): it's dropped only when no build fits).
  const style = ctx.request.style_pref;
  if (c.case?.price && style && style !== "none" && !c.case.part.style_tags.includes(style)) {
    out.push({ type: "style_unmet", style, case_name: c.case.part.name });
  }

  // A case that ships without fans needs some bought separately (not in the total).
  if (c.case?.price && c.case.part.fans_included === false) out.push({ type: "case_no_fans", case_name: c.case.part.name });
  // RGB asked for, but the memory bought isn't RGB (none of its type in stock, or over budget with it).
  if (c.memory?.price && ctx.request.style_pref === "rgb" && c.memory.part.rgb !== true) {
    out.push({ type: "rgb_memory_unavailable", memory_type: c.memory.part.memory_type });
  }

  // A new CPU on a socket with no CPUs coming: say so, so users can weigh it against the savings.
  if (c.cpu?.price && !upgradeable(ctx, c.cpu.part.socket)) {
    out.push({ type: "platform_dead_end", socket: c.cpu.part.socket });
  }

  const drive = c.storage?.price ? c.storage.part : undefined;
  if (drive && drive.capacity_gb < ctx.config.storage.tiers[0].gb) {
    out.push({ type: "storage_below_preferred", purpose: ctx.purpose, capacity_gb: drive.capacity_gb, preferred_gb: ctx.config.storage.tiers[0].gb, preferred_price_usd: ctx.storage.preferred_price_usd });
  }

  const preferred = ctx.request.budget_preferred_usd;
  if (preferred !== undefined && c.cost_usd > preferred) out.push({ type: "over_preferred_budget", total_cost_usd: c.cost_usd, budget_preferred_usd: preferred });

  // Staleness is measured against the newest price in the catalog, not the clock, so the same
  // snapshot always gives the same warnings.
  const newest = Math.max(...ctx.catalog.prices.map((p) => Date.parse(p.last_checked)));
  for (const [, slot] of bought(c)) {
    const age = (newest - Date.parse(slot.price!.last_checked)) / 86_400_000;
    if (age > ctx.config.stale_price_days) out.push({ type: "price_stale", product_id: slot.part.id, last_checked: slot.price!.last_checked });
  }
  return out;
}
