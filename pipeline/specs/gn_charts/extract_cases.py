"""Check the hand transcription of GamersNexus case and CPU cooler thermal charts against the bars, and write the CSV.

The case charts draw two bars per case (blue, red) with value labels that overlap each other, so OCR
can't read them reliably. Instead, the values are typed in from the charts
(data/gn_case_perf/transcription.csv, in chart order), and this script checks every one against its
bar: the bar's length in pixels against the axis (about 0.25 C per pixel). It fails if a value is more
than TOLERANCE from its bar (or, where a value label hides the bar's end, below the bar or more than
COVERED_MAX above it), or if a chart's blue values aren't in the chart's sorted order.

Checked 2026-12-01: every CPU and GPU value within 0.4 C of its bar (244 of 244), including GPU values
whose labels are partly hidden; VRM/DRAM 98 of 122, the other 24 being blue values under red labels.

Usage: python3 -I extract_cases.py <ocr-binary> <transcription.csv> <out.csv> <png>...
"""
import csv, json, re, statistics, subprocess, sys
from PIL import Image

OCR, TRANSCRIPTION, OUT, IMAGES = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4:]
BLUE, RED = (66, 133, 244), (224, 102, 102)
TICK = re.compile(r"^\d{1,3}\.\d$")
TOLERANCE = 0.4  # C; a bar is about 4 px per C
COVERED_MAX = 3.0  # C; how far a covered bar can run on under its label
SERIES = {
    "CPU Thermals": ("cpu_pcore", "cpu_allcore"), "GPU Thermals": ("gpu", "gpu_memory"), "VRM_DRAM Thermals": ("vrm_vcc", "spd_hub"),
    "CPU Cooler Benchmark": ("tdie", "iod_hotspot"),  # cooler chart: CPU (Tdie) and I/O die temperatures
}
# What the output CSV holds, by kind of chart: the label column, the value columns, the sort column.
OUTPUT = {
    "case": (["case_label", "cpu_pcore", "cpu_allcore", "gpu", "gpu_memory", "vrm_vcc", "spd_hub"], "gpu"),
    "cooler": (["cooler_label", "tdie", "iod_hotspot"], "tdie"),
}


def close(px, c, tol=40):
    return sum((a - b) ** 2 for a, b in zip(px, c)) < tol * tol


def runs(im, x, color, lo, hi):
    out, start = [], None
    for y in range(lo, hi):
        hit = close(im.getpixel((x, y)), color)
        if hit and start is None:
            start = y
        if not hit and start is not None:
            out.append((start + y - 1) / 2); start = None
    return out


BACKGROUND = [(67, 67, 67), (118, 118, 118)]  # plot background and grid lines


def bar_end(im, x0, cy, color):
    """(rightmost pixel of the bar on rows cy-1..cy+1, whether a label covers its end). Value labels
    have a dark outline, so where one sits on a bar the bar can't be seen: then the measured end is
    only a lower bound."""
    end = x0
    for y in range(int(cy) - 1, int(cy) + 2):
        x, gap = x0, 0
        while x < im.width - 1 and gap <= 40:
            x += 1
            if close(im.getpixel((x, y)), color):
                end, gap = max(end, x), 0
            else:
                gap += 1
    after = [im.getpixel((end + dx, int(cy) + dy)) for dx in range(1, 9) for dy in range(-2, 3)]
    covered = not all(any(close(px, bg, 12) for bg in BACKGROUND + [BLUE, RED]) for px in after)
    return end, covered


def bars(path):
    """Measured (blue, red) values per row, top to bottom."""
    im = Image.open(path).convert("RGB")
    words = [json.loads(l) for l in subprocess.run([OCR, path], capture_output=True, text=True, check=True).stdout.splitlines() if l.strip()]
    ticks = [w for w in words if TICK.match(w["text"]) and w["y"] > im.height * 0.85]  # the axis row, at any resolution
    bottom = max(w["y"] for w in ticks)
    ticks = [w for w in ticks if abs(w["y"] - bottom) < 8]
    vs, ps = [float(w["text"]) for w in ticks], [w["x"] + w["w"] / 2 for w in ticks]
    mv, mp = statistics.mean(vs), statistics.mean(ps)
    slope = sum((v - mv) * (q - mp) for v, q in zip(vs, ps)) / sum((v - mv) ** 2 for v in vs)  # px per C
    x0 = int(round(mp - mv * slope))
    val = lambda px: mv + (px - mp) / slope
    blues, reds = runs(im, x0 + 3, BLUE, 70, int(bottom) - 4), runs(im, x0 + 3, RED, 70, int(bottom) - 4)
    def measure(cy, color):
        end, covered = bar_end(im, x0 + 3, cy, color)
        return val(end + 1), covered
    return [(measure(b, BLUE), measure(r, RED)) for b, r in zip(blues, reds)]


label_of = lambda r: r.get("case_label") or r["cooler_label"]
typed = {}
for row in csv.DictReader(open(TRANSCRIPTION)):
    typed.setdefault(row["chart"], []).append(row)

problems, merged = [], {}
for path in IMAGES:
    chart = next(k for k in SERIES if k in path)
    measured, rows = bars(path), typed[chart]
    if len(measured) != len(rows):
        problems.append(f"{chart}: {len(measured)} bars, {len(rows)} transcribed rows"); continue
    blue_vals = [float(r["blue"]) for r in rows]
    if blue_vals != sorted(blue_vals):
        problems.append(f"{chart}: blue values out of the chart's sorted order")
    strict = bounded = 0
    for r, (mb, mr) in zip(rows, measured):
        for name, typed_v, (bar_v, covered) in ((SERIES[chart][0], float(r["blue"]), mb), (SERIES[chart][1], float(r["red"]), mr)):
            d = typed_v - bar_v
            if abs(d) <= TOLERANCE:
                strict += 1
            elif covered and 0 < d <= COVERED_MAX:
                bounded += 1  # a label hides the bar's end: the bar is only a lower bound
            else:
                problems.append(f"{chart} row {r['row']} {label_of(r)}: {name} typed {typed_v}, bar {bar_v:.2f}{' (end covered)' if covered else ''}")
            merged.setdefault(label_of(r), {})[name] = typed_v
    print(f"{chart}: {strict} of {2 * len(rows)} values within {TOLERANCE} C of their bar; {bounded} above a bar whose end a label hides")

if problems:
    raise SystemExit("\n".join(problems))
kind = "cooler" if all("Cooler" in k for k in typed) else "case"
cols, sort_by = OUTPUT[kind]
with open(OUT, "w", newline="") as f:
    w = csv.writer(f)
    w.writerow(cols)
    for label, v in sorted(merged.items(), key=lambda kv: kv[1][sort_by]):
        w.writerow([label] + [v[c] for c in cols[1:]])
print(f"wrote {OUT}: {len(merged)} {kind}s")
