// The M2 contract: checkBuild(parts, config) -> CompatibilityReport. Defined here so M4 can build
// against it before M2 lands.
import type { PartCategory } from "./common.ts";
import type { Case, Cooler, Cpu, GpuVariant, Memory, Motherboard, Psu, Storage } from "./parts.ts";

// Any subset of a build. Missing parts skip the rules that need them.
export interface BuildParts {
  cpu?: Cpu;
  motherboard?: Motherboard;
  memory?: Memory;
  gpu?: GpuVariant;
  psu?: Psu;
  case?: Case;
  cooler?: Cooler;
  storage?: Storage[];
}

// Hard rules (docs/agent-plan.md §6, M2).
export const RULE_IDS = [
  "socket", // CPU socket = board socket
  "cpu_board_support", // board lists the CPU
  "memory_type", // kit type = board memory type, and the CPU supports it
  "memory_slots", // kit modules <= board slots
  "board_case_form_factor",
  "gpu_length",
  "cooler_socket",
  "cooler_height", // air coolers
  "radiator_fit", // AIO coolers
  "psu_wattage",
  "psu_connectors",
  "psu_form_factor",
  "m2_slots",
] as const;
export type RuleId = (typeof RULE_IDS)[number];

export interface RuleResult {
  rule: RuleId;
  // "unknown" when a field the rule needs is null. It's never reported as a pass.
  status: "pass" | "fail" | "unknown";
  components: PartCategory[];
  // e.g. "GPU is 357 mm; case fits 330 mm". For a reader, not for parsing.
  detail: string;
}

// Soft findings. They never invalidate a build.
export interface CompatibilityNote {
  code: "psu_headroom_low" | "uses_power_adapter" | "cooler_tdp_low" | "no_wifi";
  components: PartCategory[];
  detail: string;
}

export interface CompatibilityReport {
  // True when no rule failed. Unknown results don't make a build invalid; the engine decides what to
  // do with them (e.g. ask the user for the missing field).
  valid: boolean;
  violations: RuleResult[]; // status "fail"
  unknown: RuleResult[]; // status "unknown"
  notes: CompatibilityNote[];
}

// Tunable numbers, from config/compatibility.json. See src/compatibility/power.ts.
export interface CompatibilityConfig {
  // Required PSU wattage >= estimated draw × (1 + headroom). e.g. 0.3 for 30%.
  psu_headroom: number;
  // A PSU this fraction below the requirement still passes (the requirement already has psu_headroom on
  // top of the estimated draw), with a psu_headroom_low note. 0.1: a 1,000 W PSU covers 1,001-1,111 W.
  psu_tolerance: number;
  // Draw of everything but the CPU and GPU (board, memory, drives, fans).
  base_system_w: number;
  // A PSU within this fraction above the requirement gets a psu_headroom_low note.
  psu_note_margin: number;
}
