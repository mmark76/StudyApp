import { isStudyAppLocalEdition } from "./localCompanionClient";

/** Track real top-level document entry/exit. Idle and hidden tabs have no timeout. */
export function startLocalBrowserSession(): void {
  if (import.meta.env.MODE === "e2e" || window.top !== window || !isStudyAppLocalEdition()) return;
  // A separate id per document also handles duplicate tabs and refreshes.
  // If a browser cannot provide an id, use explicit Stop instead of risking
  // an unintended shutdown.
  if (!globalThis.crypto?.randomUUID) return;
  const tabId = crypto.randomUUID();

  const send = (state: "active" | "leave") => {
    const body = JSON.stringify({ state, tabId });
    if (state === "leave" && navigator.sendBeacon) {
      if (navigator.sendBeacon("/api/local-session", new Blob([body], { type: "application/json" }))) return;
    }
    void fetch("/api/local-session", {
      method: "POST", headers: { "Content-Type": "application/json" }, body, keepalive: true,
    }).catch(() => undefined);
  };
  send("active");
  window.addEventListener("pageshow", () => send("active"));
  window.addEventListener("pagehide", (event) => {
    // BFCache means the app document is suspended, not closed.
    if (!event.persisted) send("leave");
  });
}
