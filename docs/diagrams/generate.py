"""Draws the three architecture diagrams as SVG (1920x1080, slide-sized).

    python3 docs/diagrams/generate.py          # writes docs/diagrams/*.svg
    node docs/diagrams/render.mjs              # renders *.png from them (needs Google Chrome)

The numbers below are hand-copied from the project; update them (and AS_OF) when the project changes.
"""
from pathlib import Path
from xml.sax.saxutils import escape

AS_OF = "1 December 2026"
OUT = Path(__file__).resolve().parent

FONT = "Inter, 'Helvetica Neue', Helvetica, Arial, sans-serif"
MONO = "'SF Mono', Menlo, Consolas, monospace"
INK, BODY, MUTED, SUBTLE = "#0f172a", "#334155", "#64748b", "#475569"
LINE, PANEL = "#cbd5e1", "#f8fafc"
PURPLE, BLUE, GREEN, AMBER = "#7c3aed", "#2563eb", "#059669", "#b45309"
TINT = {PURPLE: ("#f5f3ff", "#c4b5fd"), BLUE: ("#eff6ff", "#93c5fd"), GREEN: ("#ecfdf5", "#6ee7b7"), AMBER: ("#fffbeb", "#f59e0b")}
MODULE_COLOR = {"M0": PURPLE, "M1": BLUE, "M3": BLUE, "M5": BLUE, "M2": GREEN, "M4": GREEN, "M6": GREEN}


