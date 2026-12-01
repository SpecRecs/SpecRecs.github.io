"""Extract GamersNexus CPU bar-chart numbers.

Printed values come from OCR (macOS Vision, per-word boxes). Each average is checked against its bar
length, measured in pixels against the axis, and each chart's averages must come out in the chart's
sorted order. The 1% / 0.1% lows are drawn over their own bar ends, so those bars are only a loose
check; the lows are the remaining printed numbers below the average, smaller = 0.1%.

Usage: python3 -I extract.py <ocr-binary> <out.csv> <png>...
"""
import csv, json, re, statistics, subprocess, sys
from PIL import Image

OCR, OUT, IMAGES = sys.argv[1], sys.argv[2], sys.argv[3:]
COLORS = {"avg": (72, 138, 245), "low1": (225, 105, 108), "low01": (246, 182, 113)}
LEGEND = {"avg": "AVG FPS", "low1": "1% LOW", "low01": "0.1% LOW", "sim": "Simulation Time"}
TICK_RE = re.compile(r"^\d+\.\d$")


def close(px, c, tol=70):
    return sum((a - b) ** 2 for a, b in zip(px, c)) < tol * tol


CROP = OUT + ".crop.png"


def ocr(path, im=None, box=None, scale=1):
    """OCR a whole image, or the crop `box` (x0, y0, x1, y1) of `im` upscaled by `scale`; word boxes
    come back in the full image's pixel coordinates."""
    if box is not None:
        c = im.crop(tuple(int(v) for v in box))
        if scale != 1:
            c = c.resize((c.width * scale, c.height * scale), Image.LANCZOS)
        c.save(CROP)
        path = CROP
    out = subprocess.run([OCR, path], capture_output=True, text=True, check=True).stdout
    words = [json.loads(l) for l in out.splitlines() if l.strip()]
    for t in words:
        if box is not None:
            for k in ("x", "y", "w", "h"):
                t[k] /= scale
            t["x"] += int(box[0]); t["y"] += int(box[1])
        t["cy"], t["cx"], t["r"] = t["y"] + t["h"] / 2, t["x"] + t["w"] / 2, t["x"] + t["w"]
    return words


def lines_of(words):
    """Vision's own line grouping, as (text, words) sorted top to bottom."""
    by = {}
    for w in words:
        by.setdefault(w["line"], []).append(w)
    out = [(" ".join(w["text"] for w in sorted(ws, key=lambda w: w["x"])), ws) for ws in by.values()]
    return sorted(out, key=lambda l: statistics.median(w["cy"] for w in l[1]))


def axis(words):
    """Linear px->value map from the tick row: the lowest row holding >= 4 'n.n' words."""
    ticks = [w for w in words if TICK_RE.match(w["text"])]
    rows = []
    for t in sorted(ticks, key=lambda t: t["cy"]):
        if rows and abs(rows[-1][-1]["cy"] - t["cy"]) < 15:
            rows[-1].append(t)
        else:
            rows.append([t])
    rows = [r for r in rows if len(r) >= 4]
    if not rows:
        raise ValueError("axis ticks not found")
    row = sorted(rows[-1], key=lambda t: t["cx"])
    xs, vs = [t["cx"] for t in row], [float(t["text"]) for t in row]
    mx, mv = sum(xs) / len(xs), sum(vs) / len(vs)
    slope = sum((x - mx) * (v - mv) for x, v in zip(xs, vs)) / sum((x - mx) ** 2 for x in xs)
    resid = max(abs(mv + slope * (x - mx) - v) for x, v in zip(xs, vs))
    return (lambda x: mv + slope * (x - mx)), mx - mv / slope, max(xs), row[0]["cy"], resid


