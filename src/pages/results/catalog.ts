// Loads the published candidate snapshot (public/data/catalog/, written by M5's npm run snapshot) and
// checks it before the engine sees it, so a bad deploy shows an error instead of wrong builds.
import { CATALOG_FILES, type Catalog, type Manifest, type Snapshot } from "../../types/catalog.ts";
import { formatIssues, validate } from "../../types/validate.ts";
import { manifest as manifestCheck, validateCatalog } from "../../types/validators.ts";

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
    return parseSnapshot(Object.fromEntries(bodies));
  })();
  pending.catch(() => { pending = undefined; }); // let a retry fetch again
  return pending;
}
