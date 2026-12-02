// M1 candidate import: score normalization, the GPU sheet and PassMark readers, and the real sheets in
// data/source/candidates/ building into a valid catalog.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { blendFps, buildCandidates, PART_FILES, SHEET_WEIGHT, type Inputs } from "../../pipeline/specs/candidates.ts";
import { fixtureCatalog } from "../../fixtures/catalog.ts";
import { caseSizeClass } from "../../src/types/common.ts";
import { gnCpuId, gnGamingFps, gnGpuFps, gnGpuId, readGnCsv, type GnRow } from "../../pipeline/specs/gn.ts";
import { readPassmarkCsv, readPassmarkPage, writePassmarkCsv } from "../../pipeline/specs/passmark.ts";
import { normalizeIndex, parseCsv, readBlenderCpus, readGpuSheet } from "../../pipeline/specs/sources.ts";

const read = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");

describe("normalizeIndex", () => {
  it("maps the reference score to 100", () => assert.equal(normalizeIndex(151.2, 151.2), 100));
  it("scales and rounds other scores", () => {
    assert.equal(normalizeIndex(302.4, 151.2), 200);
    assert.equal(normalizeIndex(100, 151.2), 66);
  });
  it("rejects a zero or negative reference", () => {
    assert.throws(() => normalizeIndex(10, 0));
    assert.throws(() => normalizeIndex(10, -1));
  });
});

describe("parseCsv", () => {
  it("handles quoted commas, doubled quotes and CRLF", () => {
    assert.deepEqual(parseCsv('a,"$1,049","say ""hi"""\r\nb,,c'), [["a", "$1,049", 'say "hi"'], ["b", "", "c"]]);
  });
  it("keeps a last line without a trailing newline", () => {
    assert.deepEqual(parseCsv("h\nx"), [["h"], ["x"]]);
  });
});

describe("readGpuSheet", () => {
  const csv = [
    "GPU,VRAM,Upscaler,~ 1080p FPS*,~ 1440p FPS*,~ 4K FPS,New Retail Price",
    'GeForce RTX 5060 Ti,8,DLSS 4.5,106,75,39,"$449"',
    'GeForce RTX 5060 Ti,16,DLSS 4.5,108,77,44,"$1,049"',
    "Old Card,8,,--,,,--",
    ",,,,,,",
  ].join("\n");
  const rows = readGpuSheet(csv);
  it("keeps rows with the same name apart by VRAM", () => {
    assert.deepEqual(rows.slice(0, 2).map((r) => [r.vram_gb, r.r1440_fps, r.line]), [[8, 75, 2], [16, 77, 3]]);
  });
  it("reads missing FPS and upscaler as null and skips blank rows", () => {
    assert.equal(rows.length, 3);
    assert.deepEqual(rows[2], { line: 4, name: "Old Card", vram_gb: 8, upscaler: null, r1080_fps: null, r1440_fps: null, r4k_fps: null });
  });
  it("fails when a column is missing", () => assert.throws(() => readGpuSheet("GPU,VRAM\nx,8"), /Upscaler/));
});

