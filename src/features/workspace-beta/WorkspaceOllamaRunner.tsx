import { useEffect, useRef, useState } from "react";
import { useLanguage } from "../../i18n/LanguageContext";
import { managedOllamaAction, ollamaPullAction, type OllamaPullState, type ManagedOllamaState } from "../../infrastructure/local-companion/localCompanionClient";

export function WorkspaceOllamaRunner({ onChange, visible = true, onModelsAdded, addModelRequest = 0 }: { onChange: () => void; visible?: boolean; onModelsAdded?: () => void; addModelRequest?: number }) {
  const { text } = useLanguage();
  const [runner, setRunner] = useState<ManagedOllamaState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const working = useRef(false);

  useEffect(() => {
    if (!visible) return;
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
  }, [visible]);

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
    <WorkspaceOllamaAddModel visible={visible} canStart={runner?.state === "ready"} onAdded={onModelsAdded ?? onChange} openRequest={addModelRequest} />
    {error && <p role="alert">{text("Could not change the dedicated Ollama server. Check your Windows Ollama installation and try again.",
      "Δεν έγινε η αλλαγή στον ξεχωριστό server Ollama. Έλεγξε την εγκατάσταση Ollama στα Windows και δοκίμασε ξανά.")}</p>}
  </div>;
}

const officialName = /^[A-Za-z0-9][A-Za-z0-9._-]{0,80}(?::[A-Za-z0-9][A-Za-z0-9._-]{0,80})?$/u;
const cloudTag = /(?:^|[:._-])cloud(?:$|[:._-])/iu;

