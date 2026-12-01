# Candidate sheets

The curated allowlist the engine recommends from (docs/agent-plan.md §2, Catalog). One JSON file per
candidate-catalog file. `npm run candidates` (pipeline/specs/candidates.ts) fills in scores and the
`source` field, validates everything against src/types/, and writes the result to `data/candidates/`
along with `report.md` (score gaps, unknown fields, parts the My PC page can't select).

Edit these files, not `data/candidates/`.

## Format

Records match the types in src/types/parts.ts, except:

| File | Differences |
|---|---|
| `cpus.json` | No `perf` or `source`. `blender_name` is the exact CPU name in public/data/bench.json (Blender Open Data); its score becomes `perf.multi`, normalized so the Ryzen 5 5600X = 100. `passmark_name` is the exact CPU name on PassMark's single-thread chart; its mark becomes `perf.single`, also normalized to the 5600X (run `npm run passmark` after adding a CPU). `gaming_fps` is a manual override: when null, the import fills it from the GamersNexus charts (`pipeline/specs/gn.ts`; method in report.md). `bundled_cooler` is true for CPUs that ship with a cooler (Ryzen 5 3600, 5600, 5600X and 7600: AMD Wraith Stealth; Core i5-12400F and 14400F: Intel Laminar); new builds with them buy no cooler. Current override: the Ryzen 5 5600 (not on GN's charts) is 128, an estimate: the 5600X's GN result (132) × the 5600's PassMark single-thread ratio to it (0.967). |
| `gpu_families.json` | No `perf`, `upscaler` or `source`. `sheet` is the row name in data/source/gpu-data.csv; the row with that name and the family's `vram_gb` supplies the upscaler and FPS. Where GamersNexus GPU charts cover the family, the FPS is a weighted blend of the sheet and GN (`pipeline/specs/gn.ts`, `candidates.ts`; method in report.md). Rows that cover two cards ("RTX 3070 & Ti") are used by both. |
| `coolers.json` | No `thermals`. `gn_label` is the cooler's exact row label on the GamersNexus cooler chart (data/gn_cooler_perf/gn_cooler_benchmarks.csv); omit it for a cooler GN hasn't tested. `rgb`: lit fans or pump. |
| `cases.json` | No `thermals`. `gn_labels` lists the exact labels of the case's configurations on the GamersNexus case charts (data/gn_case_perf/gn_case_benchmarks.csv), e.g. `["Fractal Design North (Mesh)", "Fractal Design North (Glass)"]`; the import uses the warmest. Omit it for a case GN hasn't tested (thermals: null). `style_tags` (checked 2026-12-01): `rgb` = lighting included (lit fans or strips); `showcase` = a glass front and side (panoramic) with fans included, so cases that ship without fans (HYTE Y70, Lian Li O11D EVO) don't qualify; `minimal` = a plain design (the old `clean` tag merged into it); `value` = $80 or less. `size_class` must match the largest motherboard the case takes (Mini-ITX = small, Micro-ATX = medium, ATX or E-ATX = large, as the survey describes them); the import refuses a mismatch. |
| everything else | Exactly the type, with `source` optional (defaults to "curated: data/source/candidates (date)"). |

Unknown values are `null`. The compatibility engine reports a null it needs as `unknown`, never as a pass.

## What's in it (2026-11-29)

The list is the overlap of late-2026 buying guides (RX 9070 XT / RTX 5070 for most gamers, RTX 5090 at
the top, Arc B580 / RX 9060 XT on a budget, Ryzen 7 9800X3D / 7800X3D for gaming CPUs), plus a DDR4
path (AM4, B760 DDR4) because DDR5 prices roughly quadrupled in 2026.

- **Buyable** parts have specs here and will get prices from M3 / `prices_manual.csv`.
- **Comparison-only** parts (older CPUs such as the 5600X, and every older GPU on the sheet) exist so a
  user's current part maps to a candidate with scores. They have no GPU variant and will get no price,
  so the engine never recommends them.

## Verification status

The specs were entered by hand from manufacturer listings as remembered, not checked against each
product page. Before relying on them, verify in this order (highest impact on compatibility first):

1. **PSU connector counts** (`psus.json`): decide whether a GPU's power rule passes.
2. **GPU variant lengths and connectors** (`gpu_variants.json`). Several lengths are null on purpose.
3. **Case limits** (`cases.json`): max GPU length, cooler height, radiator sizes.
4. **Board M.2 counts and max memory** (`motherboards.json`).
5. **Newer 2026 parts**: Core Ultra 5 250K Plus core count (18/18 here), Ryzen 7 9850X3D, RX 9070 GRE
   US availability.
