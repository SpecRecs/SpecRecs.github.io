// M1: builds the candidate catalog from the curated sheets in data/source/candidates/, filling scores
// from GamersNexus GPU charts and data/source/gpu-data.csv (GPU FPS), GamersNexus CPU charts (CPU
// gaming_fps; both GN sources in gn.ts), PassMark's single-thread chart (CPU single-thread index, see
// passmark.ts) and Blender Open Data (CPU multi-thread index). Validates the result against src/types/
// and writes data/candidates/*.json plus report.md.
//
//   npm run candidates
//
// Prices are not part of M1 (M3 / M5), so validation runs with an empty price list and no
// prices.json is written.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { modelKey } from "../../src/build/format.ts";
import type { Catalog, GameFps, GameFpsChart } from "../../src/types/catalog.ts";
import type { Case, Cooler, Cpu, GpuFamily } from "../../src/types/parts.ts";
import { caseSizeClass } from "../../src/types/common.ts";
import { assertValid } from "../../src/types/validate.ts";
import { gameFps as gameFpsCheck, validateCatalog } from "../../src/types/validators.ts";
import { GN_RESOLUTIONS, readGnCaseCsv, readGnCoolerCsv, gnCpuPerGame, gnGamingFps, gnGpuFps, gnGpuPerGame, readGnCsv, type GnGameChart, type GnGaming, type GnRow, type GpuFpsField } from "./gn.ts";
import { PASSMARK_CSV, readPassmarkCsv } from "./passmark.ts";
import { normalizeIndex, readBlenderCpus, readGpuSheet, type BlenderScore, type GpuSheetRow } from "./sources.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");
const SOURCE_DIR = "data/source/candidates";
const OUT_DIR = "data/candidates";
const GPU_SHEET = "data/source/gpu-data.csv";
const BENCH = "public/data/bench.json";
const GN_CSV = "data/cpu_game_perf/gn_cpu_benchmarks.csv";

// CPU gaming caps from GamersNexus: each CPU's FPS relative to GN_REFERENCE (in every chart), scaled so
// GN_REFERENCE's cap equals the GPU sheet's best 1080p result. Assumes the sheet's GPU FPS were measured
// on a 9800X3D-class test CPU, so that CPU is just enough for the fastest card at 1080p.
const GN_REFERENCE = "ryzen-7-9800x3d";
const GN_MIN_GAMES = 3; // fewest games before a CPU's or GPU's GN result is used

// GPU FPS, per resolution, from two sources on one scale:
//   - GamersNexus: each family's FPS relative to GN_GPU_REFERENCE in every chart, scaled so
//     GN_GPU_REFERENCE keeps its GPU sheet value at that resolution.
//   - The GPU sheet: an average over many games.
// They're combined by a weighted geometric mean: GN counts as the number of games it tested the family
// in, the sheet as SHEET_WEIGHT games. So the reference stays at its sheet value, a family in all of
// GN's games gets about an even split, and one in a single GN chart barely moves. With only one source,
// that source is used (GN alone needs GN_MIN_GAMES).
const GN_GPU_CSV = "data/gn_gpu_perf/gn_gpu_benchmarks.csv";
// Case thermals: each case's `gn_labels` in cases.json name the configurations GN tested (e.g. "Fractal
// Design North (Mesh)"); a case with several (mesh/glass panel, fan modes) gets the warmest, so its
// rating holds whichever version is bought.
const GN_CASE_CSV = "data/gn_case_perf/gn_case_benchmarks.csv";
// Cooler thermals: each cooler's `gn_label` in coolers.json is its row on GN's cooler chart.
const GN_COOLER_CSV = "data/gn_cooler_perf/gn_cooler_benchmarks.csv";
const GN_COOLER_SOURCE = "GamersNexus CPU cooler benchmark, Ryzen 7 9800X3D OC ~157 W at 25 dBA noise-normalized (data/gn_cooler_perf)";
const GN_CASE_SOURCE = "GamersNexus case benchmark, Full Torture at 27 dBA noise-normalized (data/gn_case_perf)";
export const SHEET_WEIGHT = 10;
const GN_GPU_REFERENCE = "rtx-5090";
const GN_GPU_BRIDGE = "rtx-4090"; // stands in for the 5090 on the charts that leave it out
const FPS_FIELDS = Object.keys(GN_RESOLUTIONS) as GpuFpsField[];

// The curated sheets' date, and the GPU sheet's (it carries no date of its own).
const CURATED_ON = "2026-11-29";
const GPU_SHEET_ON = "2026-09-28";

