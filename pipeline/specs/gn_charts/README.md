# GamersNexus chart extractor

Turns GN CPU benchmark chart images (`data/cpu_game_perf/*.png`) into `data/cpu_game_perf/gn_cpu_benchmarks.csv`.
macOS only: OCR uses the built-in Vision framework.

```
swiftc -O -o /tmp/gn_ocr pipeline/specs/gn_charts/ocr.swift
python3 -I pipeline/specs/gn_charts/extract.py /tmp/gn_ocr out.csv data/cpu_game_perf/*.png
```

How a value is accepted:

- **Average** (or Stellaris simulation time): the rightmost number in the row, read twice (whole page and the
  row alone; the whole-page reading wins a disagreement), and within 6% of the blue bar's length measured in
  pixels against the axis. Averages must follow the chart's sorted order.
- **1% / 0.1% lows**: kept only if the label sits where that value falls on the axis (within 3% of the average),
  or both OCR passes read it identically; the smaller is the 0.1% low. Unverified lows are left blank.
- Rows that fail get a `REVIEW` status. The extractor's output then needs a manual pass: the one row in the
  current CSV that OCR couldn't read (Dragon's Dogma 2, i7-14700K, 117.4) was entered by hand and says so in
  `status`.

Checked against 136 hand-read averages (Cyberpunk 1080p/Medium, F1 25, Stellaris, Baldur's Gate 3): all exact.
