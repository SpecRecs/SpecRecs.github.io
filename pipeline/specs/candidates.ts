// M1: builds the candidate catalog from the curated sheets in data/source/candidates/, filling scores
// from data/source/gpu-data.csv (GPU FPS), GamersNexus CPU charts (CPU gaming_fps, see gn.ts),
// PassMark's single-thread chart (CPU single-thread index, see passmark.ts) and Blender Open Data (CPU
// multi-thread index). Validates the result against src/types/ and writes data/candidates/*.json plus report.md.
//
//   npm run candidates
//
// Prices are not part of M1 (M3 / M5), so validation runs with an empty price list and no
// prices.json is written.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { modelKey } from "../../src/build/format.ts";
import type { Catalog } from "../../src/types/catalog.ts";
import type { Cpu, GpuFamily } from "../../src/types/parts.ts";
import { validateCatalog } from "../../src/types/validators.ts";
import { gnGamingFps, readGnCsv, type GnGaming } from "./gn.ts";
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
const GN_MIN_GAMES = 3; // fewest games before a CPU's GN result is used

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

export const PART_FILES = ["cpus", "gpu_families", "gpu_variants", "motherboards", "memory", "psus", "cases", "coolers", "storage"] as const;
type PartFile = (typeof PART_FILES)[number];

export interface Inputs {
  sheets: Record<PartFile, unknown[]>;
  gpuSheetCsv: string;
  bench: unknown;
  gnCsv: string;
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
  gn: { reference: string; referenceFps: number; anchorFps: number; anchorGpu: string; games: string[]; used: { id: string; fps: number; raw: number; games: number }[];
    tooFewGames: string[]; notInCatalog: string[]; skippedVariants: string[]; unknownLabels: string[] };
  unusedSheetRows: string[];
  nullFields: { id: string; fields: string[] }[];
  comparisonOnlyGpus: string[]; // families with scores but no variant to buy
  notInLookup: { cpu: string[]; gpu: string[] };
}

const curated = (row: PartRow) => row.source ?? `curated: ${SOURCE_DIR} (${CURATED_ON})`;

export function buildCandidates(inputs: Inputs): { catalog: Omit<Catalog, "prices">; report: Report } {
  const sheet = readGpuSheet(inputs.gpuSheetCsv);
  const blender = readBlenderCpus(inputs.bench);
  const reference = blender.scores.get(CPU_REFERENCE_BLENDER);
  if (!reference) throw new Error(`bench.json has no "${CPU_REFERENCE_BLENDER}" (the CPU reference part)`);
  const passmark = readPassmarkCsv(inputs.passmarkCsv);
  const passmarkRef = passmark.marks.get(CPU_REFERENCE_PASSMARK);
  if (!passmarkRef) throw new Error(`${PASSMARK_CSV} has no "${CPU_REFERENCE_PASSMARK}" (the CPU reference part)`);
  const gn: GnGaming = gnGamingFps(readGnCsv(inputs.gnCsv), GN_REFERENCE);
  const anchor = sheet.reduce((best, r) => (r.r1080_fps !== null && r.r1080_fps > (best?.r1080_fps ?? -1) ? r : best), undefined as GpuSheetRow | undefined);
  if (!anchor?.r1080_fps) throw new Error(`${GPU_SHEET} has no 1080p FPS to anchor CPU gaming caps`);
  const anchorFps = anchor.r1080_fps;
  const gnSource = (games: number) =>
    `gaming_fps: GamersNexus CPU charts, ${games} games at 1080p, relative to the Ryzen 7 9800X3D = ${anchorFps} (${GPU_SHEET} best 1080p: ${anchor.name})`;

  // GPU families: FPS and upscaler from the sheet row with the same name and VRAM.
  const usedRows = new Set<GpuSheetRow>();
  const gpu_families: GpuFamily[] = (inputs.sheets.gpu_families as GpuFamilyRow[]).map(({ sheet: sheetName, ...row }) => {
    const match = sheetName === null ? undefined : sheet.find((r) => r.name === sheetName && r.vram_gb === row.vram_gb);
    if (sheetName !== null && !match) throw new Error(`gpu_families ${row.id}: no "${sheetName}" row with ${row.vram_gb} GB in ${GPU_SHEET}`);
    if (match) usedRows.add(match);
    const perfSource = match ? `${GPU_SHEET} line ${match.line} (${GPU_SHEET_ON}); rt: none` : "none";
    return {
      ...row,
      upscaler: match?.upscaler ?? null,
      perf: { r1080_fps: match?.r1080_fps ?? null, r1440_fps: match?.r1440_fps ?? null, r4k_fps: match?.r4k_fps ?? null, rt: null, source: perfSource },
      source: curated(row),
    };
  });

  // CPUs: single from PassMark and multi from Blender, both normalized to the 5600X. gaming_fps from the
  // sheet when it gives one (a manual override), otherwise from GamersNexus when the CPU appears in
  // enough games.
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

  const plain = <T>(file: PartFile) => (inputs.sheets[file] as PartRow[]).map((row) => ({ ...row, source: curated(row) }) as T);
  const catalog: Omit<Catalog, "prices"> = {
    cpus,
    gpu_families,
    gpu_variants: plain("gpu_variants"),
    motherboards: plain("motherboards"),
    memory: plain("memory"),
    psus: plain("psus"),
    cases: plain("cases"),
    coolers: plain("coolers"),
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
  return { catalog, report: { ...makeReport(catalog, sheet, usedRows, inputs.lookupNames), gn: gnReport } };
}

// The same name key the results page matches current parts with (src/pages/results/current.ts).
const compact = (s: string) => modelKey(s.replace(/\([^)]*\)/g, " ")).replace(/ /g, "");

function makeReport(catalog: Omit<Catalog, "prices">, sheet: GpuSheetRow[], used: Set<GpuSheetRow>, lookup?: Inputs["lookupNames"]): Omit<Report, "gn"> {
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
    `- **CPUs without gaming_fps** (not in enough GamersNexus 1080p charts): ${list(r.cpuWithoutGamingFps)}`,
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
  const { catalog, report } = buildCandidates({
    sheets,
    gpuSheetCsv: read(GPU_SHEET),
    bench: JSON.parse(read(BENCH)),
    gnCsv: read(GN_CSV),
    passmarkCsv: read(PASSMARK_CSV),
    lookupNames: { cpu: names("public/data/cpu.json"), gpu: names("public/data/gpu.json") },
  });
  mkdirSync(join(ROOT, OUT_DIR), { recursive: true });
  for (const file of PART_FILES) writeFileSync(join(ROOT, OUT_DIR, `${file}.json`), toJson(catalog[file]));
  writeFileSync(join(ROOT, OUT_DIR, "report.md"), reportMarkdown(report));
  console.log(`Wrote ${OUT_DIR}/: ${PART_FILES.map((f) => `${report.counts[f]} ${f}`).join(", ")}`);
  if (report.gpuWithoutFps.length) console.log(`GPU families without FPS: ${report.gpuWithoutFps.join(", ")}`);
  console.log(`CPU gaming_fps from GamersNexus: ${report.gn.used.length} of ${report.counts.cpus} (${report.gn.games.length} games)`);
  if (report.cpuWithoutGamingFps.length) console.log(`CPUs without gaming_fps: ${report.cpuWithoutGamingFps.join(", ")}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
