// Questionnaire steps, choices and validation. No React or DOM, so the flow can be tested in Node.
import type { UserRequest } from "../../types/request.ts";

export interface Choice<V extends string> {
  value: V;
  label: string;
  hint?: string;
}

type ChoiceField = "mode" | "purpose" | "resolution" | "size_pref" | "style_pref";

// short: the step's name on the clickable progress bar.
export type Step =
  | { id: string; kind: "choice"; field: ChoiceField; title: string; short: string; choices: Choice<string>[] }
  | { id: "budget"; kind: "budget"; title: string; short: string }
  | { id: "review"; kind: "review"; title: string; short: string };

export const STEPS: Step[] = [
  {
    id: "mode", kind: "choice", field: "mode", title: "What are you planning?", short: "Plan",
    choices: [
      { value: "new", label: "New build", hint: "Start from scratch with all new parts." },
      { value: "upgrade", label: "Upgrade my PC", hint: "Keep what works and replace what doesn't. You'll enter your current parts next." },
    ],
  },
  {
    id: "purpose", kind: "choice", field: "purpose", title: "What will you mostly use it for?", short: "Use",
    choices: [
      { value: "gaming", label: "Gaming" },
      { value: "gaming_streaming", label: "Gaming + streaming" },
      { value: "general", label: "General use", hint: "Browsing, office work, video." },
      { value: "productivity", label: "Productivity", hint: "Editing, rendering, compiling." },
    ],
  },
  { id: "budget", kind: "budget", title: "What's your budget?", short: "Budget" },
  {
    id: "resolution", kind: "choice", field: "resolution", title: "What resolution do you game at?", short: "Resolution",
    choices: [
      { value: "1080p", label: "1080p" },
      { value: "1440p", label: "1440p" },
      { value: "4k", label: "4K" },
    ],
  },
  {
    id: "size", kind: "choice", field: "size_pref", title: "How big should the PC be?", short: "Size",
    choices: [
      { value: "small", label: "Small", hint: "Mini-ITX" },
      { value: "medium", label: "Medium", hint: "Micro-ATX" },
      { value: "large", label: "Large", hint: "ATX" },
      { value: "none", label: "No preference" },
    ],
  },
  {
    id: "style", kind: "choice", field: "style_pref", title: "Any style preference?", short: "Style",
    choices: [
      { value: "rgb", label: "RGB", hint: "Lit fans in the case, and RGB memory when it fits." },
      { value: "showcase", label: "Showcase", hint: "A glass front and side to show off the parts; a bigger case as the budget grows." },
      { value: "minimal", label: "Minimal", hint: "A plain, understated case." },
      // No style limit: the cheapest case that cools well, so the most budget goes to performance. (The
      // separate "value" style, and "No preference", were merged into this, 2026-12-02.)
      { value: "none", label: "Maximum price-to-performance", hint: "The cheapest case that keeps the parts cool, so more of the budget goes to performance." },
    ],
  },
  { id: "review", kind: "review", title: "Check your answers", short: "Review" },
];

const isGaming = (r: UserRequest) => r.purpose === "gaming" || r.purpose === "gaming_streaming";

// The steps this user sees. Resolution is only asked for gaming purposes.
export const visibleSteps = (r: UserRequest) => STEPS.filter((s) => s.id !== "resolution" || isGaming(r));

// Drops answers that no longer apply, e.g. a resolution left over after switching to "General use".
export function clean(r: UserRequest): UserRequest {
  const out = { ...r };
  if (!isGaming(out)) delete out.resolution;
  if ((out.style_pref as string) === "clean") out.style_pref = "minimal"; // merged into Minimal (2026-12-01)
  if (out.style_pref === "value") out.style_pref = "none"; // merged into Maximum price-to-performance (2026-12-02)
  return out;
}

// An error message for the step, or "" when the user can move on.
export function stepError(step: Step, r: UserRequest): string {
  if (step.kind === "choice") return r[step.field] ? "" : "Pick one to continue.";
  if (step.kind === "budget") {
    const max = r.budget_max_usd, preferred = r.budget_preferred_usd;
    if (max == null || !(max > 0)) return "Enter your maximum budget.";
    if (preferred != null && !(preferred > 0)) return "Preferred spend must be more than $0, or leave it blank.";
    if (preferred != null && preferred > max) return "Preferred spend can't be more than your maximum.";
  }
  return "";
}

// The furthest step the user can jump to: the first one still missing an answer, or the review once
// everything is answered. Jumping further would skip a required answer.
export function furthestReachable(steps: Step[], r: UserRequest): number {
  const missing = steps.findIndex((s) => stepError(s, r) !== "");
  return missing === -1 ? steps.length - 1 : missing;
}

export const labelFor = (step: Step, r: UserRequest): string => {
  if (step.kind === "choice") return step.choices.find((c) => c.value === r[step.field])?.label ?? "—";
  if (step.kind === "budget") {
    const usd = (n: number) => `$${n.toLocaleString("en-US")}`;
    if (r.budget_max_usd == null) return "—";
    return r.budget_preferred_usd != null
      ? `Around ${usd(r.budget_preferred_usd)}, up to ${usd(r.budget_max_usd)}`
      : `Up to ${usd(r.budget_max_usd)}`;
  }
  return "";
};
