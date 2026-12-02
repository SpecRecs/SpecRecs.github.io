// M6: the results page's pure parts. Matching My PC parts to candidates, labels, and warning text.
// The page itself only renders recommend() output (docs/agent-plan.md §3).
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fixtureCatalog } from "../../fixtures/catalog.ts";
import { newBuild1080p, upgrade5600x3060 } from "../../fixtures/requests.ts";
import type { Build, Part } from "../../src/build/types.ts";
import { hasPerformanceData, lookupSpecs, matchCurrent } from "../../src/pages/results/current.ts";
import { answerChips, atLeast, catalogStats, cheapestBudget, fpsTier, presetHint, roundBudgetUp, discounts, emptyMessage, offerLinks, partNames, perGameFps, showBundleNote, systemParts } from "../../src/pages/results/view.ts";
import type { GameFps } from "../../src/types/catalog.ts";
import { readFileSync } from "node:fs";
import { validate } from "../../src/types/validate.ts";
import { gameFps as gameFpsCheck } from "../../src/types/validators.ts";
import { DEFAULT_ENGINE_CONFIG, explainWarning, recommend } from "../../src/recommendation/index.ts";
import type { Warning } from "../../src/types/recommendation.ts";

const part = (name: string, specs: Part["specs"] = []): Part => ({ id: "lookup-id", name, subtitle: "", specs });

// The 5600X + RTX 3060 scenario as the My PC page saves it: names and spec strings as the lookup
// catalog and its mappers (src/build/sources.ts) produce them, not the fixture names.
const myPc: Build = {
  cpu: [part("AMD Ryzen 5 5600X")],
  gpu: [part("NVIDIA GeForce RTX 3060 12 GB")],
  motherboard: [part("MSI MAG B550 TOMAHAWK")],
  ram: [part("Corsair Vengeance LPX 32 GB", [["Type", "DDR4"], ["Speed", "3,600 MT/s"], ["Total", "32 GB"]])],
  psu: [part("Corsair RM850e (2023)", [["Wattage", "850 W"]])],
  storage: [part("Samsung 990 Pro 2 TB")],
};

describe("matchCurrent", () => {
  it("matches lookup names to candidates", () => {
    const { system, unmatched } = matchCurrent(myPc, fixtureCatalog);
    assert.deepEqual(unmatched, []);
    assert.deepEqual(
      Object.fromEntries(Object.entries(system).map(([k, v]) => [k, Array.isArray(v) ? v.map((p) => p.candidate_id) : v.candidate_id])),
      {
        cpu: "ryzen-5-5600x", gpu: "rtx-3060-12gb", motherboard: "msi-mag-b550-tomahawk",
        memory: "corsair-vengeance-lpx-32gb-ddr4-3600", psu: "corsair-rm850e", storage: ["samsung-990-pro-2tb"],
      },
    );
    assert.equal(system.cpu?.name, "AMD Ryzen 5 5600X");
    assert.equal(system.cpu?.lookup_id, "lookup-id");
  });

  it("reproduces the upgrade scenario through the My PC page", () => {
    // The scenario also names a case, which the My PC page doesn't ask for yet, so drop it from both.
    const scenario = { ...upgrade5600x3060, current_system: { ...upgrade5600x3060.current_system, case: undefined } };
    const ids = (r: ReturnType<typeof recommend>) => r.map((x) => [x.categories, x.parts.map((p) => p.part_id), x.gain_pct]);
    const viaPage = recommend({ ...upgrade5600x3060, current_system: matchCurrent(myPc, fixtureCatalog).system }, fixtureCatalog);
    assert.ok(viaPage.length > 0);
    assert.deepEqual(ids(viaPage), ids(recommend(scenario, fixtureCatalog)));
  });

  it("matches a GPU by board-partner name to its family", () => {
    const { system } = matchCurrent({ gpu: [part("Sapphire Pulse Radeon RX 9060 XT 16GB")] }, fixtureCatalog);
    assert.equal(system.gpu?.candidate_id, "rx-9060-xt-16gb");
  });

  it("never matches a different model that shares a prefix", () => {
    const { system, unmatched } = matchCurrent({ cpu: [part("AMD Ryzen 5 5600X3D")], gpu: [part("NVIDIA GeForce RTX 5070 Ti SUPER")] }, fixtureCatalog);
    assert.equal(system.cpu?.candidate_id, null);
    assert.equal(system.gpu?.candidate_id, null);
    assert.deepEqual(unmatched, ["AMD Ryzen 5 5600X3D", "NVIDIA GeForce RTX 5070 Ti SUPER"]);
  });

  it("checks specs before matching memory and PSUs by name prefix", () => {
    const slow = matchCurrent({ ram: [part("Corsair Vengeance LPX 32 GB", [["Type", "DDR4"], ["Speed", "3,200 MT/s"]])] }, fixtureCatalog);
    assert.equal(slow.system.memory?.candidate_id, null);
    const smaller = matchCurrent({ psu: [part("Corsair RM850e", [["Wattage", "750 W"]])] }, fixtureCatalog);
    assert.equal(smaller.system.psu?.candidate_id, null);
  });

  it("leaves out categories the user didn't enter", () => {
    assert.deepEqual(matchCurrent({}, fixtureCatalog), { system: {}, matched: [], unmatched: [] });
    assert.deepEqual(Object.keys(matchCurrent({ cpu: [part("AMD Ryzen 5 5600X")], storage: [] }, fixtureCatalog).system), ["cpu"]);
  });
});

