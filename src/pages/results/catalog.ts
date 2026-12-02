// Loads the published candidate snapshot (public/data/catalog/, written by M5's npm run snapshot) and
// checks it before the engine sees it, so a bad deploy shows an error instead of wrong builds.
import { CATALOG_FILES, type Catalog, type GameFps, type Manifest, type Price, type Snapshot } from "../../types/catalog.ts";
import type { IsoDate } from "../../types/common.ts";
import { formatIssues, validate } from "../../types/validate.ts";
import { gameFps as gameFpsCheck, manifest as manifestCheck, validateCatalog } from "../../types/validators.ts";

const DIR = "data/catalog/"; // relative to the page; both pages sit at the site root

// files: manifest.json and each catalog file, already parsed. Throws on anything invalid.
export function parseSnapshot(files: Record<string, unknown>): Snapshot {
  const manifestIssues = validate(manifestCheck, files.manifest, "manifest");
  if (manifestIssues.length) throw new Error(`catalog manifest is invalid:\n${formatIssues(manifestIssues)}`);
  const catalog = Object.fromEntries(CATALOG_FILES.map((f) => [f, files[f]])) as unknown as Catalog;
  const issues = validateCatalog(catalog);
  if (issues.length) throw new Error(`catalog is invalid:\n${formatIssues(issues)}`);
  return { ...catalog, manifest: files.manifest as Manifest };
}

// A sale that ended before today is gone: use the regular price again and drop the sale fields, so
// builds and cards don't count on it. discount_ends is the last valid day (inclusive).
export function expireDiscounts(prices: Price[], today: IsoDate): Price[] {
  return prices.map((p) => {
    if (!p.discount_ends || p.discount_ends >= today || p.regular_price_usd === undefined) return p;
    const { regular_price_usd, discount_ends: _ends, promo_code: _code, ...rest } = p;
    return { ...rest, price_usd: regular_price_usd };
  });
}

// Today in the visitor's time zone, as YYYY-MM-DD.
function localToday(): IsoDate {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}` as IsoDate;
}

let pending: Promise<Snapshot> | undefined;

// Fetched once per page load.
export function loadSnapshot(): Promise<Snapshot> {
  pending ??= (async () => {
    const names = ["manifest", ...CATALOG_FILES];
    const bodies = await Promise.all(names.map(async (name) => {
      const res = await fetch(`${DIR}${name}.json`);
      if (!res.ok) throw new Error(`${DIR}${name}.json: HTTP ${res.status}`);
      return [name, await res.json()] as const;
    }));
    const snapshot = parseSnapshot(Object.fromEntries(bodies));
    return { ...snapshot, prices: expireDiscounts(snapshot.prices, localToday()) };
  })();
  pending.catch(() => { pending = undefined; }); // let a retry fetch again
  return pending;
}

let pendingGames: Promise<GameFps | null> | undefined;

// The per-game FPS breakdown (game_fps.json). Optional: if it's missing or invalid, the results page
// simply shows no breakdown, so failures resolve to null instead of throwing.
export function loadGameFps(): Promise<GameFps | null> {
  pendingGames ??= fetch(`${DIR}game_fps.json`)
    .then((res) => (res.ok ? res.json() : null))
    .then((data: unknown) => {
      if (data === null) return null;
      const issues = validate(gameFpsCheck, data, "game_fps");
      if (issues.length) {
        console.error(`game_fps.json is invalid:\n${formatIssues(issues)}`);
        return null;
      }
      return data as GameFps;
    })
    .catch((e: unknown) => {
      console.error(e);
      pendingGames = undefined; // let a later render try again
      return null;
    });
  return pendingGames;
}
