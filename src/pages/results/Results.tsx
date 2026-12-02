import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { loadBuild } from "../../build/store.ts";
import { addSaved, buildKey, loadSaved, partsListText, shareUrl, toSaved } from "../../saved/store.ts";
import { CopyButton } from "../../ui/CopyButton.tsx";
import { UpgradeSteps } from "../../ui/UpgradeSteps.tsx";
import { date, pct, usd } from "../../explanations/index.ts";
import { DEFAULT_ENGINE_CONFIG, explain, explainWarning, recommend } from "../../recommendation/index.ts";
import type { GameFps, Snapshot } from "../../types/catalog.ts";
import type { Recommendation } from "../../types/recommendation.ts";
import type { Resolution, UserRequest } from "../../types/request.ts";
import { loadGameFps, loadSnapshot } from "./catalog.ts";
import { matchCurrent } from "./current.ts";
import { HelpPanel } from "./HelpPanel.tsx";
import {
  CATEGORY_LABEL, COMPONENT_LABEL, RESOLUTION_LABEL, answerChips, cheapestBudget, discounts, emptyMessage, isGaming, offerLinks, partNames, perGameFps,
  fpsTier, roundBudgetUp, systemParts, type Discount, showBundleNote } from "./view.ts";

const MY_PC_PAGE = "build.html";

interface Props {
  request: UserRequest;
  onEditAnswers: () => void;
  onStartOver: () => void;
  onChangeBudget: (budget: number) => void;
}

export function Results({ request, onEditAnswers, onStartOver, onChangeBudget }: Props) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); }, []);

  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    setError("");
    loadSnapshot().then(
      (s) => live && setSnapshot(s),
      (e: unknown) => {
        console.error(e);
        if (live) setError(String(e instanceof Error ? e.message : e));
      },
    );
    return () => { live = false; };
  }, [attempt]);

  const upgrade = request.mode === "upgrade";
  const title = upgrade ? "Your upgrade options" : "Your build options";
  // The user's answers, with the ways to change them, at the top of the page.
  const actions = (
    <>
    <UpgradeSteps current={3} request={request} />
    <div className="answers-bar">
      <ul className="answer-chips" aria-label="Your answers">
        {answerChips(request).map((a) => <li key={a}>{a}</li>)}
      </ul>
      <div className="answers-actions">
        <button type="button" onClick={onEditAnswers}>Edit answers</button>
        {upgrade && <a className="button" href={MY_PC_PAGE}>Edit current parts</a>}
        <button type="button" onClick={onStartOver}>Start over</button>
      </div>
    </div>
    </>
  );

  if (!snapshot) {
    return (
      <section className="recs-page">
        <h1 ref={heading} tabIndex={-1}>{title}</h1>
        {actions}
        {error ? (
          <div className="panel lead" role="alert">
            <p>We couldn't load the parts catalog. Check your connection and try again.</p>
            <button type="button" onClick={() => setAttempt((n) => n + 1)}>Try again</button>
          </div>
        ) : <LoadingCards />}
      </section>
    );
  }
  return <Picks snapshot={snapshot} request={request} title={title} heading={heading} actions={actions} onChangeBudget={onChangeBudget} />;
}

