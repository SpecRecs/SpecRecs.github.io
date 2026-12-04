import { ScoreTables } from "./ScoreTables.tsx";

export function About() {
  return (
    <main className="page page-narrow about">
      <h1>About SpecRecs</h1>
      <p className="lead">
        SpecRecs recommends PC builds and upgrades that fit your budget, and explains every pick: what it
        costs, how fast it should run your games, and what to check before you buy.
      </p>

      <section aria-labelledby="authors">
        <h2 id="authors">Who made it</h2>
        <ul className="authors">
          <li>
            <div className="author-head">
              <span className="avatar" aria-hidden="true">PL</span>
              <div><strong>Paul Lintzen</strong><span>M.S. Data Science</span></div>
            </div>
            <p className="bio">
              Building PCs since 2018, he has personally assembled over 20 custom systems, and has helped many others
              build their own PCs by selecting components tailored to their needs and budgets.
            </p>
            <a href="https://paullintzen.github.io/" target="_blank" rel="noopener">Personal site ↗</a>
          </li>
          <li>
            <div className="author-head">
              <span className="avatar" aria-hidden="true">AM</span>
              <div><strong>Alex McDonald</strong><span>M.S. Computer Science</span></div>
            </div>
            <p className="bio">
              Brings software engineering experience, with a focus on test-driven development, and a passion for gaming.
            </p>
            <a href="https://alex-mines.github.io/" target="_blank" rel="noopener">Personal site ↗</a>
          </li>
        </ul>
        <p>
          SpecRecs is a graduate project for CSCI 598D, Full-Stack Large Language Models, at Colorado School of
          Mines. It's free, has no accounts and no
          ads, and makes no money from the stores it links to. The code is on{" "}
          <a href="https://github.com/SpecRecs/SpecRecs.github.io" target="_blank" rel="noopener">GitHub</a>.
        </p>
      </section>

      <section aria-labelledby="how">
        <h2 id="how">How recommendations work</h2>
        <ol className="how-list">
          <li>
            <strong>You answer a few questions:</strong> a new PC or an upgrade, what you'll use it for, your
            budget, and for gaming, the resolution you play at. Upgraders add their current parts on the My PC page.
          </li>
          <li>
            <strong>We try every CPU and graphics card pairing</strong> in our catalog of current parts. For general
            use, smaller budgets skip the graphics card and use the CPU's built-in graphics; from $1,300 a card is
            added, getting faster as the budget grows (up to 30% of it). For each pairing, we add the cheapest
            motherboard, memory, storage, power supply, case and cooler that fit together:
            matching socket and memory type, enough slots, a case the card and cooler fit in, and a power
            supply with the wattage and connectors the card needs. For the case, we pick the cheapest one that
            cooled well in GamersNexus's thermal tests, when one fits, in the style you asked for; for a showcase
            style, a case with a glass front and side, bigger as your budget grows. Bigger budgets also get a
            better cooler: the best performer in GamersNexus's cooler tests that costs a small share of the budget
            (2–5%, more for hot CPUs and for rendering or streaming). CPUs that come with a cooler keep it. Anything we can't confirm is flagged,
            never assumed.
          </li>
          <li>
            <strong>We size memory and storage to your budget.</strong> Larger amounts come in once they cost a
            reasonable share of the budget, so a tight budget goes to the parts that matter most for what
            you'll do.
          </li>
          <li>
            <strong>We estimate performance.</strong> For games, the frame rate is the lower of what the graphics
            card can deliver at your resolution and what the CPU can keep up with, from independent benchmarks.
            For other work, CPU benchmark scores. When choosing a new gaming build, we want the CPU to have about
            20% to spare over the graphics card, for CPU-heavy games and a future graphics card upgrade, so a
            CPU that only just keeps up doesn't count as fully keeping up.
          </li>
          <li>
            <strong>You get up to three builds:</strong> <em>best fit</em> (the best balance for your answers),{" "}
            <em>best value</em> (the most performance per dollar; for new builds, among builds within 15% of
            the fastest your budget allows) and <em>top performance</em> (the fastest that
            fits your budget), each with the reasons it was picked. For new builds, best fit leans slightly toward
            a platform that will get new CPUs (AMD's AM5 today), so you can upgrade the CPU later without
            replacing the motherboard and memory. Each card says whether its CPU has that upgrade path.
          </li>
        </ol>
        <ScoreTables />
        <p>
          The same answers always give the same builds: there's no AI and no sponsored placement in the
          recommendations, just the rules above.
        </p>
        <p>
          We used large language models to help build SpecRecs: writing code, and turning benchmark charts,
          spec sheets and price listings into data we then checked. They play no part in picking your builds,
          which come from those fixed rules every time.
        </p>
      </section>

      <section aria-labelledby="sources">
        <h2 id="sources">Where the data comes from</h2>
        <ul className="sources">
          <li>
            <strong>Prices:</strong> US retailers, gathered through the price comparisons on{" "}
            <a href="https://pcpartpicker.com/" target="_blank" rel="noopener">PCPartPicker</a> and{" "}
            <a href="https://pangoly.com/" target="_blank" rel="noopener">Pangoly</a> and checked by hand, including
            limited-time discounts and their end dates. Only in-stock offers are used.
          </li>
          <li>
            <strong>Part specs:</strong> manufacturers' product pages (sockets, sizes, clearances, wattage and
            connectors), with <a href="https://pcpartpicker.com/" target="_blank" rel="noopener">PCPartPicker</a>'s spec
            tables where a manufacturer page leaves something out.
          </li>
          <li>
            <strong>Graphics card frame rates:</strong> the GPU spreadsheet by{" "}
            <a href="https://www.youtube.com/@PCBuilderChannel" target="_blank" rel="noopener">PC Builder</a>, which
            aggregates results from TechPowerUp, TechSpot, Tom's Hardware and{" "}
            <a href="https://www.youtube.com/@Hardwareunboxed" target="_blank" rel="noopener">Hardware Unboxed</a>. Some of
            its figures are estimates: a card's frame rate from an RTX 5060 Ti 16GB review, scaled by TechPowerUp's
            relative performance, so older cards vary more. We blend it with{" "}
            <a href="https://gamersnexus.net/" target="_blank" rel="noopener">GamersNexus</a> GPU benchmarks, which also
            supply the per-game figures.
          </li>
          <li><strong>Case cooling:</strong> <a href="https://gamersnexus.net/" target="_blank" rel="noopener">GamersNexus</a> case thermal benchmarks.</li>
          <li><strong>CPU cooler performance:</strong> <a href="https://gamersnexus.net/" target="_blank" rel="noopener">GamersNexus</a> CPU cooler benchmarks.</li>
          <li><strong>CPU gaming limits:</strong> <a href="https://gamersnexus.net/" target="_blank" rel="noopener">GamersNexus</a> CPU benchmarks. For the few CPUs GamersNexus hasn't tested, an estimate from the most similar tested CPU, scaled by PassMark single-thread scores.</li>
          <li><strong>CPU single-thread scores:</strong> <a href="https://www.cpubenchmark.net/single-thread/" target="_blank" rel="noopener">PassMark</a>.</li>
          <li><strong>CPU multi-thread scores:</strong> <a href="https://opendata.blender.org/" target="_blank" rel="noopener">Blender Open Data</a> (public domain).</li>
          <li>
            <strong>Part search on the My PC page:</strong>{" "}
            <a href="https://www.techpowerup.com/database-licensing/" target="_blank" rel="noopener">TechPowerUp</a>,{" "}
            <a href="https://gpuark.com/" target="_blank" rel="noopener">GPU Ark</a> (CC BY 4.0) and{" "}
            <a href="https://github.com/docyx/pc-part-dataset" target="_blank" rel="noopener">docyx/pc-part-dataset</a> (MIT).
          </li>
          <li><strong>Fonts:</strong> Monoton by Vernon Adams (logo) and Caveat by The Caveat Project Authors (handwritten notes), both under the SIL Open Font License (<a href="/fonts/OFL.txt">Monoton</a>, <a href="/fonts/OFL-caveat.txt">Caveat</a>).</li>
        </ul>
      </section>

      <section aria-labelledby="limits">
        <h2 id="limits">What we can't check</h2>
        <ul>
          <li><strong>Prices move quickly.</strong> Each card shows when its prices were checked; confirm at the store before buying.</li>
          <li><strong>Frame rates are estimates</strong> from published benchmarks, not measurements of your exact build, settings or games.</li>
          <li><strong>Our catalog is curated,</strong> not every part on sale. Parts we haven't verified won't be recommended.</li>
          <li><strong>Some specs are unknown</strong> (for example a card's exact length). We say so on the card instead of guessing.</li>
          <li><strong>Bundle deals aren't included.</strong> We only consider individual parts, but Micro Center and Newegg often have CPU, motherboard and memory bundles that offer significant savings, especially with current memory prices. Check these for yourself!</li>
          <li><strong>US prices only</strong> for now.</li>
        </ul>
      </section>

      <section aria-labelledby="privacy">
        <h2 id="privacy">Your data</h2>
        <p>
          Your answers, your current parts and your saved builds stay in this browser. Nothing is sent to us
          unless you use <strong>Get personalized help</strong> (on the results page or the <a href="/help.html">help page</a>): then your message, the contact you
          give and (if you choose) your answers and builds are sent to the SpecRecs team, only so we can reply. The site
          loads no trackers or third-party fonts. Searching for parts on the My PC page asks
          TechPowerUp's parts database directly.
          A shared build link carries the build itself in the link, so anyone you send it to can open it.
        </p>
      </section>

      <div className="actions center"><a className="button primary large" href="survey.html">Get recommendations</a></div>
    </main>
  );
}