// Ryzen 5 5600X = 100 for CPU single and multi (agent-plan §5).
const CPU_REFERENCE_BLENDER = "AMD Ryzen 5 5600X 6-Core Processor";
const CPU_REFERENCE_PASSMARK = "AMD Ryzen 5 5600X";

// Sheet rows carry helper keys the shared types don't have; everything else is copied as is.
type CpuRow = Omit<Cpu, "perf" | "source"> & { gaming_fps: number | null; blender_name: string | null; passmark_name: string | null; source?: string };
type GpuFamilyRow = Omit<GpuFamily, "perf" | "upscaler" | "source"> & { sheet: string | null; source?: string };
type PartRow = { id: string; source?: string };
type CaseRow = Omit<Case, "thermals" | "source"> & { gn_labels?: string[]; source?: string };
type CoolerRow = Omit<Cooler, "thermals" | "source"> & { gn_label?: string; source?: string };

export const PART_FILES = ["cpus", "gpu_families", "gpu_variants", "motherboards", "memory", "psus", "cases", "coolers", "storage"] as const;
type PartFile = (typeof PART_FILES)[number];

export interface Inputs {
  sheets: Record<PartFile, unknown[]>;
  gpuSheetCsv: string;
  bench: unknown;
  gnCsv: string;
  gnGpuCsv: string;
  gnCaseCsv?: string; // without it, cases get thermals: null
  gnCoolerCsv?: string; // without it, coolers get thermals: null
  passmarkCsv: string;
  lookupNames?: { cpu: string[]; gpu: string[] }; // for the report's "selectable on My PC" check
}

export interface Report {
  counts: Record<PartFile, number>;
  bySource: Record<string, number>;
  gpuWithoutFps: string[];
  cpuWithoutMulti: string[];
  cpuWithoutSingle: string[];
  cpuWithoutGamingFps: string[];
  cpuFpsEstimated: string[];
  gn: { reference: string; referenceFps: number; anchorFps: number; anchorGpu: string; games: string[]; used: { id: string; fps: number; raw: number; games: number }[];
    tooFewGames: string[]; notInCatalog: string[]; skippedVariants: string[]; unknownLabels: string[] };
  gnGpu: {
    reference: string;
    bridge: string;
    byRes: Record<GpuFpsField, { games: string[]; bridgedGames: string[]; referenceFps: number; anchorFps: number }>;
    // Per family: the value used, the sheet's and GN's (scaled, unrounded) values, and GN's game count (0 = not on GN's
    // charts at that resolution).
    rows: { id: string; fps: Record<GpuFpsField, { used: number | null; sheet: number | null; gn: number | null; games: number }> }[];
    notInCatalog: string[]; skippedVariants: string[]; unknownLabels: string[];
  };
  unusedSheetRows: string[];
  nullFields: { id: string; fields: string[] }[];
  comparisonOnlyGpus: string[]; // families with scores but no variant to buy
  notInLookup: { cpu: string[]; gpu: string[] };
}

const curated = (row: PartRow) => row.source ?? `curated: ${SOURCE_DIR} (${CURATED_ON})`;

// A CPU GN didn't chart gets its gaming FPS from the measured CPU closest to it in PassMark single-thread
// speed, scaled by the single-thread ratio. Only like is compared with like: the same maker, and X3D
// (extra cache, which single-thread scores don't show) only with X3D. APUs are skipped. Changes cpus in place.
export function estimateGamingFps(cpus: Cpu[]) {
  const x3d = (c: Cpu) => /x3d/i.test(c.id);
  const measured = cpus.filter((c) => c.perf.gaming_fps !== null && c.perf.single !== null);
  for (const c of cpus) {
    if (c.perf.gaming_fps !== null || c.perf.single === null) continue;
    // APUs (Ryzen "G" chips) aren't estimated: half the L3 cache of their non-G siblings (and PCIe 3.0 x8 on
    // the 5000G), so single-thread speed overstates their gaming. Without gaming_fps they stay out of
    // gaming builds and serve general use and productivity, where their graphics replace a card.
    if (/^ryzen-\d-\d{4}g$/.test(c.id)) continue;
    const single = c.perf.single;
    const near = measured
      .filter((m) => m.manufacturer === c.manufacturer && x3d(m) === x3d(c))
      .sort((a, b) => Math.abs(a.perf.single! - single) - Math.abs(b.perf.single! - single))[0];
    if (!near) continue;
    const ratio = single / near.perf.single!;
    c.perf.gaming_fps = Math.round(near.perf.gaming_fps! * ratio);
    c.perf.source = c.perf.source.replace("gaming_fps: none",
      `gaming_fps: estimated, ${near.name} ${near.perf.gaming_fps} × PassMark single-thread ratio ${ratio.toFixed(3)}`);
  }
}

