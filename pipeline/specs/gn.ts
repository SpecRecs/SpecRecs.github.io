// GamersNexus benchmark charts, extracted from the chart images by pipeline/specs/gn_charts/:
//   - CPU charts (data/cpu_game_perf/gn_cpu_benchmarks.csv) -> cpu.perf.gaming_fps
//   - GPU charts (data/gn_gpu_perf/gn_gpu_benchmarks.csv)   -> gpu_family.perf.r1080/r1440/r4k_fps
// Maps GN's labels to candidate IDs and turns per-chart FPS into one ratio per part. No I/O here.
//
// Method (see docs/agent-plan.md §6, M1 status):
//   1. Use FPS charts only, at the resolution being scored; skip rows still flagged REVIEW.
//   2. Use only stock retail parts: overclocking-profile, memory-variant, Steam Machine and
//      max-settings rows are skipped.
//   3. In each chart, divide every part's FPS by the reference part's FPS in the same chart. This cancels
//      differences between games and settings, so a part missing from some games isn't biased.
//   4. Geometric mean of those ratios per game (a game with two charts counts once), then across games.
//   5. The caller scales the ratio onto data/source/gpu-data.csv (candidates.ts), so GN and sheet values
//      share one scale: CPUs with the 9800X3D = the sheet's best 1080p result, GPUs with the RTX 5090 =
//      the sheet's RTX 5090 at each resolution.
import { parseCsv } from "./sources.ts";
import { slugify } from "../../src/types/ids.ts";

export interface GnRow {
  game: string;
  res_settings: string;
  metric: string; // "fps" or "sim_seconds"
  label: string; // the chart's CPU or GPU label
  avg: number | null;
  status: string;
}

// Reads either extracted CSV: the label column is cpu_label or gpu_label.
export function readGnCsv(csv: string): GnRow[] {
  const [header, ...rows] = parseCsv(csv);
  const col = (...names: string[]) => {
    const i = header.findIndex((h) => names.includes(h));
    if (i < 0) throw new Error(`GamersNexus CSV: no "${names.join('" or "')}" column`);
    return i;
  };
  const c = { game: col("game"), res: col("res_settings"), metric: col("metric"), label: col("cpu_label", "gpu_label"), avg: col("avg"), status: col("status") };
  return rows.filter((r) => r.length > 1).map((r) => ({
    game: r[c.game], res_settings: r[c.res], metric: r[c.metric], label: r[c.label].trim(),
    avg: r[c.avg] === "" ? null : Number(r[c.avg]), status: r[c.status],
  }));
}

// GN case thermal charts (data/gn_case_perf/gn_case_benchmarks.csv, checked against the bars by
// gn_charts/extract_cases.py): degrees C over room temperature per tested case configuration, ranked
// by the mean of the CPU (P-core) and GPU temperatures, coolest first.
export interface GnCaseThermals { label: string; cpu_c: number; gpu_c: number; rank: number; of: number }
export function readGnCaseCsv(csv: string): Map<string, GnCaseThermals> {
  const [header, ...rows] = parseCsv(csv);
  const at = (name: string) => {
    const i = header.indexOf(name);
    if (i < 0) throw new Error(`GamersNexus case CSV: no "${name}" column`);
    return i;
  };
  const [label, cpu, gpu] = [at("case_label"), at("cpu_pcore"), at("gpu")];
  const all = rows.filter((r) => r.length > 1).map((r) => ({ label: r[label].trim(), cpu_c: Number(r[cpu]), gpu_c: Number(r[gpu]) }));
  const mean = (t: { cpu_c: number; gpu_c: number }) => (t.cpu_c + t.gpu_c) / 2;
  const sorted = [...all].sort((a, b) => mean(a) - mean(b));
  return new Map(sorted.map((t) => [t.label, { ...t, rank: sorted.findIndex((s) => mean(s) === mean(t)) + 1, of: all.length }]));
}

