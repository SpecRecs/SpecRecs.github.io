# Experiments

Early prototypes for collecting part data, kept for reference. None of them is used by the site, the
pipeline or the tests, and none runs automatically.

| Script | What it tried | Outcome |
|---|---|---|
| `scrape_bestbuy.mjs` | GPU prices from Best Buy, by HTML scrape or the official Products API (`BESTBUY_API_KEY`) | Not adopted. The official API is the most promising route to automated prices (see `docs/agent-plan.md`, "Automated price collection") |
| `techpowerup_gpus.mjs` | GPU specs from TechPowerUp's database API | Specs only, no prices. The My PC page's part search uses TechPowerUp directly |
| `scrape_pcpartpicker.py` | GPU prices from PCPartPicker via the unofficial `pypartpicker` library | Not used. PCPartPicker doesn't allow automated access, so its prices were copied by hand instead. Don't run it |

Output goes to `experiments/out/` and the Python virtualenv to `experiments/.venv/` (both gitignored).
