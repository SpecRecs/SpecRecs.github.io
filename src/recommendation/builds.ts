// Candidate builds. Every CPU × GPU choice gets the cheapest set of supporting parts (board,
// memory, case, cooler, PSU, and storage for new builds) that passes every hard rule. In an
// upgrade, a current part that still fits costs nothing, so it's kept; one that doesn't is
// replaced, which is how platform changes get their full cascading cost.
import { checkBuild, evaluate } from "../compatibility/index.ts";
import type { Catalog, Price } from "../types/catalog.ts";
import type { Id, PartCategory } from "../types/common.ts";
import type { BuildParts, CompatibilityReport } from "../types/compatibility.ts";
import type { Case, Cooler, Cpu, GpuFamily, GpuVariant, Memory, Motherboard, Psu, Storage } from "../types/parts.ts";
import type { CurrentPart, Mode, Purpose, Resolution, UserRequest } from "../types/request.ts";
import type { EngineConfig, MemoryTier } from "./config.ts";
import { FPS_FIELD } from "./perf.ts";

// A part in a build: bought (at `price`) or already owned.
export interface Slot<T> {
  part: T;
  price: Price | null; // null = owned
}

export interface Current {
  cpu?: Cpu;
  gpu?: GpuFamily;
  motherboard?: Motherboard;
  memory?: Memory;
  psu?: Psu;
  case?: Case;
  cooler?: Cooler;
  storage: Storage[];
}

export interface Context {
  request: UserRequest;
  mode: Mode;
  purpose: Purpose;
  resolution: Resolution;
  budget: number;
  config: EngineConfig;
  catalog: Catalog;
  prices: Map<Id, Price>; // cheapest new listing per part
  families: Map<Id, GpuFamily>;
  current: Current;
  // Memoized sub-results of solve(); see memo().
  cache: Map<string, unknown>;
  // Per memory type: the capacity new kits must have, and the cheapest kit at the preferred size.
  memory: Map<string, MemoryTarget>;
  // The capacity a new build's drive must have, and the cheapest drive at the preferred size.
  storage: MemoryTarget;
}

export interface MemoryTarget {
  gb: number; // min_gb, or the largest tier that fits its share of the budget
  preferred_price_usd: number | null; // cheapest priced kit at the first (recommended) tier, if any
}

export interface Candidate {
  cpu?: Slot<Cpu>;
  gpu?: Slot<GpuVariant>; // absent when the current GPU is kept (it's a family, not a card)
  gpuFamily?: GpuFamily;
  motherboard?: Slot<Motherboard>;
  memory?: Slot<Memory>;
  psu?: Slot<Psu>;
  case?: Slot<Case>;
  cooler?: Slot<Cooler>;
  // Set when the cooler allowance bought a better cooler: the one the build would have had otherwise.
  coolerUpgradedFrom?: Slot<Cooler>;
  storage?: Slot<Storage>;
  cost_usd: number;
  report: CompatibilityReport;
  key: string; // sorted bought IDs: identifies the build and breaks ties
}

type Support = "motherboard" | "memory" | "psu" | "case" | "cooler";

export function makeContext(request: UserRequest, catalog: Catalog, config: EngineConfig): Context {
  const prices = new Map<Id, Price>();
  for (const p of catalog.prices) {
    if (p.condition !== "new") continue;
    const best = prices.get(p.product_id);
    if (!best || p.price_usd < best.price_usd || (p.price_usd === best.price_usd && p.retailer < best.retailer)) prices.set(p.product_id, p);
  }
  const families = new Map(catalog.gpu_families.map((f) => [f.id, f]));
  const mode = request.mode ?? "new";
  return {
    request, mode, config, catalog, prices, families,
    purpose: request.purpose ?? config.default_purpose,
    resolution: request.resolution ?? config.default_resolution,
    budget: request.budget_max_usd ?? Infinity,
    current: mode === "upgrade" ? resolveCurrent(request, catalog, families) : { storage: [] },
    cache: new Map(),
    memory: memoryTargets(catalog.memory, prices, request.budget_max_usd ?? Infinity, memoryRule(config, request.purpose ?? config.default_purpose)),
    storage: sizeTarget(catalog.storage, prices, request.budget_max_usd ?? Infinity, config.storage),
  };
}

