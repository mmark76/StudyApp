import { useEffect, useRef, useState } from "react";
import { useLanguage } from "../../i18n/LanguageContext";
import { managedOllamaAction, type ManagedOllamaState } from "../../infrastructure/local-companion/localCompanionClient";

export function WorkspaceOllamaRunner({ onChange }: { onChange: () => void }) {
  const { text } = useLanguage();
  const [runner, setRunner] = useState<ManagedOllamaState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const working = useRef(false);

  useEffect(() => {
    let current = true;
    const check = () => {
      if (working.current) return;
      working.current = true;
      void managedOllamaAction("status").then((next) => {
        if (current) setRunner(next);
      }).catch(() => { if (current) setRunner({ state: "unavailable" }); })
        .finally(() => { working.current = false; });
    };
    check();
    const timer = window.setInterval(check, 2500);
    return () => { current = false; window.clearInterval(timer); };
  }, []);

  useEffect(() => {
    if (runner?.state === "ready") onChange();
    // Refresh when readiness changes, not when the parent re-renders.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runner?.state]);

  async function change(action: "start" | "stop") {
    if (working.current || busy || !runner) return;
    if (action === "stop" && (!("runId" in runner) || !window.confirm(text(
      "Stop only the Ollama server started by StudyApp? Any requests using that server may be interrupted.",
      "Να σταματήσει μόνο ο server Ollama που ξεκίνησε το StudyApp; Τυχόν ενεργές εργασίες σε αυτόν μπορεί να διακοπούν.",
    )))) return;
    working.current = true;
    setBusy(true);
    setError(false);
    try {
      setRunner(await managedOllamaAction(action, "runId" in runner ? runner.runId : undefined));
      if (action === "stop") onChange();
    } catch { setError(true); }
    finally { working.current = false; setBusy(false); }
  }

  return <div aria-label={text("Dedicated Ollama server", "Ξεχωριστός server Ollama")}>
    <p role="status">{runner === null ? text("Checking dedicated server…", "Έλεγχος ξεχωριστού server…") :
      runner.state === "off" ? text("Dedicated StudyApp server is off.", "Ο ξεχωριστός server του StudyApp είναι κλειστός.") :
      runner.state === "starting" ? text("Starting the StudyApp Ollama server…", "Εκκινείται ο server Ollama του StudyApp…") :
      runner.state === "ready" ? text("StudyApp-owned Ollama is ready.", "Ο server Ollama του StudyApp είναι έτοιμος.") :
      runner.state === "external-ready" ? text("A local-only server is running on port 11435, but StudyApp did not start it.",
        "Στη θύρα 11435 λειτουργεί τοπικός server που δεν ξεκίνησε το StudyApp.") :
      runner.state === "external" ? text("Port 11435 is in use by a server StudyApp does not control.",
        "Η θύρα 11435 χρησιμοποιείται από server που δεν ελέγχει το StudyApp.") :
      text("Dedicated server controls are unavailable.", "Οι έλεγχοι του ξεχωριστού server δεν είναι διαθέσιμοι.")}</p>
    {runner?.state === "off" && <button type="button" disabled={busy} onClick={() => void change("start")}>{text("Start Ollama", "Εκκίνηση Ollama")}</button>}
    {runner && "runId" in runner && <button type="button" disabled={busy} onClick={() => void change("stop")}>{text("Stop Ollama", "Διακοπή Ollama")}</button>}
    {error && <p role="alert">{text("Could not change the dedicated Ollama server. Check your Windows Ollama installation and try again.",
      "Δεν έγινε η αλλαγή στον ξεχωριστό server Ollama. Έλεγξε την εγκατάσταση Ollama στα Windows και δοκίμασε ξανά.")}</p>}
  </div>;
}
