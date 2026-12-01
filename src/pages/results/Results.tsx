import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { loadBuild } from "../../build/store.ts";
import { date, pct, usd } from "../../explanations/index.ts";
import { DEFAULT_ENGINE_CONFIG, explain, explainWarning, recommend } from "../../recommendation/index.ts";
import type { Snapshot } from "../../types/catalog.ts";
import type { Recommendation } from "../../types/recommendation.ts";
import type { UserRequest } from "../../types/request.ts";
import { loadSnapshot } from "./catalog.ts";
import { matchCurrent } from "./current.ts";
import { CATEGORY_LABEL, COMPONENT_LABEL, RESOLUTION_LABEL, discounts, emptyMessage, isGaming, partNames, type Discount } from "./view.ts";

const MY_PC_PAGE = "build.html";

interface Props {
  request: UserRequest;
  onEditAnswers: () => void;
  onStartOver: () => void;
}

export function Results({ request, onEditAnswers, onStartOver }: Props) {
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
  const actions = (
    <div className="actions">
      <button type="button" onClick={onStartOver}>Start over</button>
      {upgrade && <a className="button" href={MY_PC_PAGE}>Edit current parts</a>}
      <button type="button" onClick={onEditAnswers}>Edit answers</button>
    </div>
  );

  if (!snapshot) {
    return (
      <section className="recs-page">
        <h2 ref={heading} tabIndex={-1}>{title}</h2>
        {error ? (
          <div className="panel lead" role="alert">
            <p>We couldn't load the parts catalog. Check your connection and try again.</p>
            <button type="button" onClick={() => setAttempt((n) => n + 1)}>Try again</button>
          </div>
        ) : <p className="panel lead" aria-live="polite">Finding builds…</p>}
        {actions}
      </section>
    );
  }
  return <Picks snapshot={snapshot} request={request} title={title} heading={heading} actions={actions} />;
}

function Picks({ snapshot, request, title, heading, actions }: {
  snapshot: Snapshot; request: UserRequest; title: string; heading: RefObject<HTMLHeadingElement | null>; actions: ReactNode;
}) {
  const upgrade = request.mode === "upgrade";
  const current = useMemo(() => (upgrade ? matchCurrent(loadBuild(), snapshot) : null), [upgrade, snapshot]);
  const recs = useMemo(
    () => recommend(current ? { ...request, current_system: current.system } : request, snapshot),
    [request, current, snapshot],
  );
  const nameOf = useMemo(() => partNames(snapshot), [snapshot]);
  const saleOf = useMemo(() => discounts(snapshot.prices), [snapshot]);
  const checked = snapshot.prices.reduce((latest, p) => (p.last_checked > latest ? p.last_checked : latest), "");

  return (
    <section className="recs-page">
      <h2 ref={heading} tabIndex={-1}>{title}</h2>
      <p className="notice">
        Prices were checked by hand at US retailers on {date(checked)} and may have changed. Check the store before buying.
      </p>
      {current && <CurrentParts matched={current.matched} unmatched={current.unmatched} />}

      {recs.length === 0
        ? <p className="panel lead">{emptyMessage(request, DEFAULT_ENGINE_CONFIG)}</p>
        : (
          <div className="recs">
            {recs.map((r) => <Card key={r.parts.map((p) => p.part_id).join("|")} rec={r} request={request} nameOf={nameOf} saleOf={saleOf} />)}
          </div>
        )}

      {actions}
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
        <p>Not in our catalog yet: {unmatched.join(", ")}. We assume they work and list what to check.</p>
      )}
    </div>
  );
}

function Card({ rec, request, nameOf, saleOf }: {
  rec: Recommendation; request: UserRequest; nameOf: (id: string) => string; saleOf: ReturnType<typeof discounts>;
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
        <p className="rec-perf">
          About {gaming.fps} FPS at {RESOLUTION_LABEL[gaming.resolution]}
          <span className="muted"> · limited by the {gaming.limited_by.toUpperCase()}</span>
        </p>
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
    </article>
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