// GN CPU cooler chart (data/gn_cooler_perf/gn_cooler_benchmarks.csv, checked against the bars by
// gn_charts/extract_cases.py): CPU (Tdie) degrees C over room temperature per cooler, ranked coolest first.
export interface GnCoolerThermals { label: string; cpu_c: number; rank: number; of: number }
export function readGnCoolerCsv(csv: string): Map<string, GnCoolerThermals> {
  const [header, ...rows] = parseCsv(csv);
  const [label, tdie] = ["cooler_label", "tdie"].map((n) => {
    const i = header.indexOf(n);
    if (i < 0) throw new Error(`GamersNexus cooler CSV: no "${n}" column`);
    return i;
  });
  const all = rows.filter((r) => r.length > 1).map((r) => ({ label: r[label].trim(), cpu_c: Number(r[tdie]) })).sort((a, b) => a.cpu_c - b.cpu_c);
  return new Map(all.map((t) => [t.label, { ...t, rank: all.findIndex((s) => s.cpu_c === t.cpu_c) + 1, of: all.length }]));
}

// ---- Labels ----

// CPU rows that aren't a stock retail CPU: overclocking profiles, non-default memory, other systems.
const CPU_VARIANT = /w\/ PPP|DDR[45]-\d+|Steam Machine|Stock Validation|\(DX\d+\)/i;

// GN CPU label -> candidate ID, or null for a variant row or a label this mapping doesn't know.
//   "AMD R5 5600X" -> ryzen-5-5600x, "Intel i5-14600K" -> core-i5-14600k,
//   "Intel Core Ultra 5 250K Plus" -> core-ultra-5-250k-plus
export function gnCpuId(raw: string): string | null {
  const label = raw.replace(/\s+[|Il]$/, ""); // OCR picks up an error-bar tick after some labels
  if (CPU_VARIANT.test(label)) return null;
  let m = label.match(/^AMD R(\d) (\w+)$/);
  if (m) return `ryzen-${m[1]}-${slugify(m[2])}`;
  m = label.match(/^Intel (i\d-\w+)$/);
  if (m) return `core-${slugify(m[1])}`;
  m = label.match(/^Intel Core (Ultra \d \w+(?: Plus)?)$/);
  if (m) return `core-${slugify(m[1])}`;
  return null;
}

// GPU rows that aren't a retail card at the chart's settings: whole systems, workstation cards, and
// rows run at other settings than the rest of the chart ("* NVIDIA RTX 5090 FE MAX SETTINGS").
const GPU_VARIANT = /Steam Machine|MAX SETTINGS|Arc Pro|^\*/i;

// Families the catalog splits by VRAM, and the size GN tested when a label doesn't say. GN's own
// labels settle each: "PNY RTX 5060 Ti 16GB", "AMD RX 9060 XT 16GB Ref", "EVGA RTX 3060 12GB" and
// "EVGA RTX 3080 10GB" appear on some charts for the same cards; the 3050 XC Black is 8 GB and the
// Acer A770 BiFrost 16 GB.
const DEFAULT_VRAM: Record<string, number> = {
  "rtx-5060-ti": 16, "rx-9060-xt": 16, "rtx-4060-ti": 8, "rtx-3060": 12, "rtx-3080": 10, "rtx-3050": 8, "arc-a770": 16,
};

