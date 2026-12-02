// The My PC page: search for (or enter) the parts in the user's current PC. Saved in this browser
// (src/build/store.ts) for the results page's upgrade recommendations. Searching and the data sources
// live in src/build/ (search.ts, sources.ts); this file is only the UI.
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { buildIssues, searchFilter } from "../../build/compat.ts";
import { isAbort, isDatasetLoaded, runSearch } from "../../build/search.ts";
import { SOURCES } from "../../build/sources.ts";
import { loadBuild, saveBuild } from "../../build/store.ts";
import type { Build, Part, Perf, Source } from "../../build/types.ts";
import type { Catalog } from "../../types/catalog.ts";
import { UpgradeSteps } from "../../ui/UpgradeSteps.tsx";
import { loadRequest } from "../questionnaire/store.ts";
import { loadSnapshot } from "../results/catalog.ts";
import { hasPerformanceData } from "../results/current.ts";

const ENTRIES = Object.entries(SOURCES) as [string, Source][];

export function MyPc() {
  const [build, setBuild] = useState<Build>(loadBuild);
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  useEffect(() => { loadSnapshot().then(setCatalog, () => setCatalog(null)); }, []);
  const request = loadRequest();

  const setParts = (key: string, parts: Part[]) => {
    const next = { ...build, [key]: parts };
    setBuild(next);
    saveBuild(next);
  };

  return (
    <main className="page mypc">
      <UpgradeSteps current={2} request={request} />
      <div className="page-head">
        <h1>My PC</h1>
        <p className="lead">Tell us what's in your PC, so upgrade recommendations build on what you have.</p>
        <ul className="summary" aria-label="Parts added">
          {ENTRIES.map(([key, src]) => {
            const n = (build[key] ?? []).length;
            return <li key={key} className={`chip${n ? " done" : ""}`}>{src.label}{n ? ` ✓${n > 1 ? ` ×${n}` : ""}` : ""}</li>;
          })}
        </ul>
      </div>

      {buildIssues(build).length > 0 && (
        <div className="build-issues" role="status">
          {buildIssues(build).map((issue) => <p key={issue}>⚠ {issue}</p>)}
        </div>
      )}

      <div className="mypc-grid">
        {ENTRIES.map(([key, src]) => (
          <PartCard key={key} id={key} src={src} parts={build[key] ?? []} catalog={catalog} build={build}
            onChange={(parts) => setParts(key, parts)} />
        ))}
      </div>

      <nav className="next">
        <a className="button primary large" href="results.html">See recommendations</a>
      </nav>
    </main>
  );
}

function PartCard({ id, src, parts, catalog, build, onChange }: {
  id: string; src: Source; parts: Part[]; catalog: Catalog | null; build: Build; onChange: (parts: Part[]) => void;
}) {
  const add = (part: Part) => onChange(src.multiple ? [...parts, part] : [part]);
  const list = (
    <div className="parts">
      {parts.map((p, i) => (
        <PartView key={`${p.name}-${i}`} id={id} part={p} catalog={catalog} onRemove={() => onChange(parts.filter((_, j) => j !== i))} />
      ))}
    </div>
  );
  if (src.kind === "manual") {
    return (
      <section className="card">
        <h2>{src.label}</h2>
        <p className="hint">Not in a parts database yet. Enter manually.</p>
        <ManualForm src={src} onAdd={add} />
        {list}
      </section>
    );
  }
  return (
    <section className="card">
      <h2>{src.label}</h2>
      <Search src={src} onPick={add} filterKey={searchFilterKey(id, build)} filter={() => searchFilter(id, build)} />
      {list}
      {src.multiple && <p className="hint">Search again to add more drives.</p>}
      {src.fields && (
        <details className="fallback">
          <summary>Can't find it? Enter manually</summary>
          <ManualForm src={src} onAdd={add} />
        </details>
      )}
    </section>
  );
}

// What the fit filter depends on (the other parts' names), so a search reruns when one changes.
const searchFilterKey = (id: string, build: Build) =>
  ["cpu", "motherboard", "ram"].filter((k) => k !== id).map((k) => build[k]?.[0]?.name ?? "").join("|");

