// Turns the parts saved on the My PC page (src/build/) into the engine's CurrentSystem by matching
// each part's name to a candidate in the catalog. An unmatched board, RAM kit or PSU still carries what
// its search result says (socket, memory type, capacity, wattage: lookupSpecs), so the engine can check
// it; anything else unmatched is passed on by name only, treated as unknown, assumed adequate, and warned about.
import { modelKey } from "../../build/format.ts";
import type { Build, Part } from "../../build/types.ts";
import type { Catalog } from "../../types/catalog.ts";
import { memoryGenOf, memoryTypesOf, socketOf } from "../../build/compat.ts";
import { MEMORY_TYPES, SOCKETS, type MemoryType, type Socket } from "../../types/common.ts";
import type { Memory, Motherboard, Psu } from "../../types/parts.ts";
import type { CurrentPart, CurrentSystem } from "../../types/request.ts";

export interface MatchedSystem {
  system: CurrentSystem;
  matched: string[]; // names of parts that map to a candidate
  unmatched: string[];
}

// modelKey (shared with the My PC page's search) without spaces, so "NVIDIA GeForce RTX 3060 12 GB" and
// "GeForce RTX 3060 12GB" line up. "(2023)"-style revision years are dropped: they don't change the model.
const compact = (s: string) => modelKey(s.replace(/\([^)]*\)/g, " ")).replace(/ /g, "");

// Each leading run of words, compacted: "Corsair RM850e 850W" -> corsair, corsairrm850e, corsairrm850e850w.
const prefixes = (name: string) => {
  const words = name.split(/\s+/);
  return words.map((_, i) => compact(words.slice(0, i + 1).join(" ")));
};

const spec = (part: Part, label: string) => {
  const v = part.specs.find(([l]) => l === label)?.[1];
  return typeof v === "string" && v !== "—" ? v : null;
};
// A spec the lookup part doesn't have never rules a candidate out.
const sameNumber = (part: Part, label: string, value: number) => {
  const n = parseFloat((spec(part, label) ?? "").replace(/,/g, "")); // "3,600 MT/s"
  return Number.isNaN(n) || n === value;
};

const num = (part: Part, ...labels: string[]) => {
  for (const label of labels) {
    const n = parseFloat((spec(part, label) ?? "").replace(/,/g, ""));
    if (!Number.isNaN(n)) return n;
  }
  return undefined;
};

const FORM_FACTOR: Record<string, Motherboard["form_factor"]> = {
  ATX: "ATX", "Micro ATX": "Micro-ATX", "Micro-ATX": "Micro-ATX", "Mini ITX": "Mini-ITX", "Mini-ITX": "Mini-ITX", EATX: "E-ATX", "E-ATX": "E-ATX",
};
const defined = <T extends object>(o: T) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;

// What an unmatched part's search result (or manual entry) says, in the engine's field names. Only the
// fields the compatibility rules need; empty when the part's specs don't pin them down (e.g. an old socket).
export function lookupSpecs(category: "motherboard", part: Part): Partial<Motherboard>;
export function lookupSpecs(category: "memory", part: Part): Partial<Memory>;
export function lookupSpecs(category: "psu", part: Part): Partial<Psu>;
export function lookupSpecs(category: "motherboard" | "memory" | "psu", part: Part): Partial<Motherboard | Memory | Psu> {
  if (category === "motherboard") {
    // The same socket and memory-type reading the My PC search uses (src/build/compat.ts).
    const socket = socketOf("motherboard", part) as Socket | null;
    if (!socket || !SOCKETS.includes(socket)) return {};
    const types = memoryTypesOf("motherboard", part);
    const memory_type = types?.length === 1 && MEMORY_TYPES.includes(types[0] as MemoryType) ? (types[0] as MemoryType) : undefined;
    if (!memory_type) return {};
    return defined({ socket, memory_type, form_factor: FORM_FACTOR[spec(part, "Form factor") ?? ""], memory_slots: num(part, "Memory slots"), max_memory_gb: num(part, "Max memory") });
  }
  if (category === "memory") {
    const memory_type = memoryGenOf(part) as MemoryType | null;
    if (!memory_type || !MEMORY_TYPES.includes(memory_type)) return {};
    const modules = (spec(part, "Kit") ?? "").match(/^(\d+)\s*x/i);
    return defined({ memory_type, capacity_gb: num(part, "Total", "Capacity"), speed_mt_s: num(part, "Speed"), module_count: modules ? Number(modules[1]) : undefined });
  }
  const wattage_w = num(part, "Wattage");
  return wattage_w ? { wattage_w } : {};
}

