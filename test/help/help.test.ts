// "Get personalized help": the request the results page builds (src/help/) and the relay that forwards it
// to Discord (worker/help-relay/).
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fixtureCatalog } from "../../fixtures/catalog.ts";
import { newBuild1080p } from "../../fixtures/requests.ts";
import { helpFormError, helpRequest, type HelpForm } from "../../src/help/request.ts";
import { partNames } from "../../src/pages/results/view.ts";
import { recommend } from "../../src/recommendation/index.ts";
import relay, { buildsFile, discordBody, LIMITS, rateLimited, summary, validate, type Env } from "../../worker/help-relay/src/index.ts";

const form: HelpForm = { contactMethod: "email", contact: "paul@example.com", message: "Is the best value build enough for 1440p?", includeBuilds: true, website: "" };
const request = { ...newBuild1080p, budget_max_usd: 1500 };
const recs = recommend(request, fixtureCatalog);
const nameOf = partNames(fixtureCatalog);
const make = (f: Partial<HelpForm> = {}) => helpRequest({ ...form, ...f }, request, recs, [], nameOf, "https://specrecs.github.io", "2026-12-01T00:00:00Z");

describe("help form (site)", () => {
  it("asks for a way to reply and a message", () => {
    assert.match(helpFormError({ ...form, contact: " " }), /Add your email address/);
    assert.match(helpFormError({ ...form, contactMethod: "phone", contact: "" }), /Add your phone number/);
    assert.match(helpFormError({ ...form, message: "" }), /what you'd like help with/);
    assert.match(helpFormError({ ...form, message: "x".repeat(2001) }), /under 2000/);
    assert.equal(helpFormError(form), "");
  });

  it("sends the answers and every build with a link, unless the visitor opts out", () => {
    const req = make();
    assert.deepEqual(req.answers.slice(0, 2), ["New build", "Gaming"]);
    assert.equal(req.builds.length, recs.length);
    for (const b of req.builds) {
      assert.match(b.link, /^https:\/\/specrecs\.github\.io\/saved\.html#share=/);
      assert.ok(b.parts.some((p) => p.startsWith("GPU: ")));
    }
    assert.deepEqual(make({ includeBuilds: false }).builds, []);
    assert.deepEqual(req.current_parts, [], "current parts are for upgrades only");
  });

  it("is accepted by the relay as is", () => assert.equal(validate(JSON.parse(JSON.stringify(make()))).ok, true));

  it("lets the visitor choose how we reply, and checks the value fits the choice", () => {
    assert.equal(make().contact, "Email: paul@example.com");
    assert.equal(make({ contactMethod: "phone", contact: " (555) 123-4567 " }).contact, "Phone: (555) 123-4567");
    assert.equal(make({ contactMethod: "discord", contact: "paul_l" }).contact, "Discord: paul_l");
    assert.match(helpFormError({ ...form, contact: "paul@" }), /email address doesn't look right/);
    assert.match(helpFormError({ ...form, contactMethod: "phone", contact: "12345" }), /phone number doesn't look right/);
    assert.match(helpFormError({ ...form, contactMethod: "phone", contact: "call me maybe" }), /phone number doesn't look right/);
    assert.equal(helpFormError({ ...form, contactMethod: "phone", contact: "+1 (555) 123-4567" }), "");
    assert.match(helpFormError({ ...form, contactMethod: "discord", contact: "paul l" }), /don't have spaces/);
    assert.equal(helpFormError({ ...form, contactMethod: "other", contact: "Reddit u/paul" }), "");
    // The longest typed contact still fits the relay's 200 characters with its label in front.
    assert.equal(validate(JSON.parse(JSON.stringify(make({ contactMethod: "other", contact: "x".repeat(150) })))).ok, true);
  });

  it("sends just the message from the help page, where there are no answers or builds", () => {
    const req = helpRequest(form, null, [], [], nameOf, "https://specrecs.github.io");
    assert.deepEqual([req.answers, req.current_parts, req.builds], [[], [], []]);
    assert.equal(req.page, "https://specrecs.github.io/help.html");
    assert.equal(validate(JSON.parse(JSON.stringify(req))).ok, true);
    assert.match(summary(req), /\*\*Answers:\*\* none[\s\S]*No builds included\./);
  });
});

describe("help relay (worker)", () => {
  const env: Env = { ALLOWED_ORIGINS: "https://specrecs.github.io", DISCORD_WEBHOOK_URL: "https://discord.test/webhook" };
  const post = (body: unknown, origin = "https://specrecs.github.io") =>
    new Request("https://relay.test/", { method: "POST", headers: { Origin: origin, "content-type": "application/json", "CF-Connecting-IP": `ip-${Math.random()}` }, body: JSON.stringify(body) });

  it("rejects bad fields and anything over the limits", () => {
    const ok = make();
    assert.equal(validate({ ...ok, contact: "" }).ok, false);
    assert.equal(validate({ ...ok, message: "x".repeat(LIMITS.message + 1) }).ok, false);
    assert.equal(validate({ ...ok, builds: [...ok.builds, ...ok.builds, ...ok.builds, ...ok.builds] }).ok, false);
    assert.equal(validate({ ...ok, builds: [{ ...ok.builds[0], link: "javascript:alert(1)" }] }).ok, false);
    assert.equal(validate("nope").ok, false);
  });

  it("writes a short message with no mentions, and puts the long links in an attachment", async () => {
    const req = make({ message: "@everyone **look** at this" });
    const text = summary(req);
    assert.ok(text.length <= 2000);
    assert.match(text, /\*\*Contact:\*\* Email: paul@​example\.com/);
    assert.match(text, /@​everyone \\\*\\\*look\\\*\\\*/, "mentions and markdown are neutralized");
    assert.match(buildsFile(req), /saved\.html#share=/);
    const body = discordBody(req);
    assert.deepEqual(JSON.parse(body.get("payload_json") as string).allowed_mentions, { parse: [] });
    assert.equal((body.get("files[0]") as File).name, "builds.txt");
  });

  it("only answers the site's origin, and forwards a good request to Discord", async () => {
    const sent: { url: string; init: RequestInit }[] = [];
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async (url: string, init: RequestInit) => { sent.push({ url, init }); return new Response(null, { status: 204 }); }) as typeof fetch;
    try {
      assert.equal((await relay.fetch(post(make(), "https://evil.example"), env)).status, 403);
      const pre = await relay.fetch(new Request("https://relay.test/", { method: "OPTIONS", headers: { Origin: "https://specrecs.github.io" } }), env);
      assert.equal(pre.headers.get("Access-Control-Allow-Origin"), "https://specrecs.github.io");
      assert.equal((await relay.fetch(post({ ...make(), contact: "" }), env)).status, 400);
      assert.equal((await relay.fetch(post(make({ website: "http://spam" })), env)).status, 204, "spam trap: accepted, dropped");
      assert.equal(sent.length, 0);
      assert.equal((await relay.fetch(post(make()), env)).status, 204);
      assert.equal(sent.length, 1);
      assert.equal(sent[0].url, env.DISCORD_WEBHOOK_URL);
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  it("limits how often one sender can post", () => {
    const now = 1_000_000;
    for (let i = 0; i < 5; i++) assert.equal(rateLimited("same-ip", now + i), false);
    assert.equal(rateLimited("same-ip", now + 10), true);
    assert.equal(rateLimited("same-ip", now + 11 * 60_000), false, "the window passes");
  });
});
