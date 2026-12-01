# SpecRecs.github.io

Static site built with Vite and TypeScript, deployed to GitHub Pages by `.github/workflows/deploy.yml`.

## Develop

Needs Node 22.18 or later.

```
npm install
npm run dev        # dev server at http://localhost:5173
npm run build      # type-check, then build to dist/
npm run preview    # serve the built dist/ locally
npm run typecheck  # type-check the site, fixtures and tests
npm test           # unit and scenario tests (node --test)
```

## Layout

| Path | What it is |
|---|---|
| `index.html`, `survey.html`, `results.html`, `saved.html`, `about.html`, `build.html` | Pages (Vite entry points): home, survey, results, saved builds, about, and My PC. The React pages share a header and footer (`src/ui/Layout.tsx`); `build.html` mounts the same header and footer around its own content |
| `src/types/` | Shared types and runtime validators: the contracts every module builds against (`docs/agent-plan.md` §5) |
| `src/compatibility/` | Compatibility engine: `checkBuild()` and per-pair helpers. Tunables in `config/compatibility.json` |
| `src/recommendation/`, `src/explanations/` | Recommendation engine (`recommend()`) and reason templates (`explain()`). Weights and thresholds in `config/` |
| `src/pages/questionnaire/`, `src/pages/results/` | Home page (React): the questionnaire, then the recommendations. Results load the published snapshot from `public/data/catalog/` |
| `src/pages/home/`, `src/pages/saved/`, `src/pages/about/`, `src/saved/`, `src/ui/` | Home, Saved builds and About pages; saved builds and share links (`src/saved/store.ts`, browser storage only); shared header, footer and light/dark theme |
| `fixtures/` | Hand-written test catalog and sample requests |
| `src/build/`, `src/pages/mypc/` | "My PC" page: `src/build/sources.ts` (data sources and mappers), `search.ts` (search, no DOM), `store.ts` (saved parts); the React UI is in `src/pages/mypc/` |
| `public/data/` | Lookup datasets for the My PC page, served as `/data/*.json`. Rebuild with `npm run data` |
| `public/data/catalog/`, `pipeline/snapshot/` | The published candidate snapshot (parts, prices, `manifest.json`) and its build: `npm run snapshot`, gated by `config/snapshot.json`; run report in `data/snapshot/report.md` |
| `data/source/prices_pangoly.csv`, `pipeline/prices/pangoly.ts` | Live prices scraped from Pangoly for every part in `data/source/pangoly_slugs.csv`. Refresh with `npm run prices`, then `npm run snapshot` |
| `data/source/prices_manual.csv` | Hand-entered overrides: parts Pangoly doesn't list or gets wrong. Its rows replace the scraped rows for any part it names; only rows with `in_stock` = `yes` are published |
| `scripts/build_data.mjs` | Downloads and cleans the datasets |
| `data/source/candidates/` | Curated candidate sheets: the parts the engine may recommend. Edit these; see its README |
| `pipeline/specs/`, `data/candidates/` | Candidate import (`npm run candidates`) and its output: validated candidate files plus `report.md` |
| `data/cpu_single/`, `pipeline/specs/passmark.ts` | PassMark single-thread marks for the catalog's CPUs (the source of CPU `single`). Refresh with `npm run passmark` |
| `data/cpu_game_perf/`, `data/gn_gpu_perf/`, `pipeline/specs/gn_charts/` | GamersNexus CPU and GPU benchmark charts, their extracted numbers (`gn_cpu_benchmarks.csv` for CPU `gaming_fps`, `gn_gpu_benchmarks.csv` for GPU FPS) and the macOS-only extractor. The chart images are gitignored |
| `test/types/`, `test/compatibility/`, `test/recommendation/`, `test/pages/`, `test/pipeline/`, `test/prices/`, `test/snapshot/` | Validator, fixture, compatibility, engine, results-page, import, price-scraper and snapshot tests |
| `test/scenarios/` | End-to-end recommendation scenarios |
| `test/coverage.mjs` | Search coverage test (`npm run coverage -- <label>`); see `docs/coverage.md` |
| `docs/` | Plans and research: `plan.md` (vision), `agent-plan.md` (working spec), `datasets.md`, `coverage.md`, `user_pc_plan.md` |