// One FPS from the GPU sheet and GamersNexus (already on the sheet's scale), weighted by evidence: GN by
// its game count, the sheet by SHEET_WEIGHT. Either source alone is used as is (GN needs GN_MIN_GAMES).
export function blendFps(sheet: number | null, gn: number | null, games: number): number | null {
  if (sheet === null) return gn !== null && games >= GN_MIN_GAMES ? Math.round(gn) : null;
  if (gn === null || games === 0) return sheet;
  return Math.round(Math.exp((games * Math.log(gn) + SHEET_WEIGHT * Math.log(sheet)) / (games + SHEET_WEIGHT)));
}

export function buildCandidates(inputs: Inputs): { catalog: Omit<Catalog, "prices">; gameFps: GameFps; report: Report } {
  const sheet = readGpuSheet(inputs.gpuSheetCsv);
  const blender = readBlenderCpus(inputs.bench);
  const reference = blender.scores.get(CPU_REFERENCE_BLENDER);
  if (!reference) throw new Error(`bench.json has no "${CPU_REFERENCE_BLENDER}" (the CPU reference part)`);
  const passmark = readPassmarkCsv(inputs.passmarkCsv);
  const passmarkRef = passmark.marks.get(CPU_REFERENCE_PASSMARK);
  if (!passmarkRef) throw new Error(`${PASSMARK_CSV} has no "${CPU_REFERENCE_PASSMARK}" (the CPU reference part)`);
  const gnCpuCharts = readGnCsv(inputs.gnCsv), gnGpuCharts = readGnCsv(inputs.gnGpuCsv);
  const gn: GnGaming = gnGamingFps(gnCpuCharts, GN_REFERENCE);
  const anchor = sheet.reduce((best, r) => (r.r1080_fps !== null && r.r1080_fps > (best?.r1080_fps ?? -1) ? r : best), undefined as GpuSheetRow | undefined);
  if (!anchor?.r1080_fps) throw new Error(`${GPU_SHEET} has no 1080p FPS to anchor CPU gaming caps`);
  const anchorFps = anchor.r1080_fps;
  const gnSource = (games: number) =>
    `gaming_fps: GamersNexus CPU charts, ${games} games at 1080p, relative to the Ryzen 7 9800X3D = ${anchorFps} (${GPU_SHEET} best 1080p: ${anchor.name})`;

  // GPU families: upscaler from the sheet row with the same name and VRAM. FPS per resolution from
  // GamersNexus when the family is in enough games there, otherwise from that sheet row.
  const familyRows = inputs.sheets.gpu_families as GpuFamilyRow[];
  const sheetRow = ({ id, sheet: sheetName, vram_gb }: GpuFamilyRow) => {
    const match = sheetName === null ? undefined : sheet.find((r) => r.name === sheetName && r.vram_gb === vram_gb);
    if (sheetName !== null && !match) throw new Error(`gpu_families ${id}: no "${sheetName}" row with ${vram_gb} GB in ${GPU_SHEET}`);
    return match;
  };
  const matches = new Map(familyRows.map((f) => [f, sheetRow(f)])); // throws on a bad sheet name first
  const gnGpu = gnGpuFps(gnGpuCharts, GN_GPU_REFERENCE, GN_GPU_BRIDGE);
  const refFamily = familyRows.find((f) => f.id === GN_GPU_REFERENCE);
  const refRow = refFamily && matches.get(refFamily);
  if (!refRow || FPS_FIELDS.some((f) => refRow[f] === null)) throw new Error(`${GPU_SHEET} has no FPS for ${GN_GPU_REFERENCE} to anchor GamersNexus GPU results`);

  const usedRows = new Set<GpuSheetRow>();
  const gnGpuRows: Report["gnGpu"]["rows"] = [];
  const gpu_families: GpuFamily[] = familyRows.map((family) => {
    const { sheet: _sheet, ...row } = family;
    const match = matches.get(family);
    if (match) usedRows.add(match);
    const fps = {} as Record<GpuFpsField, number | null>;
    const report = {} as Report["gnGpu"]["rows"][number]["fps"];
    const gnGames: string[] = [];
    for (const field of FPS_FIELDS) {
      const g = gnGpu[field].byId.get(row.id);
      const sheetFps = match?.[field] ?? null;
      const gnFps = g ? g.ratio * refRow[field]! : null;
      fps[field] = blendFps(sheetFps, gnFps, g?.games ?? 0);
      if (g && (sheetFps !== null || g.games >= GN_MIN_GAMES)) gnGames.push(`${GN_RESOLUTIONS[field]} ${g.games}`);
      report[field] = { used: fps[field], sheet: sheetFps, gn: gnFps, games: g?.games ?? 0 };
    }
    gnGpuRows.push({ id: row.id, fps: report });
    const perfSource = [
      match ? `${GPU_SHEET} line ${match.line} (${GPU_SHEET_ON})` : "",
      gnGames.length ? `GamersNexus GPU charts (games: ${gnGames.join(", ")}; RTX 5090 = ${GPU_SHEET} line ${refRow.line})` : "",
    ].filter(Boolean);
    const how = perfSource.length === 2 ? ` weighted geometric mean (sheet = ${SHEET_WEIGHT} games)` : "";
    return {
      ...row,
      upscaler: match?.upscaler ?? null,
      perf: { ...fps, rt: null, source: perfSource.length ? `fps: ${perfSource.join(" + ")}${how}; rt: none` : "none" },
      source: curated(row),
    };
  });

  // CPUs: single from PassMark and multi from Blender, both normalized to the 5600X. gaming_fps from the
  // sheet when it gives one (a manual override), otherwise from GamersNexus when the CPU appears in
  // enough games, otherwise estimated from single-thread speed (estimateGamingFps).
  const cpus: Cpu[] = (inputs.sheets.cpus as CpuRow[]).map(({ gaming_fps: sheetFps, blender_name, passmark_name, ...row }) => {
    const b: BlenderScore | undefined = blender_name ? blender.scores.get(blender_name) : undefined;
    if (blender_name && !b) throw new Error(`cpus ${row.id}: no "${blender_name}" in ${BENCH}`);
    const pm = passmark_name ? passmark.marks.get(passmark_name) : undefined;
    if (passmark_name && !pm) throw new Error(`cpus ${row.id}: no "${passmark_name}" in ${PASSMARK_CSV} (run npm run passmark)`);
    const g = gn.byId.get(row.id);
    const fromGn = sheetFps === null && g !== undefined && g.games >= GN_MIN_GAMES;
    const gaming_fps = sheetFps ?? (fromGn ? Math.round(g!.ratio * anchorFps) : null);
    const parts = [
      b ? `multi: Blender Open Data ${blender.version}, ${b.samples} runs, Ryzen 5 5600X = 100` : "multi: none",
      sheetFps !== null ? `gaming_fps: ${SOURCE_DIR}/cpus.json` : fromGn ? gnSource(g!.games) : "gaming_fps: none",
      pm ? `single: PassMark single-thread chart (${passmark.updated}), Ryzen 5 5600X = 100` : "single: none",
    ];
    return {
      ...row,
      perf: { gaming_fps, single: pm ? normalizeIndex(pm.mark, passmarkRef.mark) : null, multi: b ? normalizeIndex(b.score, reference.score) : null, source: parts.join("; ") },
      source: curated(row),
    };
  });
  estimateGamingFps(cpus);

  const plain = <T>(file: PartFile) => (inputs.sheets[file] as PartRow[]).map((row) => ({ ...row, source: curated(row) }) as T);
  const gnCoolers = inputs.gnCoolerCsv ? readGnCoolerCsv(inputs.gnCoolerCsv) : new Map();
  const coolers = (inputs.sheets.coolers as CoolerRow[]).map(({ gn_label, ...row }) => {
    const t = gn_label ? gnCoolers.get(gn_label) : undefined;
    if (gn_label && inputs.gnCoolerCsv && !t) throw new Error(`coolers ${row.id}: no "${gn_label}" in ${GN_COOLER_CSV}`);
    const thermals = t ? { cpu_c: t.cpu_c, rank: t.rank, of: t.of, source: `${GN_COOLER_SOURCE}: "${t.label}"` } : null;
    return { ...row, thermals, source: curated(row) } as Cooler;
  });
  const gnCases = inputs.gnCaseCsv ? readGnCaseCsv(inputs.gnCaseCsv) : new Map();
  const cases: Case[] = (inputs.sheets.cases as CaseRow[]).map(({ gn_labels = [], ...row }) => {
    const tested = gn_labels.map((label) => {
      const t = gnCases.get(label);
      if (inputs.gnCaseCsv && !t) throw new Error(`cases ${row.id}: no "${label}" in ${GN_CASE_CSV}`);
      return t;
    }).filter((t) => t !== undefined);
    const warmest = tested.sort((a, b) => b.cpu_c + b.gpu_c - (a.cpu_c + a.gpu_c))[0];
    const thermals = warmest
      ? { cpu_c: warmest.cpu_c, gpu_c: warmest.gpu_c, rank: warmest.rank, of: warmest.of, source: `${GN_CASE_SOURCE}: "${warmest.label}"` }
      : null;
    const size = caseSizeClass(row.supported_mb_form_factors);
    if (row.size_class !== size) throw new Error(`cases ${row.id}: size_class "${row.size_class}", but its largest board makes it "${size}" (src/types/common.ts)`);
    return { ...row, thermals, source: curated(row) };
  });
  const catalog: Omit<Catalog, "prices"> = {
    cpus,
    gpu_families,
    gpu_variants: plain("gpu_variants"),
    motherboards: plain("motherboards"),
    memory: plain("memory"),
    psus: plain("psus"),
    cases,
    coolers,
    storage: plain("storage"),
  };

  const issues = validateCatalog({ ...catalog, prices: [] });
  if (issues.length) throw new Error(`candidate catalog is invalid:\n${issues.map((i) => `  ${i.path}: ${i.message}`).join("\n")}`);

  const ids = new Set(cpus.map((c) => c.id));
  const gnReport: Report["gn"] = {
    reference: GN_REFERENCE, referenceFps: gn.referenceFps, anchorFps, anchorGpu: anchor.name, games: gn.games,
    used: cpus.filter((c) => c.perf.source.includes("GamersNexus")).map((c) => ({ id: c.id, fps: c.perf.gaming_fps!, raw: gn.byId.get(c.id)!.fps, games: gn.byId.get(c.id)!.games })),
    tooFewGames: [...gn.byId].filter(([id, g]) => ids.has(id) && g.games < GN_MIN_GAMES).map(([id, g]) => `${id} (${g.games})`),
    notInCatalog: [...gn.byId].filter(([id]) => !ids.has(id)).map(([id, g]) => `${id} (${g.fps})`),
    skippedVariants: gn.skippedVariants, unknownLabels: gn.unknownLabels,
  };
  const familyIds = new Set(gpu_families.map((g) => g.id));
  const uniq = (xs: string[]) => [...new Set(xs)].sort();
  const gnGpuReport: Report["gnGpu"] = {
    reference: GN_GPU_REFERENCE,
    bridge: GN_GPU_BRIDGE,
    byRes: Object.fromEntries(FPS_FIELDS.map((f) => [f, { games: gnGpu[f].games, bridgedGames: gnGpu[f].bridgedGames, referenceFps: gnGpu[f].referenceFps, anchorFps: refRow[f]! }])) as Report["gnGpu"]["byRes"],
    rows: gnGpuRows,
    notInCatalog: uniq(FPS_FIELDS.flatMap((f) => [...gnGpu[f].byId.keys()].filter((id) => !familyIds.has(id)))),
    skippedVariants: uniq(FPS_FIELDS.flatMap((f) => gnGpu[f].skippedVariants)),
    unknownLabels: uniq(FPS_FIELDS.flatMap((f) => gnGpu[f].unknownLabels)),
  };
  const gameFps = buildGameFps(gnCpuCharts, gnGpuCharts, ids, familyIds);
  return { catalog, gameFps, report: { ...makeReport(catalog, sheet, usedRows, inputs.lookupNames), gn: gnReport, gnGpu: gnGpuReport } };
}

