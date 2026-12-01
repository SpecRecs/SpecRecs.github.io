// Whether this browser has dismissed the first-visit notice (WelcomeNotice.tsx). Storage can be blocked
// (private windows, strict settings): then the notice just shows again.
const KEY = "specrecs.notice.v1";

export function noticeSeen(): boolean {
  try { return localStorage.getItem(KEY) === "seen"; } catch { return false; }
}

export function markNoticeSeen() {
  try { localStorage.setItem(KEY, "seen"); } catch {}
}
