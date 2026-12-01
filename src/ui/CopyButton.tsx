import { useState } from "react";

// Copies text to the clipboard and says so. Falls back to a prompt the user can copy from when the
// clipboard isn't available (older browsers, non-secure pages).
export function CopyButton({ label, text, done = "Copied" }: { label: string; text: () => string; done?: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    const value = text();
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      window.prompt("Copy this:", value);
    }
  };
  return (
    <>
      <button type="button" onClick={() => void copy()}>{label}</button>
      {copied && <span className="toast" role="status">{done}</span>}
    </>
  );
}
