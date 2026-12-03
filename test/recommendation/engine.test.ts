// M4 unit tests: behavior the scenarios (test/scenarios/) don't pin down. Config knobs, warnings,
// preferences, empty results and explanations.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fixtureCatalog } from "../../fixtures/catalog.ts";
import { newBuild1080p, upgrade5600x3060 } from "../../fixtures/requests.ts";
import { DEFAULT_ENGINE_CONFIG, explain, explainWarning, recommend } from "../../src/recommendation/index.ts";
import { memoryRule, memoryTargets, sizeTarget } from "../../src/recommendation/builds.ts";
import type { Catalog } from "../../src/types/catalog.ts";
import type { Reason, Recommendation } from "../../src/types/recommendation.ts";
import type { UserRequest } from "../../src/types/request.ts";

// The shipped config doesn't weigh ray tracing (no RT data in the real catalog yet); the fixture has RT
// scores, so tie-break tests weigh it the way gaming used to (10%).
const withRt = () => {
  const c = structuredClone(DEFAULT_ENGINE_CONFIG);
  c.workloads.gaming.weights.rt = 0.1;
  return c;
};

const catalog = (): Catalog => structuredClone(fixtureCatalog);
const partId = (r: Recommendation, component: string) => r.parts.find((p) => p.component === component)?.part_id;
const memoryGb = (r: Recommendation) => fixtureCatalog.memory.find((m) => m.id === partId(r, "memory"))!.capacity_gb;
const bestFit = (recs: Recommendation[]) => recs.find((r) => r.categories.includes("best_fit"))!;

