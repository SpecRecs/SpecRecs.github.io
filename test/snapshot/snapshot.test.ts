// M5 snapshot build: the gate (docs/agent-plan.md §6: "a bad input is blocked by the gate in a test")
// and the snapshot published in public/data/catalog/, which the results page loads.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { fixtureCatalog } from "../../fixtures/catalog.ts";
import { buildSnapshot, mergePrices, readPricesCsv, type Inputs } from "../../pipeline/snapshot/snapshot.ts";
import { parseSnapshot } from "../../src/pages/results/catalog.ts";
import { cheapestBudget } from "../../src/pages/results/view.ts";
import { recommend } from "../../src/recommendation/index.ts";
import { CATALOG_FILES, type Snapshot } from "../../src/types/catalog.ts";
import type { UserRequest } from "../../src/types/request.ts";

const read = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");
const { prices, ...parts } = structuredClone(fixtureCatalog);
const base: Inputs = { parts, prices, previous: null, builtAt: "2026-11-30" };
const published = (): Snapshot => buildSnapshot(base).snapshot!;

describe("buildSnapshot gate", () => {
  it("publishes good input with a manifest", () => {
    const { snapshot, report } = buildSnapshot(base);
    assert.ok(report.ok && snapshot);
    assert.equal(snapshot.manifest.built_at, "2026-11-30");
    assert.equal(snapshot.manifest.counts.prices, prices.length);
    assert.match(snapshot.manifest.version, /^[0-9a-f]{12}$/);
    assert.deepEqual(report.unpriced, ["rx-9070-xt--sapphire-pulse"]); // the fixture's missing_price edge case
  });

  it("refuses an empty price file", () => {
    const { snapshot, report } = buildSnapshot({ ...base, prices: readPricesCsv("product_id,price_usd,retailer,condition,last_checked,url,in_stock,source\n").prices });
    assert.equal(snapshot, null);
    assert.ok(report.problems.includes("prices is empty"));
  });

  it("refuses a price for a part that doesn't exist, even with --force", () => {
    const bad = [...prices, { ...prices[0], product_id: "not-a-part" }];
    const { snapshot, report } = buildSnapshot({ ...base, prices: bad, force: true });
    assert.equal(snapshot, null);
    assert.ok(report.problems.some((p) => p.includes("not-a-part")));
  });

  it("refuses a big drop in records, unless forced", () => {
    const cases = parts.cases.slice(0, 2);
    const dropped = new Set(parts.cases.slice(2).map((c) => c.id));
    const fewer = { ...base, parts: { ...parts, cases }, prices: prices.filter((p) => !dropped.has(p.product_id)), previous: published() };
    const refused = buildSnapshot(fewer);
    assert.equal(refused.snapshot, null);
    assert.ok(refused.report.problems.some((p) => p.startsWith("cases: 4 -> 2")));
    const forced = buildSnapshot({ ...fewer, force: true });
    assert.ok(forced.snapshot && forced.report.forced.length === 1);
  });

  it("refuses a price that moves past max_price_change, and reports smaller moves", () => {
    const moved = prices.map((p) => (p.product_id === "ryzen-5-5600x" ? { ...p, price_usd: 400 } : p.product_id === "corsair-cx450" ? { ...p, price_usd: 59 } : p));
    const { snapshot, report } = buildSnapshot({ ...base, prices: moved, previous: published() });
    assert.equal(snapshot, null);
    assert.ok(report.problems.some((p) => p.startsWith("ryzen-5-5600x: $129 -> $400")));
    assert.deepEqual(report.moves.map((m) => m.product_id), ["ryzen-5-5600x", "corsair-cx450"]);
  });

  it("refuses a discount that has already ended, unless forced, and one that isn't cheaper", () => {
    const sale = (ends: string, regular = prices[0].price_usd + 50) =>
      prices.map((p, i) => (i === 0 ? { ...p, regular_price_usd: regular, discount_ends: ends } : p));
    assert.ok(buildSnapshot({ ...base, prices: sale("2026-11-30") }).snapshot); // ends today: still valid
    const ended = buildSnapshot({ ...base, prices: sale("2026-11-29") });
    assert.equal(ended.snapshot, null);
    assert.ok(ended.report.problems.some((p) => p.includes("discount ended 2026-11-29")));
    assert.ok(buildSnapshot({ ...base, prices: sale("2026-11-29"), force: true }).snapshot);
    const notCheaper = buildSnapshot({ ...base, prices: sale("2026-12-05", prices[0].price_usd), force: true });
    assert.ok(notCheaper.report.problems.some((p) => p.includes("must be more than price_usd")));
  });

  it("is stable: the same input gives the same version and no price moves", () => {
    const again = buildSnapshot({ ...base, previous: published() });
    assert.equal(again.snapshot!.manifest.version, published().manifest.version);
    assert.deepEqual(again.report.moves, []);
  });
});

