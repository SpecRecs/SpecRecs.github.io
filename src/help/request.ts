// "Get personalized help": what the results page and the help page (help.html) send to the help relay
// (worker/help-relay), which forwards it to the SpecRecs team's Discord. The relay re-checks every limit here; these keep the form
// honest before sending.
import { CATEGORY_LABEL, COMPONENT_LABEL, answerChips } from "../pages/results/view.ts";
import { shareUrl, toSaved } from "../saved/store.ts";
import type { Recommendation } from "../types/recommendation.ts";
import type { UserRequest } from "../types/request.ts";

export const HELP_LIMITS = { contact: 200, message: 2000 } as const;

export interface HelpBuild {
  categories: string; // "Best fit · Top performance"
  total_usd: number;
  parts: string[]; // "GPU: ASRock Radeon RX 9070 XT Steel Legend"
  link: string; // a share link that opens the build
}

export interface HelpRequest {
  contact: string; // how to reach the visitor: an email address or a Discord name
  message: string;
  answers: string[]; // the answer chips: "New build", "Gaming", "Up to $2,500", "1440p"
  current_parts: string[]; // upgrades: the parts from My PC we recognized
  builds: HelpBuild[]; // empty when the visitor chose not to include them
  page: string;
  website: string; // spam trap: a hidden field people leave empty
}

export interface HelpForm {
  contact: string;
  message: string;
  includeBuilds: boolean;
  website: string;
}

// An error message for the form, or "" when it can be sent.
export function helpFormError(form: HelpForm): string {
  if (!form.contact.trim()) return "Add an email address or Discord name so we can reply.";
  if (form.contact.length > HELP_LIMITS.contact) return `Keep the contact under ${HELP_LIMITS.contact} characters.`;
  if (!form.message.trim()) return "Tell us what you'd like help with.";
  if (form.message.length > HELP_LIMITS.message) return `Keep the message under ${HELP_LIMITS.message} characters.`;
  return "";
}

// request null: sent from the help page, with no survey answers or builds to include.
export function helpRequest(
  form: HelpForm, request: UserRequest | null, recs: Recommendation[], currentParts: string[],
  nameOf: (id: string) => string, origin: string, now = new Date().toISOString(),
): HelpRequest {
  if (!request) {
    return { contact: form.contact.trim(), message: form.message.trim(), answers: [], current_parts: [], builds: [], page: `${origin}/help.html`, website: form.website };
  }
  return {
    contact: form.contact.trim(),
    message: form.message.trim(),
    answers: answerChips(request),
    current_parts: request.mode === "upgrade" ? currentParts : [],
    builds: form.includeBuilds
      ? recs.map((r) => ({
        categories: r.categories.map((c) => CATEGORY_LABEL[c]).join(" · "),
        total_usd: r.total_cost_usd,
        parts: r.parts.map((p) => `${COMPONENT_LABEL[p.component]}: ${nameOf(p.part_id)}`),
        link: shareUrl(toSaved(r, request, nameOf, now), origin),
      }))
      : [],
    page: `${origin}/results.html`,
    website: form.website,
  };
}
