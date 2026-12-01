// The upgrade path spans three pages: the survey, My PC, then the results. This shows where the user is
// in it, and lets them go back. Only shown when the survey's answer is "Upgrade my PC".
import type { UserRequest } from "../types/request.ts";

const STEPS = [
  { n: 1, label: "Your answers", href: "/survey.html" },
  { n: 2, label: "Your PC", href: "/build.html" },
  { n: 3, label: "Upgrade options", href: "/results.html" },
] as const;

export function UpgradeSteps({ current, request }: { current: 1 | 2 | 3; request: UserRequest }) {
  if (request.mode !== "upgrade") return null;
  const finished = !!request.completed_at; // results need finished answers
  return (
    <nav className="upgrade-steps" aria-label="Upgrade steps">
      <ol>
        {STEPS.map((s) => {
          const state = s.n === current ? "current" : s.n < current ? "done" : "todo";
          const reachable = s.n !== current && (s.n < current || finished);
          const body = (
            <>
              <span className="step-dot" aria-hidden="true">{state === "done" ? "✓" : s.n}</span>
              <span>{s.label}</span>
            </>
          );
          return (
            <li key={s.n} className={state} aria-current={state === "current" ? "step" : undefined}>
              {reachable ? <a href={s.href}>{body}</a> : <span className="step-body">{body}</span>}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
