import { isDirectApiProvider, directApiDisplayName } from "../../infrastructure/local-companion/localCompanionClient";
import { useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";
import { useStudyOutput } from "./useStudyOutput";
import { useLanguage } from "../../i18n/LanguageContext";
import { summarizeOllamaDocumentParts, LocalCompanionError, structuredChatGptError, summarizeCompleteDocumentParts, summarizeChatGptPdf } from "../../infrastructure/local-companion/localCompanionClient";
import { DEFAULT_SUMMARY_LIMITS, generateCompleteSummary, prepareCompleteSummary, type SummaryProgress } from "../summary/fullDocumentSummary";
import { generateLocalCompleteSummary, LOCAL_COMPLETE_SUMMARY_LIMITS } from "../summary/localCompleteSummary";
import { inspectDirectPdf, originalPdfBase64, parseDirectPdfSummary } from "../summary/directPdfSummary";
import { formatSummary, saveSummary, type SummaryDraft } from "../summary/summaryService";
import { supportedStudyFiles, studyFileNames, studyFileTitle, studySummaryInputs, isLocalStudyProvider } from "./completeStudyMaterial";
import type { StudyProvider } from "./useLocalStudyTalk";

export type WorkspaceAiSummaryAction = { start: () => void };

export function WorkspaceAiSummary({ file, provider, model, connected, connectionId, actionRef }: {
  file: File[] | null;
  provider: StudyProvider;
  model: string;
  connected: boolean;
  connectionId?: string | null;
  actionRef?: Ref<WorkspaceAiSummaryAction>;
}) {
  const { text, language } = useLanguage();
  const output = useStudyOutput("summaries");
  const directApi = isDirectApiProvider(provider) ? provider : false;
  const apiName = directApiDisplayName(provider);
  const [draft, setDraft] = useState<{ value: SummaryDraft; label: string } | null>(null);
  const [pending, setPending] = useState(false);
  const [pdfConsent, setPdfConsent] = useState(false);
  const consentAnswer = useRef<((agreed: boolean) => void) | null>(null);
  const [saving, setSaving] = useState(false);
  const [progress, setProgress] = useState<SummaryProgress | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [cancelled, setCancelled] = useState(false);
  const active = useRef<AbortController | null>(null);
  const saveActive = useRef(false);

  useEffect(() => {
    setPending(false);
    setPdfConsent(false);
    return () => { active.current?.abort(); active.current = null; };
  }, [provider, model, connected, connectionId, file]);
  useEffect(() => { setDraft(null); setMessage(""); setError(""); setCancelled(false); }, [file, provider, connectionId, connected, model]);

  useEffect(() => {
    if (!pending) return;
    const start = Date.now();
    const timer = window.setInterval(() => setElapsed(Math.floor((Date.now() - start) / 1000)), 1000);
    return () => window.clearInterval(timer);
  }, [pending]);

  const supported = supportedStudyFiles(file);
  const pdfFile = file?.length === 1 && file[0].name.toLowerCase().endsWith(".pdf") ? file[0] : null;
  const directPdf = provider === "chatgpt" && Boolean(pdfFile);
  const ready = Boolean(supported && model && (isLocalStudyProvider(provider) || (provider === "chatgpt" || directApi) && connected));

  async function generate() {
    if (!file || !supported || !ready || active.current || saveActive.current) return;
    const controller = new AbortController();
    const local = isLocalStudyProvider(provider);
    active.current = controller;
    setPending(true);
    setDraft(null);
    setProgress(null);
    setElapsed(0);
    setMessage("");
    setError("");
    setCancelled(false);
    let extracted = false;
    try {
      await output.prepare(controller.signal);
      controller.signal.throwIfAborted();
      if (directPdf && pdfFile) {
        if (!connectionId) {
          setError(text("Reconnect ChatGPT before sending a PDF. No file was sent.",
            "Σύνδεσε ξανά το ChatGPT πριν στείλεις PDF. Δεν στάλθηκε αρχείο."));
          return;
        }
        // Only local page-count inspection is needed, not text extraction.
        const pages = await inspectDirectPdf(pdfFile, controller.signal);
        controller.signal.throwIfAborted();
        const agreed = await new Promise<boolean>((resolve) => {
          const finish = (answer: boolean) => {
            controller.signal.removeEventListener("abort", abort);
            consentAnswer.current = null;
            resolve(answer);
          };
          const abort = () => finish(false);
          consentAnswer.current = finish;
          controller.signal.addEventListener("abort", abort, { once: true });
          setPdfConsent(true);
        });
        if (active.current !== controller || controller.signal.aborted) return;
        setPdfConsent(false);
        if (!agreed) {
          setCancelled(true);
          setMessage(text("Cancelled. No PDF was sent.", "Ακυρώθηκε. Δεν στάλθηκε PDF."));
          return;
        }
        controller.signal.throwIfAborted();
        const data = await originalPdfBase64(pdfFile, controller.signal);
        controller.signal.throwIfAborted();
        extracted = true;
        const answer = await summarizeChatGptPdf(pdfFile.name.length <= 240 ? pdfFile.name : pdfFile.name.slice(0, 236) + ".pdf", data,
          pages, language, model, connectionId, controller.signal);
        controller.signal.throwIfAborted();
        const value = parseDirectPdfSummary(answer.answer, pdfFile.name.slice(0, 240), pages);
        if (active.current === controller) setDraft({
          label: text(`Original PDF sent to ChatGPT (${pages} pages). Review the draft and page references against the source.`,
            `Το πρωτότυπο PDF στάλθηκε στο ChatGPT (${pages} σελίδες). Έλεγξε το πρόχειρο και τις παραπομπές σε σχέση με την πηγή.`),
          value: { ...value, title: text(`Summary: ${pdfFile.name}`, `Περίληψη: ${pdfFile.name}`).slice(0, 200) },
        });
        return;
      }
      const fileTitle = studyFileTitle(file);
      const limits = local ? LOCAL_COMPLETE_SUMMARY_LIMITS : DEFAULT_SUMMARY_LIMITS;
      const report = (next: SummaryProgress) => { if (active.current === controller) setProgress(next); };
      const job = await prepareCompleteSummary(studySummaryInputs(file), report, limits, controller.signal);
      controller.signal.throwIfAborted();
      if (!job.complete) {
        setError(text("Some pages or sections had no readable text or failed extraction. No summary was generated.",
          "Ορισμένες σελίδες ή ενότητες δεν είχαν αναγνώσιμο κείμενο ή δεν εξήχθησαν. Δεν δημιουργήθηκε περίληψη."));
        return;
      }
      extracted = true;
      if (local) {
        const generated = await generateLocalCompleteSummary(job,
          (request) => summarizeOllamaDocumentParts({ ...request, model, language }, controller.signal, provider === "lm-studio" ? "lm-studio" : "ollama"),
          report, controller.signal);
        if (active.current === controller) setDraft({
          label: text(`All ${job.coverage.length} readable pages or sections (${job.chunks.length} chunks) were processed locally. Review the draft against the source.`,
            `Επεξεργάστηκαν τοπικά και οι ${job.coverage.length} αναγνώσιμες σελίδες ή ενότητες (${job.chunks.length} αποσπάσματα). Έλεγξε το πρόχειρο σε σχέση με την πηγή.`),
          value: { ...generated, title: text(`Summary: ${fileTitle}`, `Περίληψη: ${fileTitle}`).slice(0, 200) },
        });
        return;
      }
      // This confirmation occurs after local extraction and before any source leaves the computer.
      const characters = job.chunks.reduce((count, item) => count + item.text.length, 0).toLocaleString(language === "el" ? "el-GR" : "en-GB");
      if (!window.confirm(directApi ? text(
        `Send all extracted text from “${studyFileNames(file)}” to ${apiName}? ${job.coverage.length} pages or sections, ${job.chunks.length} chunks, ${characters} characters, title and locations. Intermediate summaries may also be sent. Charges may apply. No original file or chat history is sent.`,
        `Να σταλεί όλο το εξαγόμενο κείμενο από «${studyFileNames(file)}» στο ${apiName}; ${job.coverage.length} σελίδες ή ενότητες, ${job.chunks.length} τμήματα, ${characters} χαρακτήρες, τίτλος και θέσεις. Μπορεί να σταλούν ενδιάμεσες περιλήψεις και να υπάρξει χρέωση. Δεν στέλνεται το αρχικό αρχείο ή ιστορικό.`,
      ) : text(
        `Send all extracted readable text from “${studyFileNames(file)}” to your connected ChatGPT account for this summary? Scope: ${job.coverage.length} pages or sections, ${job.chunks.length} initial chunks, ${characters} text characters, the filename and source locations. Intermediate summaries may be sent back for combining. The original file is not uploaded; nothing is saved unless you choose Save.`,
        `Να σταλεί όλο το αναγνώσιμο κείμενο που εξήχθη από «${studyFileNames(file)}» στον συνδεδεμένο λογαριασμό ChatGPT για αυτή την περίληψη; Περιλαμβάνει ${job.coverage.length} σελίδες ή ενότητες, ${job.chunks.length} αρχικά τμήματα, ${characters} χαρακτήρες κειμένου, το όνομα του αρχείου και τις θέσεις πηγών. Ενδιάμεσες περιλήψεις μπορεί να σταλούν ξανά για σύνθεση. Το πρωτότυπο αρχείο δεν αποστέλλεται· τίποτα δεν αποθηκεύεται χωρίς να επιλέξεις Αποθήκευση.`))) {
        setCancelled(true);
        setMessage(text("Cancelled. No source text was sent.", "Ακυρώθηκε. Δεν στάλθηκε κείμενο από την πηγή."));
        return;
      }
      controller.signal.throwIfAborted();
      const generated = await generateCompleteSummary(job, async (phase, parts) =>
        (await summarizeCompleteDocumentParts(phase, parts, model, controller.signal, directApi)).answer,
        report, limits, controller.signal);
      if (active.current === controller) setDraft({
        label: text(`All ${job.coverage.length} readable pages or sections were processed. Review the draft against the source.`,
          `Επεξεργάστηκαν και οι ${job.coverage.length} αναγνώσιμες σελίδες ή ενότητες. Έλεγξε το πρόχειρο σε σχέση με την πηγή.`),
        value: { ...generated, sources: job.sources, title: text(`Summary: ${fileTitle}`, `Περίληψη: ${fileTitle}`).slice(0, 200) },
      });
    } catch (failure) {
      if (active.current !== controller || controller.signal.aborted) return;
      const chatGptError = provider === "chatgpt" ? structuredChatGptError(failure, text) : undefined;
      if (!extracted) {
        setError(text("The selected file could not be read or exceeds the supported processing limits. No draft was saved.",
          "Το επιλεγμένο αρχείο δεν διαβάστηκε ή υπερβαίνει τα όρια επεξεργασίας. Δεν αποθηκεύτηκε πρόχειρο."));
      } else if (directPdf && failure instanceof LocalCompanionError && failure.code === "pdf-summary-citations") {
        setError(text("ChatGPT returned missing or invalid PDF page references. No draft was saved.",
          "Το ChatGPT επέστρεψε ελλιπείς ή μη έγκυρες παραπομπές σελίδων PDF. Δεν αποθηκεύτηκε πρόχειρο."));
      } else if (directPdf && failure instanceof LocalCompanionError && failure.code === "pdf-summary-format") {
        setError(text("ChatGPT returned an invalid summary format. No draft was saved.",
          "Το ChatGPT επέστρεψε περίληψη σε μη έγκυρη μορφή. Δεν αποθηκεύτηκε πρόχειρο."));
      } else if (directApi && failure instanceof LocalCompanionError && failure.code === "model_unavailable") {
        setError(text(`The selected ${apiName} model is unavailable. Choose another model and try again. No draft was saved.`,
          `Το επιλεγμένο μοντέλο ${apiName} δεν είναι διαθέσιμο. Διάλεξε άλλο μοντέλο και δοκίμασε ξανά. Δεν αποθηκεύτηκε πρόχειρο.`));
      } else if (chatGptError) {
        setError(`${chatGptError} ${text("No draft was saved.", "Δεν αποθηκεύτηκε πρόχειρο.")}`);
      } else if (local && ((failure instanceof LocalCompanionError && failure.code === "sampled-summary-timeout")
          || (failure instanceof DOMException && failure.name === "TimeoutError"))) {
        setError(text(`${provider === "lm-studio" ? "LM Studio" : "Ollama"} did not finish one summary step within 15 minutes. Try a faster local model. No draft was saved.`,
          "Το Ollama δεν ολοκλήρωσε ένα στάδιο της περίληψης μέσα σε 15 λεπτά. Δοκίμασε ταχύτερο τοπικό μοντέλο. Δεν αποθηκεύτηκε πρόχειρο."));
      } else if (local && failure instanceof LocalCompanionError && failure.code === "local-summary-provider") {
        setError(text("Ollama could not complete a local summary request. Check the local runner and selected model. No draft was saved.",
          "Το Ollama δεν ολοκλήρωσε ένα τοπικό αίτημα περίληψης. Έλεγξε ότι εκτελείται το Ollama και το επιλεγμένο μοντέλο. Δεν αποθηκεύτηκε πρόχειρο."));
      } else if (local && failure instanceof LocalCompanionError && failure.code === "sampled-summary-incomplete") {
        setError(text("Ollama stopped without returning a complete summary. Try again or choose another local model. No draft was saved.",
          "Το Ollama σταμάτησε χωρίς να επιστρέψει πλήρη περίληψη. Δοκίμασε ξανά ή επίλεξε άλλο τοπικό μοντέλο. Δεν αποθηκεύτηκε πρόχειρο."));
      } else if (local && failure instanceof LocalCompanionError && failure.code === "sampled-summary-citations") {
        setError(text("Ollama returned missing or invalid source references. Try again or choose another local model. No draft was saved.",
          "Το Ollama επέστρεψε ελλιπείς ή μη έγκυρες παραπομπές πηγών. Δοκίμασε ξανά ή επίλεξε άλλο τοπικό μοντέλο. Δεν αποθηκεύτηκε πρόχειρο."));
      } else if (local && failure instanceof LocalCompanionError && failure.code === "sampled-summary-format") {
        setError(text("Ollama returned a summary in an invalid format. Try again or choose another local model. No draft was saved.",
          "Το Ollama επέστρεψε περίληψη σε μη έγκυρη μορφή. Δοκίμασε ξανά ή επίλεξε άλλο τοπικό μοντέλο. Δεν αποθηκεύτηκε πρόχειρο."));
      } else if (directPdf) setError(text("ChatGPT could not complete the PDF summary. Check the connection or try another model. No draft was saved.",
        "Το ChatGPT δεν ολοκλήρωσε την περίληψη PDF. Έλεγξε τη σύνδεση ή δοκίμασε άλλο μοντέλο. Δεν αποθηκεύτηκε πρόχειρο."));
      else setError(text(
        "Could not create a validated summary. Check the selected file and AI, then try again. No draft was saved.",
        "Δεν δημιουργήθηκε έγκυρη περίληψη. Έλεγξε το αρχείο και το επιλεγμένο AI και δοκίμασε ξανά. Δεν αποθηκεύτηκε πρόχειρο."));
    } finally {
      if (active.current === controller) { active.current = null; setPending(false); setPdfConsent(false); }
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
      const saved = await saveSummary(draft.value);
      await output.copy(saved.title, formatSummary(draft.value));
      setDraft(null);
      setMessage(text("Saved locally in Library → Summaries.", "Αποθηκεύτηκε τοπικά στη Βιβλιοθήκη → Περιλήψεις."));
    } catch {
      setError(text("The summary could not be saved.", "Η περίληψη δεν αποθηκεύτηκε."));
    } finally { saveActive.current = false; setSaving(false); }
  }

  return <section className="workspace-beta-study-material" aria-label={text("AI summary", "Περίληψη με AI")}>
    {!file && <p>{text("Choose a study file in Sources and Tools.", "Επίλεξε αρχείο στις Πηγές και τα εργαλεία.")}</p>}
    {file && <>
      <p>{text("Summary source", "Πηγή περίληψης")}: {studyFileNames(file)}</p>
      <p>{!supported ? text("Choose a supported text document.", "Επίλεξε υποστηριζόμενο έγγραφο κειμένου.")
        : !ready ? text("Select a connected AI provider and model.", "Επίλεξε συνδεδεμένο πάροχο AI και μοντέλο.")
        : isLocalStudyProvider(provider) ? text("The local AI processes all readable text on this computer in batches. Large documents may take a long time.", "Το τοπικό AI επεξεργάζεται όλο το αναγνώσιμο κείμενο σε ομάδες στον υπολογιστή σου. Τα μεγάλα έγγραφα μπορεί να χρειαστούν αρκετό χρόνο.")
        : directApi ? text(`${apiName} receives all extracted readable text in batches only after confirmation, not the original PDF or image-only text. API charges may apply.`, `Το ${apiName} λαμβάνει σε ομάδες όλο το εξαγόμενο αναγνώσιμο κείμενο μόνο μετά από επιβεβαίωση, όχι το αρχικό PDF ή κείμενο μόνο σε εικόνες. Ενδέχεται να υπάρξει χρέωση.`)
        : directPdf ? text("ChatGPT receives the original PDF only after you agree.", "Το ChatGPT λαμβάνει το πρωτότυπο PDF μόνο αφού συμφωνήσεις.")
        : text("ChatGPT receives all extracted readable text from the selected files only after you confirm.", "Το ChatGPT λαμβάνει όλο το αναγνώσιμο κείμενο από τα επιλεγμένα αρχεία μόνο αφού επιβεβαιώσεις.")}</p>
    </>}
    {pdfConsent && <div role="group" aria-label={text("Cloud PDF consent", "Συγκατάθεση αποστολής PDF")}>
      <p><strong>{text("StudyApp remains a local application, but ChatGPT is a cloud AI provider.",
        "Το StudyApp παραμένει τοπική εφαρμογή, αλλά το ChatGPT είναι πάροχος AI στο cloud.")}</strong>{" "}
        {text("Ollama remains the fully local option: both the file and AI processing stay on the user's computer. With ChatGPT, the file leaves the computer only after the user explicitly agrees.",
          "Το Ollama παραμένει η πλήρως τοπική επιλογή: το αρχείο και η επεξεργασία AI μένουν στον υπολογιστή. Με το ChatGPT, το αρχείο φεύγει μόνο μετά από ρητή συγκατάθεση.")}{" "}
        <strong>{text("AI processing is no longer local. Send this PDF to ChatGPT?",
          "Η επεξεργασία AI δεν είναι πλέον τοπική. Να σταλεί αυτό το PDF στο ChatGPT;")}</strong></p>
      <button type="button" className="button primary" onClick={() => consentAnswer.current?.(true)}>{text("Agree", "Συμφωνώ")}</button>
      <button type="button" className="button secondary" onClick={() => consentAnswer.current?.(false)}>{text("Cancel", "Ακύρωση")}</button>
    </div>}
    {pending && !pdfConsent && <>
      <p role="status">{progress?.phase === "extract" ? text("Reading the selected file locally…", "Ανάγνωση του αρχείου τοπικά…")
        : isLocalStudyProvider(provider) && progress?.phase === "summarize"
          ? text(`Preparing a draft summary… Local batches: ${progress.completed}/${progress.total} completed (${progress.total - progress.completed} remaining).`,
            `Δημιουργία πρόχειρης περίληψης… Τοπικές ομάδες: ${progress.completed}/${progress.total} ολοκληρώθηκαν (${progress.total - progress.completed} απομένουν).`)
        : isLocalStudyProvider(provider) && progress?.phase === "combine"
          ? text(`Combining local summaries: ${progress.completed}/${progress.total} groups completed in this pass.`,
            `Σύνθεση τοπικών περιλήψεων: ${progress.completed}/${progress.total} ομάδες ολοκληρώθηκαν σε αυτό το στάδιο.`)
        : text("Preparing a draft summary…", "Δημιουργία πρόχειρης περίληψης…")}</p>
      {(isLocalStudyProvider(provider) || directPdf) && <p>{text("Elapsed", "Χρόνος που πέρασε")}: {Math.floor(elapsed / 60)}:{String(elapsed % 60).padStart(2, "0")}</p>}
      <button type="button" className="button secondary" onClick={() => {
        active.current?.abort(); active.current = null; setPending(false);
        setCancelled(true);
        setMessage(isLocalStudyProvider(provider)
          ? text("Cancelled. No further local batches will run; the current model request may still be finishing. Nothing was saved.",
            "Ακυρώθηκε. Δεν θα εκτελεστούν άλλες τοπικές ομάδες· το τρέχον αίτημα του μοντέλου μπορεί ακόμη να ολοκληρώνεται. Δεν αποθηκεύτηκε τίποτα.")
          : directPdf ? text("Cancelled. A PDF already sent cannot be recalled. Nothing was saved.", "Ακυρώθηκε. Τυχόν PDF που στάλθηκε δεν ανακαλείται. Δεν αποθηκεύτηκε τίποτα.")
          : text("Cancelled. Any text already sent cannot be recalled. Nothing was saved.", "Ακυρώθηκε. Τυχόν κείμενο που έχει σταλεί δεν ανακαλείται. Δεν αποθηκεύτηκε τίποτα."));
      }}>{text("Cancel summary", "Ακύρωση περίληψης")}</button>
    </>}
    {message && <p role="status">{message}</p>}
    {error && <p role="alert">{error}</p>}
    {output.notice}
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