// Search as you type (debounced; a newer query cancels the one in flight). Results are narrowed to parts
// that fit the ones already entered (compat.ts searchFilter).
function Search({ src, onPick, filter, filterKey }: { src: Source; onPick: (p: Part) => void; filter: () => ReturnType<typeof searchFilter>; filterKey: string }) {
  const [query, setQuery] = useState("");
  const [state, setState] = useState<{ parts: Part[]; note: string }>({ parts: [], note: "" });
  const controller = useRef<AbortController | undefined>(undefined);
  const hasFallback = src.kind === "tpu" && !!src.fallback;

  useEffect(() => {
    const q = query.trim();
    controller.current?.abort();
    if (q.length < 2) { setState({ parts: [], note: "" }); return; }
    const timer = setTimeout(async () => {
      const current = (controller.current = new AbortController());
      setState({ parts: [], note: src.kind === "dataset" && !isDatasetLoaded(src.file) ? "Loading parts…" : "Searching…" });
      try {
        const { parts, more, freeTierOnly } = await runSearch(src, q, current.signal, filter());
        if (current.signal.aborted) return;
        if (!parts.length) {
          setState({ parts: [], note: freeTierOnly && !hasFallback ? "No matches in the free dataset." : `No matches. ${more}`.trim() });
        } else {
          setState({ parts, note: more });
        }
      } catch (err) {
        if (isAbort(err)) return;
        setState({ parts: [], note: src.kind === "dataset" ? "Couldn't load the parts list. Try again." : "Couldn't reach TechPowerUp. Check your connection and try again." });
      }
    }, src.kind === "dataset" ? 150 : 300);
    return () => clearTimeout(timer);
  }, [query, src, hasFallback, filterKey]); // filter() reads the build; filterKey tracks it

  const pick = (p: Part) => {
    onPick(p);
    setQuery("");
    setState({ parts: [], note: "" });
  };
  const onKey = (p: Part) => (e: KeyboardEvent) => { if (e.key === "Enter") pick(p); };
  const open = state.parts.length > 0 || state.note !== "";

  return (
    <div className="search">
      <input type="text" value={query} onChange={(e) => setQuery(e.target.value)} autoComplete="off"
        placeholder={`Search ${src.label} (e.g. ${src.example})`} aria-label={`Search ${src.label}`} />
      {open && (
        <ul className="results" role="listbox" aria-label={`${src.label} matches`}>
          {state.parts.map((p, i) => (
            <li key={`${p.name}-${i}`} tabIndex={0} role="option" aria-selected={false} onClick={() => pick(p)} onKeyDown={onKey(p)}>
              {p.name}
              <small>{[p.subtitle, hasFallback && p.source].filter(Boolean).join(" · ")}</small>
            </li>
          ))}
          {state.note && <li className="note" role="presentation">{state.note}</li>}
        </ul>
      )}
    </div>
  );
}

function ManualForm({ src, onAdd }: { src: Source; onAdd: (p: Part) => void }) {
  const { fields = [], summarize } = src;
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const values = Object.fromEntries(new FormData(form)) as Record<string, string>;
    if (!summarize || !Object.values(values).some(Boolean)) return;
    onAdd(summarize(values));
    form.reset();
  };
  return (
    <form className="manual" onSubmit={submit}>
      {fields.map((f) => (
        <label key={f.key}>
          {f.label}
          {f.options
            ? <select name={f.key} defaultValue=""><option value="">—</option>{f.options.map((o) => <option key={o} value={o}>{o}</option>)}</select>
            : <input name={f.key} type={f.type ?? "text"} />}
        </label>
      ))}
      <button type="submit" className="primary">Save</button>
    </form>
  );
}

function PartView({ id, part, catalog, onRemove }: { id: string; part: Part; catalog: Catalog | null; onRemove: () => void }) {
  const rows = part.specs.filter(([, v]) => v != null && v !== "" && v !== false);
  const credits = [part.source && `Specs: ${part.source}`, part.bench && "Score: Blender Open Data"].filter(Boolean);
  return (
    <div className="part">
      <div className="part-head">
        <div>
          {part.url
            ? <a className="part-name" href={part.url} target="_blank" rel="noopener" style={{ color: "inherit" }}>{part.name}</a>
            : <div className="part-name">{part.name}</div>}
          {part.subtitle && <div className="part-sub">{part.subtitle}</div>}
        </div>
        <button type="button" aria-label={`Remove ${part.name}`} onClick={onRemove}>Remove</button>
      </div>
      <DataBadge id={id} part={part} catalog={catalog} />
      {[part.perf, part.bench].filter((p): p is Perf => !!p).map((p) => <PerfBar key={p.label} perf={p} />)}
      {rows.length > 0 && (
        <dl className="specs">
          {rows.flatMap(([k, v]) => [<dt key={`t-${k}`}>{k}</dt>, <dd key={`d-${k}`}>{String(v)}</dd>])}
        </dl>
      )}
      {credits.length > 0 && <div className="part-src">{credits.join(" · ")}</div>}
    </div>
  );
}

// Whether upgrade recommendations can compare against this CPU or GPU.
function DataBadge({ id, part, catalog }: { id: string; part: Part; catalog: Catalog | null }) {
  if (!catalog) return null;
  const scored = hasPerformanceData(id, part, catalog);
  if (scored === null) return null;
  return scored
    ? <p className="data-badge ok">✓ Performance data: upgrades can be compared against it</p>
    : <p className="data-badge none" title="We can match its socket and specs, but have no benchmark data for it, so upgrade gains can't be estimated.">
        Recognized, but no performance data: upgrade gains can't be estimated
      </p>;
}

function PerfBar({ perf }: { perf: Perf }) {
  return (
    <div className="perf">
      {perf.label}: {Number(perf.value).toLocaleString()}{perf.note ? ` (${perf.note})` : ""}
      <div className="perf-bar" title={perf.scale}>
        <div style={{ width: `${Math.min(100, (perf.value / perf.max) * 100)}%` }} />
      </div>
    </div>
  );
}
