// Readers for the M1 score sources, each mapped to plain records (docs/agent-plan.md §6, M1:
// "one explicit mapping module per source"). No I/O here: callers pass file contents in.

// Rescales a raw score so the reference part's score maps to 100 (agent-plan §5, "Performance scores").
export function normalizeIndex(value: number, reference: number): number {
  if (!(reference > 0)) throw new Error(`reference score must be positive, got ${reference}`);
  return Math.round((value / reference) * 100);
}

// Minimal RFC 4180 CSV: quoted fields, doubled quotes, commas and newlines inside quotes.
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], field = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") { row.push(field); field = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field); rows.push(row); row = []; field = "";
    } else field += ch;
  }
  if (field !== "" || row.length) { row.push(field); rows.push(row); }
  return rows;
}

// --- data/source/gpu-data.csv: the hand-maintained GPU gaming sheet ---------------------------------

export interface GpuSheetRow {
  line: number; // 1-based line in the CSV, for reports
  name: string; // as written in the sheet, e.g. "GeForce RTX 5060 Ti"
  vram_gb: number;
  upscaler: string | null;
  r1080_fps: number | null;
  r1440_fps: number | null;
  r4k_fps: number | null;
}

const fps = (s: string | undefined) => {
  const n = Number((s ?? "").trim());
  return s && s.trim() !== "" && Number.isFinite(n) ? n : null;
};

// Columns are found by header text, so reordering the sheet doesn't break the import.
export function readGpuSheet(csv: string): GpuSheetRow[] {
  const [header, ...rows] = parseCsv(csv);
  const col = (prefix: string) => {
    const i = header.findIndex((h) => h.trim().startsWith(prefix));
    if (i < 0) throw new Error(`gpu-data.csv: no column starting with "${prefix}"`);
    return i;
  };
  const c = { name: col("GPU"), vram: col("VRAM"), up: col("Upscaler"), r1080: col("~ 1080p"), r1440: col("~ 1440p"), r4k: col("~ 4K") };
  return rows.flatMap((r, i) => {
    const name = r[c.name]?.trim();
    const vram = Number(r[c.vram]);
    if (!name || !Number.isFinite(vram)) return [];
    return [{
      line: i + 2, name, vram_gb: vram, upscaler: r[c.up]?.trim() || null,
      r1080_fps: fps(r[c.r1080]), r1440_fps: fps(r[c.r1440]), r4k_fps: fps(r[c.r4k]),
    }];
  });
}

// --- public/data/bench.json: Blender Open Data render scores (lookup catalog) -----------------------

export interface BlenderScore {
  score: number; // median samples per minute; higher is faster
  samples: number; // benchmark runs behind the median
}

// bench.json is { version, cpu: [[name, score, samples, device], ...], gpu: [...] }.
export function readBlenderCpus(bench: unknown): { version: string; scores: Map<string, BlenderScore> } {
  const b = bench as { version?: string; cpu?: unknown[] };
  if (!Array.isArray(b?.cpu)) throw new Error("bench.json: expected a cpu array");
  const scores = new Map<string, BlenderScore>();
  for (const row of b.cpu) {
    const [name, score, samples] = row as [string, number, number];
    if (typeof name === "string" && typeof score === "number") scores.set(name, { score, samples });
  }
  return { version: String(b.version ?? "unknown"), scores };
}