export interface MemoryRule {
  min_gb: number;
  tiers: MemoryTier[];
}

// The tiers for one purpose (config.memory).
export const memoryRule = (config: EngineConfig, purpose: Purpose): MemoryRule => ({ min_gb: config.memory.min_gb, tiers: config.memory.tiers[purpose] });

// The memory rule, per memory type: the largest tier whose cheapest priced kit costs at most that
// tier's max_budget_share of the budget, else min_gb.
export function memoryTargets(kits: Memory[], prices: Map<Id, Price>, budget: number, rule: MemoryRule): Map<string, MemoryTarget> {
  const out = new Map<string, MemoryTarget>();
  for (const type of new Set(kits.map((k) => k.memory_type))) out.set(type, sizeTarget(kits.filter((k) => k.memory_type === type), prices, budget, rule));
  return out;
}

// The size rule shared by memory and storage: the largest tier whose cheapest priced part of at least
// that size costs at most the tier's max_budget_share of the budget, else min_gb.
export function sizeTarget(parts: { id: Id; capacity_gb: number }[], prices: Map<Id, Price>, budget: number, rule: MemoryRule): MemoryTarget {
  const cheapest = (gb: number) => {
    const p = parts.filter((x) => x.capacity_gb >= gb && prices.has(x.id)).map((x) => prices.get(x.id)!.price_usd);
    return p.length ? Math.min(...p) : null;
  };
  let gb = rule.min_gb;
  for (const tier of rule.tiers) {
    const price = cheapest(tier.gb);
    if (price !== null && price <= tier.max_budget_share * budget) gb = Math.max(gb, tier.gb);
  }
  return { gb, preferred_price_usd: cheapest(rule.tiers[0].gb) };
}

// A current part is usable when it maps to a candidate (its specs fill or override that record), or, for
// a board, memory kit or PSU without one, when its specs (from the My PC search: lookupSpecs) give the
// fields the compatibility rules need. Such a stand-in leaves the rest unknown (null), so the rules report
// those as unknown rather than passing them. Without either, the part is unknown and assumed adequate.
function resolveCurrent(request: UserRequest, catalog: Catalog, families: Map<Id, GpuFamily>): Current {
  const cs = request.current_system ?? {};
  const resolve = <T extends { id: Id }>(list: T[], p: CurrentPart<T> | undefined, standIn?: (p: CurrentPart<T>) => T | undefined): T | undefined => {
    const base = p?.candidate_id ? list.find((x) => x.id === p.candidate_id) : undefined;
    if (base) return { ...base, ...p!.specs, id: base.id };
    return p && standIn?.(p);
  };
  const named = (p: CurrentPart<unknown>, kind: string) => ({ id: `current-${kind}`, name: p.name, manufacturer: "", source: "My PC search" });
  const board = (p: CurrentPart<Motherboard>): Motherboard | undefined =>
    p.specs.socket && p.specs.memory_type
      ? { ...named(p, "motherboard"), chipset: "", form_factor: "ATX", memory_slots: 4, max_memory_gb: null, m2_slots: null, wifi: null, supported_cpu_ids: "socket", ...p.specs, socket: p.specs.socket, memory_type: p.specs.memory_type }
      : undefined;
  const kit = (p: CurrentPart<Memory>): Memory | undefined =>
    p.specs.memory_type
      ? { ...named(p, "memory"), capacity_gb: 0, module_count: 2, speed_mt_s: 0, cas_latency: null, rgb: null, ...p.specs, memory_type: p.specs.memory_type }
      : undefined;
  const psu = (p: CurrentPart<Psu>): Psu | undefined =>
    p.specs.wattage_w ? { ...named(p, "psu"), form_factor: "ATX", efficiency: null, modular: null, connectors: null, ...p.specs, wattage_w: p.specs.wattage_w } : undefined;
  const gpu = cs.gpu?.candidate_id ? families.get(cs.gpu.candidate_id) : undefined;
  const currentBoard = resolve(catalog.motherboards, cs.motherboard, board);
  // Memory not entered (or not recognized) but the board is known: the memory in it is the board's type,
  // whatever the kit. Without this, unknown memory was kept as-is, so a move to a DDR5 board bought none.
  const boardMemory = (b: Motherboard): Memory =>
    ({ id: "current-memory", name: cs.memory?.name ?? "your current memory", manufacturer: "", source: "the motherboard's memory type",
      memory_type: b.memory_type, capacity_gb: 0, module_count: 2, speed_mt_s: 0, cas_latency: null, rgb: null });
  return {
    cpu: resolve(catalog.cpus, cs.cpu),
    gpu,
    motherboard: currentBoard,
    memory: resolve(catalog.memory, cs.memory, kit) ?? (currentBoard ? boardMemory(currentBoard) : undefined),
    psu: resolve(catalog.psus, cs.psu, psu),
    case: resolve(catalog.cases, cs.case),
    cooler: resolve(catalog.coolers, cs.cooler as CurrentPart<Cooler> | undefined),
    storage: (cs.storage ?? []).map((s) => resolve(catalog.storage, s)).filter((s): s is Storage => !!s),
  };
}