function Picks({ snapshot, request, title, heading, actions, onChangeBudget }: {
  snapshot: Snapshot; request: UserRequest; title: string; heading: RefObject<HTMLHeadingElement | null>; actions: ReactNode;
  onChangeBudget: (budget: number) => void;
}) {
  const upgrade = request.mode === "upgrade";
  const current = useMemo(() => (upgrade ? matchCurrent(loadBuild(), snapshot) : null), [upgrade, snapshot]);
  const recs = useMemo(
    () => recommend(current ? { ...request, current_system: current.system } : request, snapshot),
    [request, current, snapshot],
  );
  const nameOf = useMemo(() => partNames(snapshot), [snapshot]);
  const [games, setGames] = useState<GameFps | null>(null);
  useEffect(() => {
    let live = true;
    if (isGaming(request)) void loadGameFps().then((g) => live && setGames(g));
    return () => { live = false; };
  }, [request]);
  const perGameOf = (r: Recommendation) => {
    if (!games || !r.perf_estimate.gaming) return null;
    const { cpu, gpu } = systemParts(r, snapshot, current?.system);
    return perGameFps(games, cpu, gpu, r.perf_estimate.gaming.resolution);
  };
  const saleOf = useMemo(() => discounts(snapshot.prices), [snapshot]);
  const linkOf = useMemo(() => offerLinks(snapshot.prices), [snapshot]);
  const checked = snapshot.prices.reduce((latest, p) => (p.last_checked > latest ? p.last_checked : latest), "");

  return (
    <section className="recs-page">
      <h1 ref={heading} tabIndex={-1}>{title}</h1>
      {actions}
      <div className="notice">
        <p>Prices were checked at US retailers on <strong>{date(checked)}</strong> and may have changed. Check the store before buying.</p>
        {showBundleNote(request, recs) && (
          <p>
            <strong>Bundle deals:</strong> Micro Center and Newegg often offer CPU, motherboard, and memory bundles at
            significant savings. Our recommendations only consider individual parts, so be sure to check for bundle deals!
          </p>
        )}
      </div>
      {current && <CurrentParts matched={current.matched} unmatched={current.unmatched} />}

      {recs.length === 0
        ? <NothingFits request={current ? { ...request, current_system: current.system } : request} catalog={snapshot} onChangeBudget={onChangeBudget} />
        : (
          <div className="recs">
            {recs.map((r) => (
              <Card key={r.parts.map((p) => p.part_id).join("|")} rec={r} request={request} nameOf={nameOf} saleOf={saleOf}
                perGame={perGameOf(r)} linkOf={linkOf} actions={<CardActions rec={r} request={request} nameOf={nameOf} />} />
            ))}
          </div>
        )}
      <HelpPanel request={request} recs={recs} currentParts={current?.matched ?? []} nameOf={nameOf} />
    </section>
  );
}

function CurrentParts({ matched, unmatched }: { matched: string[]; unmatched: string[] }) {
  if (matched.length + unmatched.length === 0) {
    return (
      <p className="notice">
        You haven't added your current parts, so these options can't build on them.{" "}
        <a href={MY_PC_PAGE}>Add them on the My PC page</a>.
      </p>
    );
  }
  return (
    <div className="notice">
      {matched.length > 0 && <p>Comparing against your {matched.join(", ")}.</p>}
      {unmatched.length > 0 && (
        <p>Not in our catalog yet: {unmatched.join(", ")}. We check what we can from their specs (socket, memory type, wattage) and list anything we couldn't confirm.</p>
      )}
    </div>
  );
}

