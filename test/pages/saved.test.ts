// Saved builds and share links (src/saved/store.ts).
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fixtureCatalog } from "../../fixtures/catalog.ts";
import { newBuild1080p } from "../../fixtures/requests.ts";
import { partNames } from "../../src/pages/results/view.ts";
import { recommend } from "../../src/recommendation/index.ts";
import { addSaved, buildKey, decodeShare, encodeShare, loadSaved, partsListText, removeSaved, shareUrl, toSaved } from "../../src/saved/store.ts";

const memoryStore = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
};

const recs = recommend({ mode: "new", purpose: "gaming", budget_max_usd: 2500, resolution: "4k" }, fixtureCatalog);
assert.ok(recs.length >= 2, "the fixture gives several builds at this budget");
const nameOf = partNames(fixtureCatalog);
const build = (i = 0) => toSaved(recs[i], newBuild1080p, nameOf, "2026-12-01T12:00:00.000Z");

describe("saved builds", () => {
  it("snapshots a recommendation with part names and prices", () => {
    const b = build();
    assert.equal(b.key, buildKey(recs[0]));
    assert.equal(b.total_usd, recs[0].total_cost_usd);
    assert.equal(b.fps, recs[0].perf_estimate.gaming?.fps ?? null);
    assert.ok(b.parts.every((p) => p.name && p.name !== p.part_id), "names resolved");
  });

  it("adds newest first, replaces a re-saved build, and removes by key", () => {
    const store = memoryStore();
    addSaved(build(0), store);
    addSaved(build(1), store);
    assert.deepEqual(loadSaved(store).map((b) => b.key), [build(1).key, build(0).key]);
    addSaved({ ...build(0), saved_at: "2026-12-02T00:00:00.000Z" }, store);
    assert.deepEqual(loadSaved(store).map((b) => [b.key, b.saved_at.slice(0, 10)]), [[build(0).key, "2026-12-02"], [build(1).key, "2026-12-01"]]);
    removeSaved(build(0).key, store);
    assert.deepEqual(loadSaved(store).map((b) => b.key), [build(1).key]);
  });

  it("ignores corrupt or foreign storage", () => {
    const store = memoryStore();
    store.setItem("specrecs.saved.v1", "not json");
    assert.deepEqual(loadSaved(store), []);
    store.setItem("specrecs.saved.v1", JSON.stringify([{ key: 1 }, build()]));
    assert.equal(loadSaved(store).length, 1);
  });
});

describe("parts list text", () => {
  it("lists every part with its price, the total and the link, ready to paste", () => {
    const b = build();
    const text = partsListText(b, "https://specrecs.github.io/saved.html#share=x");
    const lines = text.split("\n");
    assert.match(lines[0], /^SpecRecs build: New build · Gaming · 4K$/);
    assert.match(lines[1], /^About \d+ FPS at 4K$/);
    assert.equal(lines.filter((l) => l.startsWith("- ")).length, b.parts.length);
    assert.ok(lines.some((l) => /^- GPU: .+: \$[\d,]+(\.\d\d)? \(.+\)$/.test(l)));
    assert.match(text, /\nTotal: \$[\d,.]+ \(prices checked 2026-12-01\)\nLink: https:\/\/specrecs\.github\.io\/saved\.html#share=x$/);
    assert.ok(!partsListText(b).includes("Link:"), "no link line without a link");
  });
});

describe("share links", () => {
  it("round-trips a build through a URL-safe token", () => {
    const b = build();
    const token = encodeShare(b);
    assert.match(token, /^[A-Za-z0-9_-]+$/);
    assert.deepEqual(decodeShare(token), b);
    assert.ok(shareUrl(b, "https://specrecs.github.io").startsWith("https://specrecs.github.io/saved.html#share="));
  });

  it("keeps non-ASCII text intact", () => {
    const b = { ...build(), parts: build().parts.map((p, i) => (i === 0 ? { ...p, name: "Kühler – “Test”" } : p)) };
    assert.equal(decodeShare(encodeShare(b))!.parts[0].name, "Kühler – “Test”");
  });

  it("rejects tampered or malformed tokens", () => {
    assert.equal(decodeShare("!!!"), null);
    assert.equal(decodeShare(Buffer.from(JSON.stringify({ key: "x" })).toString("base64url")), null);
    const bad = { ...build(), total_usd: "free" };
    assert.equal(decodeShare(Buffer.from(JSON.stringify(bad)).toString("base64url")), null);
  });
});
