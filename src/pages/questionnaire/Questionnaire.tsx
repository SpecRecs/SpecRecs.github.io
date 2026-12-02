import { useEffect, useMemo, useRef, useState } from "react";
import type { Snapshot } from "../../types/catalog.ts";
import type { UserRequest } from "../../types/request.ts";
import { loadSnapshot } from "../results/catalog.ts";
import { UpgradeSteps } from "../../ui/UpgradeSteps.tsx";
import { presetHint } from "../results/view.ts";
import { clean, furthestReachable, labelFor, stepError, visibleSteps, type Step } from "./flow.ts";
import { clearRequest, loadRequest, saveRequest } from "./store.ts";

// Where upgraders enter their current parts (new builds never go there), and where everyone ends up.
const MY_PC_PAGE = "build.html";
const RESULTS_PAGE = "results.html";

// survey.html?restart=1 starts a fresh search (the home page's "Start a new search").
function initialRequest(): UserRequest {
  if (new URLSearchParams(window.location.search).get("restart")) {
    clearRequest();
    window.history.replaceState(null, "", window.location.pathname);
    return {};
  }
  return loadRequest();
}

export function Questionnaire() {
  const [request, setRequest] = useState<UserRequest>(initialRequest);
  const steps = visibleSteps(request);
  const reviewIndex = steps.length - 1;
  // A returning user who already finished (e.g. "Edit answers" on the results page) lands on the review
  // step. Upgraders finish here, then enter their parts on the My PC page, which links to the results.
  const [index, setIndex] = useState(() => (request.completed_at ? reviewIndex : 0));
  const [showError, setShowError] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);

  const step = steps[Math.min(index, reviewIndex)];
  const error = stepError(step, request);

  // Focus the step heading when the step changes (not on first load, so the page starts at the top).
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    heading.current?.focus();
  }, [index]);

  function update(patch: Partial<UserRequest>) {
    const next = clean({ ...request, ...patch });
    delete next.completed_at;
    setRequest(next);
    saveRequest(next);
    setShowError(false);
  }

  function goTo(i: number) {
    setIndex(i);
    setShowError(false);
  }

  function next() {
    if (error) return setShowError(true);
    if (step.kind !== "review") return goTo(index + 1);
    const finished = { ...request, completed_at: new Date().toISOString() };
    saveRequest(finished);
    setRequest(finished);
    window.location.href = finished.mode === "upgrade" ? MY_PC_PAGE : RESULTS_PAGE;
  }

  return (
    <>
    <UpgradeSteps current={1} request={request} />
    <section className="panel">
      <StepBar steps={steps} request={request} index={index} goTo={goTo} />
      <p className="step-count">Step {index + 1} of {steps.length}</p>
      <h2 ref={heading} tabIndex={-1}>{step.title}</h2>

      {step.kind === "choice" && (
        <fieldset className="choices">
          <legend className="sr-only">{step.title}</legend>
          {step.choices.map((c) => (
            <label key={c.value} className={`choice${request[step.field] === c.value ? " selected" : ""}`}>
              <input
                type="radio"
                name={step.field}
                value={c.value}
                checked={request[step.field] === c.value}
                onChange={() => update({ [step.field]: c.value })}
              />
              <span className="choice-label">{c.label}</span>
              {c.hint && <span className="choice-hint">{c.hint}</span>}
            </label>
          ))}
        </fieldset>
      )}

      {step.kind === "budget" && <BudgetFields request={request} update={update} />}

      {step.kind === "review" && (
        <Summary steps={steps} request={request} onEdit={(i) => goTo(i)} />
      )}

      {showError && error && <p className="error" role="alert">{error}</p>}

      <div className="actions">
        {index > 0 && <button type="button" onClick={() => goTo(index - 1)}>Back</button>}
        <button type="button" className="primary" onClick={next}>
          {step.kind !== "review" ? "Next" : request.mode === "upgrade" ? "Next: enter your current parts" : "Finish"}
        </button>
      </div>
    </section>
    </>
  );
}

