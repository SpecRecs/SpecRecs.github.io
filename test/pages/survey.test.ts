// The survey's step rules: which steps show, and how far the clickable progress bar lets you jump.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { clean, furthestReachable, visibleSteps } from "../../src/pages/questionnaire/flow.ts";
import type { UserRequest } from "../../src/types/request.ts";

const ids = (r: UserRequest) => visibleSteps(r).map((s) => s.id);
const reach = (r: UserRequest) => ids(r)[furthestReachable(visibleSteps(r), r)];

describe("survey progress bar", () => {
  it("lets a new user open only the first step", () => assert.equal(reach({}), "mode"));

  it("reaches as far as the first unanswered step, never past it", () => {
    assert.equal(reach({ mode: "new", purpose: "gaming" }), "budget");
    assert.equal(reach({ mode: "new", purpose: "gaming", budget_max_usd: 1500 }), "resolution");
    // An answer later on doesn't open steps past a missing one.
    assert.equal(reach({ mode: "new", purpose: "gaming", size_pref: "none", style_pref: "none" }), "budget");
    assert.equal(reach({ mode: "new", purpose: "gaming", budget_max_usd: 0 }), "budget", "an invalid budget counts as missing");
  });

  it("opens the review once everything is answered", () => {
    const all: UserRequest = { mode: "new", purpose: "gaming", budget_max_usd: 1500, resolution: "1440p", size_pref: "none", style_pref: "none" };
    assert.equal(reach(all), "review");
    // Without gaming there's no resolution step to answer.
    assert.equal(reach({ ...all, purpose: "general", resolution: undefined }), "review");
    assert.ok(!ids({ purpose: "general" }).includes("resolution"));
  });

  it("offers four style choices, and reads old \"clean\" and \"value\" answers as Minimal and price-to-performance", () => {
    const style = visibleSteps({}).find((s) => s.id === "style")!;
    assert.ok(style.kind === "choice");
    assert.deepEqual(style.choices.map((c) => [c.value, c.label]), [["rgb", "RGB"], ["showcase", "Showcase"], ["minimal", "Minimal"], ["none", "Maximum price-to-performance"]]);
    assert.equal(clean({ style_pref: "clean" as never }).style_pref, "minimal");
    assert.equal(clean({ style_pref: "value" }).style_pref, "none");
  });

  it("gives every step a short name for the bar", () => {
    for (const s of visibleSteps({ purpose: "gaming" })) assert.ok(s.short && s.short.length <= 10, s.id);
  });
});