function Card({ rec, request, nameOf, saleOf, perGame, linkOf, actions }: {
  rec: Recommendation; request: UserRequest; nameOf: (id: string) => string; saleOf: ReturnType<typeof discounts>;
  perGame: ReturnType<typeof perGameFps> | null; linkOf: ReturnType<typeof offerLinks>; actions: ReactNode;
}) {
  const gaming = rec.perf_estimate.gaming;
  const { single, multi } = rec.perf_estimate;
  const sales = rec.parts.map((p) => saleOf(p));
  const saved = Math.round(rec.parts.reduce((sum, p, i) => sum + (sales[i] ? sales[i].regular_price_usd - p.price_usd : 0), 0) * 100) / 100;
  return (
    <article className="rec">
      <div className="badges">
        {rec.categories.map((c) => <span key={c} className={`badge ${c}`}>{CATEGORY_LABEL[c]}</span>)}
      </div>
      <p className="rec-total">
        {usd(rec.total_cost_usd)}
        {rec.gain_pct !== null && <span className="gain">{pct(rec.gain_pct)}</span>}
      </p>
      {saved > 0 && <p className="rec-savings">Includes {usd(saved)} in limited-time discounts</p>}
      {isGaming(request) && gaming ? (
        <GamingFps fps={gaming.fps} resolution={gaming.resolution} limitedBy={gaming.limited_by} perGame={perGame ?? []} />
      ) : single !== null && multi !== null && (
        <p className="rec-perf">
          CPU single-thread {single}, multi-thread {multi}
          <span className="muted"> (Ryzen 5 5600X = 100)</span>
        </p>
      )}

      <ul className="rec-parts">
        {rec.parts.map((p, i) => (
          <li key={p.component}>
            <span className="part-kind">{COMPONENT_LABEL[p.component]}</span>
            <span className="part-name">{nameOf(p.part_id)}</span>
            <PartPrice usd={p.price_usd} sale={sales[i]} />
            {sales[i] && <SaleNote usd={p.price_usd} sale={sales[i]} />}
            <span className="part-meta">
              {p.retailer} · checked {date(p.last_checked)}
              {p.replaces && <> · replaces your {p.replaces}</>}
              <StoreLink link={linkOf(p)} name={nameOf(p.part_id)} />
            </span>
          </li>
        ))}
      </ul>

      <h3>Why this build</h3>
      <ul className="reasons">{rec.reasons.map((r, i) => <li key={i}>{explain(r)}</li>)}</ul>

      {rec.warnings.length > 0 && (
        <>
          <h3>Check before buying</h3>
          <ul className="warnings">{rec.warnings.map((w, i) => <li key={i}>{explainWarning(w, nameOf)}</li>)}</ul>
        </>
      )}
      {actions}
    </article>
  );
}

