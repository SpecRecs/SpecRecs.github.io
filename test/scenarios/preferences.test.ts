// Preference × budget sweep on the published catalog (public/data/catalog/): every purpose, resolution,
// size and style across budget tiers from $600 to $10,000, plus upgrades from five typical PCs. Checks
// that the picks make sense, not exact parts, so it holds across price refreshes.
// Tests marked `todo` are known issues (they run and report, but don't fail the suite until fixed).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { DEFAULT_ENGINE_CONFIG, explainWarning, recommend } from "../../src/recommendation/index.ts";
import { parseSnapshot } from "../../src/pages/results/catalog.ts";
import { CATALOG_FILES } from "../../src/types/catalog.ts";
import type { Recommendation } from "../../src/types/recommendation.ts";
import type { CurrentSystem, Purpose, Resolution, SizePref, StylePref, UserRequest } from "../../src/types/request.ts";

const read = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");
const cat = parseSnapshot(Object.fromEntries(["manifest", ...CATALOG_FILES].map((f) => [f, JSON.parse(read(`public/data/catalog/${f}.json`))])));
const find = <T extends { id: string }>(list: T[], id: string | undefined) => list.find((x) => x.id === id);
const part = (r: Recommendation, c: string) => r.parts.find((p) => p.component === c)?.part_id;
const caseOf = (r: Recommendation) => find(cat.cases, part(r, "case"));
const memOf = (r: Recommendation) => find(cat.memory, part(r, "memory"));
const familyOf = (r: Recommendation) => find(cat.gpu_variants, part(r, "gpu"))?.family_id;

const PURPOSES: Purpose[] = ["gaming", "gaming_streaming", "general", "productivity"];
const BUDGETS = [600, 800, 1000, 1250, 1500, 2000, 2500, 3000, 4000, 5000, 7500, 10000];
const SIZES: SizePref[] = ["none", "small", "medium", "large"];
const STYLES: StylePref[] = ["none", "rgb", "showcase", "minimal", "value"];

interface Run { request: UserRequest; recs: Recommendation[]; label: string }
// The new-build grid: every size × style at 1440p gaming; size or style alone elsewhere. About 1,000 runs.
const newRuns: Run[] = [];
for (const purpose of PURPOSES) {
  const resolutions: (Resolution | undefined)[] = purpose.startsWith("gaming") ? ["1080p", "1440p", "4k"] : [undefined];
  for (const resolution of resolutions) for (const size_pref of SIZES) for (const style_pref of STYLES) {
    if (!(purpose === "gaming" && resolution === "1440p") && size_pref !== "none" && style_pref !== "none") continue;
    for (const budget_max_usd of BUDGETS) {
      const request: UserRequest = { mode: "new", purpose, budget_max_usd, size_pref, style_pref, ...(resolution ? { resolution } : {}) };
      newRuns.push({ request, recs: recommend(request, cat), label: `${purpose} ${resolution ?? ""} $${budget_max_usd} size=${size_pref} style=${style_pref}` });
    }
  }
}
const withRecs = newRuns.filter((r) => r.recs.length);
const fps = (r: Recommendation) => r.perf_estimate.gaming?.fps ?? 0;
const primary = (purpose: Purpose, r: Recommendation) =>
  purpose.startsWith("gaming") ? fps(r) : purpose === "productivity" ? r.perf_estimate.multi! : r.perf_estimate.single!;
const pick = (recs: Recommendation[], c: string) => recs.find((r) => r.categories.includes(c as never));