// GN's per-game FPS for the results page (GameFps in src/types/catalog.ts): every GPU chart's game, with
// the GPU FPS at each resolution and, where GN's CPU charts include the game, the CPU-limited FPS. Only
// catalog parts are kept.
export function buildGameFps(cpuRows: GnRow[], gpuRows: GnRow[], cpuIds: Set<string>, gpuIds: Set<string>): GameFps {
  const keep = (c: GnGameChart, ids: Set<string>): GameFpsChart => ({
    settings: c.settings,
    fps: [...c.fps].filter(([id]) => ids.has(id)).map(([id, fps]) => ({ id, fps })),
  });
  const cpu = new Map(gnCpuPerGame(cpuRows, GN_REFERENCE).map((c) => [c.key, c]));
  const games = new Map<string, GameFps["games"][number]>();
  for (const [res, gnRes] of [["1080p", "1080p"], ["1440p", "1440p"], ["4k", "4K"]] as const) {
    for (const c of gnGpuPerGame(gpuRows, gnRes)) {
      if (!games.has(c.key)) games.set(c.key, { name: c.game, gpu: {}, cpu: cpu.has(c.key) ? keep(cpu.get(c.key)!, cpuIds) : null });
      games.get(c.key)!.gpu[res] = keep(c, gpuIds);
    }
  }
  const out: GameFps = {
    source: "GamersNexus benchmark charts (gamersnexus.net), read from the chart images",
    gpu_test_system: "AMD Ryzen 7 9800X3D",
    cpu_test_system: "NVIDIA RTX 5090",
    games: [...games.values()].sort((a, b) => a.name.localeCompare(b.name)),
  };
  assertValid(gameFpsCheck, out, "game_fps.json");
  return out;
}

