// Turns reason and warning objects into sentences (docs/archive/plan.md §23). Templates only: no LLM, no scoring.
import type { PartCategory } from "../types/common.ts";
import type { RuleId } from "../types/compatibility.ts";
import type { PerfMetric, Reason, Warning } from "../types/recommendation.ts";

const PART: Record<PartCategory | "system", string> = {
  cpu: "CPU", gpu: "GPU", motherboard: "motherboard", memory: "memory", psu: "power supply",
  case: "case", cooler: "CPU cooler", storage: "storage", system: "system",
};

const METRIC: Record<PerfMetric, string> = {
  gaming_fps: "gaming FPS",
  single: "single-thread score",
  multi: "multi-thread score",
  rt: "ray-tracing score",
};

// Whole dollars stay whole ("$972"); anything with cents shows both digits ("$34.90", not "$34.9").
export const usd = (n: number) =>
  `$${n.toLocaleString("en-US", Number.isInteger(n) ? {} : { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
// "2026-11-20" -> "Nov 20, 2026". Read as UTC so the day doesn't shift with the viewer's time zone.
export const date = (iso: string) =>
  new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
export const pct = (n: number) => `${n >= 0 ? "+" : ""}${n}%`;
const list = (items: string[]) => (items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`);

export function explain(reason: Reason): string {
  switch (reason.type) {
    case "performance_gain":
      return `Upgrading the ${PART[reason.component]} raises estimated ${METRIC[reason.metric]} from ${reason.old_value} to ${reason.new_value} (${pct(reason.percent_gain)}).`;
    case "price_performance":
      return `The ${PART[reason.component]} delivers ${reason.value} ${METRIC[reason.metric]} for ${usd(reason.price_usd)}.`;
    case "upgrade_value":
      return `${pct(reason.percent_gain)} for ${usd(reason.cost_usd)}: the most improvement per dollar.`;
    case "platform_change":
      return `The new CPU also needs a new ${list(reason.requires.map((k) => PART[k]))}, so the full upgrade costs ${usd(reason.cost_usd)}.`;
    case "keep_part":
      return reason.becomes_limit
        ? `Your ${reason.part_name} stays. With this upgrade it becomes the limit on frame rate, so upgrading it later would add more.`
        : `Your ${reason.part_name} stays: it isn't what's holding this system back.`;
    case "budget_fit":
      return `Uses ${usd(reason.total_cost_usd)} of your ${usd(reason.budget_max_usd)} budget.`;
    case "preference_match":
      return `The ${PART[reason.component]} matches your ${reason.preference} preference (${reason.value}).`;
    case "platform_upgradeable":
      return `${platformName(reason.socket)} will get new CPUs, so you can upgrade the CPU later without a new motherboard or memory.`;
    case "cooler_upgrade":
      return reason.compared_to
        ? `The ${reason.cooler_name} keeps the CPU about ${Math.round(reason.compared_to.delta_c)} °C cooler than the ${reason.compared_to.cooler_name} in GamersNexus's tests, for ${usd(reason.compared_to.extra_usd)} more.`
        : `The ${reason.cooler_name} is #${reason.rank} of ${reason.of} coolers in GamersNexus's tests at the same noise level.`;
    case "case_airflow":
      return `The ${reason.case_name} keeps parts cool: #${reason.rank} of ${reason.of} cases in GamersNexus's thermal tests at the same noise level.`;
    case "bundled_cooler":
      return `Uses the cooler that comes in the box with the ${reason.cpu_name}, so there's no cooler to buy.`;
    case "cpu_floor":
      return `At a ${usd(reason.budget_max_usd)} budget, the ${reason.cpu_name} is faster in games than this graphics card needs today: smoother in CPU-heavy games, with room for a faster card later.`;
    case "integrated_graphics":
      return `No graphics card: the ${reason.cpu_name}'s built-in graphics handle everyday use and video, but not modern games. Budgets from ${usd(reason.card_from_budget_usd)} add a graphics card.`;
  }
}

// What each rule checks, for "couldn't confirm ..." sentences.
const RULE: Record<RuleId, string> = {
  socket: "the CPU fits the motherboard's socket",
  cpu_board_support: "the motherboard supports this CPU",
  memory_type: "the memory type matches the motherboard and CPU",
  memory_slots: "the motherboard has enough memory slots and capacity for this kit",
  board_case_form_factor: "the motherboard fits the case",
  gpu_length: "the GPU fits in the case",
  cooler_socket: "the CPU cooler fits the socket",
  cooler_height: "the CPU cooler fits in the case",
  radiator_fit: "the radiator fits in the case",
  psu_wattage: "the power supply has enough wattage",
  psu_connectors: "the power supply has the GPU's power connectors",
  psu_form_factor: "the power supply fits the case",
  m2_slots: "the motherboard has enough M.2 slots",
};