def bar_end(im, x0, x1, y_lo, y_hi, color, win=30, fill=0.85, run_min=6):
    """Furthest x in [x0, x1] where >= `fill` of the preceding `win` pixels are bar-coloured: bridges a
    label drawn across the bar, ignores anti-aliased text. Median over the bar's pixel rows. A solid
    run of >= `run_min` bar pixels also counts, for a bar whose end shows only a short stub past a
    label (GPU charts: the 1% low label sits on the average bar when the two values are close)."""
    ends = []
    for y in range(max(0, int(y_lo)), min(im.height, int(y_hi))):
        if sum(close(im.getpixel((x0 + d, y)), color) for d in range(3, 40)) < 30:
            continue
        hits = [close(im.getpixel((x, y)), color) for x in range(x0, x1)]
        run, solid, last = 0, 0, None
        for i, h in enumerate(hits):
            run += h
            solid = solid + 1 if h else 0
            if i >= win:
                run -= hits[i - win]
            if h and ((i >= win and run >= fill * win) or solid >= run_min):
                last = x0 + i
        if last:
            ends.append(last)
    return statistics.median(ends) if ends else None


def candidates(text):
    """(value, repaired?) for each number a word could hold: merged labels ("95.9118.6"), a lost
    decimal point ("1073" -> 107.3), ':' read for '.' ("134:3"), '/' read for this font's 7 ("11/.4")."""
    if re.search(r"\d/|/[\d.]", text):
        fixed = re.sub(r"(?<=\d)/|/(?=[\d.])", "7", text)
        return [(v, True) for v, _ in candidates(fixed)]
    out = [(float(re.sub(r"[:;,]", ".", m.group())), m.group()[-2] != ".") for m in re.finditer(r"\d{1,3}[.:;,]\d", text)]
    out += [(float(r[:-1] + "." + r[-1]), True) for r in re.findall(r"(?<![\d.:;,])\d{2,4}(?![\d.:;,])", text)]
    return out


def cluster_rows(words, gap):
    """Group words into text rows by vertical centre (Vision may split one label into several lines)."""
    rows = []
    for w in sorted(words, key=lambda w: w["cy"]):
        if rows and w["cy"] - rows[-1][-1]["cy"] < gap:
            rows[-1].append(w)
        else:
            rows.append([w])
    return [sorted(r, key=lambda w: w["x"]) for r in rows]


def row_numbers(words, to_val, cy=0.0, pitch=1.0):
    """Number candidates in one row's words, left to right, with a label-position offset for the last
    number of each word (GN draws each label ending at its bar end)."""
    out = []
    for i, w in enumerate(sorted(words, key=lambda w: w["x"])):
        cs = candidates(w["text"])
        for k, (v, rep) in enumerate(cs):
            pos = to_val(w["r"]) - v if k == len(cs) - 1 else None
            out.append({"v": v, "rep": rep, "word": i, "last": k == len(cs) - 1, "pos": pos, "dy": (w["cy"] - cy) / pitch, "r": w["r"]})
    return out


