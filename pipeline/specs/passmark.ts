// CPU single-thread scores from PassMark's single-thread chart (cpubenchmark.net/single-thread/), the
// source of cpu.perf.single. The chart ranks ~5,850 CPUs across 8 pages by PassMark's single-thread
// CPU Mark, an average over every PerformanceTest result submitted for that CPU.
//
//   npm run passmark              # download the chart (cached in data/raw/passmark/), write the CSV
//   npm run passmark -- --refresh # download again, e.g. to pick up a newly released CPU
//
// Only the rows the candidate sheet names (cpus.json passmark_name) are written to PASSMARK_CSV, which
// is committed; npm run candidates reads that, so it needs no network. Only main() does I/O.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseCsv } from "./sources.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");
const CHART = "https://www.cpubenchmark.net/single-thread/";
const PAGES = 8;
const RAW_DIR = "data/raw/passmark";
export const PASSMARK_CSV = "data/cpu_single/passmark_single_thread.csv";
const DELAY_MS = 2000; // between page downloads

export interface PassmarkRow {
  name: string; // exactly as PassMark lists it, e.g. "AMD Ryzen 5 5600X"
  passmark_id: number; // the id in cpubenchmark.net/cpu.php?...&id=
  mark: number; // single-thread CPU Mark; higher is faster
}

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

// "Updated 30th of November 2026" -> "2026-11-30".
function chartDate(html: string): string | null {
  const m = /Updated (\d+)(?:st|nd|rd|th) of (\w+) (\d{4})/.exec(html);
  const month = m ? MONTHS.indexOf(m[2].toLowerCase()) + 1 : 0;
  return m && month ? `${m[3]}-${String(month).padStart(2, "0")}-${m[1].padStart(2, "0")}` : null;
}

const unescape = (s: string) => s.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#039;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">");

// One chart page. Each page has two lists: the CPU Mark ranking, then price/performance; only the
// first is read.
export function readPassmarkPage(html: string): { updated: string | null; rows: PassmarkRow[] } {
  const list = /<ul class="chartlist">([\s\S]*?)<\/ul>/.exec(html)?.[1];
  if (!list) throw new Error("PassMark page: no chart list (has the page layout changed?)");
  const rows: PassmarkRow[] = [];
  const li = /id=(\d+)"><span class="prdname">([^<]*)<\/span>[\s\S]*?<span class="count">([^<]*)<\/span>/g;
  for (const m of list.matchAll(li)) {
    const mark = Number(m[3].replace(/,/g, ""));
    if (Number.isFinite(mark) && mark > 0) rows.push({ name: unescape(m[2]).trim(), passmark_id: Number(m[1]), mark });
  }
  return { updated: chartDate(html), rows };
}

// --- the committed CSV ---------------------------------------------------------------------------

const HEADER = ["name", "passmark_id", "single_thread_mark", "chart_updated"];

export function writePassmarkCsv(rows: PassmarkRow[], updated: string): string {
  const quote = (s: string) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  return [HEADER.join(","), ...rows.map((r) => [quote(r.name), r.passmark_id, r.mark, updated].join(","))].join("\n") + "\n";
}

export function readPassmarkCsv(csv: string): { updated: string; marks: Map<string, PassmarkRow> } {
  const [header, ...rows] = parseCsv(csv);
  if (HEADER.some((h, i) => header[i] !== h)) throw new Error(`${PASSMARK_CSV}: expected columns ${HEADER.join(",")}`);
  const marks = new Map<string, PassmarkRow>();
  let updated = "";
  for (const r of rows.filter((r) => r.length > 1)) {
    marks.set(r[0], { name: r[0], passmark_id: Number(r[1]), mark: Number(r[2]) });
    updated = r[3];
  }
  return { updated, marks };
}

// --- download and extract ------------------------------------------------------------------------

async function page(n: number, refresh: boolean): Promise<string> {
  const file = join(ROOT, RAW_DIR, `single-thread${n === 1 ? "" : `-page${n}`}.html`);
  if (!refresh && existsSync(file)) return readFileSync(file, "utf8");
  const url = n === 1 ? CHART : `${CHART}page${n}`;
  await new Promise((r) => setTimeout(r, DELAY_MS));
  const res = await fetch(url, { headers: { "User-Agent": "SpecRecs data pipeline (https://specrecs.github.io)" } });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  const html = await res.text();
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, html);
  return html;
}

async function main() {
  const refresh = process.argv.includes("--refresh");
  const all = new Map<string, PassmarkRow>();
  let updated: string | null = null;
  for (let n = 1; n <= PAGES; n++) {
    const p = readPassmarkPage(await page(n, refresh));
    updated ??= p.updated;
    for (const r of p.rows) if (!all.has(r.name)) all.set(r.name, r);
  }
  if (!updated) throw new Error("PassMark chart: no \"Updated ...\" date on page 1");

  const cpus = JSON.parse(readFileSync(join(ROOT, "data/source/candidates/cpus.json"), "utf8")) as { id: string; passmark_name: string | null }[];
  const wanted = cpus.filter((c) => c.passmark_name !== null);
  const missing = wanted.filter((c) => !all.has(c.passmark_name!));
  if (missing.length) throw new Error(`not on PassMark's single-thread chart: ${missing.map((c) => `${c.id} ("${c.passmark_name}")`).join(", ")}`);

  const rows = wanted.map((c) => all.get(c.passmark_name!)!).sort((a, b) => b.mark - a.mark);
  mkdirSync(join(ROOT, dirname(PASSMARK_CSV)), { recursive: true });
  writeFileSync(join(ROOT, PASSMARK_CSV), writePassmarkCsv(rows, updated));
  console.log(`Wrote ${PASSMARK_CSV}: ${rows.length} of ${all.size} CPUs on the chart (updated ${updated})`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main();