// Priced parts, cheapest first, ties by ID.
function priced<T extends { id: Id }>(ctx: Context, list: T[]): Slot<T>[] {
  return list
    .filter((p) => ctx.prices.has(p.id))
    .map((p) => ({ part: p, price: ctx.prices.get(p.id)! }))
    .sort((a, b) => a.price!.price_usd - b.price!.price_usd || (a.part.id < b.part.id ? -1 : 1));
}

// Choices for a supporting category. In an upgrade: the current part first (free), then purchases;
// if the current part is unknown, a single null ("assume it's adequate; don't buy one").
function options<T extends { id: Id }>(ctx: Context, cat: Support, list: T[], allow: (p: T) => boolean = () => true): (Slot<T> | null)[] {
  const buy = priced(ctx, list.filter(allow));
  if (ctx.mode === "new") return buy;
  const owned = ctx.current[cat] as T | undefined;
  if (!owned) return [null];
  return [{ part: owned, price: null }, ...buy.filter((s) => s.part.id !== owned.id)];
}

const fits = (parts: BuildParts) => !evaluate(parts).some((r) => r.status === "fail");
const cost = (s: Slot<unknown> | null | undefined) => s?.price?.price_usd ?? 0;

// The first option (cheapest) that passes, or undefined when none does. null options always pass.
function first<T>(opts: (Slot<T> | null)[], test: (part: T | undefined) => boolean): Slot<T> | null | undefined {
  return opts.find((o) => test(o?.part));
}

// solve() runs for every CPU × GPU pair, but each supporting choice depends on only a few inputs
// (the cooler on socket and case, the PSU on CPU power, GPU and case), so results are cached by
// those inputs. Without this, a 40-CPU × 80-GPU catalog takes seconds.
function memo<T>(ctx: Context, key: string, compute: () => T): T {
  if (!ctx.cache.has(key)) ctx.cache.set(key, compute());
  return ctx.cache.get(key) as T;
}

const idOf = (x: { id: Id } | undefined) => x?.id ?? "-";

interface Primary {
  cpu: Slot<Cpu> | null; // null = unknown current CPU, kept
  gpu: Slot<GpuVariant> | null; // null = current GPU kept
  gpuFamily: GpuFamily | undefined;
}

// Memory caps to try, largest first: Infinity (each type's full target), then each smaller tier, then
// the minimum. candidates() uses the first cap that yields any build within budget, so a memory step-up
// never leaves a budget with no build at all.
function memoryCaps(ctx: Context): number[] {
  return capsBelow(memoryRule(ctx.config, ctx.purpose), Math.max(...[...ctx.memory.values()].map((t) => t.gb)));
}
function storageCaps(ctx: Context): number[] {
  return capsBelow(ctx.config.storage, ctx.storage.gb);
}
const capsBelow = (rule: MemoryRule, top: number) =>
  [Infinity, ...[...new Set([...rule.tiers.map((t) => t.gb), rule.min_gb])].filter((gb) => gb < top).sort((a, b) => b - a)];