const FIELD: Record<string, string> = {
  wattage_w: "wattage", socket: "socket", memory_type: "memory type",
  supported_sockets: "socket support", max_gpu_length_mm: "GPU clearance",
};

// Drive sizes: 500 GB, 1 TB, 2 TB.
const size = (gb: number) => (gb >= 1000 ? `${gb / 1000} TB` : `${gb} GB`);

// "AM5", "Intel LGA1700": AMD sockets are known by name alone.
// Style preferences as a case description: "No showcase case fits this build".
const STYLE = { rgb: "RGB", showcase: "showcase", minimal: "minimal", value: "budget" } as const;

// memory_below_preferred per purpose: what the size is enough for, and what uses more.
const MEMORY_NOTE = {
  gaming: ["runs most games well", "Some newer games and heavy multitasking"],
  gaming_streaming: ["runs most games well", "Streaming alongside newer games"],
  general: ["is plenty for browsing, office work and video", "Lots of browser tabs and heavy multitasking"],
  productivity: ["handles lighter editing and coding", "Large projects, renders and virtual machines"],
} as const;

const platformName = (socket: string) => (socket.startsWith("LGA") ? `Intel ${socket}` : socket);

// nameOf turns a product ID into a display name; by default the ID is shown.
export function explainWarning(warning: Warning, nameOf: (id: string) => string = (id) => id): string {
  switch (warning.type) {
    case "missing_info":
      return warning.field === "model"
        ? `We couldn't identify your ${PART[warning.component]}, so the gain over it can't be estimated.`
        : `We don't know your ${PART[warning.component]}'s ${FIELD[warning.field] ?? warning.field}, so this assumes it works.`;
    case "compatibility_unknown":
      return `We couldn't confirm ${RULE[warning.rule]}: our data is missing a spec. Check the manufacturer's specs before buying.`;
    case "imbalance":
      return warning.limited_by === "cpu"
        ? "The CPU holds this build back: it caps FPS well below what the GPU can reach."
        : "The GPU holds this build back: it caps FPS well below what the CPU can reach.";
    case "over_preferred_budget":
      return `Costs ${usd(warning.total_cost_usd)}, more than your preferred ${usd(warning.budget_preferred_usd)}.`;
    case "price_stale":
      return `The ${nameOf(warning.product_id)} price was last checked ${date(warning.last_checked)}, so it may have changed.`;
    case "cpu_fps_unknown":
      return `We don't have gaming benchmarks for ${warning.cpu_name ? `your ${warning.cpu_name}` : "your CPU"}, so these estimates assume it keeps up with the graphics card. If it's an older CPU, the real gain may be smaller.`;
    case "style_unmet":
      return `No ${STYLE[warning.style]} case fits this build, so it uses the ${warning.case_name}.`;
    case "case_no_fans":
      return `The ${warning.case_name} comes without fans. Buy case fans separately; they aren't in this total.`;
    case "rgb_memory_unavailable":
      return `No RGB ${warning.memory_type} memory fits this build, so it uses plain memory.`;
    case "platform_dead_end":
      return `No new CPUs are planned for ${platformName(warning.socket)}, so a future CPU upgrade would also need a new motherboard and memory.`;
    case "storage_below_preferred":
      return `A ${size(warning.capacity_gb)} drive holds the operating system and ${warning.purpose.startsWith("gaming") ? "a few large games" : "your apps and files"}.${warning.preferred_price_usd !== null ? ` ${size(warning.preferred_gb)} drives cost ${usd(warning.preferred_price_usd)} right now, so this build puts that money toward the rest of the PC.` : ""} A second drive is easy to add later.`;
    case "memory_below_preferred": {
      const [enough, more] = MEMORY_NOTE[warning.purpose];
      return `${warning.capacity_gb} GB of memory ${enough}.${warning.preferred_price_usd !== null ? ` ${warning.preferred_gb} GB kits cost ${usd(warning.preferred_price_usd)} right now, so this build puts that money toward the rest of the PC.` : ""} ${more} use more, and you can add memory later.`;
    }
  }
}
