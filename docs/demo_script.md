# SpecRecs demo script: upgrading a PC, then a new build

A scripted walkthrough of an **upgrade** on the live site, <https://specrecs.github.io/>, followed by a
**new build** with a big budget. It shows the whole flow: the home page, the survey, entering current
parts, the results (including what happens when the budget is too small), the per-game breakdown,
saving, sharing, a new build, and a second purpose. About **12 minutes**; the optional parts add 3.

Every number below was checked against the published catalog (version `2f0ab7a3f226`, prices checked
**December 1, 2026**). If prices are refreshed (`npm run snapshot` after new rows in
`prices_manual.csv`), re-run the walkthrough before presenting: totals and picks can change.

The previous version of this script (a new build plus an older upgrade, before the redesign) is in git
history at commit `2014391`.

## The story

> "I built my PC a few years ago: a **Ryzen 5 3600** and an **RTX 3060**. I play at **1440p**, and new
> games are starting to struggle. I don't know much about hardware, and I don't want to replace the
> whole PC. What should I upgrade, and what will I get for my money?"

Then, in Act 7:

> "A friend wants a brand-new high-end PC for 1440p and could spend up to **$4,000**. Do they need to?"

## Before you present

1. Open the site in a **private/incognito window**, so nothing from earlier sessions is saved.
   (Otherwise: **Start over** on the results page, and **Remove** every part on **My PC**.)
2. Optional: keep a second private window ready for the "shared link" moment in Act 6.
3. Discounts that appear in this demo (valid on the demo day):

   | Part | Price on the site | Regular price | Discount | Ends |
   |---|---|---|---|---|
   | AMD Ryzen 5 9600X | $169.00 at Newegg | $219.00 | $50 off, code `BFF34` | Dec 5 |
   | TeamGroup T-Force Delta RGB 32GB DDR4 (Act 7, card 2) | $209.99 at Newegg | $229.99 | $20 off, code `BFF428` | Dec 1 |

   The site drops a discount the day after it ends and goes back to the regular price, so from Dec 2,
   Act 7's card 2 costs $20 more (and its picks may change). Present on Dec 1, or re-run the walkthrough.

---

## Act 1: Home page (30 seconds)

**Show:** the home page.

- **The "Before you start" note** pops up on a first visit (so always, in a private window): SpecRecs is a class
  project, use it as a starting point, and how to get help. Read it out or click **Got it**; it doesn't come back.

- **Point out the stats under the Start button:** "Builds use **30 graphics cards and 16 CPUs in stock
  at US stores**, with prices checked Dec 1, 2026. Recognizes 960+ CPUs and 2,400+ GPUs, with
  up-to-date performance data for 24 CPUs and 65 GPU models."
  - **Say:** it only recommends parts you can actually buy today, but it recognizes far more parts, so
    it can work with whatever is in your PC now.
- **Point out "How it works"** (three steps), then click **Start**.

## Act 2: The survey (1½ minutes)

1. **What are you planning?** → **Upgrade my PC** → **Next**.
   - **Point out the stepper** that appears at the top: *1 Your answers · 2 Your PC · 3 Upgrade options*.
     It only shows for upgrades.
   - **Point out the step bar** in the survey card: *Plan · Use · Resolution · Budget · Size · Style ·
     Review*. Each answered step can be clicked to jump straight back to it (used in Acts 7 and 8).
2. **What will you mostly use it for?** → **Gaming** → **Next**.
3. **What resolution do you game at?** → **1440p** → **Next**. (It's asked before the budget so the
   budget buttons can show frame rates at your resolution.)
4. **What's your budget?** → type `400` in **Maximum budget (USD)** → **Next**.
   - **Say:** "$400 is a deliberately small budget; watch what happens."
   - (The $1,000 to $4,000 preset buttons show what each budget buys *for new builds*. For upgrades they
     can't, because the site doesn't know your parts yet.)
5. **How big should the PC be?** → **No preference** → **Next**.
6. **Any style preference?** → **Maximum price-to-performance** → **Next**.
7. **Check your answers** → point out that every answer has **Edit** → **Next: enter your current parts**.

## Act 3: My PC (2 minutes)

The stepper now shows step 2. In each card, type in the search box and click the exact result below.

