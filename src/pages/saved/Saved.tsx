// Saved builds: the user's current PC (from the My PC page), builds saved from the results page, and a
// build someone shared by link (saved.html#share=...). Saved prices are compared with today's catalog.
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { loadBuild } from "../../build/store.ts";
import { date, usd } from "../../explanations/index.ts";
import { addSaved, decodeShare, loadSaved, removeSaved, shareUrl, type SavedBuild } from "../../saved/store.ts";
import type { Snapshot } from "../../types/catalog.ts";
import { loadSnapshot } from "../results/catalog.ts";
import { StoreLink } from "../results/Results.tsx";
import { COMPONENT_LABEL, RESOLUTION_LABEL, offerLinks } from "../results/view.ts";

const PURPOSE_LABEL: Record<string, string> = {
  gaming: "Gaming", gaming_streaming: "Gaming and streaming", general: "Everyday use", productivity: "Productivity",
};
const MY_PC_LABELS: Record<string, string> = {
  cpu: "CPU", gpu: "GPU", motherboard: "Motherboard", ram: "Memory", storage: "Storage", psu: "Power supply",
};

function sharedFromHash(): SavedBuild | null {
  const m = window.location.hash.match(/^#share=(.+)$/);
  return m ? decodeShare(m[1]) : null;
}

export function Saved() {
  const [saved, setSaved] = useState<SavedBuild[]>(() => loadSaved());
  const [shared, setShared] = useState<SavedBuild | null>(sharedFromHash);
  // A share link opened while already on this page only changes the hash.
  useEffect(() => {
    const update = () => setShared(sharedFromHash());
    window.addEventListener("hashchange", update);
    return () => window.removeEventListener("hashchange", update);
  }, []);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  useEffect(() => { loadSnapshot().then(setSnapshot, () => setSnapshot(null)); }, []);

  // Today's cheapest in-stock price per part, to compare with the saved prices.
  const now = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of snapshot?.prices ?? []) if (p.condition === "new") m.set(p.product_id, Math.min(m.get(p.product_id) ?? Infinity, p.price_usd));
    return m;
  }, [snapshot]);

  const linkOf = useMemo(() => offerLinks(snapshot?.prices ?? []), [snapshot]);
  const myPc = loadBuild();
  const myParts = Object.entries(myPc).flatMap(([k, parts]) => (parts ?? []).map((p) => ({ kind: MY_PC_LABELS[k] ?? k, name: p.name })));
  const sharedIsSaved = !!shared && saved.some((b) => b.key === shared.key);

  return (
    <main className="page">
      <div className="page-head">
        <h1>Saved builds</h1>
        <p className="lead">Saved in this browser only. Prices are as they were when you saved each build; today's price is shown where it changed.</p>
      </div>

      {shared && (
        <section className="saved-section" aria-labelledby="shared-title">
          <h2 id="shared-title">Shared with you</h2>
          <div className="recs">
            <SavedCard build={shared} now={now} linkOf={linkOf} catalogLoaded={!!snapshot} actions={
              sharedIsSaved
                ? <a className="button saved" href="saved.html">✓ Saved</a>
                : <button type="button" className="primary" onClick={() => setSaved(addSaved({ ...shared, saved_at: new Date().toISOString() }))}>Save to my builds</button>
            } />
          </div>
        </section>
      )}

      {myParts.length > 0 && (
        <section className="saved-section" aria-labelledby="mypc-title">
          <h2 id="mypc-title">Your current PC</h2>
          <article className="rec mypc">
            <ul className="rec-parts">
              {myParts.map((p, i) => (
                <li key={i}><span className="part-kind">{p.kind}</span><span className="part-name">{p.name}</span></li>
              ))}
            </ul>
            <div className="card-actions">
              <a className="button" href="build.html">Edit on My PC</a>
              <a className="button" href="results.html">See upgrade options</a>
            </div>
          </article>
        </section>
      )}

      <section className="saved-section" aria-labelledby="saved-title">
        <h2 id="saved-title">{saved.length ? `Your saved builds (${saved.length})` : "Your saved builds"}</h2>
        {saved.length === 0 ? (
          <div className="panel empty">
            <p>No saved builds yet. Use <strong>Save build</strong> on any recommendation to keep it here.</p>
            <a className="button primary" href="survey.html">Get recommendations</a>
          </div>
        ) : (
          <div className="recs">
            {saved.map((b) => (
              <SavedCard key={b.key} build={b} now={now} linkOf={linkOf} catalogLoaded={!!snapshot} actions={
                <>
                  <CopyLink build={b} />
                  <button type="button" onClick={() => setSaved(removeSaved(b.key))}>Remove</button>
                </>
              } />
            ))}
          </div>
        )}
      </section>
    </main>
  );
}

function SavedCard({ build, now, linkOf, catalogLoaded, actions }: {
  build: SavedBuild; now: Map<string, number>; linkOf: ReturnType<typeof offerLinks>; catalogLoaded: boolean; actions: ReactNode;
}) {
  const today = build.parts.map((p) => now.get(p.part_id));
  const allPriced = catalogLoaded && today.every((t) => t !== undefined);
  const todayTotal = today.reduce<number>((s, t) => s + (t ?? 0), 0);
  const kind = build.mode === "upgrade" ? "Upgrade" : "New build";
  return (
    <article className="rec">
      <p className="saved-meta">
        {kind} · {PURPOSE_LABEL[build.purpose] ?? build.purpose}{build.resolution ? ` · ${RESOLUTION_LABEL[build.resolution]}` : ""}
        {build.budget_max_usd ? ` · ${usd(build.budget_max_usd)} budget` : ""}
      </p>
      <p className="rec-total">
        {usd(build.total_usd)}
        {build.gain_pct !== null && <span className="gain">+{build.gain_pct}%</span>}
      </p>
      {allPriced && Math.abs(todayTotal - build.total_usd) >= 1 && (
        <p className={`price-change ${todayTotal > build.total_usd ? "up" : "down"}`}>
          {usd(Math.round(todayTotal * 100) / 100)} today ({todayTotal > build.total_usd ? "+" : "−"}{usd(Math.round(Math.abs(todayTotal - build.total_usd) * 100) / 100)})
        </p>
      )}
      {build.fps !== null && build.resolution && <p className="rec-perf">About {build.fps} FPS at {RESOLUTION_LABEL[build.resolution]}</p>}
      <ul className="rec-parts">
        {build.parts.map((p, i) => {
          const t = today[i];
          return (
            <li key={p.part_id}>
              <span className="part-kind">{COMPONENT_LABEL[p.component]}</span>
              <span className="part-name">{p.name}</span>
              <span className="part-price">{usd(p.price_usd)}</span>
              <span className="part-meta">
                {p.retailer}
                {catalogLoaded && (t === undefined
                  ? <> · <span className="price-gone">not in stock in our latest prices</span></>
                  : Math.abs(t - p.price_usd) >= 0.5 ? <> · now {usd(t)}</> : null)}
                <StoreLink link={linkOf(p)} name={p.name} />
              </span>
            </li>
          );
        })}
      </ul>
      <p className="part-meta">Saved {date(build.saved_at)}</p>
      <div className="card-actions">{actions}</div>
    </article>
  );
}

function CopyLink({ build }: { build: SavedBuild }) {
  const [copied, setCopied] = useState(false);
  const url = shareUrl(build, window.location.origin);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      window.prompt("Copy this link:", url);
    }
  };
  return (
    <>
      <button type="button" onClick={() => void copy()}>Copy link</button>
      <span className="toast" role="status">{copied ? "Link copied" : ""}</span>
    </>
  );
}