// The same name key the results page matches current parts with (src/pages/results/current.ts).
const compact = (s: string) => modelKey(s.replace(/\([^)]*\)/g, " ")).replace(/ /g, "");

function makeReport(catalog: Omit<Catalog, "prices">, sheet: GpuSheetRow[], used: Set<GpuSheetRow>, lookup?: Inputs["lookupNames"]): Omit<Report, "gn" | "gnGpu"> {
  const bySource: Record<string, number> = {};
  const nullFields: Report["nullFields"] = [];
  for (const file of PART_FILES) {
    for (const part of catalog[file] as unknown as Record<string, unknown>[]) {
      const src = String(part.source);
      bySource[src] = (bySource[src] ?? 0) + 1;
      const fields = Object.entries(part).filter(([, v]) => v === null).map(([k]) => k);
      if (fields.length) nullFields.push({ id: String(part.id), fields });
    }
  }
  const withVariant = new Set(catalog.gpu_variants.map((v) => v.family_id));
  const lookupKeys = (names: string[]) => new Set(names.map(compact));
  const cpuKeys = lookup && lookupKeys(lookup.cpu), gpuKeys = lookup && lookupKeys(lookup.gpu);
  return {
    counts: Object.fromEntries(PART_FILES.map((f) => [f, catalog[f].length])) as Record<PartFile, number>,
    bySource,
    gpuWithoutFps: catalog.gpu_families.filter((g) => g.perf.r1080_fps === null).map((g) => g.id),
    cpuWithoutMulti: catalog.cpus.filter((c) => c.perf.multi === null).map((c) => c.id),
    cpuWithoutSingle: catalog.cpus.filter((c) => c.perf.single === null).map((c) => c.id),
    cpuWithoutGamingFps: catalog.cpus.filter((c) => c.perf.gaming_fps === null).map((c) => c.id),
    cpuFpsEstimated: catalog.cpus.filter((c) => c.perf.source.includes("gaming_fps: estimated")).map((c) => `${c.id} ${c.perf.gaming_fps}`),
    unusedSheetRows: sheet.filter((r) => !used.has(r)).map((r) => `line ${r.line}: ${r.name} (${r.vram_gb} GB)`),
    nullFields,
    comparisonOnlyGpus: catalog.gpu_families.filter((g) => !withVariant.has(g.id)).map((g) => g.id),
    notInLookup: {
      cpu: cpuKeys ? catalog.cpus.filter((c) => !cpuKeys.has(compact(c.name))).map((c) => c.id) : [],
      gpu: gpuKeys ? catalog.gpu_families.filter((g) => !gpuKeys.has(compact(g.name))).map((g) => g.id) : [],
    },
  };
}