describe("recommend", () => {
  it("returns nothing when no complete build fits the budget", () => {
    // The cheapest complete build with a GPU is about $850.
    assert.deepEqual(recommend({ ...newBuild1080p, budget_max_usd: 500 }, fixtureCatalog), []);
  });

  it("returns nothing when no upgrade clears min_gain_pct", () => {
    const top: UserRequest = {
      mode: "upgrade", purpose: "gaming", budget_max_usd: 600, resolution: "1440p",
      current_system: {
        cpu: { name: "Ryzen 7 9800X3D", lookup_id: null, candidate_id: "ryzen-7-9800x3d", specs: {} },
        gpu: { name: "RTX 5070 Ti", lookup_id: null, candidate_id: "rtx-5070-ti", specs: {} },
      },
    };
    assert.deepEqual(recommend(top, fixtureCatalog), []);
  });

  it("doesn't mutate its inputs", () => {
    const c = catalog();
    const r = structuredClone(upgrade5600x3060);
    recommend(r, c);
    assert.deepEqual(c, fixtureCatalog);
    assert.deepEqual(r, upgrade5600x3060);
  });

  it("buys the preferred memory size when it fits its share of the budget", () => {
    // The fixture's cheapest 32 GB kit is $69 (DDR4): well under 20% of $1,000.
    for (const r of recommend({ ...newBuild1080p, budget_max_usd: 1000 }, fixtureCatalog)) {
      assert.ok(memoryGb(r) >= 32);
      assert.ok(!r.warnings.some((w) => w.type === "memory_below_preferred"));
    }
  });

  it("drops to the minimum size when the preferred size costs too much of the budget, and says why", () => {
    // At a 5% share, a $69 32 GB DDR4 kit needs a $1,380 budget: $1,000 buys the 16 GB kit instead.
    const tight = { ...DEFAULT_ENGINE_CONFIG, memory: { min_gb: 16, tiers: { ...DEFAULT_ENGINE_CONFIG.memory.tiers, gaming: [{ gb: 32, max_budget_share: 0.05 }] } } };
    const best = bestFit(recommend({ ...newBuild1080p, budget_max_usd: 1000 }, fixtureCatalog, tight));
    assert.equal(memoryGb(best), 16);
    const w = best.warnings.find((x) => x.type === "memory_below_preferred");
    assert.deepEqual(w, { type: "memory_below_preferred", purpose: "gaming", capacity_gb: 16, preferred_gb: 32, preferred_price_usd: 69 });
    assert.match(explainWarning(w!), /16 GB of memory runs most games well\. 32 GB kits cost \$69/);
    // A bigger budget brings 32 GB back.
    for (const r of recommend({ ...newBuild1080p, budget_max_usd: 1500 }, fixtureCatalog, tight)) {
      if (fixtureCatalog.memory.find((m) => m.id === partId(r, "memory"))!.memory_type === "DDR4") assert.equal(memoryGb(r), 32);
    }
  });

  it("falls back to smaller memory only when no build fits the budget with the target size", () => {
    // 32 GB at any budget share. The cheapest fixture build is $902 with 16 GB and $922 with 32 GB.
    const always32 = { ...DEFAULT_ENGINE_CONFIG, memory: { min_gb: 16, tiers: { ...DEFAULT_ENGINE_CONFIG.memory.tiers, gaming: [{ gb: 32, max_budget_share: 1 }] } } };
    const tight = recommend({ ...newBuild1080p, budget_max_usd: 910 }, fixtureCatalog, always32);
    assert.ok(tight.length > 0, "a budget that only fits 16 GB still gets a build");
    for (const r of tight) {
      assert.equal(memoryGb(r), 16);
      assert.ok(r.warnings.some((w) => w.type === "memory_below_preferred"));
    }
    // Once any 32 GB build fits, every build gets 32 GB: a pricier GPU can't squeeze in by dropping to 16 GB.
    for (const r of recommend({ ...newBuild1080p, budget_max_usd: 1100 }, fixtureCatalog, always32)) assert.equal(memoryGb(r), 32);
  });

  describe("storage size", () => {
    // The fixture plus a $40 500 GB drive (1 TB drives: $64, $79, $89; 2 TB: $169).
    const withSmallDrive = (): Catalog => {
      const c = catalog();
      c.storage.push({ id: "test-500gb", name: "Test 500GB", manufacturer: "Test", interface: "NVMe", form_factor: "M.2-2280", capacity_gb: 500, pcie_gen: 4, read_mb_s: 3500, source: "test" });
      c.prices.push({ product_id: "test-500gb", price_usd: 40, retailer: "Test", condition: "new", last_checked: c.prices[0].last_checked, url: null, source: "test" });
      return c;
    };
    const driveGb = (c: Catalog, r: Recommendation) => c.storage.find((s) => s.id === partId(r, "storage"))!.capacity_gb;

    it("steps up by budget share: 500 GB, then 1 TB at 12%, 2 TB at 10%", () => {
      const c = withSmallDrive();
      const prices = new Map(c.prices.map((p) => [p.product_id, p]));
      const at = (budget: number) => sizeTarget(c.storage, prices, budget, DEFAULT_ENGINE_CONFIG.storage).gb;
      assert.deepEqual([at(500), at(534), at(1000), at(1690), at(5000)], [500, 1000, 1000, 2000, 2000]);
      for (const r of recommend({ ...newBuild1080p, budget_max_usd: 1700 }, c)) assert.equal(driveGb(c, r), 2000);
    });

    it("drops storage before memory when nothing fits, and says so", () => {
      // 1 TB at any share. Cheapest builds: $922 (32 GB + 1 TB), $898 (32 GB + 500 GB), $878 (16 GB + 500 GB).
      const c = withSmallDrive();
      const always1tb = { ...DEFAULT_ENGINE_CONFIG, storage: { min_gb: 500, tiers: [{ gb: 1000, max_budget_share: 1 }] } };
      const at = (budget: number) => recommend({ ...newBuild1080p, budget_max_usd: budget }, c, always1tb);
      const [mid] = at(900);
      assert.deepEqual([memoryGb(mid), driveGb(c, mid)], [32, 500], "storage gives way first");
      const w = mid.warnings.find((x) => x.type === "storage_below_preferred");
      assert.deepEqual(w, { type: "storage_below_preferred", purpose: "gaming", capacity_gb: 500, preferred_gb: 1000, preferred_price_usd: 64 });
      assert.match(explainWarning(w!), /A 500 GB drive holds the operating system and a few large games\. 1 TB drives cost \$64/);
      const [low] = at(880);
      assert.deepEqual([memoryGb(low), driveGb(c, low)], [16, 500], "then memory");
      for (const r of at(925)) assert.equal(driveGb(c, r), 1000);
    });
  });

  describe("box coolers", () => {
    // The fixture with its Ryzen 5 5600X shipping a cooler in the box.
    const boxed = (): Catalog => {
      const c = catalog();
      c.cpus.find((x) => x.id === "ryzen-5-5600x")!.bundled_cooler = true;
      return c;
    };

    it("buys no cooler for a new CPU that ships with one, and says so", () => {
      const c = boxed();
      const recs = recommend({ ...newBuild1080p, budget_max_usd: 1500 }, c);
      const with5600x = recs.filter((r) => partId(r, "cpu") === "ryzen-5-5600x");
      assert.ok(with5600x.length > 0);
      for (const r of with5600x) {
        assert.equal(partId(r, "cooler"), undefined);
        const reason = r.reasons.find((x) => x.type === "bundled_cooler");
        assert.deepEqual(reason, { type: "bundled_cooler", cpu_name: "AMD Ryzen 5 5600X" });
        assert.equal(explain(reason!), "Uses the cooler that comes in the box with the AMD Ryzen 5 5600X, so there's no cooler to buy.");
      }
      for (const r of recs.filter((x) => partId(x, "cpu") !== "ryzen-5-5600x")) assert.ok(partId(r, "cooler"), "other CPUs still get a cooler");
    });

    it("saves the cooler's price: the cheapest build gets cheaper", () => {
      const cheapest = (c: Catalog) => Math.min(...recommend({ ...newBuild1080p, budget_max_usd: 5000 }, c).map((r) => r.total_cost_usd));
      const plain = recommend({ ...newBuild1080p, budget_max_usd: 1000 }, catalog());
      const box = recommend({ ...newBuild1080p, budget_max_usd: 1000 }, boxed());
      assert.ok(Math.min(...box.map((r) => r.total_cost_usd)) < Math.min(...plain.map((r) => r.total_cost_usd)));
      assert.ok(cheapest(boxed()) <= cheapest(catalog()));
    });

    it("doesn't ask about the old cooler's socket when an upgrade's new CPU brings its own", () => {
      const c = boxed();
      const request: UserRequest = structuredClone(upgrade5600x3060);
      request.current_system!.cpu = { name: "AMD Ryzen 5 3600", lookup_id: null, candidate_id: null, specs: {} };
      delete request.current_system!.cooler;
      // Productivity, so a CPU swap is the upgrade (for gaming, an unmeasured CPU is assumed to keep up).
      const swaps = recommend({ ...request, purpose: "productivity", budget_max_usd: 1500 }, c).filter((r) => partId(r, "cpu") === "ryzen-5-5600x");
      assert.ok(swaps.length > 0);
      for (const r of swaps) assert.ok(!r.warnings.some((w) => w.type === "missing_info" && w.component === "cooler"));
    });
  });

  describe("platform longevity (config/platforms.json)", () => {
    const cpuSocket = (r: Recommendation) => fixtureCatalog.cpus.find((x) => x.id === partId(r, "cpu"))?.socket;

    it("says whether a new CPU's socket will get new CPUs, on every card that buys one", () => {
      const recs = recommend({ ...newBuild1080p, budget_max_usd: 5000 }, catalog());
      assert.ok(recs.length > 0);
      for (const r of recs) {
        const upgradeable = r.reasons.find((x) => x.type === "platform_upgradeable");
        const deadEnd = r.warnings.find((x) => x.type === "platform_dead_end");
        if (cpuSocket(r) === "AM5") {
          assert.deepEqual(upgradeable, { type: "platform_upgradeable", socket: "AM5" });
          assert.equal(deadEnd, undefined);
          assert.equal(explain(upgradeable!), "AM5 will get new CPUs, so you can upgrade the CPU later without a new motherboard or memory.");
        } else {
          assert.equal(upgradeable, undefined);
          assert.deepEqual(deadEnd, { type: "platform_dead_end", socket: cpuSocket(r) });
        }
      }
      assert.equal(
        explainWarning({ type: "platform_dead_end", socket: "AM4" }),
        "No new CPUs are planned for AM4, so a future CPU upgrade would also need a new motherboard and memory.",
      );
      assert.match(explainWarning({ type: "platform_dead_end", socket: "LGA1700" }), /^No new CPUs are planned for Intel LGA1700,/);
    });

    it("says nothing about the platform when an upgrade keeps the CPU", () => {
      for (const r of recommend({ ...upgrade5600x3060, budget_max_usd: 1500 }, catalog()).filter((x) => !partId(x, "cpu"))) {
        assert.ok(!r.reasons.some((x) => x.type === "platform_upgradeable"));
        assert.ok(!r.warnings.some((x) => x.type === "platform_dead_end"));
      }
    });

    it("tilts best fit towards an upgradeable socket, only as much as its weight", () => {
      // With every socket marked upgradeable the term is the same for all builds, so it can't change a pick.
      const allUpgradeable = { ...DEFAULT_ENGINE_CONFIG, platforms: { AM4: { future_cpus: true, note: "" }, AM5: { future_cpus: true, note: "" } } };
      const noTerm = { ...DEFAULT_ENGINE_CONFIG, workloads: { ...DEFAULT_ENGINE_CONFIG.workloads, gaming: { ...DEFAULT_ENGINE_CONFIG.workloads.gaming, weights: { ...DEFAULT_ENGINE_CONFIG.workloads.gaming.weights, platform: 0 } } } };
      const fit = (config: typeof DEFAULT_ENGINE_CONFIG) =>
        partId(recommend({ ...newBuild1080p, budget_max_usd: 1500 }, catalog(), config).find((r) => r.categories.includes("best_fit"))!, "cpu");
      assert.equal(fit(allUpgradeable), fit(noTerm));
    });
  });

  describe("case airflow (GamersNexus thermals)", () => {
    // Fixture prices: Corsair 4000D Airflow $94 (cheapest ATX case), Lian Li Lancool 216 $109.
    const withThermals = (): Catalog => {
      const c = catalog();
      const set = (id: string, cpu_c: number, gpu_c: number, rank: number) =>
        (c.cases.find((x) => x.id === id)!.thermals = { cpu_c, gpu_c, rank, of: 61, source: "test" });
      set("corsair-4000d-airflow", 52.9, 48.7, 51); // mean 50.8: doesn't cool well
      set("lian-li-lancool-216", 44.2, 42.9, 8); // mean 43.55: cools well
      return c;
    };
    const caseOf = (r: Recommendation) => partId(r, "case");

    it("buys the cheapest case that cools well, not just the cheapest case, and says so", () => {
      const plain = recommend({ ...newBuild1080p, budget_max_usd: 3000 }, catalog());
      assert.ok(plain.every((r) => caseOf(r) === "corsair-4000d-airflow"), "without thermals: the cheapest case");
      const recs = recommend({ ...newBuild1080p, budget_max_usd: 3000 }, withThermals());
      for (const r of recs) {
        assert.equal(caseOf(r), "lian-li-lancool-216");
        const reason = r.reasons.find((x) => x.type === "case_airflow");
        assert.deepEqual(reason, { type: "case_airflow", case_name: "Lian Li LANCOOL 216 RGB", rank: 8, of: 61 });
        assert.equal(explain(reason!), "The Lian Li LANCOOL 216 RGB keeps parts cool: #8 of 61 cases in GamersNexus's thermal tests at the same noise level.");
      }
    });

    it("falls back to any case when no good-airflow case fits", () => {
      // Small builds: the only Mini-ITX case has no GN data.
      const recs = recommend({ ...newBuild1080p, budget_max_usd: 3000, size_pref: "small" }, withThermals());
      assert.ok(recs.length > 0);
      for (const r of recs) {
        assert.equal(caseOf(r), "cooler-master-nr200p");
        assert.ok(!r.reasons.some((x) => x.type === "case_airflow"));
      }
    });

    it("gives a showcase build a bigger showcase case as the budget grows", () => {
      // Two showcase cases, tagged here: Lancool 216 ($109) and the North ($139). 4% of the budget is the allowance.
      const c = catalog();
      for (const id of ["lian-li-lancool-216", "fractal-design-north"]) c.cases.find((x) => x.id === id)!.style_tags.push("showcase");
      const caseAt = (budget: number) => recommend({ ...newBuild1080p, budget_max_usd: budget, style_pref: "showcase" }, c).map(caseOf);
      assert.deepEqual(new Set(caseAt(3000)), new Set(["lian-li-lancool-216"]), "$120 allowance: the $109 case");
      assert.deepEqual(new Set(caseAt(3600)), new Set(["fractal-design-north"]), "$144 allowance: the $139 case");
      assert.deepEqual(new Set(caseAt(2000)), new Set(["lian-li-lancool-216"]), "nothing within $80: the cheapest showcase case");
    });

    it("gives RGB builds RGB memory, and says so when it can't", () => {
      // Fixture RGB kits: 64 GB DDR5 ($229) and 16 GB DDR4 ($49).
      const recs = recommend({ ...newBuild1080p, budget_max_usd: 3000, style_pref: "rgb" }, catalog());
      assert.ok(recs.length > 0);
      for (const r of recs) {
        const kit = fixtureCatalog.memory.find((m) => m.id === partId(r, "memory"))!;
        const fallback = r.warnings.find((w) => w.type === "rgb_memory_unavailable");
        if (kit.rgb) {
          assert.ok(r.reasons.some((x) => x.type === "preference_match" && x.component === "memory"));
          assert.equal(fallback, undefined);
        } else {
          assert.deepEqual(fallback, { type: "rgb_memory_unavailable", memory_type: kit.memory_type });
          assert.equal(explainWarning(fallback!), `No RGB ${kit.memory_type} memory fits this build, so it uses plain memory.`);
        }
      }
      assert.ok(recs.some((r) => fixtureCatalog.memory.find((m) => m.id === partId(r, "memory"))!.rgb), "some build gets RGB memory");
      const plain = recommend({ ...newBuild1080p, budget_max_usd: 3000 }, catalog());
      assert.ok(plain.every((r) => !r.warnings.some((w) => w.type === "rgb_memory_unavailable")), "only for the RGB style");
    });

    it("warns when the case ships without fans", () => {
      const c = withThermals();
      c.cases.find((x) => x.id === "lian-li-lancool-216")!.fans_included = false;
      for (const r of recommend({ ...newBuild1080p, budget_max_usd: 3000 }, c)) {
        const w = r.warnings.find((x) => x.type === "case_no_fans");
        assert.deepEqual(w, { type: "case_no_fans", case_name: "Lian Li LANCOOL 216 RGB" });
        assert.equal(explainWarning(w!), "The Lian Li LANCOOL 216 RGB comes without fans. Buy case fans separately; they aren't in this total.");
      }
      assert.ok(recommend({ ...newBuild1080p, budget_max_usd: 3000 }, withThermals()).every((r) => !r.warnings.some((x) => x.type === "case_no_fans")));
    });

    it("puts the style preference ahead of airflow", () => {
      // "value" style: only the 4000D is tagged, so it's chosen despite its thermals.
      const recs = recommend({ ...newBuild1080p, budget_max_usd: 3000, style_pref: "value" }, withThermals());
      for (const r of recs) assert.equal(caseOf(r), "corsair-4000d-airflow");
    });
  });

  describe("cooler allowance (GamersNexus cooler results)", () => {
    // Fixture coolers: Hyper 212 $29, Peerless Assassin SE $35, Liquid Freezer III 360 $99 (needs a 360 mm
    // radiator mount). Allowance: 2.5% of the budget, 4% for CPUs of 120 W and up.
    const withCoolerData = (rgbHyper = false): Catalog => {
      const c = catalog();
      const set = (id: string, cpu_c: number, rank: number) => (c.coolers.find((x) => x.id === id)!.thermals = { cpu_c, rank, of: 23, source: "test" });
      set("cooler-master-hyper-212", 66.0, 21);
      set("thermalright-peerless-assassin-120-se", 63.4, 18);
      set("arctic-liquid-freezer-iii-360", 54.7, 6);
      c.coolers.find((x) => x.id === "cooler-master-hyper-212")!.rgb = rgbHyper;
      return c;
    };
    const coolerOf = (r: Recommendation) => partId(r, "cooler");
    const cpuTdp = (r: Recommendation) => fixtureCatalog.cpus.find((x) => x.id === partId(r, "cpu"))!.tdp_w!;

    it("buys the best-cooling cooler within the allowance, and says what it gains", () => {
      // $2,000: up to $50 (or $80 for a 120 W+ CPU): the Peerless Assassin, not the cheaper Hyper 212.
      for (const r of recommend({ ...newBuild1080p, budget_max_usd: 2000 }, withCoolerData())) {
        if (!coolerOf(r)) continue;
        assert.equal(coolerOf(r), "thermalright-peerless-assassin-120-se");
        const reason = r.reasons.find((x) => x.type === "cooler_upgrade");
        assert.deepEqual(reason, {
          type: "cooler_upgrade", cooler_name: "Thermalright Peerless Assassin 120 SE", rank: 18, of: 23,
          compared_to: { cooler_name: "Cooler Master Hyper 212 Black", delta_c: 2.6, extra_usd: 6 },
        });
        assert.equal(explain(reason!), "The Thermalright Peerless Assassin 120 SE keeps the CPU about 3 °C cooler than the Cooler Master Hyper 212 Black in GamersNexus's tests, for $6 more.");
      }
    });

    it("moves to liquid cooling as the budget grows, sooner for hot CPUs", () => {
      // $3,000: $75 for most CPUs, $120 for 120 W+ ones, which reaches the $99 liquid cooler.
      for (const r of recommend({ ...newBuild1080p, budget_max_usd: 3000 }, withCoolerData())) {
        if (!coolerOf(r)) continue;
        assert.equal(coolerOf(r), cpuTdp(r) >= 120 ? "arctic-liquid-freezer-iii-360" : "thermalright-peerless-assassin-120-se", partId(r, "cpu"));
      }
      // $4,000: $100 for every CPU.
      for (const r of recommend({ ...newBuild1080p, budget_max_usd: 4000 }, withCoolerData())) if (coolerOf(r)) assert.equal(coolerOf(r), "arctic-liquid-freezer-iii-360");
    });

    it("gives productivity a bigger allowance than gaming, and general use a smaller one", () => {
      // $3,000. Productivity: $105, or $150 for a 120 W+ CPU: both reach the $99 liquid cooler. General use:
      // $60, or $90: neither does. Gaming: $75 (a tower), or $120 (liquid) for a hot CPU.
      const builds = (purpose: UserRequest["purpose"]) => recommend({ ...newBuild1080p, purpose, budget_max_usd: 3000 }, withCoolerData()).filter((r) => coolerOf(r));
      assert.ok(builds("productivity").length && builds("productivity").every((r) => coolerOf(r) === "arctic-liquid-freezer-iii-360"));
      assert.ok(builds("general").length && builds("general").every((r) => coolerOf(r) !== "arctic-liquid-freezer-iii-360"));
      for (const r of builds("gaming")) assert.equal(coolerOf(r) === "arctic-liquid-freezer-iii-360", cpuTdp(r) >= 120, partId(r, "cpu"));
      assert.deepEqual(DEFAULT_ENGINE_CONFIG.cooler.budget_share, { gaming: 0.025, gaming_streaming: 0.03, productivity: 0.035, general: 0.02 });
      assert.deepEqual(DEFAULT_ENGINE_CONFIG.cooler.hot_budget_share, { gaming: 0.04, gaming_streaming: 0.04, productivity: 0.05, general: 0.03 });
    });

    it("takes a tower when the case can't mount the radiator", () => {
      // Small builds: the NR200P mounts 240/280 mm radiators only.
      for (const r of recommend({ ...newBuild1080p, budget_max_usd: 5000, size_pref: "small" }, withCoolerData())) {
        if (coolerOf(r)) assert.notEqual(coolerOf(r), "arctic-liquid-freezer-iii-360");
      }
    });

    it("prefers an RGB cooler for RGB builds, within the allowance", () => {
      const recs = recommend({ ...newBuild1080p, budget_max_usd: 2000, style_pref: "rgb" }, withCoolerData(true));
      for (const r of recs) {
        if (!coolerOf(r)) continue;
        assert.equal(coolerOf(r), "cooler-master-hyper-212", "lit, though the Peerless Assassin cools better");
        assert.ok(r.reasons.some((x) => x.type === "preference_match" && x.component === "cooler"));
      }
    });

    it("changes nothing without cooler results", () => {
      for (const r of recommend({ ...newBuild1080p, budget_max_usd: 5000 }, catalog())) {
        if (coolerOf(r)) assert.equal(coolerOf(r), "cooler-master-hyper-212", "the cheapest that fits");
        assert.ok(!r.reasons.some((x) => x.type === "cooler_upgrade"));
      }
    });
  });

  describe("CPU headroom and the best value floor (new builds)", () => {
    const withConfig = (patch: Partial<typeof DEFAULT_ENGINE_CONFIG>) => ({ ...DEFAULT_ENGINE_CONFIG, ...patch });
    const card = (recs: Recommendation[], category: string) => recs.find((r) => r.categories.includes(category as never))!;
    const cap = (r: Recommendation) => fixtureCatalog.cpus.find((x) => x.id === partId(r, "cpu"))!.perf.gaming_fps!;

    it("ranks on FPS with headroom but shows the real estimate", () => {
      // A huge margin makes the CPU's cap decide everything: top performance takes the fastest gaming CPU.
      const recs = recommend({ ...newBuild1080p, budget_max_usd: 5000 }, catalog(), withConfig({ cpu_headroom: 10 }));
      const fastest = Math.max(...fixtureCatalog.cpus.filter((x) => fixtureCatalog.prices.some((p) => p.product_id === x.id)).map((x) => x.perf.gaming_fps ?? 0));
      assert.equal(cap(card(recs, "performance")), fastest);
      for (const r of recs) {
        const g = r.perf_estimate.gaming!;
        assert.equal(g.fps, Math.min(g.cpu_cap_fps, g.gpu_cap_fps), "cards show the unadjusted estimate");
      }
    });

    it("keeps best value within value_floor of the top frame rate", () => {
      const at = (value_floor: number) => recommend({ ...newBuild1080p, budget_max_usd: 5000 }, catalog(), withConfig({ cpu_headroom: 1, value_floor }));
      const top = card(at(1), "performance").perf_estimate.gaming!.fps;
      assert.equal(card(at(1), "best_value").perf_estimate.gaming!.fps, top, "a floor of 1: value must match the top");
      for (const floor of [0, 0.85]) assert.ok(card(at(floor), "best_value").perf_estimate.gaming!.fps >= floor * top);
    });

    it("leaves upgrades alone", () => {
      const ids = (config: typeof DEFAULT_ENGINE_CONFIG) =>
        recommend({ ...upgrade5600x3060, budget_max_usd: 1500 }, catalog(), config).map((r) => r.parts.map((p) => p.part_id).join("+"));
      assert.deepEqual(ids(withConfig({ cpu_headroom: 10, value_floor: 1 })), ids(withConfig({ cpu_headroom: 1, value_floor: 0 })));
    });
  });

  it("top performance breaks FPS ties only on terms the purpose weighs", () => {
    // The RX 9070 XT and RTX 5070 Ti both reach the 5600X's cap here; with ray tracing weighed (the fixture
    // has RT scores; the real catalog doesn't yet, so the shipped config leaves it out), the 5070 Ti wins on
    // it. Without the cpu_gaming term no CPU is bought: single- and multi-thread scores aren't gaming terms.
    const noCpuTerm = withRt();
    noCpuTerm.workloads.gaming.weights.cpu_gaming = 0;
    const perf = recommend({ ...upgrade5600x3060, budget_max_usd: 1500 }, fixtureCatalog, noCpuTerm).find((r) => r.categories.includes("performance"))!;
    assert.deepEqual(perf.parts.map((p) => p.component), ["gpu"]);
    assert.equal(perf.parts[0].part_id, "rtx-5070-ti--asus-prime-oc");
    // With it (the shipped weight), the tie goes to a faster gaming CPU as well.
    const withCpu = recommend({ ...upgrade5600x3060, budget_max_usd: 1500 }, fixtureCatalog, withRt()).find((r) => r.categories.includes("performance"))!;
    const bought = fixtureCatalog.cpus.find((c) => c.id === withCpu.parts.find((p) => p.component === "cpu")?.part_id);
    assert.ok(bought && bought.perf.gaming_fps! > fixtureCatalog.cpus.find((c) => c.id === "ryzen-5-5600x")!.perf.gaming_fps!, "a faster gaming CPU");
  });

  it("works out the memory target per memory type", () => {
    const prices = new Map(fixtureCatalog.prices.map((p) => [p.product_id, p]));
    const t = memoryTargets(fixtureCatalog.memory, prices, 600, { min_gb: 16, tiers: [{ gb: 32, max_budget_share: 0.15 }] });
    // 15% of $600 = $90: the $69 DDR4 kit fits, the $109 DDR5 kit doesn't.
    assert.deepEqual(t.get("DDR4"), { gb: 32, preferred_price_usd: 69 });
    assert.deepEqual(t.get("DDR5"), { gb: 16, preferred_price_usd: 109 });
    assert.equal(memoryTargets(fixtureCatalog.memory, prices, Infinity, memoryRule(DEFAULT_ENGINE_CONFIG, "productivity")).get("DDR5")!.gb, 64, "no budget: the largest priced tier");
    assert.equal(memoryTargets(fixtureCatalog.memory, prices, Infinity, memoryRule(DEFAULT_ENGINE_CONFIG, "gaming")).get("DDR5")!.gb, 32, "gaming tops out at 32 GB");
  });

  it("steps up to larger tiers as the budget grows", () => {
    // Fixture DDR5: 32 GB at $109, 64 GB at $229. Tiers: 32 GB at 20%, 64 GB at 12%.
    const prices = new Map(fixtureCatalog.prices.map((p) => [p.product_id, p]));
    const rule = { min_gb: 16, tiers: [{ gb: 32, max_budget_share: 0.2 }, { gb: 64, max_budget_share: 0.12 }, { gb: 128, max_budget_share: 0.1 }] };
    const ddr5 = (budget: number) => memoryTargets(fixtureCatalog.memory, prices, budget, rule).get("DDR5")!.gb;
    assert.deepEqual([ddr5(500), ddr5(545), ddr5(1900), ddr5(1909), ddr5(1e6)], [16, 32, 32, 64, 64], "no 128 GB kit priced: 64 is the top");
  });

  it("sets memory tiers by purpose: gaming stays at 32 GB, productivity steps up", () => {
    const typeOf = (r: Recommendation) => fixtureCatalog.memory.find((m) => m.id === partId(r, "memory"))!.memory_type;
    for (const r of recommend({ mode: "new", purpose: "gaming", budget_max_usd: 10000, resolution: "4k" }, fixtureCatalog)) assert.equal(memoryGb(r), 32);
    // Productivity at $4,000: 64 GB at 20% fits the $229 DDR5 kit; DDR4 has no 64 GB kit, so it stays at 32 GB.
    const recs = recommend({ mode: "new", purpose: "productivity", budget_max_usd: 4000 }, fixtureCatalog);
    const prices = new Map(fixtureCatalog.prices.map((p) => [p.product_id, p]));
    assert.equal(memoryTargets(fixtureCatalog.memory, prices, 4000, memoryRule(DEFAULT_ENGINE_CONFIG, "productivity")).get("DDR5")!.gb, 64);
    assert.ok(recs.length > 0);
    for (const r of recs) assert.equal(memoryGb(r), typeOf(r) === "DDR5" ? 64 : 32, partId(r, "memory"));
  });

  it("penalizes unknown compatibility results by unknown_penalty", () => {
    // With the penalty, the verified 5600X + B550 build beats the cheaper i5-12400F on the
    // B760M, whose CPU list isn't curated. Without it, the cheaper build wins.
    assert.equal(partId(bestFit(recommend(newBuild1080p, fixtureCatalog)), "motherboard"), "msi-mag-b550-tomahawk");
    const noPenalty = recommend(newBuild1080p, fixtureCatalog, { ...DEFAULT_ENGINE_CONFIG, unknown_penalty: 0 });
    const best = bestFit(noPenalty);
    assert.equal(partId(best, "motherboard"), "msi-pro-b760m-a-ddr4");
    assert.ok(best.warnings.some((w) => w.type === "compatibility_unknown" && w.rule === "cpu_board_support"));
  });

  it("performance breaks FPS ties upward instead of by price", () => {
    // At 4K the RX 9070 XT and RTX 5070 Ti tie on FPS; with ray tracing weighed, performance takes the faster RT card.
    const recs = recommend({ mode: "new", purpose: "gaming", budget_max_usd: 2500, resolution: "4k" }, fixtureCatalog, withRt());
    const perf = recs.find((r) => r.categories.includes("performance"))!;
    assert.deepEqual(perf.categories, ["performance"]);
    assert.equal(partId(perf, "gpu"), "rtx-5070-ti--asus-prime-oc");
    assert.ok(perf.total_cost_usd > bestFit(recs).total_cost_usd);
  });

  it("prefers a case matching the style preference when one fits", () => {
    const best = bestFit(recommend({ ...newBuild1080p, style_pref: "rgb" }, fixtureCatalog));
    assert.equal(partId(best, "case"), "lian-li-lancool-216");
    assert.ok(best.reasons.some((r) => r.type === "preference_match" && r.preference === "style" && r.value === "rgb"));
  });

  it("keeps the current part when it fits, and replaces it when it doesn't", () => {
    // "general" ranks by single-thread, where the 9800X3D is the fastest CPU that has a board, so it's
    // the performance pick. Moving to AM5 replaces the board and the DDR4 kit; the RM850e and case stay.
    const recs = recommend({ ...upgrade5600x3060, purpose: "general", budget_max_usd: 1000 }, fixtureCatalog);
    const amd = recs.find((r) => r.categories.includes("performance"))!;
    assert.equal(partId(amd, "cpu"), "ryzen-7-9800x3d");
    assert.ok(partId(amd, "motherboard") && partId(amd, "memory"));
    assert.ok(!partId(amd, "psu") && !partId(amd, "case"));
    assert.equal(amd.parts.find((p) => p.component === "memory")!.replaces, "Corsair Vengeance LPX 32GB DDR4-3600");
  });
});