describe("preference sweep: new builds", () => {
  it("covers the grid", () => assert.ok(newRuns.length > 900 && withRecs.length > 700, `${newRuns.length} runs, ${withRecs.length} with builds`));

  it("stays within budget, adds up, and buys every part (general use may skip the GPU for integrated graphics)", () => {
    for (const { request, recs, label } of withRecs) for (const r of recs) {
      assert.ok(r.total_cost_usd <= request.budget_max_usd! + 0.005, `${label}: over budget`);
      assert.ok(Math.abs(r.parts.reduce((t, p) => t + (p.price_usd ?? 0), 0) - r.total_cost_usd) < 0.02, `${label}: total`);
      for (const c of ["cpu", "motherboard", "memory", "psu", "case", "storage"]) assert.ok(part(r, c), `${label}: no ${c}`);
      const igpu = request.purpose === "general" && find(cat.cpus, part(r, "cpu"))?.integrated_graphics === true;
      assert.ok(part(r, "gpu") || igpu, `${label}: no gpu`);
    }
  });

  it("gives every category exactly once", () => {
    for (const { recs, label } of withRecs) {
      const cats = recs.flatMap((r) => r.categories).sort();
      assert.deepEqual(cats, ["best_fit", "best_value", "performance"], label);
    }
  });

  it("finds builds from $1,000 for every purpose, size and resolution", () => {
    for (const { request, recs, label } of newRuns) {
      if (request.budget_max_usd! < 1000 || request.style_pref !== "none") continue;
      if (request.size_pref === "small" && request.budget_max_usd! < 1500) continue; // Mini-ITX parts cost more
      assert.ok(recs.length > 0, `${label}: nothing fits`);
    }
  });

  it("gets faster, never slower, as the budget grows", () => {
    const series = new Map<string, { b: number; p: number | null }[]>();
    for (const { request, recs } of newRuns) {
      const key = `${request.purpose} ${request.resolution} ${request.size_pref} ${request.style_pref}`;
      const perf = pick(recs, "performance");
      (series.get(key) ?? series.set(key, []).get(key)!).push({ b: request.budget_max_usd!, p: perf ? primary(request.purpose!, perf) : null });
    }
    // General use is judged on single-thread speed, but from card_from_budget_usd part of the budget goes
    // to a graphics card instead, so the CPU may step down once, at that switch.
    const cardFrom = DEFAULT_ENGINE_CONFIG.integrated_graphics.general!.card_from_budget_usd;
    for (const [key, rows] of series) for (let i = 1; i < rows.length; i++) {
      if (rows[i - 1].p === null) continue;
      if (key.startsWith("general ") && rows[i - 1].b < cardFrom && rows[i].b >= cardFrom) continue;
      assert.ok(rows[i].p !== null && rows[i].p! >= rows[i - 1].p!, `${key}: $${rows[i - 1].b} ${rows[i - 1].p} -> $${rows[i].b} ${rows[i].p}`);
    }
  });

  it("never makes best fit faster than top performance", () => {
    for (const { request, recs, label } of withRecs) {
      assert.ok(primary(request.purpose!, pick(recs, "best_fit")!) <= primary(request.purpose!, pick(recs, "performance")!), label);
    }
  });

  it("honors the case size, with a board that fits it", () => {
    for (const { request, recs, label } of withRecs) for (const r of recs) {
      if (request.size_pref === "none") continue;
      assert.equal(caseOf(r)!.size_class, request.size_pref, label);
      const board = find(cat.motherboards, part(r, "motherboard"))!;
      if (request.size_pref === "small") assert.equal(board.form_factor, "Mini-ITX", label);
      if (request.size_pref === "medium") assert.notEqual(board.form_factor, "ATX", label);
    }
  });

  it("holds a style for every build, or for none of them", () => {
    for (const { request, recs, label } of withRecs) {
      if (request.style_pref === "none") continue;
      const matched = recs.map((r) => caseOf(r)!.style_tags.includes(request.style_pref as never));
      assert.ok(matched.every((m) => m) || matched.every((m) => !m), `${label}: ${matched}`);
    }
  });

  it("holds a style whenever a matching case is in stock in the size asked for", () => {
    const inStock = new Set(cat.prices.map((p) => p.product_id));
    for (const { request, recs, label } of withRecs) {
      if (request.style_pref === "none" || request.budget_max_usd! < 1500) continue; // a matching case may not fit a tight budget
      const exists = cat.cases.some((c) => inStock.has(c.id) && c.style_tags.includes(request.style_pref as never) && (request.size_pref === "none" || c.size_class === request.size_pref));
      if (exists) for (const r of recs) assert.ok(caseOf(r)!.style_tags.includes(request.style_pref as never), `${label}: ${part(r, "case")}`);
    }
  });

  it("gives RGB builds RGB memory, or says why not", () => {
    for (const { request, recs, label } of withRecs) for (const r of recs) {
      if (request.style_pref !== "rgb") continue;
      assert.ok(memOf(r)!.rgb === true || r.warnings.some((w) => w.type === "rgb_memory_unavailable"), label);
    }
  });

  it("sizes memory and storage sensibly", () => {
    for (const { request, recs, label } of withRecs) for (const r of recs) {
      const gb = memOf(r)!.capacity_gb;
      assert.ok(gb >= 16, `${label}: ${gb} GB`);
      if (request.purpose === "gaming") assert.ok(gb <= 32, `${label}: gaming gains nothing past 32 GB`);
      const drive = find(cat.storage, part(r, "storage"))!;
      assert.ok(drive.capacity_gb >= 500, label);
      if (request.budget_max_usd! >= 2000) assert.ok(drive.capacity_gb >= 1000, `${label}: ${drive.capacity_gb} GB drive`);
    }
  });

  it("keeps best value close to the top frame rate (gaming)", () => {
    for (const { request, recs, label } of withRecs) {
      if (!request.purpose!.startsWith("gaming")) continue;
      // value_floor is on FPS ranked with CPU headroom (the CPU's limit counts cpu_headroom times lower), and
      // top performance has the best ranked FPS.
      const ranked = (r: Recommendation) => Math.min(r.perf_estimate.gaming!.gpu_cap_fps, r.perf_estimate.gaming!.cpu_cap_fps / DEFAULT_ENGINE_CONFIG.cpu_headroom);
      assert.ok(ranked(pick(recs, "best_value")!) >= DEFAULT_ENGINE_CONFIG.value_floor * ranked(pick(recs, "performance")!) - 1e-9, label);
    }
  });

  it("never says a CPU's platform is both upgradeable and a dead end", () => {
    for (const { recs, label } of withRecs) for (const r of recs) {
      assert.ok(!(r.reasons.some((x) => x.type === "platform_upgradeable") && r.warnings.some((x) => x.type === "platform_dead_end")), label);
    }
  });

  // A PSU within psu_tolerance (10%) of the estimate passes, so a 1,000 W unit covers a 120 W CPU with a
  // 5090 (1,001 W). Before that fix, the 5090 only came with 105 W CPUs such as the 5800X3D (186 of 206 FPS).
  it("pairs an RTX 5090 with a CPU that keeps up", () => {
    let seen = 0;
    for (const { request, recs, label } of withRecs) for (const r of recs) {
      if (familyOf(r) !== "rtx-5090" || !request.purpose!.startsWith("gaming")) continue;
      seen++;
      const g = r.perf_estimate.gaming!;
      assert.ok(g.cpu_cap_fps >= 0.95 * g.gpu_cap_fps, `${label}: ${part(r, "cpu")} ${g.cpu_cap_fps} vs ${g.gpu_cap_fps}`);
    }
    assert.ok(seen > 0, "some build has a 5090");
  });

  // ---- Known issues (2026-12-01): not planned for now ----

  // General use: integrated graphics below card_from_budget_usd, then a graphics card within
  // card_budget_share of the budget, the fastest that share buys, so the card grows with the budget.
  // The CPU floor (config.cpu_floor_share): a big gaming budget buys a fast gaming CPU even at 4K, where the
  // graphics card sets the frame rate and every CPU ties (a 5600X and 9600X won there before).
  it("gives big gaming budgets an X3D CPU at every resolution, and says why when the card is the limit", () => {
    let seen = 0;
    for (const { request, recs, label } of withRecs) {
      if (!request.purpose!.startsWith("gaming") || request.budget_max_usd! < 4000 || request.budget_max_usd! > 5000) continue;
      if (request.size_pref !== "none" || request.style_pref !== "none") continue;
      for (const r of recs) {
        seen++;
        assert.match(part(r, "cpu") ?? "", /x3d/, `${label}: ${part(r, "cpu")}`);
        if (r.perf_estimate.gaming?.limited_by === "gpu") assert.ok(r.reasons.some((x) => x.type === "cpu_floor"), `${label}: no cpu_floor reason`);
      }
    }
    assert.ok(seen > 0);
  });

  it("uses integrated graphics for general use, then a card that grows with the budget", () => {
    const rule = DEFAULT_ENGINE_CONFIG.integrated_graphics.general!;
    const cardFps = new Map<string, { b: number; fps: number }[]>();
    let integrated = 0, cards = 0;
    for (const { request, recs, label } of withRecs) {
      if (request.purpose !== "general") continue;
      const budget = request.budget_max_usd!;
      for (const r of recs) {
        const gpu = r.parts.find((p) => p.component === "gpu");
        if (budget < rule.card_from_budget_usd) {
          assert.ok(!gpu, `${label}: a card below $${rule.card_from_budget_usd}`);
          assert.equal(find(cat.cpus, part(r, "cpu"))?.integrated_graphics, true, `${label}: no display output`);
          assert.ok(r.reasons.some((x) => x.type === "integrated_graphics"), `${label}: the card doesn't say why there's no GPU`);
          integrated++;
        } else {
          assert.ok(gpu, `${label}: no card`);
          assert.ok(gpu.price_usd! <= rule.card_budget_share * budget + 0.005, `${label}: ${familyOf(r)} $${gpu.price_usd}`);
          cards++;
        }
      }
      const best = pick(recs, "best_fit");
      const key = `${request.resolution} ${request.size_pref} ${request.style_pref}`;
      if (best && budget >= rule.card_from_budget_usd) (cardFps.get(key) ?? cardFps.set(key, []).get(key)!).push({ b: budget, fps: best.perf_estimate.gaming?.fps ?? 0 });
    }
    assert.ok(integrated > 0 && cards > 0, `${integrated} integrated, ${cards} with a card`);
    for (const [key, rows] of cardFps) {
      for (let i = 1; i < rows.length; i++) assert.ok(rows[i].fps >= rows[i - 1].fps, `${key}: $${rows[i - 1].b} ${rows[i - 1].fps} FPS -> $${rows[i].b} ${rows[i].fps}`);
      if (rows.length > 2) assert.ok(rows.at(-1)!.fps > rows[0].fps, `${key}: the card never improves`);
    }
  });

});

