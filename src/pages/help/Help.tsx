// The help page: the "Get personalized help" form on its own, for visitors who haven't run the survey
// (the first-visit notice links here). The results page has the same form with the builds attached.
import { HelpPanel } from "../results/HelpPanel.tsx";

export function Help() {
  return (
    <main className="page page-narrow help-page">
      <h1 id="help-title">Get personalized help</h1>
      <p className="help-lede">
        Not sure what to buy, or want a second opinion on a build? Send a message and we'll get back to you. Already
        have recommendations? Use <strong>Get personalized help</strong> under them on the{" "}
        <a href="/results.html">results page</a> to include your answers and builds.
      </p>
      <HelpPanel standalone />
    </main>
  );
}
