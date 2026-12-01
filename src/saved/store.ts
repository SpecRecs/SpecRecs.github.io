// Saved builds: recommended builds a user keeps, in this browser only (localStorage), plus the
// share-link format that carries one build in a URL. The record is a snapshot: names and prices as
// they were when saved, so a saved build still reads correctly after the catalog changes. The Saved
// page compares it with today's catalog.
import type { PartCategory } from "../types/common.ts";
import type { Recommendation } from "../types/recommendation.ts";
import type { Mode, Purpose, Resolution, UserRequest } from "../types/request.ts";

const STORAGE_KEY = "specrecs.saved.v1";

export interface SavedPart {
  component: PartCategory;
  part_id: string;
  name: string;
  price_usd: number;
  retailer: string;
}

export interface SavedBuild {
  key: string; // the sorted bought part IDs: one saved copy per distinct build
  saved_at: string; // ISO date
  mode: Mode;
  purpose: Purpose;
  resolution: Resolution | null; // gaming builds only
  budget_max_usd: number | null;
  total_usd: number;
  fps: number | null; // estimated FPS at `resolution`
  gain_pct: number | null; // upgrades only
  parts: SavedPart[];
}

export const buildKey = (rec: Pick<Recommendation, "parts">) => rec.parts.map((p) => p.part_id).sort().join("|");

export function toSaved(rec: Recommendation, request: UserRequest, nameOf: (id: string) => string, savedAt: string): SavedBuild {
  return {
    key: buildKey(rec),
    saved_at: savedAt,
    mode: rec.mode,
    purpose: request.purpose ?? "gaming",
    resolution: rec.perf_estimate.gaming?.resolution ?? null,
    budget_max_usd: request.budget_max_usd ?? null,
    total_usd: rec.total_cost_usd,
    fps: rec.perf_estimate.gaming?.fps ?? null,
    gain_pct: rec.gain_pct,
    parts: rec.parts.map((p) => ({ component: p.component, part_id: p.part_id, name: nameOf(p.part_id), price_usd: p.price_usd, retailer: p.retailer })),
  };
}

// ---- storage (any Storage-like object, so tests can pass a fake) ----

type Store = Pick<Storage, "getItem" | "setItem">;
const browser = (): Store | null => { try { return localStorage; } catch { return null; } };

export function loadSaved(store: Store | null = browser()): SavedBuild[] {
  try {
    const raw: unknown = JSON.parse(store?.getItem(STORAGE_KEY) ?? "[]");
    return Array.isArray(raw) ? raw.filter(isSavedBuild) : [];
  } catch {
    return [];
  }
}

function write(list: SavedBuild[], store: Store | null) {
  try { store?.setItem(STORAGE_KEY, JSON.stringify(list)); } catch {}
  // Lets the header's saved-builds count update (there's no window in tests).
  (globalThis as { dispatchEvent?: (e: Event) => boolean }).dispatchEvent?.(new Event("specrecs:saved"));
}

// Newest first; saving a build that's already saved replaces it (fresh prices and date).
export function addSaved(build: SavedBuild, store: Store | null = browser()): SavedBuild[] {
  const list = [build, ...loadSaved(store).filter((b) => b.key !== build.key)];
  write(list, store);
  return list;
}

export function removeSaved(key: string, store: Store | null = browser()): SavedBuild[] {
  const list = loadSaved(store).filter((b) => b.key !== key);
  write(list, store);
  return list;
}

// ---- share links: saved.html#share=<base64url JSON> ----

export function encodeShare(build: SavedBuild): string {
  const json = JSON.stringify(build);
  const bytes = new TextEncoder().encode(json);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function decodeShare(token: string): SavedBuild | null {
  try {
    const bin = atob(token.replace(/-/g, "+").replace(/_/g, "/"));
    const json = new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
    const raw: unknown = JSON.parse(json);
    return isSavedBuild(raw) ? raw : null;
  } catch {
    return null;
  }
}

export const shareUrl = (build: SavedBuild, origin: string) => `${origin}/saved.html#share=${encodeShare(build)}`;

// ---- plain-text parts list, for pasting into Reddit, Discord or a message ----

const PURPOSE: Record<string, string> = { gaming: "Gaming", gaming_streaming: "Gaming + streaming", general: "General use", productivity: "Productivity" };
const COMPONENT: Record<string, string> = {
  cpu: "CPU", gpu: "GPU", motherboard: "Motherboard", memory: "Memory", psu: "Power supply", case: "Case", cooler: "CPU cooler", storage: "Storage",
};
const money = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })}`;

export function partsListText(build: SavedBuild, link?: string): string {
  const res = build.resolution ? (build.resolution === "4k" ? "4K" : build.resolution) : null;
  const head = [build.mode === "upgrade" ? "Upgrade" : "New build", PURPOSE[build.purpose] ?? build.purpose, res].filter(Boolean).join(" · ");
  const lines = [
    `SpecRecs ${build.mode === "upgrade" ? "upgrade" : "build"}: ${head}`,
    build.fps !== null && res ? `About ${build.fps} FPS at ${res}${build.gain_pct !== null ? ` (+${build.gain_pct}% over current)` : ""}` : null,
    "",
    ...build.parts.map((p) => `- ${COMPONENT[p.component] ?? p.component}: ${p.name}: ${money(p.price_usd)} (${p.retailer})`),
    "",
    `Total: ${money(build.total_usd)} (prices checked ${build.saved_at.slice(0, 10)})`,
    link ? `Link: ${link}` : null,
  ];
  return lines.filter((l) => l !== null).join("\n");
}

// Untrusted input (localStorage, someone else's link): check the shape before using it.
function isSavedBuild(x: unknown): x is SavedBuild {
  if (!x || typeof x !== "object") return false;
  const b = x as Record<string, unknown>;
  const num = (v: unknown) => typeof v === "number" && Number.isFinite(v);
  const numOrNull = (v: unknown) => v === null || num(v);
  return typeof b.key === "string" && typeof b.saved_at === "string" && (b.mode === "new" || b.mode === "upgrade")
    && typeof b.purpose === "string" && (b.resolution === null || typeof b.resolution === "string")
    && numOrNull(b.budget_max_usd) && num(b.total_usd) && numOrNull(b.fps) && numOrNull(b.gain_pct)
    && Array.isArray(b.parts) && b.parts.length <= 16 && b.parts.every((p: unknown) => {
      const q = p as Record<string, unknown>;
      return !!q && typeof q.component === "string" && typeof q.part_id === "string" && typeof q.name === "string"
        && num(q.price_usd) && typeof q.retailer === "string";
    });
}
