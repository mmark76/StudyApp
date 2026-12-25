import { isDirectApiProvider, directApiDisplayName } from "../../infrastructure/local-companion/localCompanionClient";
import { useEffect, useRef, useState } from "react";
import { useStudyOutput } from "./useStudyOutput";
import { useLanguage } from "../../i18n/LanguageContext";
import { FeatureBetaBadge, useFeatureBetaDescription } from "./FeatureBetaBadge";
import { askLocalModel, generateChatGptPlanQuiz, structuredChatGptError } from "../../infrastructure/local-companion/localCompanionClient";
import { parseQuizDraft, quizPrompt, type GeneratedQuiz } from "../quiz/generatedQuiz";
import { saveGeneratedQuiz } from "../quiz/generatedQuizRepository";
import { IncompleteStudyMaterialError, supportedStudyFiles, studyFileNames, studyFileTitle, isLocalStudyProvider, prepareFullStudyMaterial, processStudyBatches, mergeCitedRows, parseCitedBatchRows, studyBatchCount, type StudyMaterialProgress } from "./completeStudyMaterial";
import type { StudyProvider } from "./useLocalStudyTalk";

export function WorkspaceAiQuiz({ file, provider, model, connected, connectionId, openQuiz }: {
  file: File[] | null; provider: StudyProvider; model: string; connected: boolean;
  connectionId?: string | null; openQuiz: () => void;
}) {
  const { text, language } = useLanguage();
  const betaDescription = useFeatureBetaDescription();
  const output = useStudyOutput("quizzes");
  const directApi = isDirectApiProvider(provider) ? provider : false;
  const apiName = directApiDisplayName(provider);
  const [draft, setDraft] = useState<GeneratedQuiz | null>(null);
  const [sourceLocations, setSourceLocations] = useState<{title: string; page: number}[]>([]);
  const [skippedPages, setSkippedPages] = useState(0);
  const [pending, setPending] = useState(false);
  const [progress, setProgress] = useState<StudyMaterialProgress | null>(null);
  const [rejectedItems, setRejectedItems] = useState(0);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const active = useRef<AbortController | null>(null);
  const saveActive = useRef(false);

  useEffect(() => {
    setPending(false);
    return () => { active.current?.abort(); active.current = null; };
  }, [provider, model, connected, connectionId, file]);
  useEffect(() => { setDraft(null); setSaved(false); setMessage(""); setError(""); }, [file, provider, connectionId, connected, model]);

  const supported = supportedStudyFiles(file);
  const ready = Boolean(supported && model && (isLocalStudyProvider(provider) || (provider === "chatgpt" || directApi) && connected));

  async function generate() {
    if (!file || !ready || active.current || saveActive.current) return;
    const controller = new AbortController();
    active.current = controller;
    setPending(true);
    setProgress(null);
    setRejectedItems(0);
    setDraft(null);
    setSaved(false);
    setMessage("");
    setError("");
    try {
      await output.prepare(controller.signal);
      controller.signal.throwIfAborted();
      const fileTitle = studyFileTitle(file);
      const report = (value: StudyMaterialProgress) => { if (active.current === controller) setProgress(value); };
      const { passages, sections, skippedPages: skipped } = await prepareFullStudyMaterial(file, controller.signal, report);
      const batches = studyBatchCount(passages, 3);
      setSkippedPages(skipped);
      if ((provider === "chatgpt" || directApi) && !window.confirm(text(
        `Send ${passages.length} readable excerpts covering all ${sections} pages or sections of “${studyFileNames(file)}” to ${directApi ? apiName : "your connected ChatGPT account"} in ${batches} requests to create quiz? ${directApi ? "Charges may apply. " : ""}${skipped ? skipped + " PDF pages had no extractable text and will not be analyzed. " : ""}The original files and chat history are not sent.`,
        `Να σταλούν ${passages.length} αναγνώσιμα αποσπάσματα από όλες τις ${sections} σελίδες ή ενότητες του «${studyFileNames(file)}» στο ${directApi ? apiName : "συνδεδεμένο ChatGPT"} σε ${batches} αιτήματα; ${directApi ? "Ενδέχεται να υπάρξει χρέωση. " : ""}${skipped ? skipped + " σελίδες PDF δεν είχαν αναγνώσιμο κείμενο και δεν θα αναλυθούν. " : ""}Τα πρωτότυπα αρχεία και το ιστορικό δεν αποστέλλονται.`,
      ))) {
        setMessage(text("Cancelled. No source text was sent.", "Ακυρώθηκε. Δεν στάλθηκε κείμενο από την πηγή."));
        return;
      }
      const questions: GeneratedQuiz["questions"][number][] = [];
      const seen = new Set<string>();
      let rejected = 0;
      await processStudyBatches(passages, 3, controller.signal, async batch => {
        const response = provider === "chatgpt" || directApi
          ? await generateChatGptPlanQuiz(batch, language, model, controller.signal, directApi)
          : await askLocalModel(provider === "lm-studio" ? "lm-studio" : "ollama", { model, message: quizPrompt(language), agent: false, passages: batch }, controller.signal);
        return response.answer;
      }, (raw, batch) => parseCitedBatchRows(raw, batch, parseQuizDraft, 6),
      (value, offset) => { rejected += value.rejected; mergeCitedRows(questions, value.rows, offset, item => item.question, seen); }, report);
      if (!questions.length) throw new Error("No supported items found throughout the file.");
      if (active.current === controller) { setRejectedItems(rejected); setSourceLocations(passages.map(({ title, page }) => ({ title, page }))); }
      if (active.current === controller) setDraft({ id: `quiz-${crypto.randomUUID()}`,
        title: text(`AI quiz: ${fileTitle}`, `Κουίζ AI: ${fileTitle}`).slice(0, 200), sourceTitle: fileTitle, questions });
    } catch (failure) {
      if (active.current === controller && !controller.signal.aborted) setError(failure instanceof IncompleteStudyMaterialError ? text("Some pages or sections had no readable text or failed extraction. Use OCR if needed; no partial draft was generated.", "Ορισμένες σελίδες ή ενότητες δεν είχαν αναγνώσιμο κείμενο ή δεν εξήχθησαν. Χρησιμοποίησε OCR αν χρειάζεται· δεν δημιουργήθηκε μερικό προσχέδιο.") : (provider === "chatgpt" ? structuredChatGptError(failure, text) : undefined) ?? text(
        "Could not create a source-supported quiz. Check the file and selected AI, then try again.",
        "Δεν δημιουργήθηκε τεκμηριωμένο κουίζ. Έλεγξε το αρχείο και το επιλεγμένο AI και δοκίμασε ξανά."));
    } finally {
      if (active.current === controller) { active.current = null; setPending(false); }
    }
  }

  async function save() {
    if (!draft || saveActive.current || active.current) return;
    saveActive.current = true;
    setSaving(true);
    setError("");
    try { await saveGeneratedQuiz(draft); await output.copy(draft.title, { questions: draft.questions.map(({ question, options, correctIndex, explanation }) => ({ question, options, correctIndex, explanation })) }); setDraft(null); setSaved(true); }
    catch { setError(text("Could not save this quiz. Existing quizzes were not changed.", "Το κουίζ δεν αποθηκεύτηκε. Τα υπάρχοντα κουίζ δεν άλλαξαν.")); }
    finally { saveActive.current = false; setSaving(false); }
  }

  return <section className="workspace-beta-study-material" aria-label={text("AI quiz", "Κουίζ με AI")}>
    {!file && <p>{text("Choose a study file in Sources and Tools.", "Επίλεξε αρχείο στις Πηγές και τα εργαλεία.")}</p>}
    {file && <>
      <p>{text("Quiz source", "Πηγή κουίζ")}: {studyFileNames(file)}</p>
      <button type="button" className="button secondary" aria-description={betaDescription} disabled={!ready || pending || saving}
        onClick={() => void generate()}>{text("Create quiz with AI", "Δημιούργησε κουίζ με AI")}<FeatureBetaBadge /></button>
      <p>{!supported ? text("Choose supported files; non-PDF files up to 50 MB total.", "Επίλεξε υποστηριζόμενα αρχεία· εκτός PDF έως 50 MB συνολικά.")
        : !ready ? text("Select a connected AI provider and model.", "Επίλεξε συνδεδεμένο πάροχο AI και μοντέλο.")
        : isLocalStudyProvider(provider) ? text("The local AI processes all readable text locally in batches.", "Το τοπικό AI επεξεργάζεται όλο το αναγνώσιμο κείμενο τοπικά σε ομάδες.")
        : text("The selected cloud AI receives all readable text in batches only after confirmation.", "Το επιλεγμένο AI στο cloud λαμβάνει όλο το αναγνώσιμο κείμενο σε ομάδες μόνο αφού επιβεβαιώσεις.")}</p>
    </>}
    {pending && <>
      <p role="status">{progress?.phase === "batch"
        ? text(`Batches: ${progress.completed}/${progress.total} completed.`, `Ομάδες: ${progress.completed}/${progress.total} ολοκληρώθηκαν.`)
        : text("Reading all pages or sections locally…", "Ανάγνωση όλων των σελίδων ή ενοτήτων τοπικά…")}</p>
      <button type="button" className="button secondary" onClick={() => {
        active.current?.abort(); active.current = null; setPending(false);
        setMessage(text("Cancelled. No draft was saved.", "Ακυρώθηκε. Δεν αποθηκεύτηκε πρόχειρο."));
      }}>{text("Cancel generation", "Ακύρωση δημιουργίας")}</button>
    </>}
    {message && <p role="status">{message}</p>}
    {error && <p role="alert">{error}</p>}
    {output.notice}
    {saved && <p role="status">{text("Saved in Quiz. Choose the saved quiz to play.", "Αποθηκεύτηκε στα Κουίζ. Επίλεξε το αποθηκευμένο κουίζ για να παίξεις.")}{" "}
      <button type="button" className="button secondary" onClick={openQuiz}>{text("Open Quiz", "Άνοιγμα Κουίζ")}</button></p>}
    {draft && <>
      {skippedPages > 0 && <p role="note">{text(`${skippedPages} PDF pages had no extractable text and were not analyzed. Use OCR to include text in scanned pages.`, `${skippedPages} σελίδες PDF δεν είχαν αναγνώσιμο κείμενο και δεν αναλύθηκαν. Χρησιμοποίησε OCR για να συμπεριλάβεις κείμενο σαρωμένων σελίδων.`)}</p>}
      <h4>{text("Review draft quiz", "Έλεγχος πρόχειρου κουίζ")}</h4>
      <p>{text("All readable pages or sections were processed. Review the questions against the full source.", "Επεξεργάστηκαν όλες οι αναγνώσιμες σελίδες ή ενότητες. Έλεγξε τις ερωτήσεις με την πλήρη πηγή.")}</p>
      {rejectedItems > 0 && <p role="note">{text(`${rejectedItems} candidate items were omitted because their format or source evidence was invalid. All source batches were processed.`, `Παραλείφθηκαν ${rejectedItems} προτεινόμενα στοιχεία με μη έγκυρη μορφή ή τεκμηρίωση. Επεξεργάστηκαν όλες οι ομάδες πηγών.`)}</p>}
      <ol>{draft.questions.map((question) => <li key={question.question}>
        <strong>{question.question}</strong>
        <ul>{question.options.map((option, index) => <li key={option}>{option}
          {index === question.correctIndex ? text(" (correct)", " (σωστό)") : ""}</li>)}</ul>
        <p>{question.explanation}</p><p>{text("Source excerpt", "Απόσπασμα πηγής")} {question.source}{file && file.length > 1 && sourceLocations[question.source - 1] && <> · {sourceLocations[question.source - 1].title} · {sourceLocations[question.source - 1].page}</>}: {question.quote}</p>
      </li>)}</ol>
      <button type="button" className="button primary" disabled={saving} onClick={() => void save()}>{text("Save quiz", "Αποθήκευση κουίζ")}</button>
      <button type="button" className="button secondary" disabled={saving} onClick={() => setDraft(null)}>{text("Discard quiz", "Απόρριψη κουίζ")}</button>
    </>}
  </section>;
}
