# SpecRecs demo script

Two end-to-end walkthroughs on the live site, <https://specrecs.github.io/>: a **new build** and an
**upgrade**. Each one lists exactly what to click and type, what the results page should show, and a
price talking point built around a discount that is valid on the demo day (**December 1, 2026**).

The expected results come from the published snapshot (version `826457b8f3e6`: live Pangoly prices
from 2026-12-01, in-stock offers only). If prices are refreshed (`npm run prices`, then
`npm run snapshot`), re-check the numbers below; the walkthrough budgets are covered by
`test/snapshot/snapshot.test.ts`.

## Before you present

1. Open the site in a **private/incognito window**, so no answers or parts from earlier sessions are
   saved. (Otherwise click **Start over** on the results page and **Remove** every part on the My PC page.)
2. Do the new build first: it never touches the My PC page, so the upgrade starts clean.
3. Have the discounts handy (all from `data/source/prices_manual.csv`):

   | Part | Price on the site | Regular price | Discount | Valid until |
   |---|---|---|---|---|
   | AMD Ryzen 5 9600X | $169.00 at Newegg | $219.00 | $50 off, promo code `BFF34` | Dec 5 |
   | AMD Ryzen 9 9900X | $319.00 at Newegg | $379.00 | $60 off, promo code `BFF32` | Dec 5 |
   | Lian Li Lancool 207 | $72.99 at Newegg | $82.99 | $10 off, promo code `TSX234` | Dec 1 (end of day) |

   On the results cards, a discounted part shows its regular price struck through, the sale price in
   green, and a green line under it with the amount off, the promo code and the end date (e.g.
   "$50 off with code BFF34 · ends Dec 5, 2026"). The card total also says how much of it is discounts.

---

## Walkthrough 1: New build (gaming, 1440p, $2,000)

**Story:** "I'm building my first gaming PC, I play at 1440p, and I can spend up to $2,000."

### Clicks

1. On the home page, **What are you planning?** → click **New build** → **Next**.
2. **What will you mostly use it for?** → **Gaming** → **Next**.
3. **What's your budget?** → type `2000` in **Maximum budget (USD)**. Leave **Preferred spend** blank → **Next**.
4. **What resolution do you game at?** → **1440p** → **Next**.
5. **How big should the PC be?** → **No preference** → **Next**.
6. **Any style preference?** → **No preference** → **Next**.
7. **Check your answers** → point out that each answer can be edited → **Finish**.

### What the results show

The notice at the top says prices were checked at US retailers on Dec 1, 2026. Then two cards:

**Card 1: Best fit · Best value, $1,790.70, about 75 FPS at 1440p (limited by the GPU)**, with
"Includes $60 in limited-time discounts" under the total. The 9600X shows ~~$219~~ **$169** and the
Lancool 207 ~~$82.99~~ **$72.99**.

| Part | Price | Store |
|---|---|---|
| AMD Ryzen 5 9600X | $169.00 | Newegg |
| MSI GeForce RTX 5060 Ti 8G Ventus 2X OC | $519.99 | Newegg |
| ASUS PRIME B850-PLUS WiFi | $199.99 | ASUS |
| Crucial Pro 32GB (2x16GB) DDR5-5600 CL46 | $553.09 | Amazon |
| MSI MAG A650BN 650W | $54.99 | Amazon |
| Lian Li Lancool 207 | $72.99 | Newegg |
| Thermalright Peerless Assassin 120 SE | $34.90 | Amazon |
| Crucial P3 Plus 1TB | $185.75 | Newegg Marketplace |

- **Why this build:** "The GPU delivers 75 gaming FPS for $519.99." and "Uses $1,790.70 of your $2,000 budget."
- **Check before buying:** the GPU-fits-case check is unknown because a spec is missing from our data.

**Card 2: Top performance, $1,940.70, about 75 FPS.** It's the same build with an **AMD Ryzen 9 9900X**
(~~$379~~ **$319**) in place of the 9600X, and "Includes $70 in limited-time discounts".

### What to point out

- **Every card is a complete, compatible build.** The engine checks socket, memory type, case and
  cooler fit, and PSU wattage. Where our data is missing a spec, it says so under **Check before buying**
  instead of guessing.
- **The categories mean different things.** Both cards get the same ~75 FPS, because the GPU is the
  limit. Best value is the cheaper build. Top performance spends $150 more on a 12-core 9900X that
  nearly doubles the multi-thread score (331 vs 174), which helps with streaming or editing but not FPS.
- **Price talking point (the discount):** the 9600X is $169 only because of a $50 promo code
  (`BFF34`, through Dec 5). Its regular price is $219. At $219, the recommended build would cost
  $1,840.70. Both cards also use the Lancool 207 at its $72.99 promo price (`TSX234`, through tonight).
  The second card's 9900X is discounted too: $319 with `BFF32`, regular $379.
- **Price shapes the whole build, not just the total:**
  - **Memory:** the 32GB DDR5 kit costs $553, more than the GPU. That's the 2026 memory shortage, and
    the engine works within it.
  - **In-stock only:** the site recommends parts only at a price you can buy them for today. The Arc
    B580 is listed at $249.99 but out of stock everywhere, so it isn't recommended. The P3 Plus SSD's
    only in-stock offer is a marketplace seller, so that's the price used.

---

## Walkthrough 2: Upgrade (gaming, then productivity)

**Story:** "I have a Ryzen 5 5600X and an RTX 3060. First I want better gaming for about $600. Then:
what if I mostly edited video instead?"