describe("warnings", () => {
  it("price_stale for prices older than stale_price_days before the newest", () => {
    const c = catalog();
    c.prices.find((p) => p.product_id === "arc-b580--limited-edition")!.last_checked = "2026-10-01";
    const best = bestFit(recommend(newBuild1080p, c));
    assert.equal(partId(best, "gpu"), "arc-b580--limited-edition");
    assert.ok(best.warnings.some((w) => w.type === "price_stale" && w.product_id === "arc-b580--limited-edition"));
    assert.ok(!bestFit(recommend(newBuild1080p, fixtureCatalog)).warnings.some((w) => w.type === "price_stale"));
  });

  it("imbalance when the CPU caps FPS well below the GPU", () => {
    const c = catalog();
    for (const cpu of c.cpus) cpu.perf.gaming_fps = 50; // B580 does 76 at 1080p: ratio 1.52
    const best = bestFit(recommend(newBuild1080p, c));
    assert.equal(best.perf_estimate.gaming?.limited_by, "cpu");
    assert.ok(best.warnings.some((w) => w.type === "imbalance" && w.limited_by === "cpu"));
  });

  it("over_preferred_budget above budget_preferred_usd", () => {
    const best = bestFit(recommend({ ...newBuild1080p, budget_preferred_usd: 900 }, fixtureCatalog));
    assert.ok(best.warnings.some((w) => w.type === "over_preferred_budget" && w.budget_preferred_usd === 900));
  });
});

