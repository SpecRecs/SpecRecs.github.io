// "Get personalized help": what the results page and the help page (help.html) send to the help relay
// (worker/help-relay), which forwards it to the SpecRecs team (a private Discord channel; visitors aren't
// told which, they just pick how they'd like a reply). The relay re-checks every limit here; these keep the form
// honest before sending.
import { CATEGORY_LABEL, COMPONENT_LABEL, answerChips } from "../pages/results/view.ts";
import { shareUrl, toSaved } from "../saved/store.ts";
import type { Recommendation } from "../types/recommendation.ts";
import type { UserRequest } from "../types/request.ts";

// contact: the typed value; the relay allows 200 for "Phone: ..." with the method's label in front.
export const HELP_LIMITS = { contact: 150, message: 2000 } as const;

// How the visitor wants a reply. The relay gets one line, e.g. "Discord: name".
export const CONTACT_METHODS = {
  email: { label: "Email", field: "Email address", placeholder: "you@example.com", type: "email", autoComplete: "email", inputMode: "email" },
  phone: { label: "Phone", field: "Phone number (text or call)", placeholder: "(555) 123-4567", type: "tel", autoComplete: "tel", inputMode: "tel" },
  discord: { label: "Discord", field: "Discord username", placeholder: "username", type: "text", autoComplete: "off", inputMode: "text" },
  other: { label: "Other", field: "Where to reach you", placeholder: "e.g. Reddit u/username", type: "text", autoComplete: "off", inputMode: "text" },
} as const;
export type ContactMethod = keyof typeof CONTACT_METHODS;

// The contact line the relay forwards: "Email: you@example.com".
export const contactLine = (form: HelpForm) => `${CONTACT_METHODS[form.contactMethod].label}: ${form.contact.trim()}`;

export interface HelpBuild {
  categories: string; // "Best fit · Top performance"
  total_usd: number;
  parts: string[]; // "GPU: ASRock Radeon RX 9070 XT Steel Legend"
  link: string; // a share link that opens the build
}

export interface HelpRequest {
  contact: string; // how to reach the visitor, with the method: "Email: ...", "Phone: ...", "Discord: ..."
  message: string;
  answers: string[]; // the answer chips: "New build", "Gaming", "Up to $2,500", "1440p"
  current_parts: string[]; // upgrades: the parts from My PC we recognized
  builds: HelpBuild[]; // empty when the visitor chose not to include them
  page: string;
  website: string; // spam trap: a hidden field people leave empty
}

export interface HelpForm {
  contactMethod: ContactMethod;
  contact: string;
  message: string;
  includeBuilds: boolean;
  website: string;
}

// An error message for the form, or "" when it can be sent.
export function helpFormError(form: HelpForm): string {
  const value = form.contact.trim();
  const what = CONTACT_METHODS[form.contactMethod].field.replace(/ \(.*\)$/, "").toLowerCase();
  if (!value) return `Add your ${what} so we can reply.`;
  if (value.length > HELP_LIMITS.contact) return `Keep the contact under ${HELP_LIMITS.contact} characters.`;
  if (form.contactMethod === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return "That email address doesn't look right.";
  if (form.contactMethod === "phone") {
    const digits = value.replace(/\D/g, "").length;
    if (digits < 7 || digits > 15 || /[^\d\s()+.\-]/.test(value)) return "That phone number doesn't look right.";
  }
  if (form.contactMethod === "discord" && /\s/.test(value)) return "Discord usernames don't have spaces.";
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
    return { contact: contactLine(form), message: form.message.trim(), answers: [], current_parts: [], builds: [], page: `${origin}/help.html`, website: form.website };
  }
  return {
    contact: contactLine(form),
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