const list = (ids: string[]) => (ids.length ? ids.map((i) => `\`${i}\``).join(", ") : "none");

export function reportMarkdown(r: Report): string {
  const lines = [
    "# Candidate catalog report",
    "",
    `Generated by \`npm run candidates\` (pipeline/specs/candidates.ts) from \`${SOURCE_DIR}/\`. Do not edit by hand.`,
    "",
    "## Counts",
    "",
    "| File | Records |",
    "|---|---|",
    ...PART_FILES.map((f) => `| ${f} | ${r.counts[f]} |`),
    "",
    "## Spec sources",
    "",
    "| Source | Records |",
    "|---|---|",
    ...Object.entries(r.bySource).map(([s, n]) => `| ${s} | ${n} |`),
    "",
    "## Score gaps",
    "",
    `- **GPU families without FPS** (not on the GPU sheet): ${list(r.gpuWithoutFps)}`,
    `- **CPUs without gaming_fps** (not in enough GamersNexus 1080p charts, and no PassMark score to estimate from): ${list(r.cpuWithoutGamingFps)}`,
    `- **CPU gaming_fps estimated** (closest measured CPU of the same maker and X3D class, times the PassMark single-thread ratio): ${list(r.cpuFpsEstimated)}`,
    `- **CPUs without a multi index** (not in Blender Open Data): ${list(r.cpuWithoutMulti)}`,
    `- **CPUs without a single index** (not on PassMark's single-thread chart): ${list(r.cpuWithoutSingle)}`,
    "- **Not sourced for any part yet:** GPU `rt`.",
    `- **GPU sheet rows no family uses:** ${r.unusedSheetRows.length ? r.unusedSheetRows.join("; ") : "none"}`,
    "",
    "## CPU gaming caps (GamersNexus)",
    "",
    `Each CPU's FPS relative to the \`${r.gn.reference}\` in the same chart, averaged per game then across games (geometric means), then scaled so the \`${r.gn.reference}\` = ${r.gn.anchorFps} FPS, the GPU sheet's best 1080p result (${r.gn.anchorGpu}). GN's own numbers run lower (the reference averages ${r.gn.referenceFps.toFixed(1)} FPS there) because its charts are deliberately CPU-bound. ${r.gn.games.length} games at 1080p: ${r.gn.games.join(", ")}.`,
    "",
    "| CPU | gaming_fps | GN FPS (unscaled) | Games |",
    "|---|---|---|---|",
    ...r.gn.used.sort((a, b) => b.fps - a.fps).map((u) => `| \`${u.id}\` | ${u.fps} | ${u.raw} | ${u.games} |`),
    "",
    `- **In too few games** (fewer than ${GN_MIN_GAMES}): ${list(r.gn.tooFewGames)}`,
    `- **On the charts but not in the catalog:** ${list(r.gn.notInCatalog)}`,
    `- **Variant rows skipped:** ${r.gn.skippedVariants.join("; ") || "none"}`,
    `- **Labels the mapping doesn't know:** ${r.gn.unknownLabels.join("; ") || "none"}`,
    "",
    "## GPU FPS (GamersNexus and the GPU sheet)",
    "",
    `**GN value:** at each resolution, each GPU's FPS relative to the \`${r.gnGpu.reference}\` in the same chart, averaged per game then across games (geometric means), then scaled so the \`${r.gnGpu.reference}\` keeps its GPU sheet value. Games marked † leave out the \`${r.gnGpu.reference}\`; there each GPU is compared with the \`${r.gnGpu.bridge}\`, times the \`${r.gnGpu.bridge}\`'s ratio to the \`${r.gnGpu.reference}\` in the other games. GN's test system is a Ryzen 7 9800X3D.`,
    "",
    `**FPS used:** the weighted geometric mean of the sheet value (an average over many games, weighted as ${SHEET_WEIGHT} games) and the GN value (weighted by its game count). With one source, that source alone (GN alone needs ${GN_MIN_GAMES} games).`,
    "",
    "| Resolution | Games | RTX 5090: sheet (anchor) | RTX 5090: GN's own FPS (its games) |",
    "|---|---|---|---|",
    ...FPS_FIELDS.map((f) => `| ${GN_RESOLUTIONS[f]} | ${r.gnGpu.byRes[f].games.length}: ${r.gnGpu.byRes[f].games.map((g) => (r.gnGpu.byRes[f].bridgedGames.includes(g) ? `${g} †` : g)).join(", ")} | ${r.gnGpu.byRes[f].anchorFps} | ${r.gnGpu.byRes[f].referenceFps.toFixed(1)} |`),
    "",
    "Each cell: **FPS used** (sheet / GN value × GN games). *Italics*: sheet only. GN/sheet compares the two sources.",
    "",
    "| GPU family | 1080p | 1440p | 4K | GN/sheet (1080p / 1440p / 4K) |",
    "|---|---|---|---|---|",
    ...[...r.gnGpu.rows].sort((a, b) => (b.fps.r1440_fps.used ?? 0) - (a.fps.r1440_fps.used ?? 0)).map((row) => {
      const cell = (f: GpuFpsField) => {
        const { used, sheet, gn, games } = row.fps[f];
        return gn !== null ? `**${used ?? "–"}** (${sheet ?? "–"} / ${Math.round(gn)} × ${games})` : `*${used ?? "–"}*`;
      };
      const ratio = (f: GpuFpsField) => {
        const { sheet, gn } = row.fps[f];
        return gn !== null && sheet ? (gn / sheet).toFixed(2) : "–";
      };
      return `| \`${row.id}\` | ${FPS_FIELDS.map(cell).join(" | ")} | ${FPS_FIELDS.map(ratio).join(" / ")} |`;
    }),
    "",
    `- **On the charts but not in the catalog:** ${list(r.gnGpu.notInCatalog)}`,
    `- **Rows skipped** (systems, workstation cards, other settings): ${r.gnGpu.skippedVariants.join("; ") || "none"}`,
    `- **Labels the mapping doesn't know** (mostly OCR-garbled names): ${r.gnGpu.unknownLabels.join("; ") || "none"}`,
    "",
    "## Comparison-only GPU families",
    "",
    "These have scores but no variant, so they can stand in for a user's current card but are never recommended:",
    "",
    list(r.comparisonOnlyGpus),
    "",
    "## Not selectable on My PC",
    "",
    "No lookup-catalog part has the same name, so a user can't pick these as their current part:",
    "",
    `- CPUs: ${list(r.notInLookup.cpu)}`,
    `- GPU families: ${list(r.notInLookup.gpu)}`,
    "",
    "## Unknown spec fields",
    "",
    "Null fields the compatibility engine will report as unknown (perf gaps are listed above):",
    "",
    ...(r.nullFields.length ? r.nullFields.map((n) => `- \`${n.id}\`: ${n.fields.join(", ")}`) : ["none"]),
    "",
  ];
  return lines.join("\n");
}

