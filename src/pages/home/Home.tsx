import { useEffect, useState } from "react";
import { date } from "../../explanations/index.ts";
import { loadSaved } from "../../saved/store.ts";
import type { Manifest } from "../../types/catalog.ts";
import { loadManifest } from "../../ui/Layout.tsx";
import { loadRequest } from "../questionnaire/store.ts";

export function Home() {
  const request = loadRequest();
  const saved = loadSaved();
  const started = Object.keys(request).length > 0;
  const finished = !!request.completed_at;
  const [manifest, setManifest] = useState<Manifest | null>(null);
  useEffect(() => { void loadManifest().then(setManifest); }, []);

  const primary = finished
    ? { href: "results.html", label: "See your recommendations" }
    : started ? { href: "survey.html", label: "Continue where you left off" } : { href: "survey.html", label: "Start" };

  return (
    <main className="home">
      <section className="hero">
        <img className="hero-icon" src="/android-chrome-192x192.png" alt="" width={96} height={96} />
        <h1 className="wordmark hero-title">SpecRecs</h1>
        <p className="hero-pitch">PC builds and upgrades that fit your budget, with every pick explained.</p>
        <div className="hero-actions">
          <a className="button primary large" href={primary.href}>{primary.label}</a>
          {started && <a className="button large" href="survey.html?restart=1">Start a new search</a>}
          {saved.length > 0 && <a className="button large" href="saved.html">Your saved builds ({saved.length})</a>}
        </div>
        {manifest && (
          <p className="hero-stats">
            {manifest.counts.gpu_variants} graphics cards, {manifest.counts.cpus} CPUs and {manifest.counts.prices} prices,
            updated {date(manifest.built_at)}
          </p>
        )}
      </section>

      <section className="how" aria-labelledby="how-title">
        <h2 id="how-title">How it works</h2>
        <ol className="steps">
          <li>
            <span className="step-num" aria-hidden="true">1</span>
            <h3>Tell us what you need</h3>
            <p>A new PC or an upgrade, what you'll use it for, your budget, and the resolution you play at. Upgrading? Add your current parts.</p>
          </li>
          <li>
            <span className="step-num" aria-hidden="true">2</span>
            <h3>We check every combination</h3>
            <p>Every CPU and graphics card pairing gets the cheapest parts that actually fit together: socket, memory, case clearance and power.</p>
          </li>
          <li>
            <span className="step-num" aria-hidden="true">3</span>
            <h3>Pick from three builds</h3>
            <p>Best fit, best value and top performance, with estimated FPS per game, current prices, and what to check before buying.</p>
          </li>
        </ol>
      </section>

      <section className="home-links">
        <a className="home-link" href="build.html">
          <strong>Upgrading an existing PC?</strong>
          <span>Add your current parts so recommendations build on what you have.</span>
        </a>
        <a className="home-link" href="about.html">
          <strong>How recommendations work</strong>
          <span>Where the benchmarks and prices come from, and what we can't check.</span>
        </a>
      </section>
    </main>
  );
}