| Card | Type | Click | Notes |
|---|---|---|---|
| CPU | `Ryzen 5 3600` | **AMD Ryzen 5 3600** (first result) | Not the 3600X or 3600XT |
| GPU | `RTX 3060` | **NVIDIA GeForce RTX 3060 12 GB** (third result) | Not the Ti, the 8 GB or the mobile versions |
| Motherboard | `B550 Tomahawk` | **MSI MAG B550 TOMAHAWK** (first) | Not "MAX WIFI" |
| RAM | `Vengeance LPX 16` | **Corsair Vengeance LPX 16 GB · DDR4-3200 · 2×8 GB · CL16** | Scroll the list: 8 GB kits come first |
| PSU | `RM750e` | **Corsair RM750e (2025)** (first) | Any RM750e year works |

Leave Storage empty.

**Point out:**

- **The chips at the top** get a ✓ as each part is added.
- **The green badge** under the CPU and GPU: "✓ Performance data: upgrades can be compared against it".
  For a part we can recognize but not benchmark (for example a GTX 1080 Ti), it says so instead, *before*
  you get to the results.
- **Each part shows its specs**, and the CPU shows a benchmark bar.

Click **See recommendations**.

## Act 4: When the budget is too small (1 minute)

**What the results show:**

- **The stepper** is on step 3, and **the answers bar** shows *Upgrade my PC · Gaming · 1440p · Up to $400*
  with **Edit answers**, **Edit current parts** and **Start over** next to it.
- **"Comparing against your AMD Ryzen 5 3600, NVIDIA GeForce RTX 3060 12 GB, MSI MAG B550 TOMAHAWK,
  Corsair Vengeance LPX 16 GB, Corsair RM750e (2025)."** All five parts are recognized. (If a "Not in our
  catalog yet" line appears, a part was picked wrong in Act 3.)
- Instead of a dead end: **"No upgrade fits in $400. The smallest upgrade that's at least 15% faster than
  your current PC costs $449.99 at today's prices."** with a **Show builds at $450** button.

**Say:** the site worked out the cheapest upgrade that's actually worth buying (at least 15% faster), and
offers to use that budget.

Click **Show builds at $450**. The answers bar changes to *Up to $450*, and one card appears:

- **Best fit · Best value · Top performance, $449.99, +43.5%**, "About 66 FPS at 1440p", **Smooth (60+)**,
  limited by the GPU.
- **Part:** PNY GeForce RTX 5060 Dual Fan OC, $449.99 at Best Buy, *replaces your NVIDIA GeForce RTX 3060 12 GB*.
- **Why this build:** FPS rises from 46 to 66 (+43.5%); "Your AMD Ryzen 5 3600 stays: it isn't what's
  holding this system back."

**Say:** it doesn't sell you a new PC. It finds the bottleneck, the graphics card, and keeps everything else.

## Act 5: A real budget, and what limits it (3 minutes)

Click **Edit answers** → on **Check your answers**, click **Edit** next to the budget → type `1000` →
**Next** through to **Check your answers** → **Next: enter your current parts** → the parts are still
there → **See recommendations**.

**Two cards:**

| | Card 1: Best fit · Top performance | Card 2: Best value |
|---|---|---|
| Part | ASRock Radeon RX 9070 XT Steel Legend | XFX Swift Radeon RX 9070 GRE Triple Fan Gaming Edition |
| Price | $999.99 at Newegg | $759.99 at Amazon |
| Gain | **+130.4%** | **+110.9%** |
| FPS at 1440p | About 106, **limited by the CPU** | About 97, limited by the GPU |

**Talking points:**

1. **The best value card gets almost all of the gain for $240 less.** That's what "best value" means:
   most improvement per dollar.
2. **Card 1 is limited by the CPU.** Read its first reason: "Your AMD Ryzen 5 3600 stays. With this
   upgrade it becomes the limit on frame rate, so upgrading it later would add more." The site tells you
   when your old parts will hold a new one back.
3. **Open "Per-game FPS ▾"** on card 1. The table shows GamersNexus's results game by game. Point to the
   **CPU**-limited rows: **Cyberpunk 2077 (99)**, **Dragon's Dogma 2 (65)** and **Starfield (82)**. The
   3600 caps those games, while games like **FFXIV (168)** run at what the card can do. Rows marked * are
   games GN didn't test this CPU in.
4. **"Compare stores ↗"** under each part opens the price-comparison page with every store's current
   price.

**Then save and share the best-value build (card 2):**