describe("preference sweep: card wording", () => {
  it("words the memory and storage notes for the purpose", () => {
    let seen = 0;
    for (const { request, recs, label } of withRecs) for (const r of recs) {
      if (request.purpose!.startsWith("gaming")) continue;
      for (const w of r.warnings.filter((x) => x.type === "memory_below_preferred" || x.type === "storage_below_preferred")) {
        seen++;
        assert.doesNotMatch(explainWarning(w), /games/, `${label}: ${explainWarning(w)}`);
      }
    }
    assert.ok(seen > 0, "some general or productivity build has a note");
  });

  it("says when a style preference couldn't be met", () => {
    let seen = 0;
    for (const { request, recs, label } of withRecs) for (const r of recs) {
      if (request.style_pref === "none") continue;
      const matched = caseOf(r)!.style_tags.includes(request.style_pref as never);
      const w = r.warnings.find((x) => x.type === "style_unmet");
      if (matched) assert.equal(w, undefined, label);
      else {
        seen++;
        assert.deepEqual(w, { type: "style_unmet", style: request.style_pref, case_name: caseOf(r)!.name }, label);
      }
    }
    assert.ok(seen > 0, "e.g. Showcase with Small: no showcase Mini-ITX case");
  });
});

describe("preference sweep: upgrades", () => {
  const cur = (id: string) => ({ name: id, lookup_id: null, candidate_id: id, specs: {} });
  const PCS: Record<string, CurrentSystem> = {
    "Ryzen 5 3600 + RTX 3060": { cpu: cur("ryzen-5-3600"), gpu: cur("rtx-3060-12gb"), motherboard: cur("msi-mag-b550-tomahawk"), memory: cur("corsair-vengeance-lpx-16gb-ddr4-3200-cl16"), psu: cur("corsair-rm750e") },
    "Ryzen 5 5600X + RX 6700 XT": { cpu: cur("ryzen-5-5600x"), gpu: cur("rx-6700-xt"), motherboard: cur("msi-mag-b550-tomahawk"), memory: cur("corsair-vengeance-lpx-32gb-ddr4-3200-cl16"), psu: cur("corsair-rm750e") },
    "Core i5-12400F + RTX 3070": { cpu: cur("core-i5-12400f"), gpu: cur("rtx-3070"), motherboard: cur("msi-pro-b760m-a-wifi-ddr4"), memory: cur("corsair-vengeance-lpx-16gb-ddr4-3200-cl16"), psu: cur("msi-mag-a650bn") },
    // A CPU the catalog doesn't have, so no gaming benchmark.
    "Core i7-8700K + RTX 3070": { cpu: { name: "Intel Core i7-8700K", lookup_id: null, candidate_id: null, specs: {} }, gpu: cur("rtx-3070"), psu: cur("msi-mag-a650bn") },
    "Ryzen 7 7800X3D + RTX 4070": { cpu: cur("ryzen-7-7800x3d"), gpu: cur("rtx-4070"), motherboard: cur("asus-prime-b850-plus-wifi"), memory: cur("crucial-pro-32gb-ddr5-5600-cl46"), psu: cur("corsair-rm850e") },
    "Ryzen 5 3600 + RTX 2060 Super, nothing else known": { cpu: cur("ryzen-5-3600"), gpu: cur("rtx-2060-super") },
  };
  const runs: (Run & { pc: string })[] = [];
  for (const [pc, current_system] of Object.entries(PCS)) {
    for (const purpose of ["gaming", "productivity"] as Purpose[]) for (const resolution of (purpose === "gaming" ? ["1080p", "1440p", "4k"] : [undefined]) as (Resolution | undefined)[]) {
      for (const budget_max_usd of [300, 500, 700, 1000, 1500, 2500]) {
        const request: UserRequest = { mode: "upgrade", purpose, budget_max_usd, current_system: structuredClone(current_system), ...(resolution ? { resolution } : {}) };
        runs.push({ pc, request, recs: recommend(request, cat), label: `${pc} ${purpose} ${resolution ?? ""} $${budget_max_usd}` });
      }
    }
  }

  // The current PC's score for the purpose: null when its CPU or GPU has no benchmark (e.g. the 12400F's FPS).
  const baselineKnown = (request: UserRequest) => {
    const cpu = find(cat.cpus, request.current_system!.cpu?.candidate_id ?? undefined), gpu = find(cat.gpu_families, request.current_system!.gpu?.candidate_id ?? undefined);
    return request.purpose === "productivity" ? cpu?.perf.multi != null : cpu?.perf.gaming_fps != null && gpu?.perf[`r${request.resolution === "4k" ? "4k" : request.resolution === "1440p" ? "1440" : "1080"}_fps`] != null;
  };

  it("gains at least the minimum, within budget, and never rebuys a part already owned", () => {
    for (const { request, recs, label } of runs) for (const r of recs) {
      assert.ok(r.total_cost_usd <= request.budget_max_usd! + 0.005, `${label}: over budget`);
      const gain = r.reasons.find((x) => x.type === "performance_gain");
      if (baselineKnown(request)) assert.ok(gain && gain.type === "performance_gain" && gain.percent_gain! >= DEFAULT_ENGINE_CONFIG.min_gain_pct, `${label}: gain`);
      assert.notEqual(familyOf(r), request.current_system!.gpu?.candidate_id, `${label}: same GPU`);
      assert.notEqual(part(r, "cpu"), request.current_system!.cpu?.candidate_id, `${label}: same CPU`);
      assert.ok(!part(r, "case") && !part(r, "storage"), `${label}: an upgrade doesn't buy a case or drive`);
    }
  });

  // A current CPU without gaming benchmarks (the i7-8700K, not in the catalog): the estimates assume it keeps up with the GPU,
  // so the 15% minimum still applies, and every card says so. Before, every card swapped the CPU (a $245
  // i5-14600K the RTX 3070 limits anyway) with no gain shown.
  it("measures upgrades from a CPU without gaming benchmarks, and says what it assumed", () => {
    let seen = 0;
    for (const { request, recs, label } of runs) {
      if (baselineKnown(request) || request.purpose !== "gaming") continue;
      for (const r of recs) {
        seen++;
        const gain = r.reasons.find((x) => x.type === "performance_gain");
        assert.ok(gain && gain.type === "performance_gain" && gain.percent_gain! >= DEFAULT_ENGINE_CONFIG.min_gain_pct, `${label}: ${r.parts.map((p) => p.part_id)}`);
        assert.deepEqual(r.warnings.find((w) => w.type === "cpu_fps_unknown"), { type: "cpu_fps_unknown", cpu_name: request.current_system!.cpu!.name }, label);
        assert.ok(!r.reasons.some((x) => x.type === "keep_part" && x.component === "cpu"), `${label}: can't say the CPU isn't the limit`);
      }
      // A GPU upgrade is possible again, not just CPU swaps.
      if (request.budget_max_usd! >= 1000) assert.ok(recs.some((r) => part(r, "gpu") && !part(r, "cpu")), `${label}: no GPU-only upgrade`);
    }
    assert.ok(seen > 0);
  });

  it("upgrades the CPU for productivity, not just the GPU", () => {
    for (const { request, recs, label } of runs) for (const r of recs) {
      if (request.purpose === "productivity") assert.ok(part(r, "cpu"), `${label}: GPU only`);
    }
  });

  it("finds an upgrade for every PC by $1,000 for gaming", () => {
    for (const { request, recs, label } of runs) {
      if (request.purpose === "gaming" && request.budget_max_usd! >= 1000) assert.ok(recs.length > 0, `${label}: nothing`);
    }
  });

  it("gets faster, never slower, as the budget grows", () => {
    const series = new Map<string, number[]>();
    for (const { pc, request, recs } of runs) {
      const perf = pick(recs, "performance");
      const key = `${pc} ${request.purpose} ${request.resolution}`;
      (series.get(key) ?? series.set(key, []).get(key)!).push(perf ? primary(request.purpose!, perf) : -1);
    }
    for (const [key, ps] of series) for (let i = 1; i < ps.length; i++) assert.ok(ps[i] >= ps[i - 1], `${key}: ${ps}`);
  });
});