describe("readPricesCsv", () => {
  const header = "note,product_id,price_usd,retailer,condition,last_checked,url,in_stock,source\n";
  it("reads columns by name, drops extra columns, and maps an empty url to null", () => {
    const csv = `${header}"a, b",ryzen-5-5600x,129.5,Amazon,new,2026-11-30,,yes,manual\n`;
    assert.deepEqual(readPricesCsv(csv).prices, [
      { product_id: "ryzen-5-5600x", price_usd: 129.5, retailer: "Amazon", condition: "new", last_checked: "2026-11-30", url: null, source: "manual" },
    ]);
  });
  it("publishes only in-stock offers, so a part is priced at what it can be bought for", () => {
    const csv = `${header},rtx-5070,549.99,Best Buy,new,2026-11-30,,no,manual\n,rtx-5070,899.99,Newegg,new,2026-11-30,,yes,manual\n`;
    const { prices, outOfStock } = readPricesCsv(csv);
    assert.deepEqual(prices.map((p) => p.price_usd), [899.99]);
    assert.deepEqual(outOfStock.map((p) => p.price_usd), [549.99]);
  });
  it("reads the optional discount columns, leaving regular prices without them", () => {
    const csv = `${header.trimEnd()},regular_price_usd,discount_ends,promo_code\n,ryzen-5-9600x,169,Newegg,new,2026-11-30,,yes,manual,219,2026-12-05,BFF34\n,ryzen-7-9700x,254.5,Amazon,new,2026-11-30,,yes,manual,,,\n`;
    const [sale, regular] = readPricesCsv(csv).prices;
    assert.deepEqual([sale.regular_price_usd, sale.discount_ends, sale.promo_code], [219, "2026-12-05", "BFF34"]);
    assert.ok(!("regular_price_usd" in regular) && !("discount_ends" in regular) && !("promo_code" in regular));
  });
  it("fails when in_stock isn't yes or no", () => assert.throws(() => readPricesCsv(`${header},x,1,A,new,2026-11-30,,,manual\n`), /in_stock must be yes or no/));
  it("fails when a column is missing", () => assert.throws(() => readPricesCsv("product_id,price_usd\nx,1"), /retailer/));
});