1. Click **Save build**. It turns into **✓ Saved**, and the **Saved** link in the header shows **1**.
2. Click **Copy parts list** ("Parts list copied") and paste it into a text box or chat:

   ```
   SpecRecs upgrade: Upgrade · Gaming · 1440p
   About 97 FPS at 1440p (+110.9% over current)

   - GPU: XFX Swift Radeon RX 9070 GRE Triple Fan Gaming Edition: $759.99 (Amazon)

   Total: $759.99 (prices checked 2026-12-01)
   Link: https://specrecs.github.io/saved.html#share=…
   ```

   **Say:** ready to paste into Reddit or Discord to ask for a second opinion.

## Act 6: Saved builds and sharing (1½ minutes)

Click **Saved** in the header.

- **Your current PC** at the top lists the five parts, with links to edit them or see upgrade options.
- **Your saved builds (1)** shows the RX 9070 GRE upgrade: *Upgrade · Gaming · 1440p · $1,000 budget*,
  $759.99, +110.9%, about 97 FPS, saved Dec 1, 2026.
- **Say:** saved builds keep the price from the day you saved them. When prices change, each part shows
  today's price next to it, or says if it's no longer in stock.
- Click **Copy link**, then open it in the second private window. It shows **"Shared with you"** with the
  same build and a **Save to my builds** button. **Say:** no account needed: the whole build travels inside
  the link.

## Act 7: A new build with a big budget (2½ minutes)

**Set it up with the step bar** (no Back/Next clicking needed):

1. Click **Get recommendations** (header). The survey opens on **Check your answers**, with every chunk
   of the step bar filled in.
2. Click **Plan** on the step bar → **New build**. The upgrade stepper above the survey disappears.
3. Click **Budget** on the step bar. **Point out the preset buttons**: now that it's a new build, each
   one says what that budget buys at 1440p (in Act 2, for the upgrade, they had no estimates):

   | $1,000 | $1,500 | $2,000 | $4,000 |
   |---|---|---|---|
   | About 50 FPS | About 100 FPS | About 130 FPS | About 150 FPS |

   **Say:** "$2,000 to $4,000 adds about 20 FPS. Let's see what that money actually buys." Click **$4,000**.
4. Click **Review** on the step bar: *New build · Gaming · 1440p · Up to $4,000 · No preference · Maximum
   price-to-performance* → **Finish**.

**Two cards:**

| | Card 1: Best fit · Top performance | Card 2: Best value |
|---|---|---|
| Total | **$3,735.68** | **$2,170.88** |
| CPU | AMD Ryzen 7 7800X3D, $339 | AMD Ryzen 7 5800X3D, $369.99 |
| GPU | Gigabyte GeForce RTX 5080 WINDFORCE OC SFF, $2,199.99 | ASRock Radeon RX 9070 XT Steel Legend, $999.99 |
| Board and memory | MSI PRO B650M-A WiFi ($167.68), Crucial Pro 32GB DDR5-5600 ($553.09) | ASUS TUF Gaming B550-PLUS WiFi II, TeamGroup T-Force Delta RGB 32GB DDR4-3200 ($209.99 with code `BFF428`) |
| FPS at 1440p | About 148, limited by the GPU | About 128, limited by the GPU |

Both cards also have a 2 TB drive, a power supply, the **NZXT H5 Flow RGB (2024)** case ($69.98) and an
**ID-Cooling FX360 Pro** 360 mm liquid cooler ($64.98). Card 2 also says "Includes $20 in limited-time discounts" (the memory).

**Talking points:**

1. **It doesn't spend money for nothing.** Card 1's reasons say "Uses $3,735.68 of your $4,000 budget",
   and it's also the top performance pick: nothing that fits in $4,000 is faster. **Say:** the budget is
   a limit, not a target.
2. **Best value at a big budget is still a high-end PC.** It gets 86% of the frame rate (128 vs 148 FPS)
   for 58% of the price, $1,565 less. It doesn't drop to the cheapest PC in the catalog: best value only
   looks at builds close to the fastest your budget allows.
