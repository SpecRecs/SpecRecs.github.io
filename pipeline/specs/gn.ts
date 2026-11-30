// CPU gaming caps from GamersNexus CPU benchmark charts (data/cpu_game_perf/gn_cpu_benchmarks.csv,
// extracted from the chart images by pipeline/specs/gn_charts/). Maps GN's CPU labels to candidate IDs
// and turns per-chart FPS into one cpu.perf.gaming_fps per CPU. No I/O here.
//
// Method (see docs/agent-plan.md §6, M1 status):
//   1. Use FPS charts at 1080p only (gaming_fps is defined at 1080p); skip rows still flagged REVIEW.
//   2. Use only plain stock CPUs: overclocking-profile, memory-variant and Steam Machine rows are skipped.
//   3. In each chart, divide every CPU's FPS by the reference CPU's FPS in the same chart. This cancels
//      differences between games and charts, so a CPU missing from some games isn't biased.
//   4. Geometric mean of those ratios per game (a game with two charts counts once), then across games.
//   5. The caller scales the ratio onto the GPU sheet's FPS (candidates.ts: the reference CPU = the
//      sheet's best 1080p result), because GN's charts are deliberately CPU-bound and run at lower FPS
//      than the sheet's games.
import { parseCsv } from "./sources.ts";
import { slugify } from "../../src/types/ids.ts";

export interface GnRow {
  game: string;
  res_settings: string;
  metric: string; // "fps" or "sim_seconds"
  cpu_label: string;
  avg: number | null;
  status: string;
}

export function readGnCsv(csv: string): GnRow[] {
  const [header, ...rows] = parseCsv(csv);
  const col = (name: string) => {
    const i = header.indexOf(name);
    if (i < 0) throw new Error(`gn_cpu_benchmarks.csv: no "${name}" column`);
    return i;
  };
  const c = { game: col("game"), res: col("res_settings"), metric: col("metric"), cpu: col("cpu_label"), avg: col("avg"), status: col("status") };
  return rows.filter((r) => r.length > 1).map((r) => ({
    game: r[c.game], res_settings: r[c.res], metric: r[c.metric], cpu_label: r[c.cpu].trim(),
    avg: r[c.avg] === "" ? null : Number(r[c.avg]), status: r[c.status],
  }));
}

// Rows that aren't a stock retail CPU: overclocking profiles, non-default memory, other systems.
const VARIANT = /w\/ PPP|DDR[45]-\d+|Steam Machine|Stock Validation|\(DX\d+\)/i;

// GN label -> candidate ID, or null for a variant row or a label this mapping doesn't know.
//   "AMD R5 5600X" -> ryzen-5-5600x, "Intel i5-14600K" -> core-i5-14600k,
//   "Intel Core Ultra 5 250K Plus" -> core-ultra-5-250k-plus
export function gnCpuId(raw: string): string | null {
  const label = raw.replace(/\s+[|Il]$/, ""); // OCR picks up an error-bar tick after some labels
  if (VARIANT.test(label)) return null;
  let m = label.match(/^AMD R(\d) (\w+)$/);
  if (m) return `ryzen-${m[1]}-${slugify(m[2])}`;
  m = label.match(/^Intel (i\d-\w+)$/);
  if (m) return `core-${slugify(m[1])}`;
  m = label.match(/^Intel Core (Ultra \d \w+(?: Plus)?)$/);
  if (m) return `core-${slugify(m[1])}`;
  return null;
}

export interface GnGaming {
  reference: string;
  referenceFps: number; // the reference CPU's own GN FPS, geometric mean over its games (for the report)
  games: string[]; // games used (1080p FPS charts with the reference CPU)
  byId: Map<string, { fps: number; ratio: number; games: number }>; // fps: raw GN geomean equivalent
  skippedVariants: string[]; // distinct labels skipped as variants
  unknownLabels: string[]; // labels gnCpuId couldn't map
}

const geomean = (xs: number[]) => Math.exp(xs.reduce((s, x) => s + Math.log(x), 0) / xs.length);

export function gnGamingFps(rows: GnRow[], reference: string): GnGaming {
  const usable = rows.filter((r) => r.metric === "fps" && r.res_settings.startsWith("1080p") && r.avg !== null && r.avg > 0 && !r.status.startsWith("REVIEW"));
  const skippedVariants = new Set<string>(), unknownLabels = new Set<string>();

  // chart (game + settings) -> CPU ID -> FPS
  const charts = new Map<string, { game: string; fps: Map<string, number> }>();
  for (const r of usable) {
    const id = gnCpuId(r.cpu_label);
    if (!id) {
      (VARIANT.test(r.cpu_label) ? skippedVariants : unknownLabels).add(r.cpu_label);
      continue;
    }
    const key = `${r.game} | ${r.res_settings}`;
    if (!charts.has(key)) charts.set(key, { game: r.game, fps: new Map() });
    charts.get(key)!.fps.set(id, r.avg!);
  }

  // CPU ID -> game -> ratios to the reference, one per chart
  const ratios = new Map<string, Map<string, number[]>>();
  const refFps = new Map<string, number[]>(); // game -> the reference's FPS, one per chart
  for (const { game, fps } of charts.values()) {
    const ref = fps.get(reference);
    if (!ref) continue; // a chart without the reference can't be scaled
    if (!refFps.has(game)) refFps.set(game, []);
    refFps.get(game)!.push(ref);
    for (const [id, v] of fps) {
      if (!ratios.has(id)) ratios.set(id, new Map());
      const g = ratios.get(id)!;
      if (!g.has(game)) g.set(game, []);
      g.get(game)!.push(v / ref);
    }
  }
  if (!refFps.size) throw new Error(`no 1080p FPS chart includes the reference CPU ${reference}`);

  const referenceFps = geomean([...refFps.values()].map(geomean));
  const byId = new Map<string, { fps: number; ratio: number; games: number }>();
  for (const [id, games] of ratios) {
    const ratio = geomean([...games.values()].map(geomean));
    byId.set(id, { fps: Math.round(ratio * referenceFps), ratio, games: games.size });
  }
  return {
    reference, referenceFps, games: [...refFps.keys()].sort(), byId,
    skippedVariants: [...skippedVariants].sort(), unknownLabels: [...unknownLabels].sort(),
  };
}
