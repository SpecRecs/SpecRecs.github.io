// The first-visit notice (src/ui/WelcomeNotice.tsx, storage in src/ui/notice.ts): shown until dismissed, remembered per browser.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { markNoticeSeen, noticeSeen } from "../../src/ui/notice.ts";

describe("first-visit notice", () => {
  it("shows until dismissed, then stays dismissed", () => {
    const store = new Map<string, string>();
    globalThis.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) } as Storage;
    assert.equal(noticeSeen(), false);
    markNoticeSeen();
    assert.equal(noticeSeen(), true);
  });

  it("still works when the browser blocks storage (it just shows again)", () => {
    globalThis.localStorage = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); } } as unknown as Storage;
    assert.doesNotThrow(markNoticeSeen);
    assert.equal(noticeSeen(), false);
  });
});
