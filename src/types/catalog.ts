// Prices and the published snapshot: what M5 writes to public/data/catalog/ and what recommend()
// reads. Lookup-catalog files (public/data/cpu.json etc.) keep their own shapes; see src/build/raw.ts.
import type { Id, IsoDate } from "./common.ts";
import type { Case, Cooler, Cpu, GpuFamily, GpuVariant, Memory, Motherboard, Psu, Storage } from "./parts.ts";

// One observed listing for a candidate part. For a GPU, product_id is a GpuVariant ID.
export interface Price {
  product_id: Id;
  price_usd: number;
  retailer: string;
  // The MVP engine only uses "new" (used pricing is a non-goal); "used" is accepted so sheets that
  // carry both can be imported unchanged.
  condition: "new" | "used";
  last_checked: IsoDate;
  url: string | null;
  source: string;
  // Set only when price_usd is a temporary discount: the usual price, and the last day the discount
  // is valid (inclusive). Display only; the engine always uses price_usd.
  regular_price_usd?: number;
  discount_ends?: IsoDate;
  promo_code?: string; // when the discount needs a code at checkout
}

// The candidate catalog. Each key is one file in public/data/catalog/ (cpus.json, gpu_families.json, ...).
export interface Catalog {
  cpus: Cpu[];
  gpu_families: GpuFamily[];
  gpu_variants: GpuVariant[];
  motherboards: Motherboard[];
  memory: Memory[];
  psus: Psu[];
  cases: Case[];
  coolers: Cooler[];
  storage: Storage[];
  prices: Price[];
}

export type CatalogFile = keyof Catalog;

export const CATALOG_FILES: CatalogFile[] = [
  "cpus", "gpu_families", "gpu_variants", "motherboards", "memory", "psus", "cases", "coolers", "storage", "prices",
];

// public/data/catalog/manifest.json
export interface Manifest {
  version: string;
  built_at: IsoDate;
  counts: Record<CatalogFile, number>;
  sources: { name: string; url: string | null; license: string | null }[];
  // How many CPUs and GPUs the My PC page's search can identify (public/data/cpu.json, gpu.json).
  lookup?: { cpus: number; gpus: number };
}

export interface Snapshot extends Catalog {
  manifest: Manifest;
}

// The link M1 adds to each lookup-catalog record, so a user's current part can be compared through
// its candidate's scores. Absent when no candidate matches.
export type WithCandidate<R> = R & { candidate_id?: Id };

// public/data/catalog/game_fps.json: GamersNexus's measured FPS per game, for the results page's
// per-game breakdown. Display only; recommend() never reads it. Written by M1 (npm run candidates) and
// published by M5. Raw GN numbers (not on the GPU sheet's scale), so they differ from the headline FPS.
export interface GameFpsEntry {
  id: Id; // CPU ID or GPU family ID
  fps: number;
}
export interface GameFpsChart {
  settings: string; // e.g. "1440p/Ultra"
  fps: GameFpsEntry[];
}
export interface GameFps {
  source: string;
  gpu_test_system: string; // the CPU every GPU chart was run with
  cpu_test_system: string; // the GPU every CPU chart was run with
  games: {
    name: string;
    gpu: Partial<Record<"1080p" | "1440p" | "4k", GameFpsChart>>; // GPU FPS at each resolution
    cpu: GameFpsChart | null; // CPU-limited FPS (1080p, fastest GPU), or null when GN's CPU charts skip the game
  }[];
}