// The progress bar, one clickable chunk per step. Steps up to the first unanswered one can be opened
// directly (answered steps are filled in); later ones are disabled so no required answer is skipped.
function StepBar({ steps, request, index, goTo }: { steps: Step[]; request: UserRequest; index: number; goTo: (i: number) => void }) {
  const reachable = furthestReachable(steps, request);
  return (
    <nav aria-label="Survey steps">
      <ol className="step-bar">
        {steps.map((s, i) => {
          const done = s.kind === "review" ? request.completed_at != null : stepError(s, request) === "";
          const state = i === index ? "current" : done ? "done" : "todo";
          return (
            <li key={s.id} className={state}>
              <button
                type="button"
                disabled={i > reachable}
                aria-current={i === index ? "step" : undefined}
                aria-label={`Step ${i + 1}: ${s.title}${done && i !== index ? " (answered)" : ""}`}
                title={s.title}
                onClick={() => i !== index && goTo(i)}
              >
                <span className="step-chunk" aria-hidden="true" />
                <span className="step-name" aria-hidden="true">{s.short}</span>
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

function BudgetFields({ request, update }: { request: UserRequest; update: (p: Partial<UserRequest>) => void }) {
  // Number inputs report "" while empty; store that as "not answered".
  // The arrows step through min + n × step, so min stays 0 to keep them on round $50 amounts.
  // $0 is still rejected by stepError().
  const toUsd = (s: string) => (s === "" ? undefined : Number(s));
  return (
    <div className="budget">
      <BudgetPresets request={request} pick={(n) => update({ budget_max_usd: n })} />
      <label>
        Maximum budget (USD)
        <input
          type="number" inputMode="numeric" min={0} step={50} placeholder="e.g. 1500"
          value={request.budget_max_usd ?? ""}
          onChange={(e) => update({ budget_max_usd: toUsd(e.target.value) })}
        />
      </label>
      <label>
        Preferred spend (optional)
        <input
          type="number" inputMode="numeric" min={0} step={50} placeholder="e.g. 1200"
          value={request.budget_preferred_usd ?? ""}
          onChange={(e) => update({ budget_preferred_usd: toUsd(e.target.value) })}
        />
        <span className="field-hint">Where you'd like to land. We'll never go over your maximum.</span>
      </label>
    </div>
  );
}

// Common budgets as one-click choices. For new builds, each shows what it buys at today's prices
// (worked out by the engine from the published catalog), so people new to PC prices can pick sensibly.
const PRESETS = [1000, 1500, 2000, 5000];

function BudgetPresets({ request, pick }: { request: UserRequest; pick: (n: number) => void }) {
  const [catalog, setCatalog] = useState<Snapshot | null>(null);
  useEffect(() => { loadSnapshot().then(setCatalog, () => setCatalog(null)); }, []);
  const newBuild = request.mode !== "upgrade";
  // Hints depend on purpose and resolution (asked just before budget for gaming, so the tiles show FPS at
  // the visitor's own resolution; 1440p only stands in if it's somehow unanswered).
  const hints = useMemo(
    () => (catalog && newBuild ? PRESETS.map((b) => presetHint(request, catalog, b)) : []),
    [catalog, newBuild, request.purpose, request.resolution],
  );
  const gaming = request.purpose === "gaming" || request.purpose === "gaming_streaming";
  return (
    <div>
      <div className="presets" role="group" aria-label="Common budgets">
        {PRESETS.map((b, i) => (
          <button key={b} type="button" className={`preset${request.budget_max_usd === b ? " selected" : ""}`}
            aria-pressed={request.budget_max_usd === b} onClick={() => pick(b)}>
            <span className="preset-amount">${b.toLocaleString("en-US")}</span>
            {newBuild && <span className="preset-hint">{catalog ? (hints[i] ?? "Nothing fits yet") : "…"}</span>}
          </button>
        ))}
      </div>
      {newBuild && gaming && (
        <p className="field-hint presets-note">
          Estimated average frame rate in demanding AAA games, like Cyberpunk 2077 and Starfield, at high settings.
        </p>
      )}
    </div>
  );
}

function Summary({ steps, request, onEdit }: { steps: Step[]; request: UserRequest; onEdit?: (i: number) => void }) {
  return (
    <dl className="summary-list">
      {steps.map((s, i) => s.kind !== "review" && (
        <div key={s.id} className="summary-row">
          <dt>{s.title}</dt>
          <dd>
            {labelFor(s, request)}
            {onEdit && <button type="button" onClick={() => onEdit(i)} aria-label={`Edit: ${s.title}`}>Edit</button>}
          </dd>
        </div>
      ))}
    </dl>
  );
}
