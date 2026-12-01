import { mountPage } from "../../ui/Layout.tsx";
import { Questionnaire } from "./Questionnaire.tsx";
import "./questionnaire.css";

mountPage("survey", (
  <main className="page page-narrow">
    <div className="page-head">
      <h1>Find your build</h1>
      <p className="lead">A few questions. Your answers stay in this browser.</p>
    </div>
    <Questionnaire />
  </main>
));