// The coolers the cooler allowance (config.cooler) can buy, best first: priced coolers with a GamersNexus
// result costing at most the allowance, coolest first. RGB and Showcase builds try RGB coolers, then liquid
// ones, first. New builds only: upgrades keep the cooler they have when it fits.
function coolerUpgrades(ctx: Context, coolers: (Slot<Cooler> | null)[], hot: boolean): Slot<Cooler>[] {
  if (ctx.mode !== "new") return [];
  const allowance = ctx.budget * (hot ? ctx.config.cooler.hot_budget_share : ctx.config.cooler.budget_share)[ctx.purpose];
  const within = coolers.filter((s): s is Slot<Cooler> => !!s?.price && !!s.part.thermals && s.price.price_usd <= allowance);
  const style = ctx.request.style_pref;
  const group = (s: Slot<Cooler>) => (style === "rgb" || style === "showcase" ? (s.part.rgb ? 0 : s.part.type === "aio" ? 1 : 2) : 0);
  return within.sort((a, b) => group(a) - group(b) || a.part.thermals!.cpu_c - b.part.thermals!.cpu_c || a.price!.price_usd - b.price!.price_usd);
}

// Air coolers shorter than this are low-profile (for small cases); see solve().
export const LOW_PROFILE_MM = 100;

// A case cools well when GamersNexus's CPU and GPU temperatures for it average at most
// config.case_airflow_max_c. Cases GN hasn't tested don't count.
export const coolsWell = (c: Case, maxC: number) => !!c.thermals && (c.thermals.cpu_c + c.thermals.gpu_c) / 2 <= maxC;

// Case filters to try, in order: the style preference and good airflow first, then each alone, then
// any case. The first that gives a build for the CPU × GPU pair wins.
const CASE_FILTERS = [
  { style: true, airflow: true }, { style: true, airflow: false }, { style: false, airflow: true }, { style: false, airflow: false },
] as const;
type CaseFilter = { style: boolean; airflow: boolean; only?: Id };

// For a style in config.style_case_budget_share: the matching cases (in the size asked for) to try one
// at a time, best first: the priciest within the share of the budget, then cheaper ones, then the ones
// over it from cheapest up. Empty for other styles.
function styleCaseOrder(ctx: Context): Id[] {
  const pref = ctx.request.style_pref;
  const style = pref && pref !== "none" ? pref : null;
  const share = style ? ctx.config.style_case_budget_share[style] : undefined;
  if (!style || share === undefined) return [];
  const size = ctx.request.size_pref && ctx.request.size_pref !== "none" ? ctx.request.size_pref : null;
  const allowance = share * ctx.budget;
  const matching = priced(ctx, ctx.catalog.cases).filter((s) => s.part.style_tags.includes(style) && (!size || s.part.size_class === size));
  const cost = (s: Slot<Case>) => s.price!.price_usd;
  const within = matching.filter((s) => cost(s) <= allowance).sort((a, b) => cost(b) - cost(a));
  const over = matching.filter((s) => cost(s) > allowance).sort((a, b) => cost(a) - cost(b));
  return [...within, ...over].map((s) => s.part.id);
}