// Exact name match. When `confirm` is given, a candidate whose name starts with the part's name also
// matches if the specs agree: fixture memory and PSU names carry specs ("... 32GB (2x16GB) DDR4-3600")
// that lookup names don't. Never a plain prefix match, which would turn a 5600X into a 5600X3D.
function find<T extends { name: string }>(part: Part, list: T[], confirm?: (c: T) => boolean): T | undefined {
  const key = compact(part.name);
  if (!key) return undefined;
  return list.find((c) => compact(c.name) === key) ?? (confirm && list.find((c) => prefixes(c.name).includes(key) && confirm(c)));
}

export function matchCurrent(build: Build, catalog: Catalog): MatchedSystem {
  const matched: string[] = [];
  const unmatched: string[] = [];
  // specs: for an unmatched part, what its search result says (lookupSpecs), so the engine can still check it.
  const current = <T>(part: Part | undefined, id: string | undefined, specs: () => Partial<T> = () => ({})): CurrentPart<T> | undefined => {
    if (!part) return undefined;
    (id ? matched : unmatched).push(part.name);
    return { name: part.name, lookup_id: part.id ?? null, candidate_id: id ?? null, specs: id ? {} : specs() };
  };
  const first = (key: string) => build[key]?.[0];

  const cpu = first("cpu"), gpu = first("gpu"), board = first("motherboard"), ram = first("ram"), psu = first("psu");
  const system: CurrentSystem = {
    cpu: current(cpu, cpu && find(cpu, catalog.cpus)?.id),
    gpu: current(gpu, gpu && (find(gpu, catalog.gpu_families)?.id ?? find(gpu, catalog.gpu_variants)?.family_id)),
    motherboard: current(board, board && find(board, catalog.motherboards)?.id, () => lookupSpecs("motherboard", board!)),
    memory: current(ram, ram && find(ram, catalog.memory, (c) =>
      (spec(ram, "Type") ?? c.memory_type) === c.memory_type && sameNumber(ram, "Total", c.capacity_gb) && sameNumber(ram, "Speed", c.speed_mt_s),
    )?.id, () => lookupSpecs("memory", ram!)),
    psu: current(psu, psu && find(psu, catalog.psus, (c) => sameNumber(psu, "Wattage", c.wattage_w))?.id, () => lookupSpecs("psu", psu!)),
    storage: (build.storage ?? []).map((d) => current(d, find(d, catalog.storage)?.id)!),
  };
  // Drop empty categories so the request only carries what the user entered.
  for (const k of Object.keys(system) as (keyof CurrentSystem)[]) {
    const v = system[k];
    if (!v || (Array.isArray(v) && v.length === 0)) delete system[k];
  }
  return { system, matched, unmatched };
}

// For the My PC page: does a CPU or GPU the user picked have performance data we can compare against?
// true: it matches a catalog part with scores; false: recognized by search, but no performance data;
// null: not a CPU or GPU.
export function hasPerformanceData(key: string, part: Part, catalog: Catalog): boolean | null {
  if (key === "cpu") {
    const c = find(part, catalog.cpus);
    return !!c && (c.perf.gaming_fps !== null || c.perf.multi !== null || c.perf.single !== null);
  }
  if (key === "gpu") {
    const familyId = find(part, catalog.gpu_families)?.id ?? find(part, catalog.gpu_variants)?.family_id;
    const f = familyId ? catalog.gpu_families.find((x) => x.id === familyId) : undefined;
    return !!f && (f.perf.r1080_fps !== null || f.perf.r1440_fps !== null || f.perf.r4k_fps !== null);
  }
  return null;
}