// Current parts My PC couldn't match to the catalog: a board, RAM kit or PSU from the search still carries
// its specs (socket, memory type, capacity, wattage), so the engine checks it like a catalog part, and only
// warns about what could actually change. My PC has no cooler card, so the cooler is always unknown.
describe("upgrades with current parts outside the catalog", () => {
  const cur = (id: string) => ({ name: id, lookup_id: null, candidate_id: id, specs: {} });
  // As matchCurrent passes on an unmatched search result (lookupSpecs).
  const ram = { name: "G.Skill Ripjaws V 16 GB", lookup_id: "x", candidate_id: null, specs: { memory_type: "DDR4" as const, capacity_gb: 16, speed_mt_s: 3600, module_count: 2 } };
  const board = { name: "Asus ROG STRIX B550-F GAMING", lookup_id: "x", candidate_id: null, specs: { socket: "AM4" as const, memory_type: "DDR4" as const, form_factor: "ATX" as const } };
  const missing = (r: Recommendation, component: string) => r.warnings.some((w) => w.type === "missing_info" && w.component === component);
  const run = (current_system: CurrentSystem) =>
    [700, 1000].flatMap((budget_max_usd) => recommend({ mode: "upgrade", purpose: "productivity", budget_max_usd, current_system }, cat));

  for (const [label, motherboard] of [["a catalog B550 board", cur("msi-mag-b550-tomahawk")], ["a B550 board outside the catalog", board]] as const) {
    it(`never keeps DDR4 in a DDR5 board, and keeps the drop-in CPU upgrade (${label}, RAM outside the catalog)`, () => {
      const recs = run({ cpu: cur("ryzen-5-3600"), gpu: cur("rtx-3060-12gb"), motherboard, memory: ram, psu: cur("corsair-rm750e") });
      const newBoard = recs.filter((r) => part(r, "motherboard"));
      assert.ok(newBoard.length > 0);
      for (const r of newBoard) {
        assert.ok(part(r, "memory"), `${part(r, "cpu")}: a DDR5 board needs new memory`);
        const boxed = cat.cpus.find((c) => c.id === part(r, "cpu"))?.bundled_cooler === true;
        assert.equal(missing(r, "cooler"), !boxed && !part(r, "cooler"), `${part(r, "cpu")}: a new socket needs the old cooler checked`);
      }
      const sameBoard = recs.filter((r) => part(r, "cpu") && !part(r, "motherboard"));
      assert.ok(sameBoard.length > 0, "a drop-in CPU upgrade");
      for (const r of sameBoard) {
        assert.ok(!missing(r, "memory") && !missing(r, "motherboard"), `${part(r, "cpu")}: board and memory are known`);
        assert.ok(!missing(r, "cooler"), `${part(r, "cpu")}: same socket, the cooler is already on it`);
      }
    });
  }

  it("still asks about the memory and board when neither is known", () => {
    const recs = run({ cpu: cur("ryzen-5-3600"), gpu: cur("rtx-3060-12gb") });
    const cpuOnly = recs.filter((r) => part(r, "cpu") && !part(r, "memory"));
    assert.ok(cpuOnly.length > 0);
    for (const r of cpuOnly) assert.ok(missing(r, "memory") && missing(r, "motherboard"), `${part(r, "cpu")}`);
  });
});

