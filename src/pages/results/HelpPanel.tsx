// "Get personalized help": a short form sent to the SpecRecs team (src/help/). Under the results it
// starts as a button and can include the builds; on the help page (help.html) it's open from the start,
// with no request or builds.
import { useState } from "react";
import { HELP_ENDPOINT } from "../../help/endpoint.ts";
import { CONTACT_METHODS, HELP_LIMITS, helpFormError, helpRequest, type ContactMethod, type HelpForm } from "../../help/request.ts";
import type { Recommendation } from "../../types/recommendation.ts";
import type { UserRequest } from "../../types/request.ts";
import "./help.css";

type Status = "closed" | "open" | "sending" | "sent" | "failed";

export function HelpPanel({ request = null, recs = [], currentParts = [], nameOf = (id) => id, endpoint = HELP_ENDPOINT, standalone = false }: {
  request?: UserRequest | null; recs?: Recommendation[]; currentParts?: string[]; nameOf?: (id: string) => string; endpoint?: string;
  standalone?: boolean; // the help page: open from the start, nothing to cancel back to
}) {
  const [status, setStatus] = useState<Status>(standalone ? "open" : "closed");
  const [form, setForm] = useState<HelpForm>({ contactMethod: "email", contact: "", message: "", includeBuilds: true, website: "" });
  const method = CONTACT_METHODS[form.contactMethod];
  const [error, setError] = useState("");
  if (!endpoint) return null;
  const set = (patch: Partial<HelpForm>) => { setForm({ ...form, ...patch }); setError(""); };

  async function send() {
    const problem = helpFormError(form);
    if (problem) return setError(problem);
    setStatus("sending");
    try {
      const body = helpRequest(form, request, recs, currentParts, nameOf, window.location.origin);
      const res = await fetch(endpoint, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      setStatus(res.ok ? "sent" : "failed");
    } catch {
      setStatus("failed");
    }
  }

  if (status === "closed") {
    return (
      <section className="panel help-panel">
        <div>
          <h2>Want a second opinion?</h2>
          <p>Ask us about these builds, your budget or your current parts, and we'll get back to you.</p>
        </div>
        <button type="button" className="primary" onClick={() => setStatus("open")}>Get personalized help</button>
      </section>
    );
  }
  if (status === "sent") {
    return (
      <section className="panel help-panel" role="status">
        <div>
          <h2>Thanks, we've got your message</h2>
          <p>We'll reply {form.contactMethod === "email" ? "by email" : form.contactMethod === "phone" ? "by text or call" : form.contactMethod === "discord" ? "on Discord" : ""} at {form.contact.trim()}. It may take a day or two.</p>
        </div>
      </section>
    );
  }
  return (
    <section className="panel help-form" aria-labelledby="help-title">
      {!standalone && <h2 id="help-title">Get personalized help</h2>}
      <fieldset className="help-reply">
        <legend>How should we reply?</legend>
        <div className="help-methods" role="radiogroup">
          {(Object.keys(CONTACT_METHODS) as ContactMethod[]).map((m) => (
            <label key={m} className={m === form.contactMethod ? "on" : ""}>
              <input type="radio" name="contact-method" value={m} checked={m === form.contactMethod}
                onChange={() => set({ contactMethod: m, contact: "" })} />
              {CONTACT_METHODS[m].label}
            </label>
          ))}
        </div>
        <label>
          <span>{method.field}</span>
          <input type={method.type} autoComplete={method.autoComplete} inputMode={method.inputMode} placeholder={method.placeholder}
            maxLength={HELP_LIMITS.contact} value={form.contact} onChange={(e) => set({ contact: e.target.value })} />
        </label>
      </fieldset>
      <label>
        <span>What would you like help with?</span>
        <textarea rows={4} maxLength={HELP_LIMITS.message} placeholder="e.g. Is the best value build enough for 1440p in a few years?"
          value={form.message} onChange={(e) => set({ message: e.target.value })} />
      </label>
      {/* Spam trap: hidden from people, filled in by bots. */}
      <label className="help-trap" aria-hidden="true">
        Website <input type="text" tabIndex={-1} autoComplete="off" value={form.website} onChange={(e) => set({ website: e.target.value })} />
      </label>
      {request && (
        <label className="help-check">
          <input type="checkbox" checked={form.includeBuilds} onChange={(e) => set({ includeBuilds: e.target.checked })} />
          <span>Include my answers{request.mode === "upgrade" ? ", my current parts" : ""} and links to these {recs.length || ""} builds</span>
        </label>
      )}
      <p className="help-privacy">
        This sends your message{request && form.includeBuilds ? " and the builds above" : ""} to the SpecRecs team. We only use it to
        reply to you.
      </p>
      {error && <p className="error" role="alert">{error}</p>}
      {status === "failed" && <p className="error" role="alert">Sorry, that didn't go through. Please try again in a minute.</p>}
      <div className="actions">
        {!standalone && <button type="button" onClick={() => setStatus("closed")}>Cancel</button>}
        <button type="button" className="primary" disabled={status === "sending"} onClick={() => void send()}>
          {status === "sending" ? "Sending…" : "Send"}
        </button>
      </div>
    </section>
  );
}