describe("view", () => {
  it("finds the discount behind a recommended part's price", () => {
    const base = { product_id: "ryzen-5-9600x", retailer: "Newegg", condition: "new", last_checked: "2026-11-30", url: null, source: "manual" } as const;
    const saleOf = discounts([
      { ...base, price_usd: 169, regular_price_usd: 219, discount_ends: "2026-12-05", promo_code: "BFF34" },
      { ...base, retailer: "Amazon", price_usd: 199 },
    ]);
    assert.deepEqual(saleOf({ part_id: "ryzen-5-9600x", retailer: "Newegg", price_usd: 169 }), { regular_price_usd: 219, discount_ends: "2026-12-05", promo_code: "BFF34" });
    assert.equal(saleOf({ part_id: "ryzen-5-9600x", retailer: "Amazon", price_usd: 199 }), undefined); // a regular price
  });

  it("names parts from a published snapshot, which also carries its manifest", () => {
    // The results page passes the whole Snapshot; the manifest once crashed the page ("not iterable").
    const snapshot = { ...fixtureCatalog, manifest: { version: "x", built_at: "2026-11-30", counts: {}, sources: [] } };
    assert.equal(partNames(snapshot as unknown as typeof fixtureCatalog)("arc-b580--limited-edition"), "Intel Arc B580 Limited Edition");
  });

  it("names every part, including GPU variants", () => {
    const nameOf = partNames(fixtureCatalog);
    assert.equal(nameOf("arc-b580--limited-edition"), "Intel Arc B580 Limited Edition");
    assert.equal(nameOf("corsair-rm850e"), "Corsair RM850e 850W 80+ Gold");
    assert.equal(nameOf("not-a-part"), "not-a-part");
  });

  it("explains an empty result by mode", () => {
    assert.match(emptyMessage({ mode: "new", budget_max_usd: 500 }, DEFAULT_ENGINE_CONFIG), /No complete build fits in \$500/);
    assert.match(emptyMessage({ mode: "upgrade", budget_max_usd: 600 }, DEFAULT_ENGINE_CONFIG), /at least 15% for \$600/);
    // A size with no case in stock: say so, rather than suggest a bigger budget. (The fixture has no Micro-ATX case.)
    assert.equal(emptyMessage({ mode: "new", budget_max_usd: 9000, size_pref: "medium" }, DEFAULT_ENGINE_CONFIG, fixtureCatalog),
      `We don't have a Micro-ATX case in stock right now. Choose another size, or "No preference", to see builds.`);
    assert.match(emptyMessage({ mode: "new", budget_max_usd: 500, size_pref: "small" }, DEFAULT_ENGINE_CONFIG, fixtureCatalog), /No complete build fits in \$500/);
  });
});

describe("explainWarning", () => {
  it("has a sentence for every warning type", () => {
    const samples: Warning[] = [
      { type: "missing_info", component: "psu", field: "wattage_w" },
      { type: "missing_info", component: "gpu", field: "model" },
      { type: "compatibility_unknown", rule: "cpu_board_support", components: ["cpu", "motherboard"] },
      { type: "imbalance", limited_by: "cpu" },
      { type: "over_preferred_budget", total_cost_usd: 972, budget_preferred_usd: 900 },
      { type: "price_stale", product_id: "arc-b580--limited-edition", last_checked: "2026-10-01" },
    ];
    assert.deepEqual(samples.map((w) => explainWarning(w, partNames(fixtureCatalog))), [
      "We don't know your power supply's wattage, so this assumes it works.",
      "We couldn't identify your GPU, so the gain over it can't be estimated.",
      "We couldn't confirm the motherboard supports this CPU: our data is missing a spec. Check the manufacturer's specs before buying.",
      "The CPU holds this build back: it caps FPS well below what the GPU can reach.",
      "Costs $972, more than your preferred $900.",
      "The Intel Arc B580 Limited Edition price was last checked Oct 1, 2026, so it may have changed.",
    ]);
  });
});