// GN GPU label -> gpu_family ID, or null for a variant row or a label this mapping doesn't know.
//   "Sapphire RX 9070 XT Pulse" -> rx-9070-xt, "ASUS RTX 4070 TI Super TUF" -> rtx-4070-ti-super,
//   "PNY RTX 5060 Ti" -> rtx-5060-ti-16gb, "Intel Arc B580 Ref" -> arc-b580
export function gnGpuId(raw: string): string | null {
  if (GPU_VARIANT.test(raw)) return null;
  // OCR sometimes reads Latin X/T as Cyrillic (ХТ) or drops the space in "TIFTW3".
  const label = raw.replace(/Х/g, "X").replace(/Т/g, "T").replace(/\s*\($/, "");
  const vram = label.match(/\b(\d+)GB\b/)?.[1];
  const nv = label.match(/\b(RTX|GTX) (\d{4})((?: ?Ti(?=\s|FTW|$))?)((?: Super)?)/i);
  const amd = label.match(/\bRX (\d{4})((?: XTX| XT| GRE)?)(?=\s|$)/);
  const arc = label.match(/\bArc ([AB]\d{3})\b/);
  const base = nv ? [nv[1], nv[2], nv[3] && "ti", nv[4] && "super"].filter(Boolean).join("-").toLowerCase()
    : amd ? ["rx", amd[1], amd[2].trim()].filter(Boolean).join("-").toLowerCase()
    : arc ? `arc-${arc[1].toLowerCase()}`
    : null;
  if (!base) return null;
  const size = vram ? Number(vram) : DEFAULT_VRAM[base];
  return base in DEFAULT_VRAM ? `${base}-${size}gb` : base;
}

// ---- Ratios ----

export interface GnRelative {
  reference: string;
  referenceFps: number; // the reference's own GN FPS, geometric mean over its games (for the report)
  games: string[]; // games used (charts that include the reference, or the bridge)
  bridgedGames: string[]; // games scored through the bridge part only
  byId: Map<string, { fps: number; ratio: number; games: number }>; // fps: ratio × referenceFps, GN's scale
  skippedVariants: string[]; // distinct labels skipped as variants
  unknownLabels: string[]; // labels the mapping couldn't place
}

const geomean = (xs: number[]) => Math.exp(xs.reduce((s, x) => s + Math.log(x), 0) / xs.length);

// Steps 3 and 4 of the method, for rows already filtered to one resolution. A chart without the
// reference still counts when it has `bridge`: ratios there are to the bridge, times the bridge's own
// ratio to the reference from the charts that have both.
function relativeTo(rows: GnRow[], reference: string, toId: (label: string) => string | null, variant: RegExp, bridge?: string): GnRelative {
  const usable = rows.filter((r) => r.metric === "fps" && r.avg !== null && r.avg > 0 && !r.status.startsWith("REVIEW"));
  const skippedVariants = new Set<string>(), unknownLabels = new Set<string>();

  // chart (game + settings) -> ID -> FPS
  const charts = new Map<string, { game: string; fps: Map<string, number> }>();
  for (const r of usable) {
    const id = toId(r.label);
    if (!id) {
      (variant.test(r.label) ? skippedVariants : unknownLabels).add(r.label);
      continue;
    }
    const key = `${r.game} | ${r.res_settings}`;
    if (!charts.has(key)) charts.set(key, { game: r.game, fps: new Map() });
    charts.get(key)!.fps.set(id, r.avg!);
  }

  // ID -> game -> ratios to the reference, one per chart
  const ratios = new Map<string, Map<string, number[]>>();
  const add = (id: string, game: string, ratio: number) => {
    if (!ratios.has(id)) ratios.set(id, new Map());
    const g = ratios.get(id)!;
    if (!g.has(game)) g.set(game, []);
    g.get(game)!.push(ratio);
  };
  const refFps = new Map<string, number[]>(); // game -> the reference's FPS, one per chart
  for (const { game, fps } of charts.values()) {
    const ref = fps.get(reference);
    if (!ref) continue; // bridged below, or can't be scaled
    if (!refFps.has(game)) refFps.set(game, []);
    refFps.get(game)!.push(ref);
    for (const [id, v] of fps) add(id, game, v / ref);
  }
  if (!refFps.size) throw new Error(`no GamersNexus FPS chart at this resolution includes the reference ${reference}`);

  const bridged = new Set<string>();
  const bridgeGames = bridge ? ratios.get(bridge) : undefined;
  if (bridge && bridgeGames) {
    const bridgeRatio = geomean([...bridgeGames.values()].map(geomean)); // from direct charts only
    for (const { game, fps } of charts.values()) {
      const b = fps.get(bridge);
      if (fps.has(reference) || !b) continue;
      bridged.add(game);
      for (const [id, v] of fps) add(id, game, (v / b) * bridgeRatio);
    }
  }

  const referenceFps = geomean([...refFps.values()].map(geomean));
  const byId = new Map<string, { fps: number; ratio: number; games: number }>();
  for (const [id, games] of ratios) {
    const ratio = geomean([...games.values()].map(geomean));
    byId.set(id, { fps: Math.round(ratio * referenceFps), ratio, games: games.size });
  }
  return {
    reference, referenceFps, games: [...new Set([...refFps.keys(), ...bridged])].sort(), bridgedGames: [...bridged].sort(), byId,
    skippedVariants: [...skippedVariants].sort(), unknownLabels: [...unknownLabels].sort(),
  };
}

// CPU gaming caps: 1080p charts only (gaming_fps is defined at 1080p).
export type GnGaming = GnRelative;
export function gnGamingFps(rows: GnRow[], reference: string): GnGaming {
  return relativeTo(rows.filter((r) => r.res_settings.startsWith("1080p")), reference, gnCpuId, CPU_VARIANT);
}

// ---- Per-game FPS (for the results page's per-game breakdown) ----

export interface GnGameChart {
  game: string; // as GN's title has it, minus a trailing " Benchmark"
  key: string; // matches the same game across CPU and GPU charts ("FFXIV: Dawntrail" = "FFXIV Dawntrail")
  settings: string; // the chart's resolution and settings, e.g. "1440p/Ultra"
  fps: Map<string, number>; // ID -> GN's average FPS
}

export const gameKey = (game: string) => game.replace(/\s*Benchmark\b/i, "").replace(/[^A-Za-z0-9]+/g, " ").trim().toLowerCase();

// One chart per game at a resolution: the one with the most rows (a game may have a second chart at
// other settings, e.g. Crimson Desert's "Cinematic" with 6 cards). Unmapped and variant rows are left
// out; two labels for the same part in one chart are averaged.
function perGame(rows: GnRow[], res: string, toId: (label: string) => string | null, pick: (charts: GnRow[][]) => GnRow[]): GnGameChart[] {
  const charts = new Map<string, GnRow[]>();
  for (const r of rows) {
    if (r.metric !== "fps" || !r.res_settings.startsWith(res) || r.avg === null || r.avg <= 0 || r.status.startsWith("REVIEW")) continue;
    const k = `${r.game} | ${r.res_settings}`;
    if (!charts.has(k)) charts.set(k, []);
    charts.get(k)!.push(r);
  }
  const byGame = new Map<string, GnRow[][]>();
  for (const chart of charts.values()) {
    const k = gameKey(chart[0].game);
    if (!byGame.has(k)) byGame.set(k, []);
    byGame.get(k)!.push(chart);
  }
  return [...byGame].map(([key, cs]) => {
    const chart = pick(cs);
    const sums = new Map<string, number[]>();
    for (const r of chart) {
      const id = toId(r.label);
      if (!id) continue;
      if (!sums.has(id)) sums.set(id, []);
      sums.get(id)!.push(r.avg!);
    }
    const fps = new Map([...sums].map(([id, v]) => [id, Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 10) / 10]));
    return { game: chart[0].game.replace(/\s*Benchmark$/i, ""), key, settings: chart[0].res_settings, fps };
  }).sort((a, b) => a.game.localeCompare(b.game));
}