describe("explain", () => {
  const samples: Reason[] = [
    { type: "performance_gain", component: "gpu", metric: "gaming_fps", old_value: 48, new_value: 74, percent_gain: 54.2 },
    { type: "price_performance", component: "gpu", metric: "gaming_fps", value: 76, price_usd: 329 },
    { type: "upgrade_value", component: "gpu", percent_gain: 39.6, cost_usd: 329 },
    { type: "platform_change", requires: ["motherboard", "memory"], cost_usd: 497 },
    { type: "keep_part", component: "cpu", part_name: "AMD Ryzen 5 5600X" },
    { type: "keep_part", component: "cpu", part_name: "AMD Ryzen 5 3600", becomes_limit: true },
    { type: "budget_fit", total_cost_usd: 1442, budget_max_usd: 2500 },
    { type: "preference_match", preference: "size", component: "case", value: "small" },
  ];

  it("has a sentence for every reason type", () => {
    assert.deepEqual(samples.map(explain), [
      "Upgrading the GPU raises estimated gaming FPS from 48 to 74 (+54.2%).",
      "The GPU delivers 76 gaming FPS for $329.",
      "+39.6% for $329: the most improvement per dollar.",
      "The new CPU also needs a new motherboard and memory, so the full upgrade costs $497.",
      "Your AMD Ryzen 5 5600X stays: it isn't what's holding this system back.",
      "Your AMD Ryzen 5 3600 stays. With this upgrade it becomes the limit on frame rate, so upgrading it later would add more.",
      "Uses $1,442 of your $2,500 budget.",
      "The case matches your size preference (small).",
    ]);
  });
});
