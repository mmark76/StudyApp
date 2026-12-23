import { useState } from "react";
import { useLanguage } from "../../i18n/LanguageContext";

type FileStatus = "eligible" | "modified" | "registered" | "unsafe" | "missing" | "moved";
type CleanupFile = { path: string; status: FileStatus };
type Preview = { sourceTag: string; reviewId: string; files: CleanupFile[] };
type Outcome = { backup: string | null; files: CleanupFile[] };

const statuses = new Set<FileStatus>(["eligible", "modified", "registered", "unsafe", "missing", "moved"]);

function parseFiles(value: unknown): CleanupFile[] {
  if (!Array.isArray(value) || value.length > 50) throw new Error("Invalid cleanup result");
  return value.map((file) => {
    if (!file || typeof file.path !== "string" || file.path.length > 160 || !statuses.has(file.status)) throw new Error("Invalid cleanup file");
    return { path: file.path, status: file.status };
  });
}

async function cleanupRequest(action: "preview" | "move", body: object): Promise<Record<string, unknown>> {
  const response = await fetch("/api/local-cleanup/" + action, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(30000),
  });
  if (!response.ok) throw new Error("Cleanup request failed");
  const result: unknown = await response.json();
  if (!result || typeof result !== "object") throw new Error("Invalid cleanup response");
  return result as Record<string, unknown>;
}

export function LocalCleanupSettings() {
  const { text } = useLanguage();
  const [preview, setPreview] = useState<Preview | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [state, setState] = useState<"idle" | "checking" | "review" | "moving" | "finished" | "unavailable" | "error">("idle");
  const busy = state === "checking" || state === "moving";
  const eligible = preview?.files.filter((file) => file.status === "eligible") ?? [];

  async function review() {
    if (busy) return;
    setPreview(null);
    setOutcome(null);
    setState("checking");
    try {
      const result = await cleanupRequest("preview", {});
      if (result.available !== true) { setState("unavailable"); return; }
      if (typeof result.sourceTag !== "string" || typeof result.reviewId !== "string") throw new Error("Invalid review");
      setPreview({ sourceTag: result.sourceTag, reviewId: result.reviewId, files: parseFiles(result.files) });
      setState("review");
    } catch { setState("error"); }
  }

  async function move() {
    if (busy || !preview || eligible.length === 0) return;
    setState("moving");
    try {
      const result = await cleanupRequest("move", {
        sourceTag: preview.sourceTag, reviewId: preview.reviewId, confirm: true,
        files: eligible.map((file) => file.path),
      });
      if (result.available !== true || (result.backup !== null && typeof result.backup !== "string")) throw new Error("Cleanup unavailable");
      setOutcome({ backup: result.backup, files: [...preview.files.filter((file) => file.status !== "eligible"), ...parseFiles(result.files)] });
      setPreview(null);
      setState("finished");
    } catch { setPreview(null); setState("error"); }
  }

  function label(file: CleanupFile) {
    switch (file.status) {
      case "eligible": return text("Verified, can move", "Επαληθεύτηκε, μπορεί να μετακινηθεί");
      case "moved": return text("Moved to backup", "Μετακινήθηκε στο αντίγραφο");
      case "modified": return text("Modified, kept", "Τροποποιήθηκε, διατηρήθηκε");
      case "registered": return text("Legacy registration, kept", "Παλαιά συσχέτιση, διατηρήθηκε");
      case "missing": return text("Already absent", "Ήδη απουσιάζει");
      default: return text("Could not verify or move, kept", "Δεν επαληθεύτηκε ή δεν μετακινήθηκε, διατηρήθηκε");
    }
  }

  const visible = outcome?.files ?? preview?.files ?? [];
  return (
    <section className="content-panel appearance-settings-section" aria-labelledby="local-cleanup-heading">
      <h3 id="local-cleanup-heading">{text("Obsolete installation files", "Παλαιά αρχεία εγκατάστασης")}</h3>
      <p>{text("Review obsolete files in the original managed Windows installation. Only verified unmodified files are offered, and they move to a local backup. Your study data, chat history and installed versions stay untouched.",
        "Έλεγξε παλαιά αρχεία στην αρχική διαχειριζόμενη εγκατάσταση Windows. Προτείνονται μόνο επαληθευμένα, μη τροποποιημένα αρχεία και μετακινούνται σε τοπικό αντίγραφο. Τα δεδομένα μελέτης, το ιστορικό και οι εγκατεστημένες εκδόσεις δεν αλλάζουν.")}</p>
      <button className="button secondary" type="button" disabled={busy} onClick={() => void review()}>
        {text("Review obsolete files", "Έλεγχος παλαιών αρχείων")}
      </button>
      {visible.length > 0 && <ul aria-label={text("Reviewed installation files", "Αρχεία εγκατάστασης που ελέγχθηκαν")}>
        {visible.map((file) => <li key={file.path}>{file.path}: {label(file)}</li>)}
      </ul>}
      {state === "review" && eligible.length > 0 && <button className="button primary" type="button" onClick={() => void move()}>
        {text("Move verified files to backup", "Μετακίνηση επαληθευμένων αρχείων στο αντίγραφο")} ({eligible.length})
      </button>}
      <p role="status" className="inline-message">
        {state === "checking" ? text("Checking the original installation…", "Έλεγχος της αρχικής εγκατάστασης…")
          : state === "review" ? eligible.length > 0 ? text("Nothing moved yet. Choose the backup action to continue.", "Δεν μετακινήθηκε τίποτα. Επίλεξε τη μετακίνηση για συνέχεια.") : text("No verified obsolete files can be moved.", "Δεν βρέθηκαν επαληθευμένα παλαιά αρχεία προς μετακίνηση.")
          : state === "moving" ? text("Moving only reviewed, still-matching files…", "Μετακινούνται μόνο ελεγμένα αρχεία που παραμένουν ίδια…")
          : state === "finished" ? text("Moved files: ", "Αρχεία που μετακινήθηκαν: ") + String(outcome?.files.filter((file) => file.status === "moved").length ?? 0)
          : state === "unavailable" ? text("Cleanup is unavailable for this installation. Nothing was moved.", "Ο καθαρισμός δεν είναι διαθέσιμος για αυτήν την εγκατάσταση. Δεν μετακινήθηκε τίποτα.")
          : state === "error" ? text("Could not complete the request. Review again before retrying.", "Το αίτημα δεν ολοκληρώθηκε. Έλεγξε ξανά πριν επαναλάβεις.")
          : ""}
      </p>
      {outcome?.backup && <p>{text("Backup folder in your original installation:", "Φάκελος αντιγράφου στην αρχική εγκατάσταση:")} {outcome.backup}</p>}
    </section>
  );
}
