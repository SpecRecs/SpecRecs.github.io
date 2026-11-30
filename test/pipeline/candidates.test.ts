// M1 candidate import: score normalization, the GPU sheet reader, and the real sheets in
// data/source/candidates/ building into a valid catalog.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { buildCandidates, PART_FILES, type Inputs } from "../../pipeline/specs/candidates.ts";
import { gnCpuId, gnGamingFps, readGnCsv, type GnRow } from "../../pipeline/specs/gn.ts";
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
  };

  it("builds a valid catalog from the curated sheets", () => {
    const { catalog, report } = buildCandidates(real); // throws on any validation issue
    assert.ok(catalog.cpus.length > 0 && catalog.gpu_variants.length > 0);
    assert.deepEqual(report.unusedSheetRows, [], "every GPU sheet row maps to a family");
    assert.deepEqual(report.gpuWithoutFps, []);
  });

  it("normalizes CPU multi to the Ryzen 5 5600X and takes GPU FPS from the matching row", () => {
    const { catalog } = buildCandidates(real);
    assert.equal(catalog.cpus.find((c) => c.id === "ryzen-5-5600x")?.perf.multi, 100);
    const b580 = catalog.gpu_families.find((g) => g.id === "arc-b580")!;
    assert.deepEqual([b580.perf.r1080_fps, b580.perf.r1440_fps, b580.perf.r4k_fps, b580.upscaler], [76, 67, 35, "XeSS 3"]);
    const ti16 = catalog.gpu_families.find((g) => g.id === "rtx-5060-ti-16gb")!;
    assert.equal(ti16.perf.r4k_fps, 44); // the 16 GB row, not the 8 GB one
  });

  it("strips the sheet-only keys and gives every record a source", () => {
    const { catalog } = buildCandidates(real);
    for (const f of PART_FILES) for (const part of catalog[f] as unknown as Record<string, unknown>[]) {
      assert.ok(typeof part.source === "string" && part.source, `${f} ${part.id} has a source`);
      assert.ok(!("sheet" in part) && !("blender_name" in part) && !("gaming_fps" in part), `${f} ${part.id} has no helper keys`);
    }
  });

  it("fails on a sheet name with no matching row, or a CPU missing from Blender", () => {
    const families = [{ ...(real.sheets.gpu_families[0] as object), sheet: "GeForce RTX 9999" }];
    assert.throws(() => buildCandidates({ ...real, sheets: { ...real.sheets, gpu_families: families } }), /RTX 9999/);
    const cpus = [{ ...(real.sheets.cpus[0] as object), blender_name: "Nonexistent CPU" }];
    assert.throws(() => buildCandidates({ ...real, sheets: { ...real.sheets, cpus } }), /Nonexistent CPU/);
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
    assert.equal(fps("core-i5-14400f"), null, "not on GN's charts");
    assert.deepEqual(report.gn.unknownLabels, []);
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

  const row = (game: string, cpu_label: string, avg: number, extra: Partial<GnRow> = {}): GnRow =>
    ({ game, res_settings: "1080p/High", metric: "fps", cpu_label, avg, status: "ok", ...extra });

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