// rgbMemory: only RGB memory kits (the RGB style; candidates() falls back to any kit when none fits).
function solve(ctx: Context, p: Primary, filter: CaseFilter, memoryCap = Infinity, storageCap = Infinity, rgbMemory = false): Candidate | null {
  const { request, catalog } = ctx;
  const cpu = p.cpu?.part;
  const gpu = p.gpu?.part;
  const size = request.size_pref && request.size_pref !== "none" ? request.size_pref : null;
  const style = request.style_pref && request.style_pref !== "none" ? request.style_pref : null;

  const boards = memo(ctx, "opts:board", () => options(ctx, "motherboard", catalog.motherboards, (b) => size !== "small" || b.form_factor === "Mini-ITX"));
  const kits = memo(ctx, `opts:memory:${memoryCap}:${rgbMemory}`, () =>
    options(ctx, "memory", catalog.memory, (m) => m.capacity_gb >= Math.min(ctx.memory.get(m.memory_type)!.gb, memoryCap) && (!rgbMemory || m.rgb === true)));
  const maxC = ctx.config.case_airflow_max_c;
  const cases = memo(ctx, `opts:case:${filter.style}:${filter.airflow}:${filter.only ?? ""}`, () =>
    options(ctx, "case", catalog.cases, (c) =>
      (!filter.only || c.id === filter.only) &&
      (!size || c.size_class === size) && (!filter.style || c.style_tags.includes(style!)) && (!filter.airflow || coolsWell(c, maxC))));
  // Low-profile air coolers (under LOW_PROFILE_MM) go last: they're for cases that can't take a tower, not
  // the cheapest cooler for every build (the first one that fits wins).
  const coolers = memo(ctx, "opts:cooler", () => {
    const opts = options(ctx, "cooler", catalog.coolers);
    const low = (s: Slot<Cooler> | null) => !!s?.price && s.part.type === "air" && s.part.height_mm !== null && s.part.height_mm < LOW_PROFILE_MM; // never the one already owned
    return [...opts.filter((s) => !low(s)), ...opts.filter(low)];
  });
  const hot = (cpu?.tdp_w ?? 0) >= ctx.config.cooler.hot_cpu_tdp_w;
  const upgrades = memo(ctx, `opts:cooler-upgrades:${hot}`, () => coolerUpgrades(ctx, coolers, hot));
  const psus = memo(ctx, "opts:psu", () => options(ctx, "psu", catalog.psus));
  const drives = memo(ctx, `opts:storage:${storageCap}`, () =>
    (ctx.mode === "new" ? priced(ctx, catalog.storage.filter((s) => s.capacity_gb >= Math.min(ctx.storage.gb, storageCap))) : []));
  const keptStorage = ctx.current.storage;

  const base = cost(p.cpu) + cost(p.gpu);
  let best: Candidate | null = null;
  for (const board of boards) {
    const motherboard = board?.part;
    if (base + cost(board) > ctx.budget) continue;
    // Board, memory and storage depend only on the CPU.
    const platformParts = memo(ctx, `platform:${idOf(cpu)}|${idOf(motherboard)}|${memoryCap}|${storageCap}|${rgbMemory}`, () => {
      if (!fits({ cpu, motherboard })) return null;
      const memory = first(kits, (m) => fits({ cpu, motherboard, memory: m }));
      if (memory === undefined) return null;
      const storage = ctx.mode === "new" ? drives.find((d) => fits({ motherboard, storage: [d.part] })) : undefined;
      if (ctx.mode === "new" && !storage) return null;
      return { memory, storage };
    });
    if (!platformParts) continue;
    const { memory, storage } = platformParts;
    const platform = base + cost(board) + cost(memory) + cost(storage);
    for (const pcCase of cases) {
      const c = pcCase?.part;
      if (platform + cost(pcCase) > ctx.budget) continue;
      if (!memo(ctx, `case:${idOf(motherboard)}|${idOf(gpu)}|${idOf(c)}`, () => fits({ motherboard, gpu, case: c }))) continue;
      const socket = cpu?.socket ?? motherboard?.socket ?? "-";
      // A new CPU with a cooler in the box needs no other in a new build: "keep the box cooler" is free.
      const boxed = ctx.mode === "new" && !!p.cpu?.price && cpu?.bundled_cooler === true;
      const psu = memo(ctx, `psu:${cpu ? cpu.tdp_w : "-"}|${idOf(gpu)}|${idOf(c)}`, () => first(psus, (s) => fits({ psu: s, cpu, gpu, case: c })));
      if (psu === undefined) continue;
      // The cooler: the best one the allowance buys (coolerUpgrades) that fits the case and what's left of
      // the budget, else the cheapest that fits.
      const room = ctx.budget - (platform + cost(pcCase) + cost(psu));
      const fitsCooler = (k: Slot<Cooler> | null) =>
        cost(k) <= room && memo(ctx, `cooler:${socket}|${idOf(c)}|${idOf(k?.part)}`, () => fits({ cooler: k?.part, cpu, motherboard, case: c }));
      const plain = boxed ? null : coolers.find(fitsCooler);
      const better = boxed ? undefined : upgrades.find(fitsCooler);
      const cooler = better ?? plain;
      if (cooler === undefined) continue;
      const upgradedFrom = better && plain && better !== plain ? plain : undefined;
      const total = platform + cost(pcCase) + cost(cooler) + cost(psu);
      if (total > ctx.budget || (best && total >= best.cost_usd)) continue;

      const parts: BuildParts = {
        cpu, motherboard, memory: memory?.part, gpu, psu: psu?.part, case: c, cooler: cooler?.part,
        storage: storage ? [storage.part] : keptStorage,
      };
      const checked = checkBuild(parts);
      if (!checked.valid) continue; // the pairwise checks should make this unreachable
      const slots = { cpu: p.cpu ?? undefined, gpu: p.gpu ?? undefined, motherboard: board ?? undefined, memory: memory ?? undefined, psu: psu ?? undefined, case: pcCase ?? undefined, cooler: cooler ?? undefined, storage };
      // An upgrade's unknowns between parts it keeps (e.g. an old board's memory limit with the memory already
      // in it) aren't open questions: those parts already work together. Counting them marked down every
      // build that keeps them, so best fit leaned toward replacing parts with incomplete specs.
      const kept = (k: PartCategory) => !(slots as Record<string, Slot<unknown> | undefined>)[k]?.price;
      const report = ctx.mode === "upgrade" ? { ...checked, unknown: checked.unknown.filter((u) => !u.components.every(kept)) } : checked;
      best = { ...slots, gpuFamily: p.gpuFamily, coolerUpgradedFrom: upgradedFrom, cost_usd: total, report, key: keyOf(slots) };
    }
  }
  return best;
}

