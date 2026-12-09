# SpecRecs

**PC builds and upgrades that fit your budget, with every pick explained.**
Live at **[specrecs.github.io](https://specrecs.github.io)**.

![Results page: three gaming builds for a $1,500 budget at 1440p, each with its price, estimated frame rate and parts](docs/screenshot.png)

Answer a few questions (a new PC or an upgrade, what you'll use it for, your budget and, for gaming,
your resolution) and SpecRecs suggests up to three builds: **best fit**, **best value** and **top
performance**. Each comes with current US prices, an estimated frame rate, and the reasons each part was
picked. Upgraders enter their current parts on the My PC page and get upgrade options that reuse what
still works.

The recommendations are deterministic: the same answers always give the same builds. There's no AI in
the recommendations and no sponsored placement, just fixed rules over a curated parts catalog:

- **Compatibility checks:** socket, memory type, slots, case clearance for the card and cooler, and
  power supply wattage and connectors. Anything we can't confirm is flagged, never assumed.
- **Performance estimates** from independent benchmarks (GamersNexus, PassMark, Blender Open Data and a
  GPU spreadsheet aggregating several reviewers). In games, the frame rate is the lower of what the
  graphics card and the CPU can deliver.
- **Scoring:** weights per use case (in `config/`), shown on the site's About page.

The site is free and static, with no accounts, no ads, and no money from the stores it links to.
Answers and saved builds stay in the visitor's browser.

## Authors

[Paul Lintzen](https://paullintzen.github.io/) and [Alex McDonald](https://alex-mines.github.io/), as a
graduate project for CSCI 598D, Full-Stack Large Language Models, at Colorado School of Mines.

## Data sources

Prices come from US retailers, gathered through [PCPartPicker](https://pcpartpicker.com/) and
[Pangoly](https://pangoly.com/) and checked by hand. Performance data comes from
[GamersNexus](https://gamersnexus.net/) (GPU, CPU, case and cooler benchmarks),
[PassMark](https://www.cpubenchmark.net/single-thread/) (CPU single-thread),
[Blender Open Data](https://opendata.blender.org/) (CPU multi-thread, public domain) and the GPU
spreadsheet by [PC Builder](https://www.youtube.com/@PCBuilderChannel), which aggregates TechPowerUp,
TechSpot, Tom's Hardware and Hardware Unboxed.

The My PC page's part search uses [TechPowerUp](https://www.techpowerup.com/database-licensing/),
[GPU Ark](https://gpuark.com/) (CC BY 4.0) and
[docyx/pc-part-dataset](https://github.com/docyx/pc-part-dataset) (MIT). Fonts: Monoton and Caveat,
under the SIL Open Font License (`public/fonts/`).

## Running it locally

The live site is at [specrecs.github.io](https://specrecs.github.io). To run your own copy:

### 1. Prerequisites

- **Node.js 22.18 or later** (includes npm). Check with `node -v`. Install from
  [nodejs.org](https://nodejs.org/) (the LTS version is fine) or with a version manager such as `nvm`.
  The tests run TypeScript directly with Node's built-in type stripping, which needs 22.18+.
- **Git**, to clone the repository.
- A modern browser (Chrome, Firefox, Safari or Edge).

No database, API keys or accounts are needed: the parts catalog, prices and benchmark data are all in the
repository (`public/data/`).

### 2. Get the code and install dependencies

```bash
git clone https://github.com/SpecRecs/SpecRecs.github.io.git
cd SpecRecs.github.io
npm install
```

### 3. Start the app

```bash
npm run dev
```

Open **http://localhost:5173** in your browser. The page reloads as you edit files. Stop the server with
Ctrl+C.

To try it out: click **Start** (or **Get recommendations** in the header), choose *New build* →
*Gaming* → a resolution → a budget, and the results page shows up to three builds. For an upgrade, choose
*Upgrade my PC*, enter your current parts on the **My PC** page, then click **See recommendations**.

### 4. Run the tests

```bash
npm test           # unit, engine and end-to-end scenario tests (node --test)
npm run typecheck  # type-check the site, the tests and the pipeline
```

### 5. Build the production site (optional)

```bash
npm run build      # type-check, then build the static site into dist/
npm run preview    # serve dist/ at http://localhost:4173
```

`dist/` is a plain static site that any web server can host. The live site is built and deployed to
GitHub Pages by `.github/workflows/deploy.yml` on every push to `main`.

### What needs an internet connection

Everything runs locally except:

- **Part search on the My PC page** also asks TechPowerUp's online database for CPUs, graphics cards
  and SSDs. Offline, it still searches the copies of every part list in `public/data/`.
- **"Compare stores" links and the "Get personalized help" form.** The form posts to a small
  Cloudflare Worker (`worker/help-relay/`) that accepts requests only from the live site and
  `http://localhost:5173`. Running the Worker yourself is optional; see `worker/help-relay/README.md`.

### Troubleshooting

- **`npm test` fails on the `.ts` test files** (for example `ERR_UNKNOWN_FILE_EXTENSION`): your Node is
  older than 22.18. Upgrade Node.
- **Port 5173 is already in use:** Vite picks the next free port and prints it; use that URL. (The help
  form only accepts requests from port 5173, so stop the other server if you want to test it.)
- **Results page says "No recommendations yet":** answer the questionnaire first; answers are saved in
  the browser, so a private window starts fresh.

### Updating the parts catalog (maintainers)

```bash
npm run candidates # validate the curated part sheets in data/source/candidates/
npm run passmark   # refresh PassMark single-thread scores
npm run prices     # scrape Pangoly prices (blocked by Cloudflare from CI; run locally)
npm run snapshot   # build the published catalog in public/data/catalog/, through its safety gate
npm run data       # rebuild the My PC page's lookup datasets in public/data/
```

Hand-checked prices go in `data/source/prices_manual.csv`; then run `npm run snapshot` and `npm test`.

## Layout

| Path | What it is |
|---|---|
| `index.html`, `survey.html`, `results.html`, `saved.html`, `about.html`, `build.html`, `help.html`, `404.html` | Pages (Vite entry points): home, questionnaire, results, saved builds, about, My PC, help and not found. They share a header and footer (`src/ui/Layout.tsx`) |
| `src/types/` | Shared types and runtime validators: the contracts every module builds against (`docs/agent-plan.md` §5) |
| `src/compatibility/` | Compatibility engine: `checkBuild()` and per-pair helpers. Tunables in `config/compatibility.json` |
| `src/recommendation/`, `src/explanations/` | Recommendation engine (`recommend()`) and reason templates (`explain()`). Weights and thresholds in `config/` |
| `src/pages/` | One folder per page. `questionnaire/` and `results/` are the main flow; results load the published snapshot from `public/data/catalog/`. `about/` builds its scoring tables from `config/` |
| `src/build/`, `src/pages/mypc/` | My PC page: data sources and mappers (`sources.ts`), part search (`search.ts`), compatibility hints (`compat.ts`) and saved parts (`store.ts`) |
| `src/saved/`, `src/ui/` | Saved builds and share links (browser storage only); shared header, footer, theme and first-visit notice |
| `src/help/`, `worker/help-relay/` | "Get personalized help": the form's request, and the Cloudflare Worker that relays it to the team (see its README) |
| `config/` | Engine tunables: workload weights, budget rules, platforms, compatibility limits, and the snapshot gate |
| `data/source/` | Hand-curated inputs: candidate part sheets (see its README), prices (`prices_manual.csv`, `prices_pangoly.csv`) and Pangoly page slugs |
| `data/candidates/`, `data/snapshot/` | Output of `npm run candidates` and the snapshot run report |
| `data/cpu_game_perf/`, `data/cpu_single/`, `data/gn_*_perf/` | Benchmark numbers: GamersNexus CPU, GPU, case and cooler results, and PassMark single-thread scores |
| `pipeline/` | Candidate import and benchmark readers (`specs/`), the Pangoly price scraper (`prices/`) and the snapshot build (`snapshot/`) |
| `public/data/` | Lookup datasets for the My PC page (`npm run data`) and the published catalog snapshot (`catalog/`) |
| `scripts/build_data.mjs` | Downloads and cleans the My PC lookup datasets |
| `fixtures/` | Hand-written test catalog and sample requests |
| `test/` | Tests by module, plus `scenarios/` (end-to-end recommendations) and `coverage.mjs` (My PC search coverage) |
| `experiments/` | Early scraper prototypes, not used by the site (see its README) |
| `docs/` | `agent-plan.md` is the working spec; earlier plans, research, diagrams and the demo script are in `docs/archive/` |

## License

[MIT](LICENSE). Data from the sources above stays under its own terms.
