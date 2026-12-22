import { useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";
import { useLanguage } from "../../i18n/LanguageContext";
import { askOllamaSampledSummary, LocalCompanionError, structuredChatGptError, summarizeCompleteDocumentParts } from "../../infrastructure/local-companion/localCompanionClient";
import { DEFAULT_SUMMARY_LIMITS, generateCompleteSummary, prepareCompleteSummary, type SummaryProgress } from "../summary/fullDocumentSummary";
import { localSampleSummaryPrompt, makeLocalSummarySample, readLocalSampleSummary } from "../summary/localSampleSummary";
import { saveSummary, type SummaryDraft } from "../summary/summaryService";
import { isLocalStudyFileName } from "./localStudyFileExtraction";
import type { StudyProvider } from "./useLocalStudyTalk";

export type WorkspaceAiSummaryAction = { start: () => void };

export function WorkspaceAiSummary({ file, provider, model, connected, connectionId, actionRef }: {
  file: File | null;
  provider: StudyProvider;
  model: string;
  connected: boolean;
  connectionId?: string | null;
  actionRef?: Ref<WorkspaceAiSummaryAction>;
}) {
  const { text, language } = useLanguage();
  const [draft, setDraft] = useState<{ value: SummaryDraft; label: string } | null>(null);
  const [pending, setPending] = useState(false);
  const [saving, setSaving] = useState(false);
  const [progress, setProgress] = useState<SummaryProgress | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [cancelled, setCancelled] = useState(false);
  const active = useRef<AbortController | null>(null);
  const saveActive = useRef(false);

  useEffect(() => {
    setPending(false);
    return () => { active.current?.abort(); active.current = null; };
  }, [provider, model, connected, connectionId, file]);
  useEffect(() => { setDraft(null); setMessage(""); setError(""); setCancelled(false); }, [file, provider, connectionId, connected, model]);

  const supported = file && isLocalStudyFileName(file.name);
  const ready = Boolean(supported && model && (provider === "ollama" || provider === "chatgpt" && connected));

  async function generate() {
    if (!file || !supported || !ready || active.current || saveActive.current) return;
    const controller = new AbortController();
    const local = provider === "ollama";
    active.current = controller;
    setPending(true);
    setDraft(null);
    setProgress(null);
    setMessage("");
    setError("");
    setCancelled(false);
    let extracted = false;
    try {
      const fileTitle = file.name.slice(0, 240);
      const limits = local ? { ...DEFAULT_SUMMARY_LIMITS, maxChunkCharacters: 1000 } : DEFAULT_SUMMARY_LIMITS;
      const report = (next: SummaryProgress) => { if (active.current === controller) setProgress(next); };
      const job = await prepareCompleteSummary([{ kind: "file", file: {
        id: "workspace-summary-source", title: fileTitle, fileName: file.name,
        data: file, size: file.size, mimeType: file.type || undefined, createdAt: "",
      } }], report, limits, controller.signal);
      controller.signal.throwIfAborted();
      if (!job.complete) {
        setError(text("Some pages or sections had no readable text or failed extraction. No summary was generated.",
          "Ορισμένες σελίδες ή ενότητες δεν είχαν αναγνώσιμο κείμενο ή δεν εξήχθησαν. Δεν δημιουργήθηκε περίληψη."));
        return;
      }
      extracted = true;
      if (local) {
        const { passages, sources } = makeLocalSummarySample(job.chunks);
        setProgress({ phase: "summarize", completed: 0, total: 1 });
        const answer = await askOllamaSampledSummary({ model, message: localSampleSummaryPrompt(language),
          passages }, controller.signal);
        controller.signal.throwIfAborted();
        let value: ReturnType<typeof readLocalSampleSummary>;
        try {
          value = readLocalSampleSummary(answer, sources);
        } catch {
          throw new LocalCompanionError("The sampled summary had an invalid format or citations.", false, "sampled-summary-format");
        }
        if (active.current === controller) setDraft({
          label: text(`Sampled summary: ${passages.length} of ${job.chunks.length} readable excerpts, not a full-document summary.`,
            `Δειγματοληπτική περίληψη: ${passages.length} από ${job.chunks.length} αναγνώσιμα αποσπάσματα, όχι περίληψη ολόκληρου του αρχείου.`),
          value: { ...value, sources, title: text(`Sampled summary: ${fileTitle}`, `Δειγματοληπτική περίληψη: ${fileTitle}`).slice(0, 200) },
        });
        return;
      }
      // This confirmation occurs after local extraction and before any source leaves the computer.
      const characters = job.chunks.reduce((count, item) => count + item.text.length, 0).toLocaleString(language === "el" ? "el-GR" : "en-GB");
      if (!window.confirm(text(
        `Send all extracted readable text from “${file.name}” to your connected ChatGPT account for this summary? Scope: ${job.coverage.length} pages or sections, ${job.chunks.length} initial chunks, ${characters} text characters, the filename and source locations. Intermediate summaries may be sent back for combining. The original file is not uploaded; nothing is saved unless you choose Save.`,
        `Να σταλεί όλο το αναγνώσιμο κείμενο που εξήχθη από «${file.name}» στον συνδεδεμένο λογαριασμό ChatGPT για αυτή την περίληψη; Περιλαμβάνει ${job.coverage.length} σελίδες ή ενότητες, ${job.chunks.length} αρχικά τμήματα, ${characters} χαρακτήρες κειμένου, το όνομα του αρχείου και τις θέσεις πηγών. Ενδιάμεσες περιλήψεις μπορεί να σταλούν ξανά για σύνθεση. Το πρωτότυπο αρχείο δεν αποστέλλεται· τίποτα δεν αποθηκεύεται χωρίς να επιλέξεις Αποθήκευση.`))) {
        setCancelled(true);
        setMessage(text("Cancelled. No source text was sent.", "Ακυρώθηκε. Δεν στάλθηκε κείμενο από την πηγή."));
        return;
      }
      controller.signal.throwIfAborted();
      const generated = await generateCompleteSummary(job, async (phase, parts) =>
        (await summarizeCompleteDocumentParts(phase, parts, model, controller.signal)).answer,
        report, limits, controller.signal);
      if (active.current === controller) setDraft({
        label: text(`All ${job.coverage.length} readable pages or sections were processed. Review the draft against the source.`,
          `Επεξεργάστηκαν και οι ${job.coverage.length} αναγνώσιμες σελίδες ή ενότητες. Έλεγξε το πρόχειρο σε σχέση με την πηγή.`),
        value: { ...generated, sources: job.sources, title: text(`Summary: ${fileTitle}`, `Περίληψη: ${fileTitle}`).slice(0, 200) },
      });
    } catch (failure) {
      if (active.current !== controller || controller.signal.aborted) return;
      const chatGptError = local ? undefined : structuredChatGptError(failure, text);
      if (!extracted) {
        setError(text("The selected file could not be read or exceeds the supported processing limits. No draft was saved.",
          "Το επιλεγμένο αρχείο δεν διαβάστηκε ή υπερβαίνει τα όρια επεξεργασίας. Δεν αποθηκεύτηκε πρόχειρο."));
      } else if (chatGptError) {
        setError(`${chatGptError} ${text("No draft was saved.", "Δεν αποθηκεύτηκε πρόχειρο.")}`);
      } else if (local && ((failure instanceof LocalCompanionError && failure.code === "sampled-summary-timeout")
          || (failure instanceof DOMException && failure.name === "TimeoutError"))) {
        setError(text("Ollama did not finish within 15 minutes. Try a faster local model. No draft was saved.",
          "Το Ollama δεν ολοκλήρωσε την περίληψη μέσα σε 15 λεπτά. Δοκίμασε ταχύτερο τοπικό μοντέλο. Δεν αποθηκεύτηκε πρόχειρο."));
      } else if (local && failure instanceof LocalCompanionError && failure.code === "sampled-summary-incomplete") {
        setError(text("Ollama stopped without returning a complete summary. Try again or choose another local model. No draft was saved.",
          "Το Ollama σταμάτησε χωρίς να επιστρέψει πλήρη περίληψη. Δοκίμασε ξανά ή επίλεξε άλλο τοπικό μοντέλο. Δεν αποθηκεύτηκε πρόχειρο."));
      } else if (local && failure instanceof LocalCompanionError && failure.code === "sampled-summary-citations") {
        setError(text("Ollama returned missing or invalid source references. Try again or choose another local model. No draft was saved.",
          "Το Ollama επέστρεψε ελλιπείς ή μη έγκυρες παραπομπές πηγών. Δοκίμασε ξανά ή επίλεξε άλλο τοπικό μοντέλο. Δεν αποθηκεύτηκε πρόχειρο."));
      } else if (local && failure instanceof LocalCompanionError && failure.code === "sampled-summary-format") {
        setError(text("Ollama returned a summary in an invalid format. Try again or choose another local model. No draft was saved.",
          "Το Ollama επέστρεψε περίληψη σε μη έγκυρη μορφή. Δοκίμασε ξανά ή επίλεξε άλλο τοπικό μοντέλο. Δεν αποθηκεύτηκε πρόχειρο."));
      } else setError(text(
        "Could not create a validated summary. Check the selected file and AI, then try again. No draft was saved.",
        "Δεν δημιουργήθηκε έγκυρη περίληψη. Έλεγξε το αρχείο και το επιλεγμένο AI και δοκίμασε ξανά. Δεν αποθηκεύτηκε πρόχειρο."));
    } finally {
      if (active.current === controller) { active.current = null; setPending(false); }
    }
  }

  // Explicit mode selection starts one run, not mounting or changing inputs.
  useImperativeHandle(actionRef, () => ({
    start: () => { if (!draft) void generate(); },
  }));

  async function save() {
    if (!draft || saveActive.current || active.current) return;
    saveActive.current = true;
    setSaving(true);
    setError("");
    try {
      await saveSummary(draft.value);
      setDraft(null);
      setMessage(text("Saved locally in Library → Summaries.", "Αποθηκεύτηκε τοπικά στη Βιβλιοθήκη → Περιλήψεις."));
    } catch {
      setError(text("The summary could not be saved.", "Η περίληψη δεν αποθηκεύτηκε."));
    } finally { saveActive.current = false; setSaving(false); }
  }

  return <section className="workspace-beta-study-material" aria-label={text("AI summary", "Περίληψη με AI")}>
    {!file && <p>{text("Choose a study file in Sources and Tools.", "Επίλεξε αρχείο στις Πηγές και τα εργαλεία.")}</p>}
    {file && <>
      <p>{text("Summary source", "Πηγή περίληψης")}: {file.name}</p>
      <p>{!supported ? text("Choose a supported text document.", "Επίλεξε υποστηριζόμενο έγγραφο κειμένου.")
        : !ready ? text("Select an Ollama model or a connected ChatGPT model.", "Επίλεξε μοντέλο Ollama ή συνδεδεμένο μοντέλο ChatGPT.")
        : provider === "ollama" ? text("Ollama receives up to five sampled excerpts on this computer.", "Το Ollama λαμβάνει έως πέντε αποσπάσματα σε αυτόν τον υπολογιστή.")
        : text("ChatGPT receives all extracted readable text from this file only after you confirm.", "Το ChatGPT λαμβάνει όλο το αναγνώσιμο κείμενο από αυτό το αρχείο μόνο αφού επιβεβαιώσεις.")}</p>
    </>}
    {pending && <>
      <p role="status">{progress?.phase === "extract" ? text("Reading the selected file locally…", "Ανάγνωση του αρχείου τοπικά…")
        : text("Preparing a draft summary…", "Δημιουργία πρόχειρης περίληψης…")}</p>
      <button type="button" className="button secondary" onClick={() => {
        active.current?.abort(); active.current = null; setPending(false);
        setCancelled(true);
        setMessage(text("Cancelled. Any text already sent cannot be recalled. Nothing was saved.", "Ακυρώθηκε. Τυχόν κείμενο που έχει σταλεί δεν ανακαλείται. Δεν αποθηκεύτηκε τίποτα."));
      }}>{text("Cancel summary", "Ακύρωση περίληψης")}</button>
    </>}
    {message && <p role="status">{message}</p>}
    {error && <p role="alert">{error}</p>}
    {!pending && !draft && ready && (error || cancelled) && <button type="button" className="button secondary"
      disabled={saving} onClick={() => void generate()}>{text("Retry summary", "Νέα προσπάθεια περίληψης")}</button>}
    {draft && <>
      <h4>{text("Review draft summary", "Έλεγχος πρόχειρης περίληψης")}</h4>
      <p>{draft.label}</p>
      <p>{draft.value.summary}</p>
      <ul>{draft.value.mainPoints.map((point, index) => <li key={index}>{point}</li>)}</ul>
      <details>
        <summary>{text("Source references", "Παραπομπές πηγών")}</summary>
        <ul>{draft.value.sources.map((source) => <li key={source.id}>[{source.id}] {source.title} · {source.location}</li>)}</ul>
      </details>
      <button type="button" className="button primary" disabled={saving} onClick={() => void save()}>{text("Save summary", "Αποθήκευση περίληψης")}</button>
      <button type="button" className="button secondary" disabled={saving}
        onClick={() => {
          setDraft(null);
          setError("");
          setMessage(text("Draft discarded. Nothing was saved.", "Το πρόχειρο απορρίφθηκε. Δεν αποθηκεύτηκε τίποτα."));
        }}>{text("Discard summary", "Απόρριψη περίληψης")}</button>
    </>}
  </section>;
}
