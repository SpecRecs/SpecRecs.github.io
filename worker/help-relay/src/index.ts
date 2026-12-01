// SpecRecs help relay: a Cloudflare Worker between the site's "Get personalized help" form
// (src/pages/results/HelpPanel.tsx) and the team's Discord (and, optionally, Google Chat). It keeps the
// webhook URLs secret: a static site can't, and anyone holding a Discord webhook URL can post to the channel
// or delete the webhook. Setup: README.md next to this file.
//
// Checks, in order: the request comes from an allowed origin (CORS), the body is small and well-formed,
// the spam-trap field is empty (a filled one is accepted and dropped, so bots learn nothing), every
// field is within limits, and the sender hasn't sent too many requests recently.

export interface Env {
  DISCORD_WEBHOOK_URL?: string; // secret: wrangler secret put DISCORD_WEBHOOK_URL
  GOOGLE_CHAT_WEBHOOK_URL?: string; // optional secret
  ALLOWED_ORIGINS: string; // comma-separated, in wrangler.toml
}

export interface HelpBuild { categories: string; total_usd: number; parts: string[]; link: string }
export interface HelpRequest {
  contact: string; message: string; answers: string[]; current_parts: string[]; builds: HelpBuild[]; page: string; website: string;
}

export const LIMITS = {
  body: 30_000, contact: 200, message: 2000, answers: 12, answer: 100, currentParts: 12, part: 200,
  builds: 3, buildParts: 10, link: 4000, categories: 100, page: 300,
} as const;

const isStr = (v: unknown, max: number): v is string => typeof v === "string" && v.length <= max;
const strList = (v: unknown, n: number, max: number): v is string[] => Array.isArray(v) && v.length <= n && v.every((x) => isStr(x, max));

// The request body as a HelpRequest, or the reason it isn't one.
export function validate(body: unknown): { ok: true; req: HelpRequest } | { ok: false; error: string } {
  if (!body || typeof body !== "object") return { ok: false, error: "not an object" };
  const b = body as Record<string, unknown>;
  if (!isStr(b.contact, LIMITS.contact) || !b.contact.trim()) return { ok: false, error: "contact" };
  if (!isStr(b.message, LIMITS.message) || !b.message.trim()) return { ok: false, error: "message" };
  if (!strList(b.answers, LIMITS.answers, LIMITS.answer)) return { ok: false, error: "answers" };
  if (!strList(b.current_parts, LIMITS.currentParts, LIMITS.part)) return { ok: false, error: "current_parts" };
  if (!isStr(b.page, LIMITS.page) || !isStr(b.website ?? "", 200)) return { ok: false, error: "page" };
  if (!Array.isArray(b.builds) || b.builds.length > LIMITS.builds) return { ok: false, error: "builds" };
  for (const x of b.builds as Record<string, unknown>[]) {
    const ok = x && isStr(x.categories, LIMITS.categories) && typeof x.total_usd === "number" && Number.isFinite(x.total_usd)
      && strList(x.parts, LIMITS.buildParts, LIMITS.part) && isStr(x.link, LIMITS.link) && /^https?:\/\//.test(x.link);
    if (!ok) return { ok: false, error: "build" };
  }
  return { ok: true, req: { ...(b as unknown as HelpRequest), website: (b.website as string) ?? "" } };
}

// Discord and chat markdown: stop a visitor's text from pinging (@everyone) or formatting the message.
const plain = (s: string) => s.replace(/@/g, "@​").replace(/([*_~`|>])/g, "\\$1");
const usd = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

// The message: who, what they asked, their answers and each build's total (Discord allows 2,000 characters).
export function summary(req: HelpRequest): string {
  const lines = [
    "**New help request**",
    `**Contact:** ${plain(req.contact)}`,
    `**Answers:** ${plain(req.answers.join(" · ")) || "none"}`,
    ...(req.current_parts.length ? [`**Current parts:** ${plain(req.current_parts.join(", "))}`] : []),
    ...req.builds.map((b) => `**${plain(b.categories)}:** ${usd(b.total_usd)}`),
    req.builds.length ? "Full parts lists and build links are in the attached file." : "No builds included.",
    "",
    plain(req.message),
  ];
  const text = lines.join("\n");
  return text.length <= 2000 ? text : `${text.slice(0, 1990)}… (cut)`;
}

// The attachment: each build's parts and link (the links are ~2,000 characters each, too long for a message).
export function buildsFile(req: HelpRequest): string {
  return req.builds.map((b) => [`${b.categories}: ${usd(b.total_usd)}`, ...b.parts.map((p) => `  ${p}`), `  ${b.link}`].join("\n")).join("\n\n") + "\n";
}

export function discordBody(req: HelpRequest): FormData {
  const form = new FormData();
  // allowed_mentions: none, whatever the text says.
  form.append("payload_json", JSON.stringify({ content: summary(req), allowed_mentions: { parse: [] } }));
  if (req.builds.length) form.append("files[0]", new Blob([buildsFile(req)], { type: "text/plain" }), "builds.txt");
  return form;
}

// Google Chat takes text only: the summary, without the long links.
export const googleChatBody = (req: HelpRequest) => JSON.stringify({ text: summary(req).replace("Full parts lists and build links are in the attached file.", "") });

// At most `max` requests per sender per window. In memory, so per Worker instance: a speed bump, not a wall.
const recent = new Map<string, number[]>();
export function rateLimited(key: string, now: number, max = 5, windowMs = 10 * 60_000): boolean {
  const hits = (recent.get(key) ?? []).filter((t) => now - t < windowMs);
  hits.push(now);
  recent.set(key, hits);
  return hits.length > max;
}

const cors = (origin: string) => ({
  "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "content-type", "Access-Control-Max-Age": "86400", Vary: "Origin",
});

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const origin = request.headers.get("Origin") ?? "";
    const allowed = env.ALLOWED_ORIGINS.split(",").map((s) => s.trim()).filter(Boolean);
    if (!allowed.includes(origin)) return new Response("Forbidden", { status: 403 });
    const headers = cors(origin);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
    if (request.method !== "POST") return new Response("Method not allowed", { status: 405, headers });

    const raw = await request.text();
    if (raw.length > LIMITS.body) return new Response("Too large", { status: 413, headers });
    let body: unknown;
    try { body = JSON.parse(raw); } catch { return new Response("Bad JSON", { status: 400, headers }); }
    const checked = validate(body);
    if (!checked.ok) return new Response(`Invalid ${checked.error}`, { status: 400, headers });
    if (checked.req.website) return new Response(null, { status: 204, headers }); // spam trap: drop quietly
    if (rateLimited(request.headers.get("CF-Connecting-IP") ?? "unknown", Date.now())) return new Response("Too many requests", { status: 429, headers });

    const sends: Promise<Response>[] = [];
    if (env.DISCORD_WEBHOOK_URL) sends.push(fetch(env.DISCORD_WEBHOOK_URL, { method: "POST", body: discordBody(checked.req) }));
    if (env.GOOGLE_CHAT_WEBHOOK_URL) {
      sends.push(fetch(env.GOOGLE_CHAT_WEBHOOK_URL, { method: "POST", headers: { "content-type": "application/json; charset=UTF-8" }, body: googleChatBody(checked.req) }));
    }
    if (!sends.length) return new Response("No destination configured", { status: 500, headers });
    const results = await Promise.allSettled(sends);
    const delivered = results.some((r) => r.status === "fulfilled" && r.value.ok);
    return new Response(null, { status: delivered ? 204 : 502, headers });
  },
};