### Pass 1: gaming at 1440p, $600

1. On the home page (after **Start over** if you just did the new build): **Upgrade my PC** → **Next**.
2. **Gaming** → **Next**.
3. Budget: type `600` in **Maximum budget (USD)** → **Next**.
4. **1440p** → **Next**.
5. **No preference** → **Next**.
6. **No preference** → **Next**.
7. **Check your answers** → **Next: enter your current parts**. This opens the **My PC** page.
8. Add five parts. In each card, type in the search box and click the exact result shown:

   | Card | Type | Click |
   |---|---|---|
   | CPU | `5600X` | **Ryzen 5 5600X**, not the 5600X3D |
   | GPU | `RTX 3060` | **GeForce RTX 3060 12 GB**, not the 8 GB or "GA104" one |
   | Motherboard | `B550 Tomahawk` | **MSI MAG B550 TOMAHAWK**, not "MAX WIFI" |
   | RAM | `Vengeance LPX 32` | **Corsair Vengeance LPX 32 GB** with **DDR4-3200 · 2×16 GB · CL16**, not the 3600 one |
   | PSU | `RM750e` | **Corsair RM750e (2023)**, 750 W · 80+ Gold |

   Leave Storage empty. The chips at the top get a ✓ as each part is added. Point out the specs and
   performance bar that appear for each part. For RAM, the 8 GB and 16 GB kits are listed first:
   scroll the results list down to the 32 GB DDR4-3200 one.
9. Click **See recommendations**, the orange button below the part cards.

**What the results show:**

- The line "Comparing against your Ryzen 5 5600X, … Corsair RM750e (2023)" lists all five parts,
  and there's no "Not in our catalog yet" line. If there is one, a part was picked wrong in step 8.
- One card, **Best fit · Best value · Top performance**: **$519.99, +56.3%**, about 75 FPS at 1440p.
  - Its only part is **MSI GeForce RTX 5060 Ti 8G Ventus 2X OC**, $519.99 at Newegg, which **replaces
    your NVIDIA GeForce RTX 3060 12 GB**.
  - **Why this build:**
    - FPS rises from 48 to 75 (+56.3%).
    - "Your Ryzen 5 5600X stays: it isn't what's holding this system back."
    - It's the most improvement per dollar.
  - **Check before buying:** we don't know your case's GPU clearance.

**What to point out:** the site doesn't sell you a new PC. It finds the bottleneck, which is the GPU,
and keeps everything that still works.

### Pass 2: productivity, $1,100

1. Click **Edit answers** → on **Check your answers**, click **Edit** next to **What will you mostly use it for?**
2. Choose **Productivity** → **Next**. The resolution question disappears, because it only applies to gaming.
3. Budget: change **Maximum budget** to `1100` → **Next**.
4. **No preference** → **Next**, **No preference** → **Next**.
5. **Next: enter your current parts**. The My PC page still has all five parts, so just click
   **See recommendations**.

**What the results show:** one card, **Best fit · Best value · Top performance**, **$1,072.08, +231%**,
with "Includes $60 in limited-time discounts". The 9900X shows ~~$379~~ **$319** and "$60 off with code
BFF32 · ends Dec 5, 2026".

| Part | Price | Store | Replaces your |
|---|---|---|---|
| AMD Ryzen 9 9900X | $319.00 | Newegg | Ryzen 5 5600X |
| ASUS PRIME B850-PLUS WiFi | $199.99 | ASUS | MSI MAG B550 TOMAHAWK |
| Crucial Pro 32GB (2x16GB) DDR5-5600 CL46 | $553.09 | Amazon | Corsair Vengeance LPX 32 GB |

- **Why this build:**
  - Multi-thread score goes from 100 to 331 (+231%).
  - "The new CPU also needs a new motherboard and memory, so the full upgrade costs $1,072.08."
  - The RTX 3060 stays.
- **Check before buying:** your CPU cooler's socket support and your case's GPU clearance are unknown,
  because the My PC page doesn't ask for a cooler or case.

**What to point out:**
- **The same PC gets a different answer for a different job.** For gaming the GPU was the bottleneck;
  for editing it's the CPU.
- **Price talking point (the discount):**
  - The 9900X is $319 with promo code `BFF32` ($60 off, through Dec 5); its regular price is $379.
    Without the code, this upgrade would cost $1,132.08, over the $1,100 budget. The discount is what
    makes it fit.
  - **The real cost of a CPU upgrade:** the 9900X is $319, but it's on AMD's newer socket, so it also
    needs a new board and DDR5 memory. The site shows the full $1,072.08 instead of the $319 sticker
    price. The memory is again the most expensive part.

---

## If something goes wrong

- **"Finding builds…" never finishes, or there's a "couldn't load the parts catalog" message:**
  click **Try again**. The catalog is a static file on the site, so reloading the page also works.
- **"No complete build fits in $X":** check the budget you typed. With in-stock prices, a new build
  needs about $1,800, and a Mini-ITX build about $2,100.
- **The upgrade card looks different from this script:** check the "Comparing against your…" line. A
  part under "Not in our catalog yet" was picked wrong on the My PC page. Click **Edit current parts**,
  **Remove** it, and pick the exact result from step 8.
- **CPU/GPU search is slow or says it couldn't reach TechPowerUp:** it falls back to the offline parts
  list. The names may show a brand prefix ("AMD Ryzen 5 5600X", "NVIDIA GeForce RTX 3060 12 GB"),
  and either form matches.