class Svg:
    def __init__(self):
        self.parts = [
            '<svg xmlns="http://www.w3.org/2000/svg" width="1920" height="1080" viewBox="0 0 1920 1080">',
            '<defs><marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" '
            'orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#64748b"/></marker></defs>',
            '<rect width="1920" height="1080" fill="#ffffff"/>',
        ]

    def text(self, x, y, s, size=18, weight=400, fill=BODY, anchor="start", family=FONT, spacing=None):
        ls = f' letter-spacing="{spacing}"' if spacing else ""
        self.parts.append(
            f'<text x="{x}" y="{y}" font-family="{escape(family, {chr(39): "&apos;"})}" font-size="{size}" '
            f'font-weight="{weight}" fill="{fill}" text-anchor="{anchor}"{ls}>{escape(s)}</text>'
        )

    def rect(self, x, y, w, h, fill="#ffffff", stroke=LINE, rx=14, width=2, dashed=False):
        dash = ' stroke-dasharray="8 6"' if dashed else ""
        self.parts.append(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{rx}" fill="{fill}" stroke="{stroke}" stroke-width="{width}"{dash}/>')

    def line(self, points, dashed=False, arrow=True):
        d = " ".join(("M" if i == 0 else "L") + f"{x},{y}" for i, (x, y) in enumerate(points))
        dash = ' stroke-dasharray="7 6"' if dashed else ""
        end = ' marker-end="url(#arrow)"' if arrow else ""
        self.parts.append(f'<path d="{d}" fill="none" stroke="{MUTED}" stroke-width="2"{dash}{end}/>')

    def badge(self, x, y, label, color):
        w = 46
        self.rect(x, y, w, 26, fill=color, stroke=color, rx=13, width=1.5)
        self.text(x + w / 2, y + 18.4, label, size=15, weight=700, fill="#fff", anchor="middle")

    def pill(self, x, y, w, h, label, fill, stroke, color, size=15, dashed=False):
        self.rect(x, y, w, h, fill=fill, stroke=stroke, rx=h / 2, width=1.5, dashed=dashed)
        self.text(x + w / 2, y + h / 2 + size * 0.36, label, size=size, weight=700, fill=color, anchor="middle")

    def header(self, title, subtitle):
        self.text(80, 92, title, size=46, weight=700, fill=INK)
        self.text(80, 136, subtitle, size=22, fill=MUTED)

    def save(self, name):
        (OUT / f"{name}.svg").write_text("".join(self.parts) + "</svg>\n", encoding="utf-8")


def panel(svg, x, y, w, h, color, title, subtitle):
    fill, stroke = TINT[color] if color != MUTED else (PANEL, LINE)
    svg.rect(x, y, w, h, fill=fill, stroke=stroke, rx=18)
    svg.text(x + 24, y + 36, title, size=16, weight=700, fill=color if color != MUTED else SUBTLE, spacing=2)
    svg.text(x + 24, y + 60, subtitle, size=16, fill=MUTED)


def box(svg, x, y, w, h, title, lines, module=None, mono=(), dashed=False, title_size=21, gap=25):
    """A white card: optional module badge, a title, then body lines (indexes in `mono` use a code font)."""
    color = MODULE_COLOR.get(module, LINE)
    svg.rect(x, y, w, h, stroke=TINT[color][1] if module else LINE, rx=12, dashed=dashed)
    ty = y + 36
    if module:
        svg.badge(x + 16, y + 16, module, color)
        ty = y + 70
    svg.text(x + 16, ty, title, size=title_size, weight=700, fill=INK)
    for i, s in enumerate(lines):
        small = s.startswith("~")
        svg.text(x + 16, ty + (26 if gap < 25 else 28) + gap * i, s.lstrip("~"), size=15 if small else 17, fill=MUTED if small else BODY,
                 family=MONO if i in mono else FONT)


def architecture():
    s = Svg()
    s.header("SpecRecs architecture",
             f"Data is prepared offline into a versioned snapshot. Everything the user touches runs in the browser. As of {AS_OF}.")

    # Data sources
    panel(s, 60, 170, 360, 600, MUTED, "DATA SOURCES", "Collected before deploy")
    sources = [
        ("Open datasets", ["docyx · GPU Ark · Blender", "~Lookup lists for My PC"]),
        ("Benchmarks", ["GamersNexus CPU, GPU, case & cooler charts", "PassMark · Blender Open Data"]),
        ("Gaming score sheet", ["gpu-data.csv", "~Average FPS across many games"]),
        ("Curated part sheets", ["data/source/candidates/", "~CPUs, cards, boards, memory, …"]),
        ("Prices", ["Pangoly, copied by hand", "~The scraper is blocked by Cloudflare"]),
    ]
    for i, (title, lines) in enumerate(sources):
        box(s, 84, 244 + 104 * i, 312, 98, title, lines, mono=(0,) if title == "Curated part sheets" else (), title_size=19, gap=22)

    # Offline pipeline
    panel(s, 460, 170, 670, 600, BLUE, "OFFLINE PIPELINE", "Node/TypeScript · run locally, then committed")
    box(s, 484, 244, 300, 134, "Lookup data", ["npm run data", "961 CPUs · 2,445 GPUs"], module="M1", mono=(0,))
    box(s, 484, 392, 300, 190, "Specs & performance", ["npm run candidates", "24 CPUs · 65 GPU models", "FPS: score sheet + GN blend", "Per-game FPS · CPU indexes"], module="M1", mono=(0,))
    box(s, 484, 598, 300, 160, "Pricing", ["prices_manual.csv", "112 in-stock offers + discounts", "~Scraper and daily job paused"], module="M3", mono=(0,))
    box(s, 822, 392, 284, 222, "Snapshot & validation", ["npm run snapshot", "Checks data against types", "Refuses big count drops,", ">60% price moves, expired", "discounts; keeps good data"], module="M5", mono=(0,))

    # Snapshot
    s.rect(1160, 392, 252, 222, fill=TINT[AMBER][0], stroke=TINT[AMBER][1], rx=12)
    s.text(1178, 428, "Versioned snapshot", size=21, weight=700, fill=INK)
    for i, t in enumerate(["public/data/catalog/", "+ manifest.json", "public/data/*.json"]):
        s.text(1178, 460 + 24 * i, t, size=16, fill=BODY, family=MONO)
    s.text(1178, 548, "40973a4ecdfc · Dec 1, 2026", size=15, fill=MUTED)
    s.text(1178, 574, "Deployed to GitHub Pages", size=15, fill=MUTED)
    s.text(1178, 596, "on every push to main", size=15, fill=MUTED)

    # Browser
    panel(s, 1440, 170, 420, 600, GREEN, "IN THE BROWSER", "No backend, no accounts, no LLM")
    box(s, 1464, 244, 372, 186, "Frontend UI (React)", ["Home → Survey → My PC → Results", "Saved builds · share links · About", "~Renders results, never scores", "~My PC also searches TechPowerUp live"], module="M6")
    box(s, 1464, 462, 372, 160, "Recommendation engine", ["recommend(request, snapshot)", "Candidates → score → 3 picks", "~Reasons and warnings in plain text"], module="M4", mono=(0,))
    box(s, 1464, 652, 372, 108, "Compatibility engine", ["checkBuild(parts) · 12 rules"], module="M2", mono=(0,))

    # Arrows: sources -> pipeline
    s.line([(396, 293), (484, 300)])
    for y, end in ((397, 436), (501, 487), (605, 538)):  # separate entry points on M1, so arrows don't overlap
        s.line([(396, y), (484, end)])
    s.line([(396, 709), (484, 690)])
    # pipeline -> snapshot
    s.line([(784, 300), (1286, 300), (1286, 392)])
    s.line([(784, 480), (822, 480)])
    s.line([(784, 680), (803, 680), (803, 570), (822, 570)])
    s.line([(1106, 503), (1160, 503)])
    # snapshot -> browser
    s.line([(1412, 540), (1464, 540)])
    s.text(1416, 530, "catalog", size=13, fill=MUTED)
    s.line([(1412, 430), (1430, 430), (1430, 326), (1464, 326)])
    s.text(1418, 316, "lookup", size=13, fill=MUTED, anchor="end")
    # inside the browser
    s.line([(1630, 430), (1630, 462)]); s.text(1622, 451, "request", size=14, fill=MUTED, anchor="end")
    s.line([(1690, 462), (1690, 430)]); s.text(1698, 451, "results", size=14, fill=MUTED)
    s.line([(1630, 622), (1630, 652)]); s.text(1622, 642, "parts", size=14, fill=MUTED, anchor="end")
    s.line([(1690, 652), (1690, 622)]); s.text(1698, 642, "pass · fail · unknown", size=14, fill=MUTED)

    # Bands
    s.rect(60, 790, 1800, 56, fill=TINT[PURPLE][0], stroke=TINT[PURPLE][1], rx=14)
    s.badge(84, 805, "M0", PURPLE)
    s.text(146, 825, "Shared types, validators & fixtures (src/types/)", size=20, weight=700, fill=INK)
    s.text(720, 825, "One contract imported by the pipeline, the engines and the UI. 259 automated tests.", size=18, fill=BODY)
    s.rect(60, 858, 1800, 56, fill=TINT[AMBER][0], stroke=TINT[AMBER][1], rx=14)
    s.text(84, 893, "Tunable rules (config/*.json)", size=20, weight=700, fill=INK)
    s.text(720, 893, "Scoring weights · memory & storage tiers · CPU headroom · value floor · platforms · gates", size=18, fill=BODY)

    # Boundaries
    s.text(80, 950, "HARD BOUNDARIES", size=16, weight=700, fill=SUBTLE, spacing=2)
    labels = ["Specs & performance", "Pricing", "Compatibility rules", "Recommendation logic", "Presentation"]
    for i, label in enumerate(labels):
        x = 80 + 364 * i
        s.pill(x, 964, 304, 46, label, "#ffffff", LINE, INK, size=19)
        if i:
            s.text(x - 30, 994, "≠", size=24, weight=700, fill=MUTED, anchor="middle")
    s.text(80, 1048, "Engines never know where data came from · the pipeline holds no recommendation logic · the UI never computes scores.", size=17, fill=MUTED)
    s.save("architecture")


def ownership():
    s = Svg()
    s.header("Modules and ownership", f"Seven modules, each owning its own directories and a defined contract. All four phases done as of {AS_OF}.")
    phases = [("PHASE A", "Contracts first", "M0"), ("PHASE B", "Build in parallel", "M1 · M2 · M4 · M6"),
              ("PHASE C", "Integrate", "M4 + real M2 · M5 snapshot"), ("PHASE D", "Go live with real data", "M6 on snapshot · M3 prices")]
    for i, (k, t, m) in enumerate(phases):
        x = 80 + 450 * i
        s.rect(x, 176, 410, 104, fill=PANEL, stroke=LINE, rx=12)
        s.text(x + 20, 205, k, size=14, weight=700, fill=MUTED, spacing=2)
        s.pill(x + 300, 188, 92, 26, "✓ Done", TINT[GREEN][0], GREEN, GREEN, size=13)
        s.text(x + 20, 235, t, size=21, weight=700, fill=INK)
        s.text(x + 20, 264, m, size=18, fill=BODY)
        if i:
            s.line([(x - 34, 228), (x - 6, 228)])

    cards = [
        ("M0", "Contracts & fixtures", "TypeScript · done first", ["src/types/", "fixtures/"],
         ["Types + validators for parts, prices,", "requests and recommendations", "Fixture catalog with edge cases"]),
        ("M1", "Specs & performance", "Node/TypeScript pipeline", ["pipeline/specs/  scripts/", "data/source/  data/*_perf/"],
         ["Lookup: 961 CPUs · 2,445 GPUs", "Candidates: 24 CPUs · 65 GPUs, FPS blend", "Per-game FPS · case thermals (GN)"]),
        ("M2", "Compatibility engine", "TypeScript · pure functions", ["src/compatibility/", "config/compatibility.json"],
         ["checkBuild(parts): 12 hard rules", "pass · fail · unknown, never assumed", "Every rule has pass + fail tests"]),
        ("M3", "Pricing", "Pangoly, copied by hand", ["pipeline/prices/", "data/source/prices_*.csv"],
         ["112 in-stock prices + discounts", "Scraper + daily job built, paused:", "Cloudflare blocks automated access"]),
        ("M4", "Recommendation engine", "TypeScript · in the browser", ["src/recommendation/ src/explanations/", "config/  test/scenarios/"],
         ["recommend(request, snapshot)", "Best fit · best value · top performance", "Reasons + warnings in plain text"]),
        ("M5", "Snapshot & validation", "Node/TypeScript + CI", ["pipeline/snapshot/  public/data/", ".github/workflows/"],
         ["Versioned snapshot + manifest.json", "Gates block bad data", "Deploys on every push to main"]),
        ("M6", "Frontend UI", "React + TypeScript · 7 pages", ["src/pages/  src/ui/  src/build/", "src/saved/  *.html"],
         ["Home, survey, My PC, results,", "saved, about, 404", "Renders only, never scores"]),
    ]
    for i, (m, title, sub, owns, delivers) in enumerate(cards):
        col, row = i % 4, i // 4
        x, y = 80 + 450 * col, 325 + 340 * row
        color = MODULE_COLOR[m]
        s.rect(x, y, 415, 312, stroke=TINT[color][1], rx=12)
        s.parts.append(f'<rect x="{x}" y="{y}" width="415" height="6" rx="3" fill="{color}"/>')
        s.badge(x + 18, y + 26, m, color)
        s.text(x + 76, y + 46, title, size=22, weight=700, fill=INK)
        s.text(x + 18, y + 84, sub, size=16, fill=MUTED)
        s.text(x + 18, y + 120, "OWNS", size=13, weight=700, fill=color, spacing=2)
        for j, o in enumerate(owns):
            s.text(x + 18, y + 146 + 24 * j, o, size=16, fill=BODY, family=MONO)
        s.text(x + 18, y + 214, "DELIVERS", size=13, weight=700, fill=color, spacing=2)
        for j, d in enumerate(delivers):
            s.text(x + 18, y + 240 + 24 * j, d, size=17, fill=BODY)

    x, y = 80 + 450 * 3, 665
    s.rect(x, y, 415, 312, fill=PANEL, stroke=LINE, rx=12)
    s.text(x + 18, y + 46, "Ground rules", size=22, weight=700, fill=INK)
    rules = ["Edit only your own directories", "Contract changes go through M0", "Tunable numbers live in config/",
             "No network calls from the engines", "~My PC's live TechPowerUp search is", "~the one open exception (plan §9)",
             "npm test: 257 tests pass, 2 todo"]
    for j, r in enumerate(rules):
        note = r.startswith("~")
        s.text(x + 18 + (14 if note else 0), y + 84 + 28 * j, ("" if note else "• ") + r.lstrip("~"), size=15 if note else 17, fill=MUTED if note else BODY)
    for j, (label, color) in enumerate([("Contracts", PURPLE), ("Pipeline", BLUE), ("Browser", GREEN)]):
        s.parts.append(f'<rect x="{x + 18 + 125 * j}" y="{y + 276}" width="14" height="14" rx="3" fill="{color}"/>')
        s.text(x + 40 + 125 * j, y + 288, label, size=15, fill=SUBTLE)
    s.save("module-ownership")


def status():
    s = Svg()
    s.header("Where SpecRecs stands", f"Built so far versus still planned, by module. Status as of {AS_OF}. Live at specrecs.github.io.")
    for x, label in [(80, "MODULE"), (500, "STATUS"), (700, "BUILT"), (1290, "STILL PLANNED")]:
        s.text(x, 192, label, size=15, weight=700, fill=MUTED, spacing=2)
    built = ("Built", TINT[GREEN][0], GREEN, GREEN)
    rows = [
        ("M0", "Contracts & fixtures", built,
         ["Types + validators: parts, prices, requests, results", "Fixture catalog and requests for tests"], ["—"]),
        ("M1", "Specs & performance", built,
         ["Lookup: 961 CPUs · 2,445 GPUs (docyx, GPU Ark)", "Candidates: 24 CPUs · 65 GPUs, sheet + GN FPS"],
         ["Ray-tracing scores (none yet)", "Card lengths for 12 of 43 cards; 5 CPU estimates"]),
        ("M2", "Compatibility engine", built,
         ["12 hard rules: socket, memory, clearances, PSU", "Pass, fail and unknown results, all tested"],
         ["Check hand-entered specs against product pages"]),
        ("M3", "Pricing", ("Manual", TINT[AMBER][0], AMBER, AMBER),
         ["112 in-stock prices from Pangoly, copied by hand", "Discounts with promo codes and end dates"],
         ["Automated source (e.g. Best Buy's API)", "Several retailers per part + price validation"]),
        ("M4", "Recommendation engine", built,
         ["Best fit · best value · top performance + reasons", "Memory/storage tiers, CPU headroom, AM5 longevity"],
         ["PSU quality tiers · Micro Center bundles", "Memory warning wording for non-gaming builds"]),
        ("M5", "Snapshot & validation", built,
         ["Versioned snapshot + manifest (40973a4ecdfc)", "Gates: invalid data, count drops, price swings"],
         ["Price confidence and a maximum price age"]),
        ("M6", "Frontend UI", built,
         ["7 pages incl. My PC, results, saved builds", "Per-game FPS, share links, light/dark, step bar"],
         ["Build comparison page", "Ask for the GPU when it's missing"]),
    ]
    for i, (m, name, (label, fill, stroke, color), done, planned) in enumerate(rows):
        y = 210 + 100 * i
        if i % 2 == 0:
            s.parts.append(f'<rect x="60" y="{y}" width="1800" height="100" rx="10" fill="{PANEL}"/>')
        s.badge(80, y + 37, m, MODULE_COLOR[m])
        s.text(140, y + 57, name, size=21, weight=700, fill=INK)
        s.pill(500, y + 34, 160, 32, label, fill, stroke, color)
        for j, d in enumerate(done):
            s.text(700, y + 42 + 28 * j, "✓", size=18, weight=700, fill=GREEN)
            s.text(728, y + 42 + 28 * j, d, size=18, fill=BODY)
        for j, p in enumerate(planned):
            if p == "—":
                s.text(1290, y + 56, "—", size=18, fill=MUTED)
                continue
            yy = y + (56 if len(planned) == 1 else 42 + 28 * j)
            s.text(1290, yy, "○", size=16, fill=MUTED)
            s.text(1316, yy, p, size=18, fill=BODY)

    s.rect(60, 930, 1800, 90, fill="#ffffff", stroke=LINE, rx=14)
    s.text(84, 982, "OPEN DECISIONS", size=16, weight=700, fill=SUBTLE, spacing=2)
    x = 290
    for d in ["Live TechPowerUp calls", "Automated price source", "Snapshot location", "9800X3D FPS anchor"]:
        w = 30 + 11 * len(d)
        s.pill(x, 956, w, 38, d, PANEL, "#94a3b8", INK, size=17)
        x += w + 16
    s.pill(1600, 956, 236, 38, "✓ 257 tests passing", TINT[GREEN][0], GREEN, GREEN, size=17)
    s.save("status")


if __name__ == "__main__":
    architecture()
    ownership()
    status()
    print("wrote architecture.svg, module-ownership.svg, status.svg")