// The headline FPS. When GamersNexus measured this build's GPU, it opens to the per-game numbers.
function GamingFps({ fps, resolution, limitedBy, perGame }: {
  fps: number; resolution: Resolution; limitedBy: "cpu" | "gpu"; perGame: ReturnType<typeof perGameFps>;
}) {
  const headline = (
    <>
      About {fps} FPS at {RESOLUTION_LABEL[resolution]} <FpsBadge fps={fps} />
      <span className="muted"> · limited by the {limitedBy.toUpperCase()}</span>
    </>
  );
  if (perGame.length === 0) return <p className="rec-perf">{headline}</p>;
  const gpuOnly = perGame.some((g) => !g.cpuMeasured);
  return (
    <details className="rec-perf game-fps">
      <summary>{headline}<span className="game-fps-hint">Per-game FPS</span></summary>
      <table>
        <caption className="sr-only">Estimated FPS per game at {RESOLUTION_LABEL[resolution]}</caption>
        <thead>
          <tr><th scope="col">Game</th><th scope="col">FPS</th><th scope="col">Limit</th></tr>
        </thead>
        <tbody>
          {perGame.map((g) => (
            <tr key={g.game}>
              <th scope="row">{g.game}<span className="game-settings">{g.settings}</span></th>
              <td className="num">{g.fps}</td>
              <td>{g.limitedBy.toUpperCase()}{!g.cpuMeasured && <span aria-label=" (CPU not tested in this game)">*</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="game-fps-note">
        Measured by GamersNexus in each game: GPUs tested with a Ryzen 7 9800X3D, CPU limits at 1080p with an RTX 5090.
        Each figure is the lower of the two. The headline also averages a wider set of games, so it can differ.
        {gpuOnly && <> * GamersNexus didn't test this CPU in that game, so it shows the GPU result.</>}
      </p>
    </details>
  );
}

// Save this build (to the Saved page) or copy a link that opens it for someone else.
function CardActions({ rec, request, nameOf }: { rec: Recommendation; request: UserRequest; nameOf: (id: string) => string }) {
  const key = buildKey(rec);
  const [saved, setSaved] = useState(() => loadSaved().some((b) => b.key === key));
  const snapshot = () => toSaved(rec, request, nameOf, new Date().toISOString());
  const link = () => shareUrl(snapshot(), window.location.origin);
  return (
    <div className="card-actions">
      {saved
        ? <a className="button saved" href="saved.html">✓ Saved</a>
        : <button type="button" onClick={() => { addSaved(snapshot()); setSaved(true); }}>Save build</button>}
      <CopyButton label="Copy link" done="Link copied" text={link} />
      <CopyButton label="Copy parts list" done="Parts list copied" text={() => partsListText(snapshot(), link())} />
    </div>
  );
}

// When nothing fits: the smallest budget that does (from the engine itself), with a button to use it.
function NothingFits({ request, catalog, onChangeBudget }: { request: UserRequest; catalog: Snapshot; onChangeBudget: (b: number) => void }) {
  const found = useMemo(() => cheapestBudget(request, catalog), [request, catalog]);
  const upgrade = request.mode === "upgrade";
  const budget = request.budget_max_usd !== undefined ? usd(request.budget_max_usd) : "your budget";
  if (!found) return <p className="panel lead">{emptyMessage(request, DEFAULT_ENGINE_CONFIG, catalog)}</p>;
  const target = roundBudgetUp(found.total);
  return (
    <div className="panel nothing-fits">
      <h2>{upgrade ? `No upgrade fits in ${budget}` : `No complete build fits in ${budget}`}</h2>
      <p>
        {upgrade
          ? <>The smallest upgrade that's at least {DEFAULT_ENGINE_CONFIG.min_gain_pct}% faster than your current PC costs <strong>{usd(found.total)}</strong> at today's prices.</>
          : <>The cheapest build we can make for your answers costs <strong>{usd(found.total)}</strong> at today's prices.</>}
      </p>
      <div className="actions">
        <button type="button" className="primary" onClick={() => onChangeBudget(target)}>Show builds at {usd(target)}</button>
      </div>
    </div>
  );
}

// Placeholder cards while the catalog loads: the shape of the results, without content.
export function LoadingCards({ count = 3 }: { count?: number }) {
  return (
    <div className="recs" aria-busy="true">
      <p className="sr-only" role="status">Finding builds…</p>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="rec skeleton" aria-hidden="true">
          <div className="sk sk-badges" />
          <div className="sk sk-total" />
          <div className="sk sk-line" />
          {Array.from({ length: 6 }, (_, j) => <div key={j} className="sk sk-part" />)}
        </div>
      ))}
    </div>
  );
}

// Plain-language band for a frame rate ("Smooth (60+)").
export function FpsBadge({ fps }: { fps: number }) {
  const t = fpsTier(fps);
  return <span className={`fps-badge ${t.tone}`}>{t.label}</span>;
}

// "Compare stores" link to the listing a price came from (opens in a new tab).
export function StoreLink({ link, name }: { link: ReturnType<ReturnType<typeof offerLinks>>; name: string }) {
  if (!link) return null;
  return (
    <> · <a className="store-link" href={link.url} target="_blank" rel="noopener noreferrer"
      title={`Compare store prices on ${link.site}`} aria-label={`Compare store prices for ${name} on ${link.site} (opens in a new tab)`}>
      Compare stores ↗
    </a></>
  );
}

// A sale price shows the regular price struck through, then the sale price in the sale color.
function PartPrice({ usd: price, sale }: { usd: number; sale: Discount | undefined }) {
  if (!sale) return <span className="part-price">{usd(price)}</span>;
  return (
    <span className="part-price">
      <span className="sr-only">Regular price </span>
      <s className="was-price">{usd(sale.regular_price_usd)}</s>{" "}
      <span className="sr-only">, sale price </span>
      <span className="sale-price">{usd(price)}</span>
    </span>
  );
}

function SaleNote({ usd: price, sale }: { usd: number; sale: Discount }) {
  const off = Math.round((sale.regular_price_usd - price) * 100) / 100;
  return (
    <span className="part-sale">
      {usd(off)} off{sale.promo_code && <> with code <code>{sale.promo_code}</code></>} · ends {date(sale.discount_ends)}
    </span>
  );
}