// A B450 board, no RAM entered (common: people know their board, not their kit). The memory must be the
// board's type, so a move to AM5 buys DDR5; and a big gaming budget buys a fast gaming CPU (the CPU floor
// applies to upgrades that replace the CPU), so best fit grows with the budget.
describe("upgrading a Ryzen 5 3600 + RTX 3060 on a B450 board (RAM not entered)", () => {
  const cur = (id: string) => ({ name: id, lookup_id: null, candidate_id: id, specs: {} });
  const b450 = { name: "MSI B450 TOMAHAWK", lookup_id: "x", candidate_id: null, specs: { socket: "AM4" as const, memory_type: "DDR4" as const, form_factor: "ATX" as const } };
  const run = (budget_max_usd: number) => recommend({ mode: "upgrade", purpose: "gaming", resolution: "1440p", budget_max_usd,
    current_system: { cpu: cur("ryzen-5-3600"), gpu: cur("rtx-3060-12gb"), motherboard: b450 } }, cat);

  it("never moves to a DDR5 board without buying DDR5", () => {
    for (const b of [2000, 3000, 4000, 6000]) for (const r of run(b)) {
      if (part(r, "motherboard")) assert.ok(part(r, "memory"), `$${b}: ${part(r, "cpu")} + ${part(r, "motherboard")} keeps DDR4`);
    }
  });

  it("buys a fast gaming CPU with a big budget, and best fit grows with it", () => {
    const fps = (b: number) => pick(run(b), "best_fit")!.perf_estimate.gaming!.fps;
    assert.ok(fps(4000) > fps(1500), `${fps(1500)} -> ${fps(4000)}`);
    for (const r of run(4000)) {
      const id = part(r, "cpu");
      if (id) assert.ok((cat.cpus.find((c) => c.id === id)!.perf.gaming_fps ?? 0) >= 181, `${id} is below the $4,000 CPU floor`);
    }
  });
});