3. **The CPUs fit the graphics cards.** Both are X3D gaming CPUs with plenty of headroom (the 7800X3D can
   drive about 205 FPS, well above the card's 148). The site leaves room for CPU-heavy games and a future
   graphics card upgrade, and both cards say so: "At a $4,000 budget, the AMD Ryzen 7 7800X3D is faster in
   games than this graphics card needs today…". Big gaming budgets always get a fast gaming CPU, even at 4K,
   where the graphics card sets the frame rate.
4. **Today's savings vs. tomorrow's upgrade.** One of card 1's reasons: "AM5 will get new CPUs, so you can
   upgrade the CPU later without a new motherboard or memory." Card 2's note: "No new CPUs are planned for
   AM4, so a future CPU upgrade would also need a new motherboard and memory." Part of the price gap is
   memory: DDR5 costs $553.09 here, DDR4 $209.99. **Say:** the site doesn't hide the trade-off; it shows
   both sides and lets you choose.
5. **Even the case and cooler are chosen on data.** Both cards' reasons include: "The NZXT H5 Flow RGB
   (2024) keeps parts cool: #20 of 61 cases in GamersNexus's thermal tests at the same noise level", and
   "The ID-Cooling FX360 Pro keeps the CPU about 7 °C cooler than the Thermalright Peerless Assassin 120 SE
   in GamersNexus's tests, for $30.08 more." The site buys the cheapest case that cooled well in GN's tests,
   and at a big budget spends a little more (up to 2.5% of it) on the best cooler that money gets.

## Act 8 (optional): Same PC, different job (2 minutes)

Click **Edit answers**. On the step bar:

1. **Plan** → **Upgrade my PC** (the upgrade stepper comes back).
2. **Use** → **Productivity**. The **Resolution** chunk disappears from the step bar: it's only asked for
   gaming.
3. **Budget** → type `700` in **Maximum budget (USD)**.
4. **Review** → **Next: enter your current parts**. The five parts from Act 3 are still there → **See
   recommendations**.

| | Card 1: Best fit · Best value | Card 2: Top performance |
|---|---|---|
| Parts | AMD Ryzen 7 5700X, $152.99 at Amazon | AMD Ryzen 5 9600X ~~$219~~ **$169** (code `BFF34`), MSI PRO B650M-A WiFi $167.68, Corsair Vengeance 16GB DDR5-5200 $303.99 |
| Total | $152.99 | $640.67, "Includes $50 in limited-time discounts" |
| Multi-thread score | 86 → 142, **+65.1%** | 86 → 174, **+102.3%** |

**Talking points:**

- **For editing, the CPU is the bottleneck,** not the graphics card. The RTX 3060 stays in both cards.
- **A drop-in upgrade vs. a new platform.** The 5700X fits the existing AM4 board. The 9600X is on AMD's
  newer socket, so card 2 adds a new board and DDR5 memory. Its second reason says so: "The new CPU also
  needs a new motherboard and memory, so the full upgrade costs $640.67." The site shows the full cost,
  not the CPU's sticker price.
- **What the extra money buys long-term.** Card 2's reasons include: "AM5 will get new CPUs, so you can upgrade
  the CPU later without a new motherboard or memory." Card 1 has the matching note: "No new CPUs are planned
  for AM4, so a future CPU upgrade would also need a new motherboard and memory." **Say:** the cheap card is
  the better deal today, the pricier one is the better base for the next upgrade, and the site tells you
  which is which.
- **The discount:** the 9600X is $169 only with code `BFF34` ($50 off, through Dec 5). The card shows the
  regular price struck through, the code and the end date.

(Card 2 also notes that 16 GB of memory "handles lighter editing and coding", and what a 32 GB kit would
cost. The note is worded for the purpose: a gaming build's says games instead.)

## Act 9 (optional): About (30 seconds)

Open **About**: who built it, how recommendations work in five steps, where the benchmarks and prices
come from, and what the site can't check. Mention the ☀/☾ button in the header switches light and dark
themes.

---

## If something goes wrong

- **A search shows different names** (e.g. "Ryzen 5 3600" instead of "AMD Ryzen 5 3600", or extra
  results). The site asks TechPowerUp's database first and falls back to its offline list if TechPowerUp
  doesn't answer. Both name styles match. Pick the result that matches the table in Act 3.
- **A "Not in our catalog yet" line on the results page** means a part was picked wrong. Click
  **Edit current parts**, **Remove** it and pick the exact result from Act 3.
- **The cards don't match this script:** check the answers bar (budget, resolution, use) and the
  "Comparing against your…" line. If both are right, prices have changed since Dec 1: re-run the
  walkthrough and update the numbers here.
- **The page shows grey placeholder cards for a long time** or "couldn't load the parts catalog": click
  **Try again** or reload. The catalog is a static file, so a reload is safe.
- **"Copy link" or "Copy parts list" shows a pop-up with text** instead of "copied": the browser blocked
  the clipboard. Copy the text from the pop-up.
