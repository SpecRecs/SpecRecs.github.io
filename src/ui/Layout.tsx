// The site header and footer every page shares, and the shell each React page renders into.
// Links are root-relative so they also work on 404.html, which GitHub Pages serves at any missing path.
import { StrictMode, useEffect, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { date } from "../explanations/index.ts";
import { loadSaved } from "../saved/store.ts";
import type { Manifest } from "../types/catalog.ts";
import { currentTheme, setTheme, type Theme } from "./theme.ts";
import "../styles/base.css";

export type PageId = "home" | "survey" | "results" | "mypc" | "saved" | "about" | "notfound";

const NAV: { id: PageId | "start"; label: string; href: string }[] = [
  { id: "start", label: "Get recommendations", href: "/survey.html" },
  { id: "mypc", label: "My PC", href: "/build.html" },
  { id: "saved", label: "Saved", href: "/saved.html" },
  { id: "about", label: "About", href: "/about.html" },
];

export function SiteHeader({ page }: { page: PageId }) {
  const saved = useSavedCount();
  const [theme, setThemeState] = useState<Theme>(() => currentTheme());
  const toggle = () => {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    setThemeState(next);
  };
  const isCurrent = (id: PageId | "start") => id === page || (id === "start" && (page === "survey" || page === "results"));
  return (
    <header className="site-header">
      <a className="skip-link" href="#main">Skip to content</a>
      <div className="site-header-inner">
        <a className="brand" href="/" aria-label="SpecRecs home" aria-current={page === "home" ? "page" : undefined}>
          <img src="/favicon-32x32.png" srcSet="/favicon-32x32.png 1x, /android-chrome-192x192.png 4x" alt="" width={28} height={28} />
          <span className="wordmark">SpecRecs</span>
        </a>
        <nav className="site-nav" aria-label="Main">
          {NAV.map((n) => (
            <a key={n.id} href={n.href} aria-current={isCurrent(n.id) ? "page" : undefined}>
              {n.label}
              {n.id === "saved" && saved > 0 && <span className="nav-count" aria-label={`${saved} saved`}>{saved}</span>}
            </a>
          ))}
          <button type="button" className="theme-toggle" onClick={toggle}
            aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} theme`} title={`Switch to ${theme === "dark" ? "light" : "dark"} theme`}>
            {theme === "dark" ? "☀" : "☾"}
          </button>
        </nav>
      </div>
    </header>
  );
}

function useSavedCount() {
  const [n, setN] = useState(() => loadSaved().length);
  useEffect(() => {
    const update = () => setN(loadSaved().length);
    window.addEventListener("specrecs:saved", update);
    window.addEventListener("storage", update); // another tab
    return () => {
      window.removeEventListener("specrecs:saved", update);
      window.removeEventListener("storage", update);
    };
  }, []);
  return n;
}

let manifestRequest: Promise<Manifest | null> | undefined;
// The published catalog's manifest: when parts and prices were last updated. Optional.
export function loadManifest(): Promise<Manifest | null> {
  manifestRequest ??= fetch("/data/catalog/manifest.json")
    .then((r) => (r.ok ? (r.json() as Promise<Manifest>) : null))
    .catch(() => null);
  return manifestRequest;
}

export function SiteFooter() {
  const [manifest, setManifest] = useState<Manifest | null>(null);
  useEffect(() => { void loadManifest().then(setManifest); }, []);
  return (
    <footer className="site-footer">
      <div className="site-footer-inner">
        <p style={{ margin: 0 }}>
          {manifest ? <>Parts and prices updated {date(manifest.built_at)}. </> : null}
          Prices are from US retailers and change often; check the store before buying.
        </p>
        <nav aria-label="Footer">
          <a href="/about.html">About</a>
          <a href="/about.html#sources">Data sources</a>
          <a href="https://github.com/SpecRecs/SpecRecs.github.io" target="_blank" rel="noopener">GitHub</a>
        </nav>
      </div>
    </footer>
  );
}

export function Shell({ page, children }: { page: PageId; children: ReactNode }) {
  return (
    <>
      <SiteHeader page={page} />
      <div id="main">{children}</div>
      <SiteFooter />
    </>
  );
}

// Mounts a page: the shell plus its content, into #root.
export function mountPage(page: PageId, content: ReactNode) {
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <Shell page={page}>{content}</Shell>
    </StrictMode>,
  );
}

// For build.html, whose content isn't React: the header and footer only, into their placeholders.
export function mountChrome(page: PageId) {
  const header = document.getElementById("site-header");
  const footer = document.getElementById("site-footer");
  if (header) createRoot(header).render(<StrictMode><SiteHeader page={page} /></StrictMode>);
  if (footer) createRoot(footer).render(<StrictMode><SiteFooter /></StrictMode>);
}