const mostRows = (charts: GnRow[][]) => [...charts].sort((a, b) => b.length - a.length)[0];

// GPU FPS per game at one resolution (GN's GPU test system: a Ryzen 7 9800X3D).
export const gnGpuPerGame = (rows: GnRow[], res: "1080p" | "1440p" | "4K") => perGame(rows, res, gnGpuId, mostRows);

// CPU limits per game, from the 1080p CPU charts (RTX 5090). Where a game has charts at two settings,
// the heavier one (lower FPS for the reference CPU) is kept, as closer to the GPU charts' settings.
export function gnCpuPerGame(rows: GnRow[], reference: string): GnGameChart[] {
  const refFps = (chart: GnRow[]) => chart.find((r) => gnCpuId(r.label) === reference)?.avg ?? Infinity;
  return perGame(rows, "1080p", gnCpuId, (charts) => [...charts].sort((a, b) => refFps(a) - refFps(b) || b.length - a.length)[0]);
}

// GPU FPS: one result per resolution. Some charts leave out the reference (RTX 5090) but include the
// bridge (RTX 4090).
export const GN_RESOLUTIONS = { r1080_fps: "1080p", r1440_fps: "1440p", r4k_fps: "4K" } as const;
export type GpuFpsField = keyof typeof GN_RESOLUTIONS;
export function gnGpuFps(rows: GnRow[], reference: string, bridge?: string): Record<GpuFpsField, GnRelative> {
  const at = (res: string) => relativeTo(rows.filter((r) => r.res_settings.startsWith(res)), reference, gnGpuId, GPU_VARIANT, bridge);
  return { r1080_fps: at("1080p"), r1440_fps: at("1440p"), r4k_fps: at("4K") };
}
