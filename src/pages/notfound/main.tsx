// 404.html: GitHub Pages serves it for any address that doesn't exist.
import { mountPage } from "../../ui/Layout.tsx";

mountPage("notfound", (
  <main className="page page-narrow" style={{ textAlign: "center", paddingTop: 64 }}>
    <img src="/android-chrome-192x192.png" alt="" width={72} height={72} style={{ borderRadius: 16 }} />
    <h1 style={{ marginTop: 16 }}>Page not found</h1>
    <p className="lead">This page doesn't exist. It may have moved, or the link may be mistyped.</p>
    <div className="actions center">
      <a className="button primary large" href="/">Go to the home page</a>
      <a className="button large" href="/survey.html">Get recommendations</a>
    </div>
  </main>
));
