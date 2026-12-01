# GamersNexus chart extractor

Turns GN benchmark chart images into CSVs. macOS only: OCR uses the built-in Vision framework.

| Charts | Images (gitignored) | Output |
|---|---|---|
| CPU | `data/cpu_game_perf/*.png` | `data/cpu_game_perf/gn_cpu_benchmarks.csv` |
| GPU | `data/gn_gpu_perf/*.png` | `data/gn_gpu_perf/gn_gpu_benchmarks.csv` |
| Case thermals | `data/gn_case_perf/*.png` | `data/gn_case_perf/gn_case_benchmarks.csv` (typed in, then checked: see below) |

```
swiftc -O -o /tmp/gn_ocr pipeline/specs/gn_charts/ocr.swift
python3 -I pipeline/specs/gn_charts/extract.py /tmp/gn_ocr out.csv data/cpu_game_perf/*.png
python3 -I pipeline/specs/gn_charts/extract.py /tmp/gn_ocr out.csv data/gn_gpu_perf/*.png
```

The extractor always names the label column `cpu_label`; the committed GPU CSV renames it to `gpu_label`
and keeps only the columns the CPU CSV has (`gn.ts` reads either).

How a value is accepted:

- **Average** (or Stellaris simulation time): the rightmost number in the row, read twice (whole page and the
  row alone; the whole-page reading wins a disagreement), and within 6% of the blue bar's length measured in
  pixels against the axis. Averages must follow the chart's sorted order.
- **1% / 0.1% lows**: kept only if the label sits where that value falls on the axis (within 3% of the average),
  or both OCR passes read it identically; the smaller is the 0.1% low. Unverified lows are left blank.
- Rows that fail get a `REVIEW` status. The extractor's output then needs a manual pass: rows OCR couldn't
  read were entered by hand from the image and say so in `status` (`manual: ...`).

GPU charts differ from CPU charts in ways the extractor handles: settings in parentheses in the title
("Starfield (1440p/Ultra)"), a test-system subtitle that starts with the CPU, "(1H26)" test dates, and
averages close to the 1% low, where only a short stub of the blue bar shows past the 1% low label.

Checked against hand-read values:

- CPU: 136 averages (Cyberpunk 1080p/Medium, F1 25, Stellaris, Baldur's Gate 3), all exact; one row entered
  by hand (Dragon's Dogma 2, i7-14700K, 117.4).
- GPU: all 49 averages of Cyberpunk 1440p/Ultra, all exact after the fix for merged OCR boxes; 7 rows
  entered by hand (Baldur's Gate 3 4K ×4, Wukong 1440p and 4K, Cyberpunk 1440p). Dragon's Dogma 2
  1080p lists 97.7 below 97.5 in GN's own chart; the row is kept as printed.
- Re-running the current extractor on the CPU images reproduces every committed CPU average.

## Case thermal charts

The case charts put two value labels on every row, and they overlap, so OCR can't read them. The values
are typed into `data/gn_case_perf/transcription.csv` (chart order) and checked against the bars:

```
python3 -I pipeline/specs/gn_charts/extract_cases.py /tmp/gn_ocr data/gn_case_perf/transcription.csv \
  data/gn_case_perf/gn_case_benchmarks.csv data/gn_case_perf/*.png
```

It fails if a value is more than 0.4 C from its bar (where a label hides a bar's end, the bar is only a
lower bound) or a chart's blue values aren't in sorted order. Checked 2026-12-01: all 244 CPU and GPU
values within 0.4 C; 98 of 122 VRM/DRAM values, the other 24 under hidden bar ends.