describe("per-game FPS", () => {
  const data: GameFps = {
    source: "test", gpu_test_system: "AMD Ryzen 7 9800X3D", cpu_test_system: "NVIDIA RTX 5090",
    games: [
      { name: "CPU-heavy", gpu: { "1440p": { settings: "1440p/Ultra", fps: [{ id: "rtx-5070", fps: 150 }] } }, cpu: { settings: "1080p/High", fps: [{ id: "ryzen-5-5600x", fps: 120.4 }] } },
      { name: "GPU-heavy", gpu: { "1440p": { settings: "1440p/Ultra | NO FSR/DLSS", fps: [{ id: "rtx-5070", fps: 60.6 }] } }, cpu: { settings: "1080p/High", fps: [{ id: "ryzen-5-5600x", fps: 200 }] } },
      { name: "No CPU chart", gpu: { "1440p": { settings: "1440p/High", fps: [{ id: "rtx-5070", fps: 90 }] } }, cpu: null },
      { name: "4K only", gpu: { "4k": { settings: "4K/Ultra", fps: [{ id: "rtx-5070", fps: 40 }] } }, cpu: null },
      { name: "Other GPU", gpu: { "1440p": { settings: "1440p/Ultra", fps: [{ id: "rtx-5090", fps: 300 }] } }, cpu: null },
    ],
  };

  it("takes the lower of the GPU and CPU result per game, and skips games the GPU wasn't tested in", () => {
    assert.deepEqual(perGameFps(data, "ryzen-5-5600x", "rtx-5070", "1440p"), [
      { game: "CPU-heavy", settings: "Ultra", fps: 120, limitedBy: "cpu", cpuMeasured: true },
      { game: "GPU-heavy", settings: "Ultra, NO FSR/DLSS", fps: 61, limitedBy: "gpu", cpuMeasured: true },
      { game: "No CPU chart", settings: "High", fps: 90, limitedBy: "gpu", cpuMeasured: false },
    ]);
  });

  it("shows GPU results alone for a CPU GN didn't test, and nothing without a GPU", () => {
    assert.deepEqual(perGameFps(data, "core-i5-14400f", "rtx-5070", "1440p").map((r) => [r.fps, r.cpuMeasured]), [[150, false], [61, false], [90, false]]);
    assert.deepEqual(perGameFps(data, "ryzen-5-5600x", null, "1440p"), []);
  });

  it("finds the build's CPU and GPU family from bought parts, else the current parts", () => {
    const [rec] = recommend(upgrade5600x3060, fixtureCatalog);
    const { cpu, gpu } = systemParts(rec, fixtureCatalog, upgrade5600x3060.current_system);
    const boughtGpu = rec.parts.find((p) => p.component === "gpu");
    const boughtCpu = rec.parts.find((p) => p.component === "cpu");
    assert.equal(gpu, boughtGpu ? fixtureCatalog.gpu_variants.find((v) => v.id === boughtGpu.part_id)!.family_id : upgrade5600x3060.current_system!.gpu!.candidate_id);
    assert.equal(cpu, boughtCpu ? boughtCpu.part_id : upgrade5600x3060.current_system!.cpu!.candidate_id);
  });

  it("the published game_fps.json is valid", () => {
    const published: unknown = JSON.parse(readFileSync(new URL("../../public/data/catalog/game_fps.json", import.meta.url), "utf8"));
    assert.deepEqual(validate(gameFpsCheck, published), []);
  });
});

describe("store links", () => {
  const price = (product_id: string, retailer: string, price_usd: number, url: string | null) =>
    ({ product_id, retailer, price_usd, url, condition: "new" as const, last_checked: "2026-12-01", source: "test" });
  const linkOf = offerLinks([
    price("cpu-a", "Amazon", 100, "https://pangoly.com/en/product/cpu-a"),
    price("cpu-a", "Newegg", 95, "https://www.newegg.com/p/cpu-a"),
    price("cpu-b", "Amazon", 50, null),
    price("cpu-c", "Amazon", 70, "javascript:alert(1)"),
  ]);

  it("links the exact offer, naming its site", () => {
    assert.deepEqual(linkOf({ part_id: "cpu-a", retailer: "Newegg", price_usd: 95 }), { url: "https://www.newegg.com/p/cpu-a", site: "newegg.com" });
  });
  it("falls back to any listing for the part, and skips missing or non-web links", () => {
    assert.equal(linkOf({ part_id: "cpu-a" })!.site, "pangoly.com");
    assert.equal(linkOf({ part_id: "cpu-b" }), undefined);
    assert.equal(linkOf({ part_id: "cpu-c" }), undefined);
  });
});

