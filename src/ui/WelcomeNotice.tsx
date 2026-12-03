// A one-time note for first-time visitors: SpecRecs is a class project, so treat it as a starting point.
// Shown once per browser (remembered in localStorage), on whichever page someone lands on first.
import { useEffect, useRef } from "react";
import { markNoticeSeen, noticeSeen } from "./notice.ts";

export function WelcomeNotice() {
  const dialog = useRef<HTMLDialogElement>(null);
  const ok = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (noticeSeen() || !dialog.current || dialog.current.open) return;
    dialog.current.showModal();
    ok.current?.focus(); // not the first link, which showModal would focus
  }, []);
  const close = () => {
    markNoticeSeen();
    dialog.current?.close();
  };
  return (
    <dialog ref={dialog} className="welcome-notice" aria-labelledby="welcome-title" onClose={markNoticeSeen}>
      <h2 id="welcome-title">Before you start</h2>
      <p>
        SpecRecs is a class project, so it may not be actively maintained. Use its picks as a starting point,
        and double-check prices and compatibility before you buy.
      </p>
      <p className="welcome-note">
        Want a hand? We're happy to help you pick out parts: <a href="/help.html" onClick={markNoticeSeen}>send us a message</a>, or use{" "}
        <strong>Get personalized help</strong> on the results page to include your builds.
      </p>
      <p className="welcome-sign">SpecRecs Team</p>
      <div className="welcome-actions">
        <button ref={ok} type="button" className="primary" onClick={close}>Got it</button>
      </div>
    </dialog>
  );
}
