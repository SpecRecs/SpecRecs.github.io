// The About page's "How scores are weighted" tables (src/pages/about/scoring.ts) come from the engine config.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DEFAULT_ENGINE_CONFIG, type EngineConfig } from "../../src/recommendation/config.ts";
import { PURPOSE_ORDER, budgetRules, weightTable } from "../../src/pages/about/scoring.ts";

describe("About: how scores are weighted", () => {
  const rows = weightTable(DEFAULT_ENGINE_CONFIG);
  const row = (label: RegExp) => rows.find((r) => label.test(r.label))!;

  it("shows each purpose's weights as whole percents adding up to 100, with the main measure marked", () => {
    for (let i = 0; i < PURPOSE_ORDER.length; i++) {
      assert.equal(rows.reduce((t, r) => t + (r.cells[i]?.pct ?? 0), 0), 100, PURPOSE_ORDER[i]);
      assert.equal(rows.filter((r) => r.cells[i]?.main).length, 1, PURPOSE_ORDER[i]);
    }
    assert.equal(row(/frame rate/).cells[0]!.main, true, "gaming is judged on FPS");
    assert.equal(row(/single-thread/).cells[3]!.main, true, "general use on single-thread speed");
  });

  it("merges a purpose's secondary gaming term into the frame-rate row", () => {
    assert.deepEqual(row(/frame rate/).cells[3], { pct: 10, main: false });
  });

  it("leaves out factors nothing weighs (ray tracing has no data yet)", () => {
    assert.ok(!rows.some((r) => /Ray tracing/.test(r.label)));
    const withRt: EngineConfig = structuredClone(DEFAULT_ENGINE_CONFIG);
    withRt.workloads.gaming.weights.rt = 0.1;
    assert.ok(weightTable(withRt).some((r) => /Ray tracing/.test(r.label)), "comes back with the weight");
  });

  it("states the budget rules with the config's numbers", () => {
    const text = budgetRules(DEFAULT_ENGINE_CONFIG).map((r) => `${r.rule}: ${r.detail}`).join("\n");
    const c = DEFAULT_ENGINE_CONFIG;
    assert.match(text, new RegExp(`Below \\$${c.integrated_graphics.general!.card_from_budget_usd.toLocaleString("en-US")}`));
    assert.match(text, new RegExp(`within ${Math.round((1 - c.value_floor) * 100)}% of the fastest`));
    assert.match(text, new RegExp(`at least ${c.min_gain_pct}% faster`));
    assert.match(text, /Gaming: 2\.5% \(4%\)/);
  });
});