describe("catalog stats", () => {
  it("counts in-stock cards and CPUs separately from the models it can compare", () => {
    const priced = new Set(fixtureCatalog.prices.map((p) => p.product_id));
    const s = catalogStats(fixtureCatalog);
    assert.equal(s.gpuCards, fixtureCatalog.gpu_variants.filter((v) => priced.has(v.id)).length);
    assert.equal(s.cpus, fixtureCatalog.cpus.filter((c) => priced.has(c.id)).length);
    assert.equal(s.gpuModels, fixtureCatalog.gpu_families.length);
    assert.ok(s.gpuCards > 0 && s.gpuModels >= new Set(fixtureCatalog.gpu_variants.map((v) => v.family_id)).size);
    const noPrices = catalogStats({ ...fixtureCatalog, prices: [] });
    assert.deepEqual([noPrices.gpuCards, noPrices.cpus], [0, 0]);
  });
});

describe("atLeast", () => {
  it("rounds down and marks it, never overstating", () => {
    assert.deepEqual([atLeast(961), atLeast(2445), atLeast(2400), atLeast(65), atLeast(24)], ["960+", "2,400+", "2,400", "65", "24"]);
  });
});

describe("answers bar", () => {
  it("lists the answers in survey order, leaving out 'no preference'", () => {
    assert.deepEqual(answerChips({ mode: "new", purpose: "gaming", budget_max_usd: 2000, resolution: "1440p", size_pref: "none", style_pref: "rgb" }),
      ["New build", "Gaming", "1440p", "Up to $2,000", "RGB"]);
    assert.deepEqual(answerChips({ mode: "upgrade", purpose: "productivity", budget_max_usd: 800, budget_preferred_usd: 600 }),
      ["Upgrade my PC", "Productivity", "Around $600, up to $800"], "no resolution for productivity");
  });
});

describe("cheapest budget", () => {
  it("finds the smallest budget with a build, to $10", () => {
    const found = cheapestBudget({ ...newBuild1080p, budget_max_usd: 300 }, fixtureCatalog)!;
    assert.ok(found);
    assert.ok(recommend({ ...newBuild1080p, budget_max_usd: found.budget }, fixtureCatalog).length > 0);
    assert.equal(recommend({ ...newBuild1080p, budget_max_usd: found.budget - 10 }, fixtureCatalog).length, 0);
    assert.ok(found.total <= found.budget);
    assert.ok(recommend({ ...newBuild1080p, budget_max_usd: roundBudgetUp(found.total) }, fixtureCatalog).length > 0, "the offered budget works");
  });
  it("gives up past the ceiling", () => {
    assert.equal(cheapestBudget({ ...newBuild1080p, budget_max_usd: 100 }, { ...fixtureCatalog, prices: [] }), null);
  });
  it("rounds offered budgets up to $50", () => {
    assert.deepEqual([roundBudgetUp(988), roundBudgetUp(1000), roundBudgetUp(1001)], [1000, 1000, 1050]);
  });
});

describe("budget preset hints", () => {
  it("gives FPS to the nearest 10 for gaming, the CPU otherwise, and null when nothing fits", () => {
    assert.match(presetHint({ purpose: "gaming", resolution: "1080p" }, fixtureCatalog, 2000)!, /^About \d*0 FPS at 1080p$/);
    assert.match(presetHint({ purpose: "gaming" }, fixtureCatalog, 2000)!, /at 1440p$/, "1440p until resolution is answered");
    assert.ok(!/FPS/.test(presetHint({ purpose: "productivity" }, fixtureCatalog, 2000)!));
    assert.equal(presetHint({ purpose: "gaming" }, fixtureCatalog, 300), null);
  });
});

