// "How scores are weighted" on the About page: the best-fit weights and the budget rules, from config.
import { DEFAULT_ENGINE_CONFIG } from "../../recommendation/config.ts";
import { PURPOSE_NAME, PURPOSE_ORDER, budgetRules, weightTable } from "./scoring.ts";

// Column headers on narrow screens (the full name stays for screen readers).
const PURPOSE_SHORT = { gaming: "Gaming", gaming_streaming: "Stream", productivity: "Work", general: "General" } as const;

export function ScoreTables() {
  const weights = weightTable(DEFAULT_ENGINE_CONFIG);
  const rules = budgetRules(DEFAULT_ENGINE_CONFIG);
  return (
    <details className="score-tables">
      <summary>How scores are weighted</summary>
      <p>
        <em>Best fit</em> adds up the factors below. Each one is scored against the best of the builds that fit
        your budget (the best gets full marks), then weighted by its share. <em>Best value</em> is performance per
        dollar, and <em>top performance</em> is simply the fastest, with the other factors only breaking ties.
      </p>
      <div className="table-scroll">
        <table>
          <caption>Share of the best-fit score (main measure in bold)</caption>
          <thead>
            <tr><th scope="col">Factor</th>{PURPOSE_ORDER.map((p) => (
              <th scope="col" key={p}><span className="long">{PURPOSE_NAME[p]}</span><span className="short" aria-hidden="true">{PURPOSE_SHORT[p]}</span></th>
            ))}</tr>
          </thead>
          <tbody>
            {weights.map((row) => (
              <tr key={row.label}>
                <th scope="row">{row.label}</th>
                {row.cells.map((c, i) => (
                  <td key={i} className="num">{c ? (c.main ? <strong>{c.pct}%</strong> : `${c.pct}%`) : "–"}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p>Budget rules decide which parts a build gets before it's scored:</p>
      <div className="table-scroll">
        <table className="rules">
          <tbody>
            {rules.map((r) => (
              <tr key={r.rule}><th scope="row">{r.rule}</th><td>{r.detail}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}