function keyOf(slots: Partial<Record<PartCategory, Slot<{ id: Id }> | undefined>>): string {
  return Object.values(slots).filter((s) => s?.price).map((s) => s!.part.id).sort().join(",");
}

// The fastest of these cards at the request's resolution, and any others that match it, cheapest first.
function fastestCards<T extends { gpu: Slot<GpuVariant> | null; family: GpuFamily | undefined }>(ctx: Context, cards: T[]): T[] {
  const fps = (c: T) => c.family?.perf[FPS_FIELD[ctx.resolution]] ?? 0;
  const top = Math.max(0, ...cards.map(fps));
  return cards.filter((c) => top > 0 && fps(c) === top).sort((a, b) => cost(a.gpu) - cost(b.gpu));
}

// The CPU floor (config.cpu_floor_share): the fastest-in-games priced CPU costing at most the purpose's
// share of the budget. A CPU a build buys must be at least that fast (upgrades may still keep the current
// one). null when the purpose has no floor or no CPU is that cheap.
export function cpuFloor(ctx: Context): Cpu | null {
  const share = ctx.config.cpu_floor_share[ctx.purpose];
  if (!share) return null;
  return memo(ctx, "cpu-floor", () => {
    const fps = (c: Cpu) => c.perf.gaming_fps ?? 0;
    const affordable = priced(ctx, ctx.catalog.cpus).filter((s) => cost(s) <= share * ctx.budget && fps(s.part) > 0);
    return affordable.reduce<Cpu | null>((best, s) => (!best || fps(s.part) > fps(best) ? s.part : best), null);
  });
}