describe("buildCandidates", () => {
  const real: Inputs = {
    sheets: Object.fromEntries(PART_FILES.map((f) => [f, JSON.parse(read(`data/source/candidates/${f}.json`))])) as Inputs["sheets"],
    gpuSheetCsv: read("data/source/gpu-data.csv"),
    bench: JSON.parse(read("public/data/bench.json")),
    gnCsv: read("data/cpu_game_perf/gn_cpu_benchmarks.csv"),
    gnGpuCsv: read("data/gn_gpu_perf/gn_gpu_benchmarks.csv"),
    gnCaseCsv: read("data/gn_case_perf/gn_case_benchmarks.csv"),
    gnCoolerCsv: read("data/gn_cooler_perf/gn_cooler_benchmarks.csv"),
    passmarkCsv: read("data/cpu_single/passmark_single_thread.csv"),
  };

  it("builds a valid catalog from the curated sheets", () => {
    const { catalog, report } = buildCandidates(real); // throws on any validation issue
    assert.ok(catalog.cpus.length > 0 && catalog.gpu_variants.length > 0);
    assert.deepEqual(report.unusedSheetRows, [], "every GPU sheet row maps to a family");
    assert.deepEqual(report.gpuWithoutFps, []);
  });

  it("sizes cases by the largest board they take, as the survey describes them", () => {
    const { catalog } = buildCandidates(real);
    for (const c of [...catalog.cases, ...fixtureCatalog.cases]) assert.equal(c.size_class, caseSizeClass(c.supported_mb_form_factors), c.id);
    assert.deepEqual([caseSizeClass(["Mini-ITX"]), caseSizeClass(["Micro-ATX", "Mini-ITX"]), caseSizeClass(["E-ATX", "ATX"])], ["small", "medium", "large"]);
    const wrong = structuredClone(real);
    (wrong.sheets.cases as { size_class: string }[])[0].size_class = "medium";
    assert.throws(() => buildCandidates(wrong), /largest board makes it "large"/);
  });

  it("gives coolers their GamersNexus results", () => {
    const { catalog } = buildCandidates(real);
    const t = (id: string) => catalog.coolers.find((c) => c.id === id)!.thermals;
    assert.deepEqual([t("thermalright-peerless-assassin-120-se")!.cpu_c, t("thermalright-peerless-assassin-120-se")!.rank, t("thermalright-peerless-assassin-120-se")!.of], [63.4, 18, 23]);
    assert.equal(t("id-cooling-fx360-pro")!.cpu_c, 56.5);
    assert.equal(t("noctua-nh-l12s"), null, "not on GN's chart");
    assert.equal(catalog.coolers.find((c) => c.id === "montech-hyperflow-argb-360")!.rgb, true);
  });

  it("gives cases GamersNexus thermals, using the warmest tested setup", () => {
    const { catalog } = buildCandidates(real);
    const t = (id: string) => catalog.cases.find((c) => c.id === id)!.thermals;
    assert.deepEqual(t("lian-li-lancool-207"), { cpu_c: 44.5, gpu_c: 41.6, rank: 4, of: 61, source: t("lian-li-lancool-207")!.source });
    assert.match(t("fractal-design-north")!.source, /"Fractal Design North \(Glass\)"/, "mesh and glass tested: the warmer glass counts");
    assert.equal(t("cooler-master-nr200p-v2"), null, "not on GN's charts");
  });

  it("normalizes CPU single and multi to the Ryzen 5 5600X and takes GPU FPS from the matching row", () => {
    const { catalog, report } = buildCandidates(real);
    const cpu = (id: string) => catalog.cpus.find((c) => c.id === id)!.perf;
    assert.deepEqual([cpu("ryzen-5-5600x").single, cpu("ryzen-5-5600x").multi], [100, 100]);
    assert.ok(cpu("core-ultra-7-265k").single! > cpu("ryzen-7-9800x3d").single! && cpu("ryzen-7-9800x3d").single! > 100);
    assert.deepEqual(report.cpuWithoutSingle, []);
    const family = (id: string) => catalog.gpu_families.find((g) => g.id === id)!;
    assert.equal(family("arc-b580").upscaler, "XeSS 3");
    // Not on GN's charts: every FPS comes from the 8 GB sheet row, not the 16 GB one.
    const row8 = readGpuSheet(real.gpuSheetCsv).find((r) => r.name === "GeForce RTX 5060 Ti" && r.vram_gb === 8)!;
    const ti8 = family("rtx-5060-ti-8gb").perf;
    assert.deepEqual([ti8.r1080_fps, ti8.r1440_fps, ti8.r4k_fps], [row8.r1080_fps, row8.r1440_fps, row8.r4k_fps]);
    assert.ok(!ti8.source.includes("GamersNexus"));
  });

  it("blends GPU sheet and GamersNexus FPS on one scale", () => {
    const { catalog, report } = buildCandidates(real);
    const sheet = readGpuSheet(real.gpuSheetCsv);
    const perf = (id: string) => catalog.gpu_families.find((g) => g.id === id)!.perf;
    const r5090 = sheet.find((r) => r.name === "GeForce RTX 5090" && r.vram_gb === 32)!;
    assert.deepEqual([perf("rtx-5090").r1080_fps, perf("rtx-5090").r1440_fps, perf("rtx-5090").r4k_fps], [r5090.r1080_fps, r5090.r1440_fps, r5090.r4k_fps], "the anchor keeps its sheet values");
    assert.ok(perf("rtx-4090").r4k_fps! < perf("rtx-5090").r4k_fps! && perf("rtx-5080").r4k_fps! < perf("rtx-4090").r4k_fps!);
    // Every used value is the blend of the two reported inputs, and lies between them.
    for (const row of report.gnGpu.rows) for (const { used, sheet: s, gn, games } of Object.values(row.fps)) {
      assert.equal(used, blendFps(s, gn, games), row.id);
      if (s !== null && gn !== null) assert.ok(used! >= Math.min(s, Math.round(gn)) && used! <= Math.max(s, Math.round(gn)), row.id);
    }
    assert.match(perf("rx-9070-xt").source, /gpu-data\.csv line \d+ .*\+ GamersNexus GPU charts \(games: 1080p \d+, 1440p \d+, 4K \d+;.*weighted geometric mean/);
    // CPU caps stay anchored to the same 1080p value.
    assert.equal(catalog.cpus.find((c) => c.id === "ryzen-7-9800x3d")!.perf.gaming_fps, perf("rtx-5090").r1080_fps);
    assert.ok(report.gnGpu.byRes.r4k_fps.games.length >= 3);
  });

  it("collects GN's per-game FPS for the results page", () => {
    const { gameFps } = buildCandidates(real);
    const game = (name: string) => gameFps.games.find((g) => g.name === name)!;
    // CPU and GPU charts name the game differently ("FFXIV: Dawntrail Benchmark" / "FFXIV Dawntrail").
    assert.ok(game("FFXIV Dawntrail").cpu?.fps.some((e) => e.id === "ryzen-7-9800x3d"));
    assert.equal(game("Black Myth: Wukong").cpu, null, "not in GN's CPU charts");
    // Crimson Desert has a 6-card "Cinematic" chart too; the main chart is kept.
    assert.match(game("Crimson Desert").gpu["1440p"]!.settings, /Ultra\/NoRT/);
    // Cyberpunk has CPU charts at High and Medium; the heavier (High) one is kept.
    assert.equal(game("Cyberpunk 2077: Phantom Liberty").cpu!.settings, "1080p/High");
    assert.equal(game("Cyberpunk 2077: Phantom Liberty").gpu["1440p"]!.fps.find((e) => e.id === "rx-7900-xtx")!.fps, 123.6);
    assert.ok(gameFps.games.every((g) => Object.values(g.gpu).every((c) => c.fps.every((e) => !e.id.startsWith("gtx-")))), "catalog families only");
  });

  it("weights the sheet as SHEET_WEIGHT games and GN by its game count", () => {
    assert.equal(blendFps(100, 100 * 1.21, SHEET_WEIGHT), 110, "equal weights: geometric mean");
    assert.equal(blendFps(100, 50, 0), 100, "no GN games: sheet");
    assert.ok(blendFps(100, 200, 1)! < 110, "one GN game barely moves it");
    assert.equal(blendFps(null, 80.4, 3), 80, "GN alone with enough games");
    assert.equal(blendFps(null, 80, 2), null, "GN alone with too few games");
  });

  it("strips the sheet-only keys and gives every record a source", () => {
    const { catalog } = buildCandidates(real);
    for (const f of PART_FILES) for (const part of catalog[f] as unknown as Record<string, unknown>[]) {
      assert.ok(typeof part.source === "string" && part.source, `${f} ${part.id} has a source`);
      assert.ok(!("sheet" in part) && !("blender_name" in part) && !("passmark_name" in part) && !("gaming_fps" in part), `${f} ${part.id} has no helper keys`);
    }
  });

  it("fails on a sheet name with no matching row, or a CPU missing from Blender", () => {
    const families = [{ ...(real.sheets.gpu_families[0] as object), sheet: "GeForce RTX 9999" }];
    assert.throws(() => buildCandidates({ ...real, sheets: { ...real.sheets, gpu_families: families } }), /RTX 9999/);
    const cpus = [{ ...(real.sheets.cpus[0] as object), blender_name: "Nonexistent CPU" }];
    assert.throws(() => buildCandidates({ ...real, sheets: { ...real.sheets, cpus } }), /Nonexistent CPU/);
    const notOnPassmark = [{ ...(real.sheets.cpus[0] as object), passmark_name: "Nonexistent CPU" }];
    assert.throws(() => buildCandidates({ ...real, sheets: { ...real.sheets, cpus: notOnPassmark } }), /npm run passmark/);
  });

  it("fails validation on a bad record", () => {
    const psus = [{ ...(real.sheets.psus[0] as object), wattage_w: "750" }];
    assert.throws(() => buildCandidates({ ...real, sheets: { ...real.sheets, psus } }), /psus\[0\]\.wattage_w/);
  });

  it("reads the Blender version", () => assert.match(readBlenderCpus(real.bench).version, /^\d/));

  it("takes CPU gaming_fps from GamersNexus, with the 9800X3D at the GPU sheet's best 1080p FPS", () => {
    const { catalog, report } = buildCandidates(real);
    const fps = (id: string) => catalog.cpus.find((c) => c.id === id)!.perf.gaming_fps;
    assert.equal(fps("ryzen-7-9800x3d"), 240); // RTX 5090's 1080p FPS on gpu-data.csv
    assert.ok(fps("ryzen-7-7800x3d")! < fps("ryzen-7-9800x3d")! && fps("ryzen-5-5600x")! < fps("ryzen-7-7800x3d")!);
    assert.deepEqual(report.gn.unknownLabels, []);
  });

  it("estimates CPUs GN didn't chart from the closest measured CPU's PassMark single-thread score", () => {
    const { catalog, report } = buildCandidates(real);
    const cpu = (id: string) => catalog.cpus.find((c) => c.id === id)!;
    const i5 = cpu("core-i5-14400f"); // not on GN's charts
    assert.match(i5.perf.source, /gaming_fps: estimated, Intel /, "compared with an Intel CPU");
    const ref = cpu("core-i5-14600k");
    assert.equal(i5.perf.gaming_fps, Math.round(ref.perf.gaming_fps! * (i5.perf.single! / ref.perf.single!)));
    // X3D only from X3D: the 7600X3D isn't scaled from a plain Ryzen 5.
    assert.match(cpu("ryzen-5-7600x3d").perf.source, /estimated, AMD Ryzen \d \d+X3D /);
    assert.ok(report.cpuFpsEstimated.some((s) => s.startsWith("core-i5-14400f ")));
  });
});

describe("GamersNexus CPU charts", () => {
  it("maps GN labels to candidate IDs and skips variant rows", () => {
    assert.equal(gnCpuId("AMD R5 5600X"), "ryzen-5-5600x");
    assert.equal(gnCpuId("AMD R7 9800X3D"), "ryzen-7-9800x3d");
    assert.equal(gnCpuId("Intel i5-14600K"), "core-i5-14600k");
    assert.equal(gnCpuId("Intel Core Ultra 5 250K Plus"), "core-ultra-5-250k-plus");
    assert.equal(gnCpuId("AMD R9 7950X I"), "ryzen-9-7950x", "trailing OCR junk");
    for (const v of ["Intel Core Ultra 5 250K Plus w/ PPP", "AMD R7 9850X3D DDR5-4800", "Intel Ultra 9 285K DDR5-8000 C38", "Steam Machine", "DIY Steam Machine (DX11)"]) {
      assert.equal(gnCpuId(v), null, v);
    }
  });

  const row = (game: string, label: string, avg: number, extra: Partial<GnRow> = {}): GnRow =>
    ({ game, res_settings: "1080p/High", metric: "fps", label, avg, status: "ok", ...extra });

  it("averages ratios to the reference per game, then across games (geometric means)", () => {
    const g = gnGamingFps([
      row("A", "AMD R7 9800X3D", 200), row("A", "AMD R5 5600X", 100), // 0.5
      row("A", "AMD R7 9800X3D", 100, { res_settings: "1080p/Low" }), row("A", "AMD R5 5600X", 50, { res_settings: "1080p/Low" }), // 0.5 again: same game
      row("B", "AMD R7 9800X3D", 300), row("B", "AMD R5 5600X", 60), // 0.2
    ], "ryzen-7-9800x3d");
    assert.deepEqual(g.games, ["A", "B"]);
    assert.equal(g.byId.get("ryzen-7-9800x3d")!.ratio, 1);
    assert.ok(Math.abs(g.byId.get("ryzen-5-5600x")!.ratio - Math.sqrt(0.5 * 0.2)) < 1e-12);
    assert.equal(g.byId.get("ryzen-5-5600x")!.games, 2);
  });

  it("ignores 1440p, non-FPS, REVIEW and reference-less charts", () => {
    const g = gnGamingFps([
      row("A", "AMD R7 9800X3D", 200), row("A", "AMD R5 5600X", 100),
      row("B", "AMD R7 9800X3D", 200, { res_settings: "1440p/High" }), row("B", "AMD R5 5600X", 190, { res_settings: "1440p/High" }),
      row("C", "AMD R7 9800X3D", 30, { metric: "sim_seconds" }), row("C", "AMD R5 5600X", 50, { metric: "sim_seconds" }),
      row("D", "AMD R7 9800X3D", 200), row("D", "AMD R5 5600X", 10, { status: "REVIEW avg: no reading" }),
      row("E", "AMD R5 5600X", 10), // no reference in this chart
    ], "ryzen-7-9800x3d");
    assert.deepEqual(g.games, ["A", "D"]);
    assert.equal(g.byId.get("ryzen-5-5600x")!.ratio, 0.5);
    assert.equal(g.byId.get("ryzen-5-5600x")!.games, 1);
  });

  it("reads the extracted CSV", () => {
    const rows = readGnCsv(read("data/cpu_game_perf/gn_cpu_benchmarks.csv"));
    assert.ok(rows.length > 400);
    assert.ok(rows.every((r) => r.avg === null || Number.isFinite(r.avg)));
  });
});

describe("GamersNexus GPU charts", () => {
  it("maps GN labels to family IDs, including OCR slips and VRAM splits", () => {
    const cases: [string, string][] = [
      ["NVIDIA RTX 5090 FE", "rtx-5090"],
      ["ASUS RTX 4070 TI Super TUF", "rtx-4070-ti-super"],
      ["EVGA RTX 3090 TIFTW3 Ultra", "rtx-3090-ti"],
      ["ASUS RTX 5070 TI", "rtx-5070-ti"],
      ["Sapphire RX 7900 XTX Nitro", "rx-7900-xtx"],
      ["PowerColor RX 7900 ХТ Hellhound", "rx-7900-xt"], // Cyrillic ХТ
      ["Yeston RX 9070 GRE", "rx-9070-gre"],
      ["Sapphire RX 9070 Pulse (", "rx-9070"],
      ["Intel Arc B580 Ref", "arc-b580"],
      ["PNY RTX 5060 Ti", "rtx-5060-ti-16gb"],
      ["NVIDIA RTX 4060 Ti 8GB", "rtx-4060-ti-8gb"],
      ["EVGA RTX 3060 XC Black", "rtx-3060-12gb"],
      ["Acer Arc A770 BiFrost", "arc-a770-16gb"],
    ];
    for (const [label, id] of cases) assert.equal(gnGpuId(label), id, label);
    for (const v of ["Steam Machine 2x16GB RAM", "DIY Steam Machine 9060 XT", "Intel Arc Pro B70", "* NVIDIA RTX 5090 FE MAX SETTINGS", "Sapphire Rx /900 X x eNitro"]) {
      assert.equal(gnGpuId(v), null, v);
    }
  });

  const row = (game: string, res: string, label: string, avg: number): GnRow => ({ game, res_settings: res, metric: "fps", label, avg, status: "ok" });

  it("scores each resolution separately against the reference", () => {
    const g = gnGpuFps([
      row("A", "1080p/Ultra", "NVIDIA RTX 5090 FE", 200), row("A", "1080p/Ultra", "NVIDIA RTX 5070 FE", 150),
      row("A", "1440p/Ultra", "NVIDIA RTX 5090 FE", 160), row("A", "1440p/Ultra", "NVIDIA RTX 5070 FE", 80),
      row("A", "4K/Ultra", "NVIDIA RTX 5090 FE", 100), row("A", "4K/Ultra", "NVIDIA RTX 5070 FE", 40),
    ], "rtx-5090");
    assert.deepEqual([g.r1080_fps, g.r1440_fps, g.r4k_fps].map((r) => r.byId.get("rtx-5070")!.ratio), [0.75, 0.5, 0.4]);
  });

  it("scores a chart without the reference through the bridge part", () => {
    const rows = ["1080p", "1440p", "4K"].flatMap((res) => [
      row("A", `${res}/Ultra`, "NVIDIA RTX 5090 FE", 100), row("A", `${res}/Ultra`, "NVIDIA RTX 4090 Cybertank", 80), // 4090 = 0.8
      row("B", `${res}/Ultra`, "NVIDIA RTX 4090 Cybertank", 50), row("B", `${res}/Ultra`, "NVIDIA RTX 5070 FE", 25), // 5070 = 0.5 × 0.8
    ]);
    const g = gnGpuFps(rows, "rtx-5090", "rtx-4090").r4k_fps;
    assert.deepEqual([g.games, g.bridgedGames], [["A", "B"], ["B"]]);
    assert.ok(Math.abs(g.byId.get("rtx-5070")!.ratio - 0.4) < 1e-12);
    assert.ok(Math.abs(g.byId.get("rtx-4090")!.ratio - 0.8) < 1e-12, "the bridge's own ratio isn't changed by its bridged charts");
    assert.equal(gnGpuFps(rows, "rtx-5090").r4k_fps.byId.has("rtx-5070"), false, "no bridge: chart B is skipped");
  });

  it("reads the extracted CSV", () => {
    const rows = readGnCsv(read("data/gn_gpu_perf/gn_gpu_benchmarks.csv"));
    assert.ok(rows.length > 1000);
    assert.ok(rows.every((r) => r.avg !== null && Number.isFinite(r.avg) && !r.status.startsWith("REVIEW")));
  });
});

describe("PassMark single-thread chart", () => {
  const li = (id: number, name: string, mark: string) =>
    `<li id="rk${id}"><span class="more_details"></span><a href="/cpu.php?cpu=x&amp;id=${id}"><span class="prdname">${name}</span><div><span class="index blue" style="width: 50%">(50%)</span></div><span class="count">${mark}</span><span class="price-neww">$99</span></a></li>`;
  const page = [
    '<div class="chart_subtitle" style="font-size: small;">Updated 30th of November 2026</div>',
    `<ul class="chartlist">${li(3859, "AMD Ryzen 5 5600X", "3,366")}${li(1, "Intel Core i7 &amp; more", "2,000")}${li(2, "No Score CPU", "NA")}</ul>`,
    `<ul class="chartlist">${li(3859, "AMD Ryzen 5 5600X", "26.5")}</ul>`, // price/performance list: ignored
  ].join("\n");

  it("reads the CPU Mark list, its date, and skips CPUs without a mark", () => {
    const p = readPassmarkPage(page);
    assert.equal(p.updated, "2026-11-30");
    assert.deepEqual(p.rows, [
      { name: "AMD Ryzen 5 5600X", passmark_id: 3859, mark: 3366 },
      { name: "Intel Core i7 & more", passmark_id: 1, mark: 2000 },
    ]);
  });

  it("fails on a page without a chart", () => assert.throws(() => readPassmarkPage("<html></html>"), /chart list/));

  it("round-trips the committed CSV format", () => {
    const rows = readPassmarkPage(page).rows;
    const back = readPassmarkCsv(writePassmarkCsv(rows, "2026-11-30"));
    assert.equal(back.updated, "2026-11-30");
    assert.deepEqual([...back.marks.values()], rows);
  });
});
