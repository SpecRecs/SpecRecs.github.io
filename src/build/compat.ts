// What the My PC page can tell about the platform from the parts entered so far: each part's socket and
// memory type, read from its search result. Used to narrow searches to parts that fit (a B550 board only
// shows DDR4 kits) and to flag parts that can't work together. Pure, so it runs in Node tests.
import type { Build, Part } from "./types.ts";

export type MemoryGen = "DDR3" | "DDR4" | "DDR5";

const spec = (part: Part, label: string) => {
  const v = part.specs.find(([l]) => l === label)?.[1];
  return typeof v === "string" && v.trim() && v !== "—" ? v.trim() : null;
};

// Desktop CPU microarchitectures (the offline CPU list has no socket field) and their sockets.
const ARCH_SOCKET: Record<string, string> = {
  "Zen": "AM4", "Zen+": "AM4", "Zen 2": "AM4", "Zen 3": "AM4", "Zen 4": "AM5", "Zen 5": "AM5",
  "Alder Lake": "LGA1700", "Raptor Lake": "LGA1700", "Raptor Lake Refresh": "LGA1700", "Arrow Lake": "LGA1851",
  "Comet Lake": "LGA1200", "Rocket Lake": "LGA1200", "Coffee Lake": "LGA1151", "Coffee Lake Refresh": "LGA1151",
  "Kaby Lake": "LGA1151", "Skylake": "LGA1151", "Haswell": "LGA1150", "Haswell Refresh": "LGA1150", "Broadwell": "LGA1150",
  "Sandy Bridge": "LGA1155", "Ivy Bridge": "LGA1155",
};

// "AM4", "AMD Socket AM4", "Intel Socket 1700", "LGA 1700" -> "AM4" / "LGA1700".
export function normalizeSocket(raw: string | null): string | null {
  if (!raw) return null;
  const am = raw.match(/\bAM[2-5]\+?/i);
  if (am) return am[0].toUpperCase();
  const lga = raw.match(/(?:LGA|Socket)\s*-?\s*(\d{3,4}(?:-\d)?)/i) ?? raw.match(/^\s*(\d{3,4})\s*$/);
  return lga ? `LGA${lga[1]}` : null;
}

// The socket a CPU or board search result is for, or null when its record doesn't say.
export function socketOf(key: string, part: Part): string | null {
  const direct = normalizeSocket(spec(part, "Socket"));
  if (direct || key !== "cpu") return direct;
  // Workstation and server chips share architecture names with desktop ones but not sockets.
  if (/threadripper|epyc|xeon/i.test(part.name)) return null;
  return ARCH_SOCKET[spec(part, "Microarchitecture") ?? ""] ?? null;
}

// Memory types a socket's boards take. LGA1700 boards come in both; a board's name says "DDR4" when it is.
const SOCKET_MEMORY: Record<string, MemoryGen[]> = {
  AM5: ["DDR5"], LGA1851: ["DDR5"], LGA1700: ["DDR4", "DDR5"], AM4: ["DDR4"], LGA1200: ["DDR4"], LGA1151: ["DDR4"],
  LGA1150: ["DDR3"], LGA1155: ["DDR3"], "AM3+": ["DDR3"], AM3: ["DDR3"],
};

// The memory types a board (or, without a board, a CPU) can use, or null when unknown.
export function memoryTypesOf(key: "cpu" | "motherboard", part: Part): MemoryGen[] | null {
  const socket = socketOf(key, part);
  const types = socket ? SOCKET_MEMORY[socket] : undefined;
  if (!types) return null;
  if (key === "motherboard" && socket === "LGA1700") return /\bDDR4\b/i.test(part.name) ? ["DDR4"] : ["DDR5"];
  return types;
}

// A memory kit's type, from its "Type" spec ("DDR4") or its name.
export function memoryGenOf(part: Part): MemoryGen | null {
  const m = (spec(part, "Type") ?? part.name).match(/\bDDR([345])\b/i);
  return m ? (`DDR${m[1]}` as MemoryGen) : null;
}

