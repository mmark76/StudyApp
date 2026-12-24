import { useRef, useState } from "react";
import { useLanguage } from "../../i18n/LanguageContext";
import { isStudyAppLocalEdition } from "../../infrastructure/local-companion/localCompanionClient";

export type StudyOutputTool = "learning-goals" | "key-points" | "important-terms" | "summaries" | "flashcards"
  | "quizzes" | "study-roadmaps" | "review" | "progress";

interface PendingOutput {
  tool: StudyOutputTool;
  id: string;
  title: string;
  content: unknown;
}

async function outputRequest(action: "prepare" | "write", body: object, signal?: AbortSignal) {
  const response = await fetch("/api/study-output/" + action, {
    method: "POST", cache: "no-store", credentials: "omit", mode: "same-origin", redirect: "error", referrerPolicy: "no-referrer",
    headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(15_000)]) : AbortSignal.timeout(15_000),
  });
  const result = await response.json();
  if (!response.ok || result?.[action === "prepare" ? "prepared" : "saved"] !== true) throw new Error("Study output storage unavailable.");
}

/**
 * The browser database stays authoritative. A portable copy is made only after
 * an explicit Save succeeds there. If copying fails, never repeat a DB write
 * or discard the successful local save: retry only the same file identifier.
 */
export function useStudyOutput(tool: StudyOutputTool) {
  const { text } = useLanguage();
  const [prepareFailed, setPrepareFailed] = useState(false);
  const [failed, setFailed] = useState<PendingOutput[]>([]);
  const [retrying, setRetrying] = useState(false);
  const retryActive = useRef(false);

  async function prepare(signal?: AbortSignal) {
    if (!isStudyAppLocalEdition()) return;
    try {
      await outputRequest("prepare", { tool }, signal);
      setPrepareFailed(false);
    } catch {
      if (!signal?.aborted) setPrepareFailed(true);
    }
  }

  async function copy(title: string, content: unknown) {
    if (!isStudyAppLocalEdition()) return;
    const id = new Date().toISOString().replace(/[-:.]/gu, "") + "-" + crypto.randomUUID().replace(/-/gu, "");
    const pending = { tool, id, title, content };
    try {
      await outputRequest("write", pending);
      setPrepareFailed(false);
    } catch {
      setFailed(current => [...current, pending]);
      setPrepareFailed(false);
    }
  }

  async function retry() {
    if (retryActive.current) return;
    retryActive.current = true;
    setRetrying(true);
    try {
      for (const pending of failed) {
        try {
          await outputRequest("write", pending);
          setFailed(current => current.filter(item => item.id !== pending.id));
        } catch { /* The warning and exact same retry ID remain available. */ }
      }
    } finally { retryActive.current = false; setRetrying(false); }
  }

  const notice = failed.length ? <p role="status">{text(
    "Saved in StudyApp, but the file copy failed. Check space and permissions in Documents → StudyApp, then retry the file copy.",
    "Αποθηκεύτηκε στο StudyApp, αλλά απέτυχε το αντίγραφο αρχείου. Έλεγξε τον χώρο και τα δικαιώματα στα Έγγραφα → StudyApp και δοκίμασε ξανά."
  )}{" "}<button className="button secondary" type="button" disabled={retrying} onClick={() => void retry()}>{text(
    "Retry file copy", "Νέα προσπάθεια αντιγραφής αρχείου"
  )}</button></p> : prepareFailed ? <p role="status">{text(
    "The Documents → StudyApp output folder could not be created. Check its permissions. Saving will retry.",
    "Δεν δημιουργήθηκε ο φάκελος εξόδου στα Έγγραφα → StudyApp. Έλεγξε τα δικαιώματα. Θα γίνει νέα προσπάθεια κατά την αποθήκευση."
  )}</p> : null;

  return { prepare, copy, notice };
}
