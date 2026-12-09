# SpecRecs — Agent Build Plan

This document splits SpecRecs into independently buildable modules for subagents. It replaces the narrative in `archive/plan.md` as the working spec. `plan.md` remains the background and vision document.

**Context:** SpecRecs is a non-commercial hobby project for a college course. Keep the scope small, the data curated, and the results reproducible.

---

## 1. Goals and Non-Goals

### Goals

- Recommend desktop PC upgrades and new builds using deterministic, explainable rules.
- Keep performance, specs, pricing, compatibility, recommendation logic, and presentation as separate concerns.
- Run entirely client-side from a versioned JSON data snapshot. No backend and no LLM in the core flow.

### Non-goals (for the MVP)

- Laptops
- Used or marketplace pricing
- Accounts or saved builds
- Micro Center bundles and local inventory
- Live per-request price fetching
- Recommending from open-ended catalogs (the large catalog only identifies the user's current parts; see §2, Catalog)

---

## 2. Settled Decisions

| Area | Decision |
|---|---|
| Frontend | Vite + TypeScript, deployed to GitHub Pages by `.github/workflows/deploy.yml` on every push to `main`. React is added with the questionnaire and results pages (M6); the existing My PC page (`src/build/`) is plain TypeScript until then. |
| Recommendation and compatibility engines | TypeScript, running in the browser, as pure functions |
| Data pipeline | Node, written in TypeScript (Node 22.18+ runs `.ts` directly), run locally or in CI, producing a JSON snapshot. `scripts/build_data.mjs` is the current version. |
| Shared types | TypeScript types in `src/types/` are the single source of truth, imported by the pipeline, the engines and the UI. The pipeline validates data files against them at runtime before publishing. |
| Catalog | **Two tiers.** The *lookup catalog* (~25,000 parts from open datasets) identifies the user's current parts. The *candidate catalog* (curated, about 20–50 parts per category, with full specs, scores and prices) is the only thing the engine recommends. Each lookup part maps to a candidate by model, so its scores can be compared. |
| Lookup catalog sources | docyx/pc-part-dataset (CPU, RAM, motherboard, PSU, storage), GPU Ark (GPUs), Blender Open Data (render scores). Attribution goes in the README and UI footer; GPU Ark (CC BY 4.0) requires it. |
| Candidate catalog | Curated allowlist with hand-entered specs and compatibility fields, in `data/source/` |
| CPU/GPU performance | **For now:** Blender Open Data render scores (a multi-thread/render measure, not gaming). **Before M4:** gaming scores from the hand-maintained starter sheet `data/source/gpu-data.csv`. Gaming is stored as estimated FPS; other dimensions are normalized (§5). |
| Pricing source | Pangoly, scraped by `npm run prices`, plus hand overrides (see §6, Module 3) |
| Gaming performance model | Estimated FPS ≈ `min(cpu.perf.gaming_fps, gpu_family.perf.r{res}_fps)`. Both are FPS on the same game suite, so they compare directly. Imbalance is explained, and no bottleneck percentage is shown. |
| Part IDs | Model slugs that join specs, scores and prices: `ryzen-5-7600`, `rtx-4070` (GPU family), `rtx-4070--asus-dual` (variant). Conventions and helpers in `src/types/ids.ts`. |
| Data freshness | Snapshot-based. **Pending (§9):** the My PC page still queries TechPowerUp live from the browser; the proposal is to search offline data only. |

---

## 3. Architecture and Ownership Boundaries

```text
 Open datasets ────────┐
 (docyx, GPU Ark,      │
  Blender)             ├──> [M1 Spec & Performance Import] ─┐
 Curated part sheets ──┤                                     │
 Gaming score sheet ───┘                                     ├──> [M5 Snapshot Build & Validation] ──> public/data/*.json
 Pricing source (TBA) ──> [M3 Pricing Adapter] ──────────────┘                                            │
                                                                                                          v
                                          [M2 Compatibility Engine] <── [M4 Recommendation Engine] <── [M6 Frontend]
```

Hard boundaries:

```text
Specs/performance  !=  Pricing  !=  Compatibility rules  !=  Recommendation logic  !=  Presentation
```

- The engines (M2, M4) never know where the data came from.
- The pipeline (M1, M3, M5) never contains recommendation logic.
- The frontend (M6) never computes scores. It only renders what M4 returns.

---

## 4. Repository Layout and Ownership

```text
SpecRecs.github.io/
├── docs/                     # plans and research (this file; older plans and research in archive/)
├── index.html, build.html    # M6: page entry points (Vite)
├── src/
│   ├── types/                # M0: shared types (source of truth; see §2)
│   ├── compatibility/        # M2
│   ├── recommendation/       # M4
│   ├── explanations/         # M4
│   ├── build/                # M6: existing My PC page
│   └── pages/, components/   # M6
├── fixtures/                 # M0: hand-written test catalog (catalog.ts) and requests (requests.ts)
├── config/                   # M4: workload_weights.json, recommendation.json; M2: compatibility.json
├── data/
│   ├── source/               # M1: curated part sheets, gaming score sheet, prices_manual.csv
│   └── raw/                  # M1/M3: raw pulls (gitignored)
├── pipeline/
│   ├── specs/                # M1 (scripts/build_data.mjs moves here)
│   ├── pricing/              # M3 (TBA)
│   └── snapshot/             # M5
├── public/data/              # lookup catalog (*.json); M5 publishes the candidate snapshot to catalog/
├── test/
│   ├── types/                # M0: validator and fixture tests (npm test)
│   ├── scenarios/            # M4: end-to-end recommendation scenarios
│   └── coverage.mjs          # My PC search coverage test (see archive/coverage.md)
└── .github/workflows/        # M5 (deploy.yml)
```

Rule for every agent: **only edit files in the directories you own.** If a contract in `src/types/` needs to change, stop and report it rather than editing it.

---

## 5. Module 0: Contracts and Fixtures (do first, sequentially)

Every other module builds against the output of this one. Do it yourself or with a single agent before spawning anything else.

**Status: done (2026-11-25).** Where this section and the code differ, the code in `src/types/` wins:

| File | Contents |
|---|---|
| `src/types/common.ts` | Shared enums (sockets, memory types, form factors, power connectors, size and style) |
| `src/types/ids.ts` | ID format, `slugify()`, `variantId()` |
| `src/types/parts.ts` | Candidate part entities |
| `src/types/catalog.ts` | `Price`, `Catalog`, `Manifest`, `Snapshot`, `WithCandidate` (lookup → candidate link) |
| `src/types/compatibility.ts` | M2 contract: `BuildParts`, `RuleId`, `CompatibilityReport`, `CompatibilityConfig` |
| `src/types/recommendation.ts` | M4 contract: `Recommendation`, `Reason`, `Warning`, `PerfEstimate` |
| `src/types/request.ts` | `UserRequest`, `CurrentSystem` |
| `src/types/validate.ts`, `validators.ts` | Runtime checks for every entity, and `validateCatalog()` for IDs and cross-file references |
| `fixtures/catalog.ts` | Test catalog; `EDGE_CASES` names the deliberate problem pairs |
| `fixtures/requests.ts` | The inputs of the M4 scenarios (no expected outcomes) |

Conventions settled by M0:

- Every key on a part is required; unknown values are `null`, never omitted.
- `perf.gaming` is `perf.gaming_fps` and the GPU fields are `r1080_fps`, `r1440_fps`, `r4k_fps` (see "Performance scores" below).
- Prices key on purchasable IDs. A GPU price names a variant, never a family.
- A board's `supported_cpu_ids` is a list of CPU IDs, `"socket"` (every CPU on its socket), or `null` (not curated, so support is reported as unknown).
- Cases carry `size_class` and `radiator_mm_supported`; AIO coolers carry `radiator_mm` instead of `height_mm`.
- The candidate snapshot is published as one file per `Catalog` key in `public/data/catalog/` (`cpus.json`, `gpu_families.json`, …, `prices.json`, `manifest.json`), separate from the lookup files.

### Deliverables

- TypeScript types in `src/types/` for each entity below, with units in field names and nullability stated explicitly.
- Runtime validators for the same entities, used by the pipeline to check data files and fixtures.
- Fixture dataset: about 8 CPUs, 8 GPU families with 2 variants each, and 4 of each other part type, plus a few prices. The fixtures should include deliberate edge cases: an oversized GPU, a DDR4/DDR5 mismatch, an underpowered PSU, and a missing price.

### Entities

| Entity | Key fields beyond `plan.md` §8 |
|---|---|
| `cpu` | `id`, `socket`, `memory_types[]`, `tdp_w`, `perf.gaming`, `perf.single`, `perf.multi`, `source` |
| `gpu_family` | `id`, `vram_gb`, `perf.r1080`, `perf.r1440`, `perf.r4k`, `perf.rt`, `source` |
| `gpu_variant` | `id`, `family_id`, `length_mm`, `slot_width`, `tdp_w`, `power_connectors[]`, `recommended_psu_w` |
| `motherboard` | `socket`, `chipset`, `form_factor`, `memory_type`, `memory_slots`, `m2_slots`, `supported_cpu_ids[]` (or a generation list) |
| `memory` | `memory_type`, `capacity_gb`, `module_count`, `speed_mt_s`, `cas_latency` |
| `psu` | `wattage_w`, `form_factor`, `efficiency`, `connectors` (e.g., `pcie_8pin`, `12v_2x6`) |
| `case` | `supported_mb_form_factors[]`, `supported_psu_form_factors[]`, `max_gpu_length_mm`, `max_cooler_height_mm`, `style_tags[]` |
| `cooler` | `type` (air/AIO), `height_mm`, `supported_sockets[]`, `rated_tdp_w`, `radiator_mm` |
| `storage` | `interface` (NVMe/SATA), `form_factor`, `capacity_gb` |
| `price` | `product_id`, `price_usd`, `retailer`, `condition`, `last_checked`, `source` |
| `user_request` | `mode` (new/upgrade), `purpose`, `budget_max_usd`, `budget_preferred_usd`, `resolution`, `size_pref`, `style_pref`, `current_system` (all fields optional) |
| `recommendation` | `categories[]` (best_fit/best_value/performance), `parts[]`, `total_cost_usd`, `perf_estimate`, `gain_pct`, `reasons[]`, `warnings[]` |
| `reason` | `type`, `component`, plus typed payload (see `plan.md` §23) |

The part entities above describe the **candidate catalog**. Lookup-catalog parts keep the fields their dataset provides (see `src/build/raw.ts`) plus a link to the matching candidate, when one exists.

Performance scores:

- **Gaming is FPS, not normalized:** `cpu.perf.gaming_fps` is the FPS a CPU sustains at 1080p when the GPU isn't the limit. `gpu_family.perf.r1080_fps` / `r1440_fps` / `r4k_fps` are the estimated average FPS from the GPU sheet. Gains are FPS ratios.
- **Other dimensions are normalized** so a reference part = 100: Ryzen 5 5600X for CPU `single` and `multi`, RTX 3060 12GB for GPU `rt`.

### Acceptance

- `npm run typecheck` passes for the types, pipeline and fixtures.
- All fixtures pass the validators.

---

## 6. Modules

Each module brief lists its ownership, inputs, outputs, rules, and definition of done. Give each agent **only its brief plus §2–§5**, not the full `plan.md`.

### M1: Spec and Performance Import (Node/TypeScript)

- **Owns:** `pipeline/specs/`, `data/source/`
- **Inputs:** Open datasets (docyx, GPU Ark, Blender Open Data); curated part sheets; the gaming score sheet; `src/types/`
- **Outputs:**
  - Lookup catalog: `cpu.json`, `gpu.json`, `memory.json`, `motherboard.json`, `psu.json`, `storage.json`, `bench.json` (today's files in `public/data/`)
  - Candidate catalog: `cpus.json`, `gpu_families.json`, `gpu_variants.json`, `motherboards.json`, `memory.json`, `psus.json`, `cases.json`, `coolers.json`, `storage.json`. File names and folder are to be settled in M0, so they don't collide with the lookup files.
- **Rules:**
  - Cache raw downloads in `data/raw/` and be gentle with request volume.
  - Map each source's fields to the shared types in one explicit mapping module per source.
  - Every record carries `source`.
  - Normalize performance to the reference part.
- **First task:** Import the gaming score sheet and report which candidate parts have no score, and which sheet rows don't match a part in the lookup catalog.
- **Done when:** All outputs validate. A coverage report lists which source each part came from. Normalization has unit tests.
- **Status: candidate catalog in progress (2026-11-29).** Curated sheets in `data/source/candidates/` (format and verification status in its README), built by `npm run candidates` (`pipeline/specs/candidates.ts`, `sources.ts`) into `data/candidates/*.json` and `report.md`. Tests in `test/pipeline/`. What was decided:
  - **Allowlist:** the overlap of late-2026 buying guides (15 buyable CPUs, 18 buyable GPU families with 23 variants, 9 boards, 8 kits, 5 each of PSU, case, cooler and storage), plus a DDR4 path because of the 2026 DDR5 shortage.
  - **Comparison-only candidates:** every other GPU on the sheet (47 families) and 7 older CPUs (5600X, 5800X3D, 12400F, …) have scores but no variant or price, so a user's current part maps to them without the engine recommending them.
  - **Scores:** GPU upscaler, and FPS (blended with GamersNexus where it covers a family), from `gpu-data.csv`, joined on sheet name + VRAM (every sheet row is used). CPU `multi` from Blender Open Data, normalized to the 5600X. GPU `rt` is null (no source yet).
  - **CPU `gaming_fps` (2026-11-29)** comes from GamersNexus CPU benchmark charts: 12 chart images in `data/cpu_game_perf/`, extracted to `gn_cpu_benchmarks.csv` by `pipeline/specs/gn_charts/` (macOS Vision OCR, checked against bar lengths and chart order; averages matched 136/136 hand-read values). `pipeline/specs/gn.ts` uses the 1080p FPS charts (8 games), stock CPUs only, and each CPU's FPS relative to the Ryzen 7 9800X3D in the same chart (geometric mean per game, then across games). **Scale:** the 9800X3D's cap is set to the GPU sheet's best 1080p result (RTX 5090, 240 FPS), assuming the sheet was measured on a 9800X3D-class test CPU; GN's own FPS run ~8% lower because its charts are CPU-bound. 18 of 24 CPUs are covered (2026-12-01: the AM4 Ryzen 5 5500X3D and 5600X3D added, both on GN's charts). The 5600 isn't on GN's charts; it has a manual estimate of 128 (the 5600X's 132 × the 5600's PassMark single-thread ratio, 0.967) so the AM4 budget path can be scored. The 7600X3D, 14400F, 7700X, 12400F and 13600K stay null (excluded from gaming estimates). A non-null `gaming_fps` in `cpus.json` overrides GN.
  - **GPU FPS (2026-11-30)** comes from GamersNexus GPU benchmark charts where they cover a family: 33 chart images in `data/gn_gpu_perf/` (10 games at 1080p and 1440p, 11 at 4K; test system Ryzen 7 9800X3D), extracted to `gn_gpu_benchmarks.csv` with the same extractor (1,225 rows; 8 flagged rows read by eye, and all 49 averages of one full chart checked by eye). Per resolution, each family's FPS relative to the RTX 5090 in the same chart (geometric mean per game, then across games), scaled so the 5090 keeps its sheet value (240 / 206 / 139). Three games (Kingdom Come II, Oblivion Remastered, Outer Worlds 2) leave out the 5090; there GPUs are compared with the RTX 4090, times the 4090's ratio to the 5090 from the other games. **Blend:** the FPS used is the weighted geometric mean of the sheet value and the GN value. The sheet averages many games, so it counts as 10 games (`SHEET_WEIGHT` in `candidates.ts`), and GN counts as the number of games it tested that card in. A card in all of GN's games gets about an even split, one in a single chart barely moves, and the 5090 stays on its anchor. Cards GN doesn't test keep the sheet value. Blended: 49 / 47 / 47 of 65 families at 1080p / 1440p / 4K. GN and the sheet agree closely where both exist (mostly within ±5–10% at 1080p and 1440p; budget cards run up to ~15% higher on GN at 4K), which supports mixing them on one scale. The GN test CPU being a 9800X3D also backs the CPU anchor below.
  - **CPU `single` (2026-11-30)** comes from PassMark's single-thread chart (cpubenchmark.net/single-thread/), normalized so the 5600X = 100. `npm run passmark` downloads the chart's 8 pages once (cached in `data/raw/passmark/`, gitignored) and writes only the catalog's CPUs, named by `passmark_name` in `cpus.json`, to `data/cpu_single/passmark_single_thread.csv`; `npm run candidates` reads that file, so it works offline. All 22 CPUs are covered. Alternatives considered: Geekbench Browser blocks automated access; Cinebench single-core has no dataset, only per-review charts; OpenBenchmarking.org's coverage of current desktop CPUs is patchy and its data license isn't stated. PassMark's reuse terms couldn't be read either (its legal pages refused automated access); the repo keeps 22 values with attribution, like the GamersNexus numbers.
  - **Output folder:** `data/candidates/` (committed, one record per line). M5 adds prices and publishes to `public/data/catalog/`.
  - The lookup → candidate link stays the name match in `src/pages/results/current.ts`; the report lists candidates with no lookup record (9850X3D, 250K Plus).
  - Specs were entered by hand and still need checking against product pages (README, "Verification status").

### M2: Compatibility Engine (TypeScript)

- **Owns:** `src/compatibility/`
- **Inputs:** Shared types; fixtures only
- **Outputs:** `checkBuild(parts, config) → CompatibilityReport` (`{ valid, violations, unknown, notes }`, see `src/types/compatibility.ts`), exported from `src/compatibility/index.ts`, plus per-pair helpers (e.g., `cpuFitsBoard`, `gpuFitsCase`)
- **Hard rules:** Socket, memory type, board-to-case form factor, GPU length, cooler height and socket, PSU wattage (with headroom from config), PSU connectors, PSU form factor, CPU support on the board, M.2 slot count.
- **Soft rules:** Returned as `notes`, never as violations.
- **Rules:** Pure functions with no I/O. Every rule gets a pass test and a fail test. Missing data produces an `unknown` result, not a pass.
- **Done when:** Every rule has tests against the fixtures, and the edge-case fixtures produce the expected violations.
- **Status: done (2026-11-25).** Code in `src/compatibility/` (`rules.ts`, `power.ts`, `index.ts`), tests in `test/compatibility/`. Decisions made while building it:
  - **PSU sizing:** a build needs the larger of (base system draw + CPU TDP + GPU TDP) × (1 + headroom) and the GPU's `recommended_psu_w`. The numbers are in `config/compatibility.json` (headroom 30%, base 75 W). Unknown TDPs can only raise the requirement, so a PSU below the known minimum still fails.
  - **12V-2x6 adapters:** a card needing 12V-2x6 on a PSU without that cable passes if the PSU has enough 8-pin cables for the card's adapter (one per 150 W, at least two), with a `uses_power_adapter` note.
  - **Size limits are inclusive:** a 155 mm cooler fits a 155 mm case.
  - `cpu_board_support` is skipped when the sockets differ (that's already a `socket` failure).
  - Soft notes: `psu_headroom_low` (within 10% of the requirement), `uses_power_adapter`, `cooler_tdp_low`, `no_wifi`.

### M3: Pricing Adapter — Pangoly

Other modules must not depend on how prices are collected.

**Fixed contract (so other modules can proceed):**

- The adapter outputs `prices.json` conforming to the `price` type, keyed by canonical `product_id`, for candidate parts only.
- Every price has `retailer`, `condition` (new only for the MVP), and `last_checked`.
- The adapter sits behind a single interface so sources can be swapped: `fetchPrices(productIds) → Promise<Price[]>`.
- Prototype scrapers exist in `experiments/` (Best Buy, PCPartPicker). They are experiments, not a decision.
- A manual `data/source/prices_manual.csv` is always a valid source.

Until this is decided, M4 and M6 use fixture prices, and M5 accepts manual prices.

- **Status: built (2026-12-01).** `npm run prices` (`pipeline/prices/pangoly.ts`) fetches each part's Pangoly page (2 s apart, saved to `data/raw/pangoly/`; `--cached` re-reads them) and writes `data/source/prices_pangoly.csv` in the same columns as the manual sheet. The part → page map is `data/source/pangoly_slugs.csv` (several rows for a part with more than one page, e.g. a second color). What was decided:
  - **Which offer:** the cheapest in-stock offer from a regular store, else from a marketplace seller, else the cheapest listed offer marked `in_stock` = `no` (which the snapshot leaves out). Promo rows ("$50.00 off w/ promo code: BFF34, ends 12/5") become `regular_price_usd`, `promo_code` and `discount_ends`; a promo that has ended is priced at its regular price. A struck-through price with no end date is noted but not published as a discount.
  - **Pending slugs (2026-12-01):** `data/source/pangoly_slugs_pending.csv` lists the Pangoly pages for parts priced by hand instead (rows in `prices_manual.csv`, copied from the browser on 2026-12-01): 33 memory kits added for the price-aware memory tiers (M4), 9 AM4 B550 boards, the Ryzen 5 5600X, Ryzen 7 5700X and 5800X3D, 20 in-stock GPU cards, and 14 NVMe drives (500 GB to 2 TB). Three catalog parts have no Pangoly listing and so no price source: the Ryzen 5 5500X3D and 5600X3D (Pangoly 404s; both have GN gaming scores, so they serve as comparison parts) and the TeamGroup T-Force Delta RGB 16 GB DDR5 white kit (Australian store only). They couldn't be scraped (Pangoly answered with a Cloudflare challenge), and a test requires every row in `pangoly_slugs.csv` to have a scraped price, so they wait there. On the next price run: append them to `pangoly_slugs.csv`, run `npm run prices` and `npm run snapshot`, then delete the pending file. The existing `corsair-vengeance-16gb-ddr5-5600-cl36` has no Pangoly page (only 5200 CL40 and 6000 versions exist) and stays unpriced.
  - **Hand overrides:** `data/source/prices_manual.csv` now holds only what the scraper can't do: parts Pangoly doesn't list (the Corsair 16 GB DDR5 kit) and corrections (the Kingston kit, which Pangoly shows only as a stale out-of-stock listing). Its rows replace every scraped row for a part they name (`mergePrices` in `pipeline/snapshot/snapshot.ts`).
  - **Failure:** a run that can't read every page writes nothing, so the previous prices stay. A Cloudflare challenge stops the run at once; the scraper never tries to get past one. Normal pages also load a Cloudflare script, so only the challenge page's own markers count.
  - **Review:** the snapshot gate checks scraped prices like any other (record drops, price moves, expired discounts). The first live run (2026-12-01, 74 pages in under 3 minutes) matched the hand-collected price and store for 37 parts, found the same out-of-stock set, and passed the gate without `--force`.
  - **Refresh workflow (manual only for now):** `.github/workflows/prices.yml` runs `npm run prices`, `npm run snapshot` and `npm test`, commits the new prices only if all three pass, and then starts the Pages deploy (a push made by a workflow doesn't trigger the deploy on its own). Any failure leaves the last good prices live. It was scheduled for 7:00 MST daily, but the first run on GitHub Actions (2026-12-01) got HTTP 403 from Cloudflare for every page: Pangoly refuses GitHub-hosted runners (Azure data-center addresses), while a home connection works. So the schedule is commented out and the workflow only runs from the Actions tab; prices are refreshed by running `npm run prices` and `npm run snapshot` locally and committing. To automate again: a self-hosted runner on an allowed network (`runs-on: self-hosted`, then uncomment the schedule), or Pangoly's permission or an API. Getting past the block from GitHub (proxies, a scripted browser) is ruled out. Pangoly's terms of use couldn't be read (the page is behind a challenge).

### M4: Recommendation Engine and Explanations (TypeScript)

- **Owns:** `src/recommendation/`, `src/explanations/`, `config/`, `test/scenarios/`
- **Inputs:** Shared types; the M2 interface; fixtures
- **Prerequisite:** gaming scores from the starter sheet (§2). Don't start real-data integration on Blender scores alone.
- **Outputs:** `recommend(request, catalog) → Recommendation[]` (best fit, best value, performance) and `explain(reason) → string`, both exported from `src/recommendation/index.ts`
- **Pipeline:** filter (compatibility, budget, price present) → score (workload weights from config) → compare (against the current system, including the full cascading cost) → explain (reason objects).
- **Rules:**
  - Deterministic: same input and snapshot, same output. Break ties by `id`.
  - All weights and thresholds come from `config/`.
  - Upgrade cost includes any required platform change (board and RAM).
  - Parts without a price are excluded.
  - Recommend only candidate-catalog parts. The user's current parts come from the lookup catalog and are compared through their candidate mapping.
  - Use the gaming model from §2.
  - **Unknown compatibility:** a part whose rule comes back `unknown` (missing data) is allowed, and the recommendation carries a `compatibility_unknown` warning for that rule.
  - **Missing current part info:** assume the part is adequate, don't buy a replacement for it, and add a `missing_info` warning (for the PSU: `psu` / `wattage_w`).
  - **Distinct builds:** return 1–3 recommendations. A build that wins several categories is returned once with all of them in `categories`.
  - **Ray tracing is a tie-breaker** in the gaming GPU score, not a reason to pay more for equal raster FPS.
- **Scenario tests (the contract with the frontend):** written in `test/scenarios/scenarios.test.ts` against the fixtures, with exact picks where the fixture math leaves one answer. They skip until `src/recommendation/` and `src/compatibility/` exist. Every scenario also checks shared invariants: within budget, total = sum of parts, priced candidate parts only, complete new builds, no violations, warnings for unknowns, full platform cost, determinism, and an explanation for every reason.
  - 5600X + RTX 3060, $600, 1440p → GPU-only upgrades. Best fit and performance: RX 9060 XT 16GB (+54%). Best value: Arc B580 (+40% for $329).
  - Same system, productivity → best fit: Core i5-14600K + B760M DDR4, reusing the DDR4 kit; `platform_change` costs the full $348; warns that the board's CPU support is unknown
  - $1,000 new build, 1080p gaming → best fit uses the Arc B580 (76 FPS); the RX 9060 XT can't fit in budget
  - $2,500 new build, 4K gaming → best fit uses the RX 9070 XT (80 FPS, same as the RTX 5070 Ti for $321 less)
  - Mini-ITX size preference → every result fits ITX
  - Upgrade with missing PSU info → same pick as the first scenario, no PSU bought, plus a request for the PSU wattage
- **Done when:** Scenario tests pass, and every recommendation has at least one reason. The engine is deterministic across repeated runs.
- **Status: done (2026-11-25).** Code in `src/recommendation/` (`builds.ts` generates candidates, `rank.ts` scores and selects, `perf.ts` is the gaming model) and `src/explanations/`. Unit tests in `test/recommendation/`; all scenarios in `test/scenarios/` pass. How it works and what was decided:
  - **Candidates:** every priced CPU × GPU pair (in upgrades, "keep current" is one option for each). Each pair gets the cheapest supporting parts that pass every hard rule. In upgrades, a current part that still fits costs $0, so it's kept. That's how a platform change picks up its board, memory and cooler cost. Sub-results are memoized: about 10 ms on the fixtures and 0.4 s on a 5× catalog.
  - **Scoring:** weighted terms from `config/workload_weights.json`, each normalized to the best candidate. Each unknown compatibility result multiplies score and value by 0.9 (`unknown_penalty`), so a verified build wins near-ties but a large gain still wins with a warning.
  - **Picks:** best fit = top score; best value = primary metric (new) or % gain (upgrade) per dollar; performance = top primary metric, with ties broken by fewer unknowns, then higher secondary scores (RT, CPU, VRAM), then price. That way a big budget gets a "spend more" option even when FPS is capped.
  - **Memory (2026-12-01):** new purchases are at least 16 GB, raised to the largest of the purpose's tiers whose cheapest kit for the platform's memory type fits that tier's share of the budget (`memory.tiers` in `config/recommendation.json`). Gaming: 32 GB at 20%. Gaming + streaming: 32 GB at 20%, 64 GB at 10%. General: 32 GB at 15%. Productivity: 32 GB at 50% (so effectively always), 64 GB at 20%, 128 GB at 15%. If no build at all fits the budget with the target size, the search steps down one size at a time (never per build, so a pricier GPU can't squeeze in by dropping memory). Gaming gains nothing past 32 GB, so the money goes to the GPU; productivity is where 64–128 GB pays off. The board's `max_memory_gb` is checked by the `memory_slots` rule. The old fixed rule (32 GB from $1,000) priced every DDR5 build under ~$1,800 out of the market while 32 GB DDR5 kits cost $550+; the share rule brings 32 GB back by itself as prices fall. A build that gets less than 32 GB this way carries a `memory_below_preferred` warning naming the 32 GB price. **Box coolers (2026-12-01):** CPUs with `bundled_cooler` (Ryzen 5 3600/5600/5600X/7600, Core i5-12400F/14400F) use the cooler in the box: new builds with them buy no cooler and say so (a `bundled_cooler` reason), and upgrades that swap to one don't ask about the old cooler's socket. That's what brings the cheapest gaming build under $1,000. **Storage (2026-12-01):** new builds get at least 500 GB, raised to 1 TB when the cheapest 1 TB drive costs at most 12% of the budget and 2 TB at 10% (`storage` in `config/recommendation.json`). When nothing fits, storage steps down before memory; a sub-1 TB drive carries a `storage_below_preferred` warning. **Platform longevity (2026-12-01):** `config/platforms.json` records, per socket, whether new CPUs are coming (today only AM5; hand-maintained, update it as roadmaps change). New builds on such a socket score 1 on the `platform` term (weight 0.02 for every purpose); upgrades always score 0, since switching platforms only to be upgradeable later isn't worth paying for. Because terms are normalized across candidates, the weight acts as roughly "worth 10–14% more for the same frame rate": on the 2026-12-01 catalog at 1440p, best fit stays AM4 at $2,000 (AM5 would cost 17% FPS) and moves to AM5 at $2,500 (same FPS, $181 more), while best value stays pure price/performance and keeps the AM4 build next to it. Top performance only uses it to break FPS ties. Every card that buys a CPU says which kind it is: a `platform_upgradeable` reason or a `platform_dead_end` warning. A snapshot test checks the $2,000/$2,500 behavior. `keep_part.becomes_limit` is only set for FPS-judged purposes. **CPU headroom and the value floor (2026-12-01):** in new gaming builds, ranking uses FPS as if the CPU's cap were `cpu_headroom` (1.2) times lower, so a CPU that barely keeps up with its GPU doesn't rank as if it fully did (the 5600X's 132 FPS cap vs the RX 9070 XT's 128 at 1440p made it best fit up to $3,000, and best value at $5,000). Cards still show the real estimate. Best value for new builds only considers builds within `value_floor` (0.85) of the best ranked frame rate (a spend floor was rejected: it padded builds to clear it). At 1440p and $5,000 this gives 7800X3D + RTX 5080 (fit/top) and 5800X3D + RX 9070 XT (value), at regular prices too. Cost: at 1440p and $2,000, best fit drops from 128 to 116 FPS (5700X + RX 9070). At 4K the GPU limits so heavily that the 5600X still qualifies. Upgrades use neither rule, so "keep your CPU" is judged on actual FPS. Snapshot tests check the $5,000 and $2,000 1440p cases. **Case airflow (2026-12-01):** cases carry `thermals` (GamersNexus case charts, Full Torture at 27 dBA: CPU and GPU temperature over room, and rank among the 61 configurations GN tested), transcribed by hand into `data/gn_case_perf/transcription.csv` because the overlapping value labels defeat OCR, and checked against the bar lengths by `pipeline/specs/gn_charts/extract_cases.py` (every CPU and GPU value within 0.4 °C; 24 VRM values under hidden bar ends bounded from below). A case whose CPU/GPU mean is at most `case_airflow_max_c` (46 °C, about GN's best third) "cools well"; builds use the cheapest such case that fits, falling back to any case only when none does (after the style preference), and the card says so (`case_airflow` reason). A case GN tested in several setups gets the warmest one (the North counts as its glass version, #42). **Case styles (2026-12-01):** five survey choices. `rgb` = lighting included (lit fans or strips); `showcase` = a glass front and side with fans included (Montech XR, King 95 Pro, Lancool 217 INF, Antec C8 ARGB, Light Base 600 LX; Pop 2 Vision RGB is in but unpriced (no US retailer lists the black RGB); the HYTE Y70 and Lian Li O11D EVO ship without fans, so they don't qualify); `minimal` (the old `clean` merged into it; an old saved "clean" answer loads as Minimal); `value`; none. Showcase builds get the priciest showcase case costing at most `style_case_budget_share.showcase` (4%) of the budget, else the cheapest, so the case grows with the budget (1440p: XR up to about $2,800, Pop 2 Vision RGB to $3,124, Lancool 217 INF to $3,749, C8 to $3,997, Light Base 600 LX from $3,998; the King 95 Pro, 9 cents cheaper than the 217 INF, is no longer picked); the other styles get the cheapest matching case that cools well. Showcase cases cool poorly in GN's tests (the XR is last of 61); style still comes before airflow. Not added: the Montech King 65 Pro (on sale, but Montech removed its spec page). The Pop 2 Vision RGB is priced from the white RGB edition ($112.98; no US retailer lists the black). RGB builds also get RGB memory (`Memory.rgb`), falling back per build to plain memory when none of its type is in stock or it would go over budget, with an `rgb_memory_unavailable` warning; no RGB DDR4 kit is priced yet, so AM4 RGB builds always fall back. A style preference now holds for every build: only when no build at all fits with a matching case does the search drop it (it used to be dropped build by build, so an RGB request could get a plain $46 case to fit a faster GPU). RGB DDR4 kits were priced 2026-12-01 (the TeamGroup Delta RGB 32 GB, $209.99, is now the cheapest 32 GB DDR4 kit, so all AM4 builds use it). **Sweep fixes (2026-12-01, test/scenarios/preferences.test.ts):** a PSU within `psu_tolerance` (10%) of the requirement passes, with a low-headroom note, because 120 W CPUs need 1,001 W with an RTX 5090 and the largest PSU is 1,000 W, so the 5090 only came with 105 W CPUs (a 5800X3D, CPU-limited). Gaming upgrades from a CPU without gaming benchmarks (one not in the catalog) assume it keeps up with the GPU, with a `cpu_fps_unknown` warning; before, every build keeping it had no FPS and was dropped, so every card swapped the CPU with no gain checked. A style no matching case can meet gets a `style_unmet` warning. Memory and storage notes are worded per purpose. **Coolers, PSUs and boards (2026-12-01):** priced through PCPartPicker by the browser agent: 9 coolers (Arctic Liquid Freezer III Pro 360/240 stand in for the plain III, which has no sellers), 10 PSUs (550-1,200 W, two SFX), 5 boards. Air coolers under `LOW_PROFILE_MM` (100 mm) are only used when no tower fits the case. Still unpriced (no seller on PCPartPicker): both LGA1700 Micro-ATX boards, the B650M Gaming Plus, DeepCool AK620, Freezer 36 Black, FROZN A720 Black, Pure Power 12 M; the B760-P and B860M-A are listed but out of stock, so Intel builds are rare. Builds take the cheapest cooler and PSU that fit, so the new liquid coolers and premium PSUs only appear when needed (e.g. the RM1200x SHIFT for a 5090 with a 170 W CPU). **Cooler allowance (2026-12-01):** coolers carry `thermals` from GN's CPU cooler chart (23 coolers on an overclocked 9800X3D, ~157 W, 25 dBA; typed into data/gn_cooler_perf/transcription.csv and checked against the bars). New builds that buy a cooler get the best-cooling one costing at most `cooler.budget_share` of the budget, or `hot_budget_share` for CPUs of 120 W and up, per purpose (gaming 2.5%/4%, gaming + streaming 3%/4%, productivity 3.5%/5%, general use 2%/3%: rendering and streaming load the CPU for long stretches), that still fits the case and the remaining budget; else the cheapest that fits. RGB and Showcase builds try RGB coolers, then liquid ones, first. CPUs with a box cooler keep it. At 1440p: Peerless Assassin SE up to ~$2,600, then the ID-Cooling FX360 Pro 360 liquid ($64.98, 7 C cooler); RGB/Showcase get the Montech HyperFlow ARGB 360 from ~$3,850 (~$2,400 with a hot CPU). Cards say so (`cooler_upgrade` reason). Coolers not on GN's chart (the 240 liquid, low-profile) are only used when nothing better fits. Cases carry `fans_included`; a case that ships without fans (the HYTE Y70) gets a `case_no_fans` warning. **Tuning (2026-12-01):** (1) *Expired discounts:* when the site loads the catalog, a price whose `discount_ends` is before the visitor's local date goes back to `regular_price_usd` and loses its sale fields (`expireDiscounts` in src/pages/results/catalog.ts), so builds and cards stop counting on a sale that has ended, without waiting for a price refresh. The snapshot gate still refuses discounts already expired on the build date. (2) *CPUs GN didn't chart:* the pipeline estimates gaming_fps from the measured CPU (sheet or GN) of the same maker and X3D class that is closest in PassMark single-thread, times the single-thread ratio (`estimateGamingFps` in pipeline/specs/candidates.ts; the source text names the reference). Today: 5600 128 (from the 5600X; it was this same estimate by hand), 7600X3D 196 (7800X3D), 7700X 155 (7600), 12400F 139, 14400F 148, 13600K 164 (all from the 14600K). X3D only compares with X3D because single-thread scores don't show the cache. No 1440p/5000 demo pick changed. (3) *General use and integrated graphics:* `integrated_graphics.general` in config/recommendation.json: below `card_from_budget_usd` ($1,300) new general-use builds use the CPU's integrated graphics (CPUs without them are skipped); from there they buy the fastest card at the request's resolution costing at most `card_budget_share` (30%) of the budget (cheapest among equals), so the card grows with the budget like the cooler allowance. If nothing fits, the other choice is tried. Today: integrated graphics from $886 (cheaper than any card build, ~$980) to $1,299; then RX 7600 ($1,300), RTX 5060 ($1,500), 5060 Ti 8GB ($2,000), RX 9070 XT ($3,500), RTX 5070 Ti ($5,000; the 5080 at $2,200 exceeds 30%). Scoring alone swung between a card and none as the budget grew, hence the rule. Cards without one say so (`integrated_graphics` reason). Crossing $1,300 can step the CPU down slightly (single-thread 140 to 138), the one place a general build's main score drops as the budget grows. (4) *Gaming CPU floor (2026-12-02):* at 4K the graphics card sets the frame rate, so every CPU tied and the cheapest won: $5,000 4K builds got a 9600X (fit/top) and 5600X (value). `cpu_floor_share` (gaming and gaming + streaming: 6%) now requires new gaming builds to use a CPU at least as fast in games as the fastest priced CPU costing up to that share of the budget (`cpuFloor` in builds.ts), falling back to any CPU if nothing fits. Today: no floor below ~$2,100; ~$2,500 the 14400F level (148); $3,000 the 9600X (161); from ~$3,000 the 250K Plus (181), which leaves the 5800X3D (186) and up, so every $4,000-$5,000 gaming build is X3D (7800X3D/9800X3D/9950X3D for fit and top, 5800X3D or 7800X3D for value) and $7,500 gets the 9850X3D. 7% was tried first: it moved $5,000 1440p best value from the 5800X3D ($2,170.88) to the 7800X3D ($2,531). The 1440p demo builds are unchanged at 6%. Cards whose CPU is beyond what the card needs say why (`cpu_floor` reason); the About page's budget rules list it. (5) *Upgrades scale with the budget (2026-12-03):* the CPU floor now also applies to CPUs an upgrade buys (keeping the current CPU is always allowed); a known board with no RAM entered implies its memory type, so a move to a DDR5 board buys DDR5 (it used to keep the unknown DDR4); and unknowns between parts an upgrade keeps (an old board's memory limit with the memory in it) no longer count against it, since they already work together. A Ryzen 5 3600 + RTX 3060 on a B450 at 1440p now gets a 5800X3D drop-in from $2,500 and a 5800X3D + RTX 5080 from $3,000. (6) *CPU gaming term (2026-12-03):* `cpu_gaming` (the CPU's own gaming_fps) at 0.05 for gaming and gaming + streaming. Once the graphics card sets the frame rate every CPU tied and the cheapest won; now the faster gaming CPU wins ties (X3D chips). Single- and multi-thread weights were considered and rejected: X3D chips score lower on single-thread than a 9600X, and multi-thread rewards core count, not games. Effect on 102 sample requests: 35 changed, all toward faster gaming CPUs, no frame rate lower; e.g. $4,000-5,000 new gaming builds: best fit 9800X3D (was 7800X3D, +$31), top performance 9850X3D; upgrades' top performance at big budgets moves to AM5 9850X3D, best fit stays the AM4 drop-in.
  - **Preferences:** `size_pref` is a hard filter on purchased cases (`small` also means a Mini-ITX board). `style_pref` prefers a matching case when one fits.
  - Upgrades below `min_gain_pct` (15%) aren't recommended. `recommend()` can return an empty list.
  - **Price staleness** is measured against the newest price in the catalog, not the clock, so results stay deterministic.

### M5: Snapshot Build and Validation (Node/TypeScript + CI)

- **Owns:** `pipeline/snapshot/`, `.github/workflows/`, `public/data/`
- **Inputs:** M1 outputs; M3 output (or the manual prices CSV)
- **Outputs:** `public/data/` snapshot with a `manifest.json` (version, build time, record counts, sources); a run report
- **Rules:**
  - Validate everything against the shared types before publishing.
  - **Gate:** Refuse to publish if the record counts drop past a threshold, a price moves more than a configurable percentage since the last snapshot, or any referenced ID is missing.
  - A failed build never overwrites the previous snapshot.
  - The snapshot is committed to `public/data/` and deployed with the site by `deploy.yml` (see §9).
- **Done when:** A bad input (e.g., an empty price file) is blocked by the gate in a test. A good input produces a snapshot that the frontend loads.
- **Status: done (2026-11-30).** `npm run snapshot` (`pipeline/snapshot/snapshot.ts`) reads `data/candidates/` and `data/source/prices_manual.csv` and publishes `public/data/catalog/*.json` plus `manifest.json`; the run report goes to `data/snapshot/report.md`. Tests in `test/snapshot/`. What was decided:
  - **Prices:** `prices_manual.csv` was collected by hand on 2026-11-30 (75 prices, every purchasable part): the cheapest in-stock offer at a regular retailer via Pangoly, else the cheapest listed price, with hand overrides explained in its `note` column. Prices were re-checked to hold through end of day 2026-12-01: a sale with no end date, or one ending sooner, was replaced by the regular price; promo-code prices valid past 12/1 were kept and noted. `note` is for people and isn't published. Until M3, refresh it by hand.
  - **In stock only:** every row needs `in_stock` (`yes`/`no`), and only `yes` rows are published, so a part is recommended only at a price it can be bought for. A part may have several rows: an out-of-stock list price stays as a record next to a dearer in-stock offer (e.g. the RTX 5070 Ventus: $899.99 out of stock, $1,799.99 in stock), and the engine uses the cheapest published one. Rows found by web search whose stock couldn't be confirmed are `no`. The report lists out-of-stock offers and parts left without any in-stock price (25 on 2026-11-30, including the Arc B580, RX 9060 XT 8GB, RX 9070 and every RTX 5080/5090). The first in-stock build was published with `--force`: it dropped 75 → 48 prices and moved two prices past the gate. With in-stock prices the cheapest new build is about $1,800 (about $2,100 for Mini-ITX), so the demo budgets in `test/snapshot/` were raised.
  - **Discounts (2026-12-01):** optional `regular_price_usd`, `discount_ends` (last valid day) and `promo_code` columns mark `price_usd` as a temporary sale. They're published on the price record (optional fields on `Price`, checked by `validateCatalog`: regular and end date go together, and regular must be higher). The engine still uses only `price_usd`. The gate refuses a discount whose end date is before the build date unless forced. The results page shows the regular price struck through, the sale price and terms in the `--sale` color, and the total discount on each card.
  - **Gate** (`config/snapshot.json`): invalid data, an empty file, or a price for a part that doesn't exist always blocks. A file losing more than 25% of its records, or a part's cheapest price moving more than 60%, blocks unless run with `--force`; the 60% is loose on purpose because 2026 memory and SSD prices moved that much. A blocked run leaves the published snapshot untouched; a successful one is written to a sibling folder and swapped in.
  - **Version** is a hash of the published content, so rebuilding unchanged input gives the same version; a test fails if the committed snapshot is out of date with the sheets.
  - **Comparison-only** CPUs and GPU families have no price on purpose; the report lists any other unpriced part.
  - **Deploy:** the snapshot is committed (about 70 KB) and Vite copies it into the site; `deploy.yml` is unchanged.

### M6: Frontend UI (TypeScript/React)

- **Owns:** `src/pages/`, `src/components/`, `src/build/`, `index.html`, `build.html`
- **Inputs:** The M4 `recommend()` signature and `Recommendation` type; fixtures or snapshot
- **Stack:** React is introduced here, for the questionnaire and results pages. Port the My PC page (`src/build/`) to React when it becomes the "current hardware" step.
- **Screens:** Mode → purpose → budget → performance goals → size/style → current hardware (upgrade only) → results/compare
- **Rules:**
  - No scoring logic in components.
  - Show price freshness (`last_checked`), warnings, and reasons.
  - Advanced fields are optional.
  - Credit every data source in the footer (see §2, Lookup catalog sources).
  - Works at phone width.
- **Done when:** The full flow works against fixtures, then against a real snapshot, and each scenario in `test/scenarios/` can be reproduced through the UI.
- **Status: works against the published snapshot (2026-11-30).** Code in `src/pages/results/`, tests in `test/pages/`. What was built and decided:
  - **Flow:** finishing the questionnaire shows the results. Upgraders finish, enter parts on the My PC page, then follow its "See recommendations" link back. A returning user who finished lands on the results.
  - **My PC stays plain TypeScript for now.** It's linked into the flow rather than ported to React; the port can come when the page changes. It has no case or cooler entry, so upgrades always assume those fit and warn.
  - **Current parts** are matched to candidates by name (`current.ts`, using the page's `modelKey`). Names must match exactly, except memory and PSUs, which may match a longer candidate name when the specs agree (memory type, capacity and speed; PSU wattage). Unmatched parts are listed on the page and treated as unknown.
  - **Catalog:** `catalog.ts` fetches `data/catalog/` once per page load and validates it before the engine runs; a failed load shows a retry message. The page notes the date prices were checked. Fixtures are only used by tests.
  - **Results:** one card per distinct build with its category badges, total, gain (upgrades), estimated FPS (gaming) or CPU indexes, parts with retailer, price date and what each replaces, reasons (`explain`) and warnings (`explainWarning`, added to `src/explanations/`). An empty result says why, using `min_gain_pct` for upgrades.
  - The "performance goals" screen is the resolution question; there's no separate FPS target yet.
  - Every scenario can be entered through the UI. `test/pages/` checks that the 5600X + RTX 3060 upgrade, entered as the My PC page saves it, gets the same picks as the scenario.

---

## 7. Sequencing

```text
Phase A (sequential):  M0 contracts + fixtures
Phase B (parallel):    M1 (gaming score sheet first)  |  M2  |  M4 (against M2 stub/fixtures)  |  M6 (against fixtures)
Phase C:               M4 integrates real M2; M5 builds a snapshot from M1 + manual prices
Phase D:               M6 switches to real snapshot; M3 once pricing is decided
```

- M4 can start against a stub of M2's interface and swap in the real one when M2 lands.
- **You** write the expected outcomes for the scenario tests. Agents implement against them but don't invent them.

---

## 8. Instructions for Every Agent

1. Read §2–§5 and your module brief only.
2. Edit only the directories you own.
3. Don't change `src/types/`. Report needed changes instead.
4. No network calls from engine or UI code (`src/`). Only the pipeline downloads data.
5. Put tunable numbers in `config/`, not in code.
6. Finish with passing tests and a short summary: what you built, what's stubbed, and open questions.

---

## 9. Open Decisions

- ~~Pricing source and collection method (M3).~~ Pangoly, refreshed by hand (`npm run prices`); the scheduled refresh in `.github/workflows/prices.yml` is off because Pangoly blocks GitHub-hosted runners.
- **Live TechPowerUp calls on the My PC page.** Proposal: remove them and search offline data only. With TechPowerUp unreachable, the coverage queries still find all 54 GPUs and 53 CPUs (checked 2026-10-19). Scores drop slightly: 51 GPUs instead of 53, and 52 CPUs instead of 53. TechPowerUp could still enrich candidate parts once, through the pipeline. Until this is settled, the page breaks rule 4 in §8.
- **Snapshot location.** It's committed to `public/data/` on `main` today (about 4 MB). Keep it there, or publish it separately once prices change often.
- Which parts go on the curated allowlist for each category.
- ~~Where CPU `gaming_fps` caps come from.~~ GamersNexus charts, scaled onto the GPU sheet (M1 status). Still open: whether the 9800X3D = sheet-best anchor holds, and values for the six CPUs GN doesn't chart.
- Initial workload weights and upgrade thresholds (start from `plan.md` §16 and §19).

## 10. Possible Future Features

Not planned. Recorded so the research isn't lost.

- **PSU quality tiers.** Add a `quality_tier` (A–F) to PSUs, never pick tiers D–F for builds with a discrete GPU, and cite the tier as a reason. Candidate source: the Cultists Network [PSU Tier List](https://cultists.network/140/psu-tier-list/) (rev. 17.0g, checked 2026-11-30). Its supporting [Google Sheet](https://docs.google.com/spreadsheets/d/1eL0893Ramlwk6E3s3uSvH1_juom7SMG5SCNzP2Uov8w/edit) hasn't been opened.
  - **Stale:** last updated 2023-04-11, so it misses most 2024–2026 units and the ATX 3.1 revisions.
  - **License:** CC BY-NC-SA 4.0 (attribution, non-commercial only, share-alike). Ruled out if SpecRecs ever earns money.
  - **Format:** tiers list product lines in free text (e.g. "Corsair | RMe 750/850W"), not models, so each catalog PSU would be matched by hand.
  - **Current catalog:** the Corsair RM750e, RM850e, RM1000e and SF750 are Tier A, and the MSI MAG A650BN ("MAG A-BN") is Tier C.
- **Ray tracing in gaming scores (dropped 2026-12-01).** Gaming best fit used to weigh a GPU ray-tracing index (`rt`) at 10%, but `rt` is null for all 65 GPU models, so every card scored 0 and the weight did nothing; it was removed from `config/workload_weights.json` (the other weights unchanged, so no pick changed) rather than shown on the About page's weights table as a factor that isn't used. The `rt` term, `GpuPerf.rt` (RTX 3060 12GB = 100) and the "ray-tracing score" wording are still in the code. To bring it back: find a source with RT results across most current cards (GamersNexus and TechPowerUp both chart RT in their GPU reviews; it would need the same per-game averaging as raster FPS), fill `rt` in the pipeline, then re-add the weight (and probably a survey question, since many players never turn RT on). The About page table picks it up from the config.

### Remaining from plan.md (logged 2026-12-01)

What the original plan (`docs/archive/plan.md`) calls for that isn't built yet, roughly in priority order.

**MVP gaps (plan.md §36)**

- **Automated price collection (§36 item 1).** Prices are copied by hand from Pangoly in a browser (`prices_manual.csv`), because Pangoly's Cloudflare blocks the scraper from GitHub runners and home connections. Needs a source that allows automated access: Best Buy's official Products API (free key; `experiments/scrape_bestbuy.mjs` is a start) or retailer affiliate APIs. Then re-enable the schedule in `.github/workflows/prices.yml`. 86 parts wait in `data/source/pangoly_slugs_pending.csv` if the scraper becomes usable.
- **Price validation (§36 item 2, §10–12, §30).** Only one listing per part, and the only check is the snapshot gate's 60% swing limit. Planned: several retailers per part, outlier detection, a trusted-price calculation, price confidence, and `config/price_validation.json` / `retailer_trust.json`.
- **Scheduled benchmark imports.** GamersNexus charts (OCR), PassMark and Blender are refreshed by hand.

**Data quality**

- **GPU card lengths** for 12 of 43 cards (case fit reports "unknown").
- **Verify hand-entered specs** against product pages: PSU connectors, case limits, board M.2 counts, and the parts added on 2026-12-01.
- **Wider performance coverage for current parts.** Add older GPUs that GN already charts (GTX 1060/1070/1080 Ti, RTX 2060) as comparison-only models, so more My PC parts get upgrade estimates.
- Open decisions in §9: live TechPowerUp calls on My PC, where the snapshot lives, the 9800X3D anchor.

**Features (plan.md phases 4–6)**

- **Bundles and local pricing (phase 4):** Micro Center and Newegg bundles, ZIP or store selection, local inventory. A design sketch: an opt-in "near a Micro Center?" question, bundles as their own catalog file, and the engine treating a bundle as one purchase that fills CPU + board + memory.
- **Build comparison page (phase 5):** saved builds side by side (price, FPS, parts).
- **Price confidence indicators (phase 5)** on result cards, once price validation exists.
- **Freshness as "checked 42 minutes ago" and a maximum price age (§31).** Cards show the check date and warn after 14 days, but stale prices aren't excluded.
- **Advanced (phase 6):** price history, price alerts, accounts, more workload profiles, international retailers, laptops.

**UI follow-ups**

- **Ask for the GPU when it's missing.** An upgrade without a current GPU can't estimate gains; the results page could prompt for it up front instead of a warning on every card.