const first = (build: Build, key: string) => build[key]?.[0];

// The platform the entered parts pin down: the socket (board first, else CPU) and the memory types
// (board first, else CPU), each with the part it comes from, for wording.
export function platformOf(build: Build) {
  const board = first(build, "motherboard"), cpu = first(build, "cpu");
  const boardSocket = board ? socketOf("motherboard", board) : null;
  const cpuSocket = cpu ? socketOf("cpu", cpu) : null;
  const boardMem = board ? memoryTypesOf("motherboard", board) : null;
  const cpuMem = cpu ? memoryTypesOf("cpu", cpu) : null;
  const ram = first(build, "ram");
  return {
    socket: boardSocket ? { value: boardSocket, from: board! } : cpuSocket ? { value: cpuSocket, from: cpu! } : null,
    memory: boardMem ? { values: boardMem, from: board! } : cpuMem ? { values: cpuMem, from: cpu! } : null,
    ramGen: ram ? memoryGenOf(ram) : null,
  };
}

export interface SearchFilter {
  keep: (part: Part) => boolean; // parts the record can't place (no socket or type) are kept
  note: string; // says what's shown, so a wrong earlier pick is easy to spot
}

// Narrows a My PC search to parts that fit the ones already entered. null when nothing constrains it.
export function searchFilter(key: string, build: Build): SearchFilter | null {
  const p = platformOf(build);
  if (key === "ram" && p.memory) {
    const types = p.memory.values;
    return { keep: (part) => { const g = memoryGenOf(part); return !g || types.includes(g); }, note: `Only ${types.join(" and ")} kits, which fit your ${p.memory.from.name}.` };
  }
  if (key === "cpu" && first(build, "motherboard") && p.socket) {
    const socket = p.socket.value;
    return { keep: (part) => { const s = socketOf("cpu", part); return !s || s === socket; }, note: `Only ${socket} CPUs, which fit your ${p.socket.from.name}.` };
  }
  if (key === "motherboard" && (first(build, "cpu") || first(build, "ram"))) {
    const cpu = first(build, "cpu");
    const socket = cpu ? socketOf("cpu", cpu) : null;
    const gen = p.ramGen;
    if (!socket && !gen) return null;
    const keep = (part: Part) => {
      const s = socketOf("motherboard", part);
      if (socket && s && s !== socket) return false;
      const mem = memoryTypesOf("motherboard", part);
      return !gen || !mem || mem.includes(gen);
    };
    const what = [socket, gen].filter(Boolean).join(" ");
    const forWhat = [socket && `your ${cpu!.name}`, gen && "your memory"].filter(Boolean).join(" and ");
    return { keep, note: `Only ${what} boards, which fit ${forWhat}.` };
  }
  return null;
}

// Parts entered on My PC that can't work together, as sentences for the page.
export function buildIssues(build: Build): string[] {
  const out: string[] = [];
  const board = first(build, "motherboard"), cpu = first(build, "cpu"), ram = first(build, "ram");
  const boardSocket = board && socketOf("motherboard", board);
  const cpuSocket = cpu && socketOf("cpu", cpu);
  if (board && cpu && boardSocket && cpuSocket && boardSocket !== cpuSocket) {
    out.push(`Your ${cpu.name} is an ${cpuSocket} CPU, but the ${board.name} is an ${boardSocket} board. Check that both are right.`);
  }
  const gen = ram && memoryGenOf(ram);
  const holder = board ?? cpu;
  const types = board ? memoryTypesOf("motherboard", board) : cpu ? memoryTypesOf("cpu", cpu) : null;
  if (ram && gen && holder && types && !types.includes(gen)) {
    out.push(`Your ${ram.name} is ${gen}, but the ${holder.name} takes ${types.join(" or ")}. Check that both are right.`);
  }
  return out;
}