describe("published snapshot (public/data/catalog/)", () => {
  const files = Object.fromEntries(["manifest", ...CATALOG_FILES].map((f) => [f, JSON.parse(read(`public/data/catalog/${f}.json`))]));
  const snapshot = parseSnapshot(files);

  it("is valid and matches its manifest", () => {
    for (const f of CATALOG_FILES) assert.equal(snapshot[f].length, snapshot.manifest.counts[f], f);
  });

  it("matches the current candidate sheets and prices (rerun npm run snapshot if this fails)", () => {
    const parts = Object.fromEntries(CATALOG_FILES.filter((f) => f !== "prices").map((f) => [f, JSON.parse(read(`data/candidates/${f}.json`))]));
    const { overridden: _, ...prices } = mergePrices(
      readPricesCsv(read("data/source/prices_pangoly.csv"), "data/source/prices_pangoly.csv"),
      readPricesCsv(read("data/source/prices_manual.csv")),
    );
    const rebuilt = buildSnapshot({ parts: parts as Inputs["parts"], ...prices, previous: null, builtAt: "2026-11-30" });
    assert.equal(rebuilt.snapshot?.manifest.version, snapshot.manifest.version);
  });

  // Budgets reflect in-stock prices only (2026-11-30): the cheapest new build is about $1,800, $2,100 for Mini-ITX.
  it("gives recommendations for the demo walkthroughs", () => {
    const cur = (candidate_id: string) => ({ name: candidate_id, lookup_id: null, candidate_id, specs: {} });
    const upgrade = { cpu: cur("ryzen-5-5600x"), gpu: cur("rtx-3060-12gb"), motherboard: cur("msi-mag-b550-tomahawk"), memory: cur("corsair-vengeance-lpx-32gb-ddr4-3200-cl16"), psu: cur("corsair-rm750e") };
    const demos = {
      "new 1440p": { mode: "new", purpose: "gaming", budget_max_usd: 2000, resolution: "1440p" },
      "new 4k": { mode: "new", purpose: "gaming", budget_max_usd: 2500, resolution: "4k" },
      "new small": { mode: "new", purpose: "gaming", budget_max_usd: 2400, resolution: "1440p", size_pref: "small" },
      "new general": { mode: "new", purpose: "general", budget_max_usd: 1800 },
      "gpu upgrade": { mode: "upgrade", purpose: "gaming", budget_max_usd: 600, resolution: "1440p", current_system: upgrade },
      "platform upgrade": { mode: "upgrade", purpose: "productivity", budget_max_usd: 1000, current_system: upgrade },
    } as const;
    for (const [label, request] of Object.entries(demos)) {
      const recs = recommend(structuredClone(request) as Parameters<typeof recommend>[0], snapshot);
      assert.ok(recs.length > 0, `${label}: no recommendations`);
      for (const r of recs) assert.ok(r.total_cost_usd <= request.budget_max_usd, `${label}: over budget`);
    }
  });

  // A big budget gets big-budget CPUs (config cpu_headroom, value_floor) and both platform notes. Holds at
  // regular prices too, so it doesn't depend on discounts. If this fails after a price refresh, re-run the
  // budget sweep and update docs/archive/demo_script.md's new-build act.
  it("gives a $5,000 1440p build fitting CPUs, with the platform notes", () => {
    const cpu = (r: { parts: { component: string; part_id: string }[] }) => snapshot.cpus.find((c) => c.id === r.parts.find((p) => p.component === "cpu")?.part_id)!;
    const recs = recommend({ mode: "new", purpose: "gaming", budget_max_usd: 5000, resolution: "1440p" }, snapshot);
    const pick = (category: string) => recs.find((r) => r.categories.includes(category as never))!;
    const fit = pick("best_fit"), value = pick("best_value"), top = pick("performance");
    assert.notEqual(fit, value, "two different builds");
    for (const r of recs) {
      const g = r.perf_estimate.gaming!;
      assert.ok(g.cpu_cap_fps >= 1.2 * g.gpu_cap_fps, `${cpu(r).id}: CPU headroom over the GPU`);
    }
    assert.ok(value.perf_estimate.gaming!.fps >= 0.85 * top.perf_estimate.gaming!.fps, "best value stays near the top");
    assert.equal(cpu(fit).socket, "AM5");
    assert.ok(fit.reasons.some((x) => x.type === "platform_upgradeable"));
    assert.equal(cpu(value).socket, "AM4");
    assert.ok(value.warnings.some((x) => x.type === "platform_dead_end"));
    // The CPU's gaming speed (the cpu_gaming term) breaks the RTX 5080's FPS tie: best fit takes the 9800X3D
    // for $31 more than a 7800X3D, top performance the fastest (9850X3D). Best value stays on AM4.
    assert.deepEqual([cpu(fit).id, cpu(top).id, cpu(value).id], ["ryzen-7-9800x3d", "ryzen-7-9850x3d", "ryzen-7-5800x3d"]);
    assert.deepEqual([fit, top, value].map((r) => r.perf_estimate.gaming!.fps), [148, 148, 128]);
    // The cheapest case that cools well in GamersNexus's tests, on both cards.
    for (const r of [fit, value]) assert.ok(r.reasons.some((x) => x.type === "case_airflow" && x.case_name === "NZXT H5 Flow RGB (2024)"));
  });

  // Showcase: a glass front and side, growing with the budget. RGB (lighting) and no preference: the
  // cheapest case that cools well among those that match.
  it("picks showcase cases by budget, and the cheapest well-cooling case otherwise", () => {
    const cases = (budget: number, style_pref: "showcase" | "rgb" | "none") =>
      new Set(recommend({ mode: "new", purpose: "gaming", budget_max_usd: budget, resolution: "1440p", style_pref }, snapshot).map((r) => r.parts.find((p) => p.component === "case")?.part_id));
    assert.deepEqual(cases(2500, "showcase"), new Set(["montech-xr"]));
    assert.deepEqual(cases(3200, "showcase"), new Set(["lian-li-lancool-217-inf"]));
    // At $3,800 the C8 is within 4% ($152), but a build may have no room for it and takes a cheaper showcase case.
    assert.ok(cases(3800, "showcase").has("antec-c8-argb"), "the C8 where it fits the budget");
    assert.deepEqual(cases(5000, "showcase"), new Set(["be-quiet-light-base-600-lx"]));
    assert.deepEqual(cases(2500, "rgb"), new Set(["nzxt-h5-flow-rgb-2024"]), "lit fans, and cools well");
    assert.deepEqual(cases(2500, "none"), new Set(["nzxt-h5-flow-rgb-2024"]));
    // A style holds for every build: no build swaps to a plain case to fit a faster GPU.
    const tagged = (budget: number, style_pref: "rgb" | "showcase" | "minimal") =>
      recommend({ mode: "new", purpose: "gaming", budget_max_usd: budget, resolution: "1440p", style_pref }, snapshot)
        .every((r) => snapshot.cases.find((c) => c.id === r.parts.find((p) => p.component === "case")?.part_id)!.style_tags.includes(style_pref));
    for (const style of ["rgb", "showcase", "minimal"] as const) for (const b of [1500, 2500, 5000]) assert.ok(tagged(b, style), `${style} $${b}`);
  });

  // The cooler allowance: 2.5% of the budget (4% for CPUs of 120 W and up) buys the best-cooling cooler.
  it("gives bigger budgets better coolers, liquid first for RGB and Showcase", () => {
    const coolers = (budget: number, extra: Partial<UserRequest> = {}) =>
      new Set(recommend({ mode: "new", purpose: "gaming", budget_max_usd: budget, resolution: "1440p", ...extra }, snapshot)
        .map((r) => snapshot.coolers.find((c) => c.id === r.parts.find((p) => p.component === "cooler")?.part_id)));
    for (const c of coolers(2000)) assert.ok(!c || c.type === "air", "$2,000: a tower (or the box cooler)");
    for (const c of coolers(5000)) assert.equal(c?.type, "aio", "$5,000: liquid");
    for (const c of coolers(5000, { style_pref: "rgb" })) assert.ok(c?.type === "aio" && c.rgb, "RGB: a lit liquid cooler");
    for (const c of coolers(5000, { size_pref: "small" })) assert.ok(!c || c.type === "air", "the Mini-ITX case has no 360 mount");
    const hot = recommend({ mode: "new", purpose: "productivity", budget_max_usd: 2500 }, snapshot);
    for (const r of hot) {
      const cpu = snapshot.cpus.find((c) => c.id === r.parts.find((p) => p.component === "cpu")?.part_id)!;
      const cooler = snapshot.coolers.find((c) => c.id === r.parts.find((p) => p.component === "cooler")?.part_id);
      if (cpu.tdp_w! >= 120 && cooler) assert.equal(cooler.type, "aio", `${cpu.id}: a hot CPU gets liquid sooner`);
    }
  });

  // The platform term is a small tilt: best fit picks AM5 only when it doesn't cost frame rate, compared with
  // the best fit the same budget gets from AM4 CPUs alone.
  it("doesn't trade frame rate for AM5", () => {
    const am4Only = { ...snapshot, cpus: snapshot.cpus.filter((c) => c.socket === "AM4") };
    const fitOf = (cat: typeof snapshot, budget: number) =>
      recommend({ mode: "new", purpose: "gaming", budget_max_usd: budget, resolution: "1440p" }, cat).find((r) => r.categories.includes("best_fit"));
    let am5 = 0;
    for (const budget of [1500, 2000, 2500, 3000, 4000]) {
      const fit = fitOf(snapshot, budget)!;
      const socket = snapshot.cpus.find((c) => c.id === fit.parts.find((p) => p.component === "cpu")?.part_id)?.socket;
      if (socket !== "AM5") continue;
      am5++;
      const am4 = fitOf(am4Only, budget);
      if (am4) assert.ok(fit.perf_estimate.gaming!.fps >= am4.perf_estimate.gaming!.fps, `$${budget}: AM5 ${fit.perf_estimate.gaming!.fps} < AM4 ${am4.perf_estimate.gaming!.fps}`);
    }
    assert.ok(am5 > 0, "some budget picks AM5");
  });

  // docs/archive/demo_script.md: the upgrade demo (Ryzen 5 3600 + RTX 3060 12 GB). If this fails after a price
  // refresh, re-run the walkthrough and update the script's numbers.
  it("still tells the upgrade demo's story", () => {
    const cur = (candidate_id: string) => ({ name: candidate_id, lookup_id: null, candidate_id, specs: {} });
    const pc = { cpu: cur("ryzen-5-3600"), gpu: cur("rtx-3060-12gb"), motherboard: cur("msi-mag-b550-tomahawk"), memory: cur("corsair-vengeance-lpx-16gb-ddr4-3200-cl16"), psu: cur("corsair-rm750e") };
    const ask = (purpose: "gaming" | "productivity", budget: number) =>
      recommend({ mode: "upgrade", purpose, budget_max_usd: budget, ...(purpose === "gaming" ? { resolution: "1440p" as const } : {}), current_system: structuredClone(pc) }, snapshot);
    // Act 4: $400 is too little; the help offers the cheapest worthwhile upgrade, a GPU, kept under $500.
    assert.equal(ask("gaming", 400).length, 0, "$400 finds nothing");
    const cheapest = cheapestBudget({ mode: "upgrade", purpose: "gaming", budget_max_usd: 400, resolution: "1440p", current_system: structuredClone(pc) }, snapshot)!;
    assert.ok(cheapest && cheapest.total > 400 && cheapest.total < 500, `cheapest upgrade ${cheapest?.total}`);
    // Act 5: at $1,000 a GPU-only upgrade; the top pick is CPU-limited and says the 3600 becomes the limit.
    const at1000 = ask("gaming", 1000);
    assert.ok(at1000.length >= 2 && at1000.every((r) => r.parts.every((p) => p.component === "gpu")), "GPU-only picks at $1,000");
    const top = at1000.find((r) => r.categories.includes("performance"))!;
    assert.equal(top.perf_estimate.gaming?.limited_by, "cpu");
    assert.ok(top.reasons.some((x) => x.type === "keep_part" && x.becomes_limit));
    // Act 7: productivity at $700: a drop-in AM4 CPU, and a platform change with board + memory.
    const prod = ask("productivity", 700);
    assert.ok(prod.some((r) => r.parts.length === 1 && r.parts[0].component === "cpu"), "a drop-in CPU");
    assert.ok(prod.some((r) => r.reasons.some((x) => x.type === "platform_change")), "a platform change");
  });
});