// Every candidate build within budget, deduplicated by the parts bought.
export function candidates(ctx: Context): Candidate[] {
  const { catalog, current } = ctx;
  const buyCpu = priced(ctx, catalog.cpus);
  const buyGpu = priced(ctx, catalog.gpu_variants);
  const familyOf = (v: GpuVariant) => ctx.families.get(v.family_id);

  // CPUs bought must be at least as fast in games as the CPU floor (cpuFloor), then any CPU if none fits.
  // An upgrade can always keep the current CPU, so a big budget buys a 5800X3D, not a 5600X, for an RTX 5080.
  const floor = cpuFloor(ctx);
  const atFloor = (s: Slot<Cpu>) => !floor || (s.part.perf.gaming_fps ?? 0) >= floor.perf.gaming_fps!;
  const buyable = (list: Slot<Cpu>[]) =>
    ctx.mode === "upgrade" ? [current.cpu ? { part: current.cpu, price: null } : null, ...list.filter((s) => s.part.id !== current.cpu?.id)] : list;
  const cpuLists: (Slot<Cpu> | null)[][] = floor ? [buyable(buyCpu.filter(atFloor)), buyable(buyCpu)] : [buyable(buyCpu)];
  type GpuChoice = { gpu: Slot<GpuVariant> | null; family: GpuFamily | undefined };
  const cards: GpuChoice[] = buyGpu.map((g) => ({ gpu: g, family: familyOf(g.part) }));
  // Upgrades: null = keep the current GPU. New builds: a graphics card, except for purposes with an
  // integrated_graphics rule (general use), which use the CPU's own graphics (gpu null, no family) below
  // card_from_budget_usd, and from there the fastest card (at the request's resolution) costing at most
  // card_budget_share of the budget, so the card grows with the budget (like the cooler allowance).
  // Each list is tried in order until one gives a build.
  const rule = ctx.mode === "new" ? ctx.config.integrated_graphics[ctx.purpose] : undefined;
  const integrated: GpuChoice[] = [{ gpu: null, family: undefined }];
  const gpuLists: GpuChoice[][] =
    ctx.mode === "upgrade" ? [[{ gpu: null, family: current.gpu }, ...cards]]
    : !rule ? [cards]
    : ctx.budget < rule.card_from_budget_usd ? [integrated, cards]
    : [fastestCards(ctx, cards.filter((c) => cost(c.gpu) <= rule.card_budget_share * ctx.budget)), integrated, cards];

  // The memory and storage targets apply to every build; only when no build at all fits the budget
  // with them does the search try smaller sizes: storage first (a second drive is the easier part to
  // add later), then memory (see memoryCaps, storageCaps).
  const caps = memoryCaps(ctx).flatMap((m) => storageCaps(ctx).map((s) => [m, s] as const));
  // A style preference holds for every build: only when no build at all fits the budget with a matching
  // case does the search drop it (like the memory and storage targets), so a faster GPU can't squeeze in
  // by swapping to a plain case. Within a pass, cases that cool well come first (CASE_FILTERS), and a
  // budget-scaled style tries its cases one by one first (styleCaseOrder).
  const style = ctx.request.style_pref && ctx.request.style_pref !== "none" ? ctx.request.style_pref : null;
  const showcase: CaseFilter[] = styleCaseOrder(ctx).map((only) => ({ style: true, airflow: false, only }));
  const passes: CaseFilter[][] = style
    ? [[...showcase, ...CASE_FILTERS.filter((f) => f.style)], CASE_FILTERS.filter((f) => !f.style)]
    : [CASE_FILTERS.filter((f) => !f.style)];
  // The RGB style wants RGB memory too; a build that can't have it (no RGB kit of its memory type, or over
  // budget with one) falls back to plain memory, and the card says so.
  const memoryChoices = style === "rgb" ? [true, false] : [false];
  for (const cpuChoices of cpuLists) {
  for (const gpuChoices of gpuLists) {
  for (const filters of passes) {
    for (const [cap, storageCap] of caps) {
      const out = new Map<string, Candidate>();
      for (const cpu of cpuChoices) {
        for (const { gpu, family } of gpuChoices) {
          if (ctx.mode === "upgrade" && !cpu?.price && !gpu) continue; // nothing bought
          if (ctx.mode === "new" && !gpu && !cpu?.part.integrated_graphics) continue; // no display output
          if (cost(cpu) + cost(gpu) > ctx.budget) continue;
          const primary = { cpu, gpu, gpuFamily: family };
          let c: Candidate | null = null;
          for (const rgb of memoryChoices) {
            for (const f of filters) if ((c = solve(ctx, primary, f, cap, storageCap, rgb))) break;
            if (c) break;
          }
          if (c && !out.has(c.key)) out.set(c.key, c);
        }
      }
      if (out.size) return [...out.values()];
    }
  }
  }
  }
  return [];
}
