import { mountPage } from "../../ui/Layout.tsx";
import { clearRequest, loadRequest, saveRequest } from "../questionnaire/store.ts";
import { Results } from "./Results.tsx";
import "./results.css";

const request = loadRequest();

mountPage("results", request.completed_at ? (
  <main className="page">
    <Results
      request={request}
      onStartOver={() => { clearRequest(); window.location.href = "survey.html"; }}
      onEditAnswers={() => { window.location.href = "survey.html"; }}
      onChangeBudget={(budget) => {
        const next = { ...request, budget_max_usd: budget };
        if (next.budget_preferred_usd !== undefined && next.budget_preferred_usd > budget) delete next.budget_preferred_usd;
        saveRequest(next);
        window.location.reload();
      }}
    />
  </main>
) : (
  <main className="page page-narrow">
    <h1>No recommendations yet</h1>
    <p className="panel lead">
      Answer a few questions first and we'll put together three builds that fit your budget.
    </p>
    <div className="actions"><a className="button primary large" href="survey.html">Start</a></div>
  </main>
));