def extract(path):
    im = Image.open(path).convert("RGB")
    words = ocr(path)
    lines = lines_of(words)
    # Title: every word on the "GN CPU/GPU Benchmark" row (Vision sometimes splits it into several lines).
    gn = next(w for w in words if w["text"] == "GN" and any(
        n["text"] in ("CPU", "GPU") and n["x"] > w["x"] and abs(n["cy"] - w["cy"]) < w["h"] / 2 for n in words))
    title_row = sorted((w for w in words if abs(w["cy"] - gn["cy"]) < gn["h"] * 0.6), key=lambda w: w["x"])
    title = " ".join(w["text"] for w in title_row)
    parts = [p.strip() for p in title.split("|") if p.strip() and not re.search(r"Gamers\w*exus", p)]
    if len(parts) < 2:  # a lost "|": fall back to the file name, where "_" stands for "|", ":" and "/"
        parts = [p.strip() for p in path.split("/")[-1].split(" _ ")[:-1]]
        parts = parts[:1] + [parts[1].replace("_ ", ": ").replace("_", "/")] + [p.replace("_", "/") for p in parts[2:]]
    game, res = parts[1], " | ".join(parts[2:])
    # GPU charts put the settings in parentheses after the game: "Starfield (1440p/Ultra) | NO FSR/DLSS".
    m = re.match(r"(.*?)\s*\(([^()]*\d+[pK][^()]*)\)$", game)
    if m:
        game, res = m.group(1), " | ".join(p for p in (m.group(2), res) if p)
    to_val, zero_x, max_x, tick_y, resid = axis(words)
    # The test-system subtitle is the text row under the title (CPU charts: "RTX 5090 ...", GPU: "AMD 9800X3D ...").
    below = [w for w in words if w["cy"] > gn["cy"] + gn["h"]]
    subtitle_y = min(w["cy"] for w in below)

    # Legend: top-right words; its colour squares sit left of the words, so stop scans well before them.
    legend = [w for w in words if w["x"] > zero_x and w["cy"] < tick_y * 0.25 and w["text"] in ("AVG", "FPS", "LOW", "1%", "0.1%", "Simulation", "Time")]
    legend_text = " ".join(t for t, ws in lines if any(w in legend for w in ws))
    sim = "Simulation" in legend_text
    metrics = ["avg"] if sim else [m for m in ("avg", "low1", "low01") if LEGEND[m] in legend_text]
    legend_x = (min(w["x"] for w in legend) - 3 * statistics.median(w["h"] for w in legend)) if legend else im.width

    # Labels: right-aligned word rows left of the axis, between the subtitle and the tick row.
    left = [w for w in words if w["r"] < zero_x + 5 and subtitle_y + 15 < w["cy"] < tick_y - 15]
    h = statistics.median(w["h"] for w in left)
    label_rows = cluster_rows(left, h * 0.5)
    edge = statistics.median(max(w["r"] for w in r) for r in label_rows)
    label_rows = [r for r in label_rows if abs(max(w["r"] for w in r) - edge) < 60]
    cys = [statistics.median(w["cy"] for w in r) for r in label_rows]
    pitch = statistics.median(b - a for a, b in zip(cys, cys[1:]))

    rows = []
    for r, cy in zip(label_rows, cys):
        text = " ".join(w["text"] for w in r)
        lo, hi = cy - pitch / 2, cy + pitch / 2
        m = re.match(r"(.*?)\s*[\[(]?(\d+/\d+|\dH\d+)[\])]?\s*(.*)$", text)
        cpu, tested = ((m.group(1) + (" " + m.group(3) if m.group(3) else "")), m.group(2)) if m else (text, "")
        # A box much taller than a text line is Vision merging an error-bar tick with the next row's
        # label ("1 123.2" spanning two rows); it belongs to neither row.
        in_plot = lambda w: zero_x < w["x"] and w["r"] < legend_x + 5 and lo <= w["cy"] < hi and w["h"] < 1.6 * h
        sources = {
            "page": row_numbers([w for w in words if in_plot(w)], to_val, cy, pitch),
            "crop": row_numbers([w for w in ocr(path, im, (zero_x - 5, lo, legend_x, hi)) if in_plot(w)], to_val, cy, pitch),
        }
        rec = {"file": path.split("/")[-1], "game": game, "res_settings": res, "metric": "sim_seconds" if sim else "fps",
               "cpu_label": cpu.strip(), "tested": tested, "axis_resid": round(resid, 2),
               "ocr_words": " | ".join(f"{k}: " + " ".join(str(c["v"]) for c in v) for k, v in sources.items())}
        flags = []
        end = bar_end(im, int(zero_x), int(legend_x), lo, hi, COLORS["avg"])
        est = to_val(end) if end else None
        rec["avg_bar"] = round(est, 1) if est is not None else None

        # Average: the rightmost number in each OCR pass; keep readings that match the blue bar.
        avg_opts = []
        for src, cs in sources.items():
            if cs:
                last_word = max(c["word"] for c in cs)
                c = max((c for c in cs if c["word"] == last_word), key=lambda c: c["v"])
                avg_opts.append((src, c["v"], c["rep"]))
        tol = max(3.0, est * 0.06) if est is not None else None
        good = [(v, rep) for _, v, rep in avg_opts if est is not None and abs(v - est) <= tol]
        if not good:
            flags.append(f"REVIEW avg: no reading matches bar {est:.1f}" if est is not None else "REVIEW avg: bar not found")
            avg = None
        else:
            vals = [v for v, _ in good]
            page_vals = [v for src, v, rep in avg_opts if src == "page" and abs(v - est) <= tol]
            avg = page_vals[0] if page_vals else vals[0]  # whole-page OCR proved right in every disagreement checked
            if len(set(vals)) > 1:
                flags.append(f"avg: page OCR {avg} preferred over crop {[v for v in set(vals) if v != avg]}")
            if all(rep for v, rep in good if v == avg):
                flags.append("avg decimal repaired")
            if len(avg_opts) == 1:
                flags.append(f"avg from {avg_opts[0][0]} OCR only")
        rec["avg"] = avg

        # Lows: numbers below the average whose label position fits (|offset| <= 3% of avg), or that
        # both passes read the same without repair. Smaller = 0.1% low.
        lows = [m for m in metrics if m != "avg"]
        if lows and avg is not None:
            ok = set()
            seen = {src: {c["v"] for c in cs if not c["rep"]} for src, cs in sources.items()}
            for src, cs in sources.items():
                for c in cs:
                    if c["v"] >= avg or not -0.25 <= c["dy"] <= 0.4:  # low labels sit at -0.1..+0.3 row heights
                        continue
                    by_pos = c["pos"] is not None and abs(c["pos"]) <= 0.03 * avg
                    pos_bad = c["pos"] is not None and not by_pos
                    by_both = not c["rep"] and all(c["v"] in s_ for s_ in seen.values())
                    if (by_pos or by_both) and not pos_bad:
                        ok.add(c["v"])
                        DY.append((path.split("_ ")[1][:10], round(c["dy"], 2), c["v"], cpu))
            vals = sorted(ok)
            if len(vals) > len(lows):
                flags.append(f"extra low readings {vals}")
                vals = vals[: 1] + vals[-1:] if len(lows) == 2 else vals[-1:]
            if len(vals) == len(lows):
                for mname, v in zip(sorted(lows, key=lambda m: m != "low01"), vals):
                    rec[mname] = v
            else:
                flags.append(f"lows: verified {len(vals)} of {len(lows)}")
        rec["status"] = "; ".join(flags) or "ok"
        rows.append(rec)

    # Charts are sorted by the average (FPS: descending; simulation time: ascending). Where the OCR
    # passes disagree, keep the reading that fits between the neighbouring rows.
    for i, row in enumerate(rows):
        opts = row.pop("_opts", None)
        if not opts:
            continue
        hi_ = next((r["avg"] for r in reversed(rows[:i]) if r["avg"] is not None and "_opts" not in r), None)
        lo_ = next((r["avg"] for r in rows[i + 1:] if r["avg"] is not None and "_opts" not in r), None)
        if sim:
            hi_, lo_ = lo_, hi_
        fit = [v for v in opts if (hi_ is None or v <= hi_) and (lo_ is None or v >= lo_)]
        if len(fit) == 1:
            row["avg"] = fit[0]
            note = f"avg {fit[0]} chosen over {[v for v in opts if v != fit[0]]} by chart order"
        else:
            note = f"REVIEW avg: OCR passes read {opts}"
        row["status"] = note if row["status"] == "ok" else row["status"] + "; " + note
    for prev, row in zip(rows, rows[1:]):
        a, b = prev["avg"], row["avg"]
        if a is not None and b is not None and ((b > a) if not sim else (b < a)):
            row["status"] = (row["status"] + "; " if row["status"] != "ok" else "") + f"REVIEW avg: out of chart order (prev {a})"
    return rows


DY = []
all_rows = []
for p in IMAGES:
    try:
        all_rows += extract(p)
    except Exception as e:
        print(f"FAILED {p}: {type(e).__name__}: {e}", file=sys.stderr)
keys = ["file", "game", "res_settings", "metric", "cpu_label", "tested", "avg", "low1", "low01", "status", "avg_bar", "axis_resid", "ocr_words"]
with open(OUT, "w", newline="") as f:
    w = csv.DictWriter(f, fieldnames=keys, extrasaction="ignore")
    w.writeheader()
    for r in all_rows:
        w.writerow({k: r.get(k) for k in keys})
print(f"{len(all_rows)} rows from {len(IMAGES)} images")
json.dump(DY, open(OUT + ".dy.json", "w"))