// One record per line, so diffs show which part changed.
const toJson = (rows: unknown[]) => `[\n${rows.map((r) => JSON.stringify(r)).join(",\n")}\n]\n`;

function main() {
  const read = (p: string) => readFileSync(join(ROOT, p), "utf8");
  const sheets = Object.fromEntries(PART_FILES.map((f) => [f, JSON.parse(read(`${SOURCE_DIR}/${f}.json`))])) as Inputs["sheets"];
  const names = (p: string) => (JSON.parse(read(p)) as { name: string }[]).map((x) => x.name);
  const { catalog, gameFps, report } = buildCandidates({
    sheets,
    gpuSheetCsv: read(GPU_SHEET),
    bench: JSON.parse(read(BENCH)),
    gnCsv: read(GN_CSV),
    gnGpuCsv: read(GN_GPU_CSV),
    gnCaseCsv: read(GN_CASE_CSV),
    gnCoolerCsv: read(GN_COOLER_CSV),
    passmarkCsv: read(PASSMARK_CSV),
    lookupNames: { cpu: names("public/data/cpu.json"), gpu: names("public/data/gpu.json") },
  });
  mkdirSync(join(ROOT, OUT_DIR), { recursive: true });
  for (const file of PART_FILES) writeFileSync(join(ROOT, OUT_DIR, `${file}.json`), toJson(catalog[file]));
  writeFileSync(join(ROOT, OUT_DIR, "game_fps.json"), `${JSON.stringify(gameFps)}\n`);
  writeFileSync(join(ROOT, OUT_DIR, "report.md"), reportMarkdown(report));
  console.log(`Wrote ${OUT_DIR}/: ${PART_FILES.map((f) => `${report.counts[f]} ${f}`).join(", ")}`);
  if (report.gpuWithoutFps.length) console.log(`GPU families without FPS: ${report.gpuWithoutFps.join(", ")}`);
  const gnGpuCount = (f: GpuFpsField) => report.gnGpu.rows.filter((r) => r.fps[f].gn !== null).length;
  console.log(`GPU FPS blended with GamersNexus (1080p / 1440p / 4K): ${FPS_FIELDS.map(gnGpuCount).join(" / ")} of ${report.counts.gpu_families} families; the rest from ${GPU_SHEET} alone`);
  console.log(`CPU gaming_fps from GamersNexus: ${report.gn.used.length} of ${report.counts.cpus} (${report.gn.games.length} games)`);
  console.log(`Case thermals from GamersNexus: ${catalog.cases.filter((c) => c.thermals).length} of ${report.counts.cases}`);
  console.log(`Cooler thermals from GamersNexus: ${catalog.coolers.filter((c) => c.thermals).length} of ${report.counts.coolers}`);
  if (report.cpuFpsEstimated.length) console.log(`CPU gaming_fps estimated from PassMark: ${report.cpuFpsEstimated.join(", ")}`);
  if (report.cpuWithoutGamingFps.length) console.log(`CPUs without gaming_fps: ${report.cpuWithoutGamingFps.join(", ")}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