function WorkspaceOllamaAddModel({ visible, canStart, onAdded, openRequest }: { visible: boolean; canStart: boolean; onAdded: () => void; openRequest: number }) {
  const { text } = useLanguage();
  const [name, setName] = useState("");
  const [job, setJob] = useState<OllamaPullState>({ state: "idle" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [open, setOpen] = useState(false);
  const summary = useRef<HTMLElement>(null);
  const lastOpenRequest = useRef(0);
  const request = useRef(false);
  const polling = useRef(false);
  const revision = useRef(0);
  const seen = useRef<string | null>(null);
  const callback = useRef(onAdded);
  callback.current = onAdded;
  const active = job.state === "running" || job.state === "cancelling";

  // A shortcut opens and focuses the existing disclosure, with no change to pull authorization.
  useEffect(() => {
    if (!visible || !openRequest || lastOpenRequest.current === openRequest) return;
    lastOpenRequest.current = openRequest;
    setOpen(true);
    summary.current?.focus();
  }, [visible, openRequest]);

  function accept(next: OllamaPullState) {
    setJob(next);
    if (next.state === "completed" && seen.current !== next.runId) {
      seen.current = next.runId;
      callback.current();
    }
  }

  useEffect(() => {
    if (!visible && !active) return;
    let current = true;
    const poll = () => {
      if (request.current || polling.current) return;
      polling.current = true;
      const at = revision.current;
      void ollamaPullAction("status").then(next => { if (current && revision.current === at) accept(next); })
        .catch(() => { if (current && active && revision.current === at) setError(text("Download status unavailable. Check the connection.", "Η κατάσταση λήψης δεν είναι διαθέσιμη. Έλεγξε τη σύνδεση.")); })
        .finally(() => { polling.current = false; });
    };
    poll();
    const timer = window.setInterval(poll, 1200);
    return () => { current = false; window.clearInterval(timer); };
  // Callback identity and translations must not restart polling.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, active]);

  async function start() {
    const model = name.trim();
    if (!canStart || busy || active || request.current) return;
    if (!officialName.test(model) || cloudTag.test(model)) {
      setError(text("Enter a local model name from the Ollama library, not a URL or cloud model.", "Εισαγάγετε όνομα τοπικού μοντέλου από τη βιβλιοθήκη Ollama, όχι URL ή cloud μοντέλο."));
      return;
    }
    if (!window.confirm(text(`Download ${model} from the internet? Model files can use several GB of disk space. Only the model name is sent; no study files or prompts.`, `Λήψη του ${model} από το διαδίκτυο; Τα αρχεία μοντέλου μπορεί να καταλάβουν αρκετά GB. Αποστέλλεται μόνο το όνομα του μοντέλου, όχι υλικό μελέτης ή ερωτήματα.`))) return;
    request.current = true;
    revision.current++;
    setBusy(true);
    setError("");
    try { accept(await ollamaPullAction("start", model)); }
    catch { setError(text("Download could not start. Check the model name, available disk space and StudyApp-owned server. Existing models are not replaced.", "Η λήψη δεν ξεκίνησε. Έλεγξε το όνομα, τον διαθέσιμο χώρο και τον server του StudyApp. Τα υπάρχοντα μοντέλα δεν αντικαθίστανται.")); }
    finally { request.current = false; setBusy(false); }
  }

  async function cancel() {
    if (job.state !== "running" || busy || request.current) return;
    request.current = true;
    revision.current++;
    setBusy(true);
    try { accept(await ollamaPullAction("cancel", job.runId)); }
    catch { setError(text("Cancellation could not be confirmed. Try again.", "Η ακύρωση δεν επιβεβαιώθηκε. Δοκίμασε ξανά.")); }
    finally { request.current = false; setBusy(false); }
  }

  const phase = job.state === "idle" ? "" : job.phase === "preparing" ? text("Preparing…", "Προετοιμασία…")
    : job.phase === "downloading" ? text("Downloading…", "Λήψη…") : job.phase === "verifying" ? text("Verifying…", "Επαλήθευση…") : text("Finalizing…", "Ολοκλήρωση…");
  return <details open={open || active} onToggle={event => setOpen(event.currentTarget.open)}>
    <summary ref={summary}>{text("Add Model", "Προσθήκη μοντέλου")}{active && " · " + text("Download in progress", "Λήψη σε εξέλιξη")}</summary>
    <p><a href="https://ollama.com/library" target="_blank" rel="noopener noreferrer">{text("Ollama model library", "Βιβλιοθήκη μοντέλων Ollama")}</a></p>
    {!canStart && <p>{text("Start the StudyApp-owned Ollama server first. For an external Ollama server, use its own model download controls.", "Εκκίνησε πρώτα τον server Ollama του StudyApp. Για εξωτερικό Ollama χρησιμοποίησε τους δικούς του ελέγχους λήψης μοντέλων.")}</p>}
    <form onSubmit={event => { event.preventDefault(); void start(); }}>
      <label>{text("Model name", "Όνομα μοντέλου")} <input value={name} onChange={event => setName(event.currentTarget.value)}
        placeholder="qwen3:8b" maxLength={162} disabled={busy || active || !canStart} /></label>
      <button type="submit" disabled={!canStart || busy || active || !name.trim()}>{text("Download model", "Λήψη μοντέλου")}</button>
    </form>
    {active && <div>
      <p role="status">{job.model} · {job.state === "cancelling" ? text("Cancelling…", "Ακύρωση…") : phase}</p>
      {job.total !== null && job.completed !== null && <><progress aria-label={text("Current layer download", "Λήψη τρέχουσας στρώσης")} max={job.total} value={job.completed} />
        <p>{text("Current layer", "Τρέχουσα στρώση")}: {Math.floor(job.completed / job.total * 100)}%</p></>}
      <button type="button" disabled={busy || job.state === "cancelling"} onClick={() => void cancel()}>{text("Cancel download", "Ακύρωση λήψης")}</button>
    </div>}
    {job.state === "completed" && <p role="status">{job.model} · {text("Download completed. Models refreshed.", "Η λήψη ολοκληρώθηκε. Τα μοντέλα ανανεώθηκαν.")}</p>}
    {job.state === "cancelled" && <p role="status">{text("Download cancelled. Partial files may remain in Ollama’s cache.", "Η λήψη ακυρώθηκε. Μερικά αρχεία μπορεί να παραμένουν στην cache του Ollama.")}</p>}
    {job.state === "failed" && <p role="alert">{text("Download failed. Check the model name, connection and disk space.", "Η λήψη απέτυχε. Έλεγξε το όνομα, τη σύνδεση και τον διαθέσιμο χώρο.")}</p>}
    {error && <p role="alert">{error}</p>}
  </details>;
}