describe("performance data on My PC", () => {
  it("says whether a picked CPU or GPU can be compared", () => {
    assert.equal(hasPerformanceData("cpu", part("AMD Ryzen 5 5600X"), fixtureCatalog), true);
    assert.equal(hasPerformanceData("cpu", part("AMD Ryzen 7 2700"), fixtureCatalog), false);
    assert.equal(hasPerformanceData("gpu", part("NVIDIA GeForce RTX 3060 12 GB"), fixtureCatalog), true);
    assert.equal(hasPerformanceData("gpu", part("NVIDIA GeForce GTX 1080 Ti"), fixtureCatalog), false);
    assert.equal(hasPerformanceData("motherboard", part("MSI MAG B550 TOMAHAWK"), fixtureCatalog), null);
  });
});

describe("FPS bands", () => {
  it("labels frame rates in plain language at the usual thresholds", () => {
    assert.deepEqual([20, 30, 59, 60, 119, 120, 164, 165, 240].map((f) => fpsTier(f).label), [
      "Choppy (under 30)", "Playable (30+)", "Playable (30+)", "Smooth (60+)", "Smooth (60+)",
      "High refresh (120+)", "High refresh (120+)", "Competitive (165+)", "Competitive (165+)",
    ]);
  });
});

describe("bundle note", () => {
  it("shows for new builds, and for upgrades only when a card changes platform", () => {
    const newRecs = recommend({ ...newBuild1080p, budget_max_usd: 1500 }, fixtureCatalog);
    assert.ok(newRecs.length && showBundleNote(newBuild1080p, newRecs));
    assert.equal(showBundleNote(newBuild1080p, []), false, "nothing fits: no note");
    const gpuOnly = recommend({ ...upgrade5600x3060, budget_max_usd: 600 }, fixtureCatalog).filter((r) => !r.parts.some((p) => p.component === "motherboard"));
    assert.ok(gpuOnly.length);
    assert.equal(showBundleNote(upgrade5600x3060, gpuOnly), false, "GPU-only upgrades have nothing to bundle");
    const platform = recommend({ ...upgrade5600x3060, purpose: "general", budget_max_usd: 1000 }, fixtureCatalog);
    assert.ok(platform.some((r) => r.parts.some((p) => p.component === "motherboard")));
    assert.equal(showBundleNote(upgrade5600x3060, platform), true);
  });
});

describe("specs for current parts outside the catalog", () => {
  const p = (name: string, specs: [string, string][]): Part => ({ id: "x", name, subtitle: "", specs });
  it("reads a board's socket and form factor, and works out its memory type", () => {
    assert.deepEqual(lookupSpecs("motherboard", p("Asus ROG STRIX B550-F GAMING", [["Socket", "AM4"], ["Form factor", "ATX"], ["Memory slots", "4"], ["Max memory", "128 GB"]])),
      { socket: "AM4", memory_type: "DDR4", form_factor: "ATX", memory_slots: 4, max_memory_gb: 128 });
    assert.equal(lookupSpecs("motherboard", p("MSI PRO B760M-A DDR4", [["Socket", "LGA1700"], ["Form factor", "Micro ATX"]])).memory_type, "DDR4");
    assert.equal(lookupSpecs("motherboard", p("MSI PRO B760M-A WIFI", [["Socket", "LGA1700"], ["Form factor", "Micro ATX"]])).form_factor, "Micro-ATX");
    assert.deepEqual(lookupSpecs("motherboard", p("Asus Z390-A", [["Socket", "LGA1151"]])), {}, "a socket the engine doesn't know");
  });
  it("reads a RAM kit's type and size (search results and manual entries), and a PSU's wattage", () => {
    assert.deepEqual(lookupSpecs("memory", p("G.Skill Ripjaws V 16 GB", [["Type", "DDR4"], ["Speed", "3,600 MT/s"], ["Kit", "2x8 GB"], ["Total", "16 GB"]])),
      { memory_type: "DDR4", capacity_gb: 16, speed_mt_s: 3600, module_count: 2 });
    assert.equal(lookupSpecs("memory", p("My RAM", [["Type", "DDR5"], ["Capacity", "32 GB"]])).capacity_gb, 32);
    assert.deepEqual(lookupSpecs("memory", p("Old kit", [["Type", "DDR3"]])), {});
    assert.deepEqual(lookupSpecs("psu", p("EVGA SuperNOVA 650 G5", [["Wattage", "650 W"]])), { wattage_w: 650 });
  });
  it("only fills specs for parts that didn't match the catalog", () => {
    const m = matchCurrent({ ram: [p("G.Skill Ripjaws V 16 GB", [["Type", "DDR4"], ["Total", "16 GB"]])] }, fixtureCatalog);
    assert.equal(m.system.memory?.candidate_id, null);
    assert.equal(m.system.memory?.specs.memory_type, "DDR4");
  });
});
