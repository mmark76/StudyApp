import { isDirectApiProvider, directApiDisplayName } from "../../infrastructure/local-companion/localCompanionClient";
import { useEffect, useRef, useState } from "react";
import { useStudyOutput } from "./useStudyOutput";
import { useLanguage } from "../../i18n/LanguageContext";
import { FeatureBetaBadge, useFeatureBetaDescription } from "./FeatureBetaBadge";
import { askLocalModel, generateChatGptPlanQuiz, type LocalPdfExcerpt, structuredChatGptError } from "../../infrastructure/local-companion/localCompanionClient";
import { parseQuizDraft, quizPrompt, sampleQuizExcerpts, type GeneratedQuiz } from "../quiz/generatedQuiz";
import { saveGeneratedQuiz } from "../quiz/generatedQuizRepository";
import { extractLocalStudyChunks, isLocalStudyFileName } from "./localStudyFileExtraction";
import { MAX_STUDY_PDF_BYTES } from "./localStudyPdfs";
import type { StudyProvider } from "./useLocalStudyTalk";

export function WorkspaceAiQuiz({ file, provider, model, connected, connectionId, openQuiz }: {
  file: File | null; provider: StudyProvider; model: string; connected: boolean;
  connectionId?: string | null; openQuiz: () => void;
}) {
  const { text, language } = useLanguage();
  const betaDescription = useFeatureBetaDescription();
  const output = useStudyOutput("quizzes");
  const directApi = isDirectApiProvider(provider) ? provider : false;
  const apiName = directApiDisplayName(provider);
  const [draft, setDraft] = useState<GeneratedQuiz | null>(null);
  const [pending, setPending] = useState(false);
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

  const supported = file && isLocalStudyFileName(file.name) && file.size <= MAX_STUDY_PDF_BYTES;
  const ready = Boolean(supported && model && (provider === "ollama" || (provider === "chatgpt" || directApi) && connected));

  async function generate() {
    if (!file || !ready || active.current || saveActive.current) return;
    const controller = new AbortController();
    active.current = controller;
    setPending(true);
    setDraft(null);
    setSaved(false);
    setMessage("");
    setError("");
    try {
      await output.prepare(controller.signal);
      controller.signal.throwIfAborted();
      const fileTitle = file.name.trim().slice(0, 240);
      const chunks = await extractLocalStudyChunks([file], { overlap: 80, signal: controller.signal, cleanPage: (part) => part.trim() });
      const passages: LocalPdfExcerpt[] = sampleQuizExcerpts(chunks).map((chunk) => ({
        title: fileTitle, page: chunk.page, text: chunk.text, ...(chunk.format ? { format: chunk.format } : {}),
      }));
      controller.signal.throwIfAborted();
      if (!passages.length) throw new Error("No readable excerpts");
      if ((provider === "chatgpt" || directApi) && !window.confirm(directApi ? text(
        `Send ${passages.length} readable excerpts, the title and excerpt locations from “${fileTitle}” to ${apiName}? Charges may apply. No original file or chat history is sent.`,
        `Να σταλούν αναγνώσιμα αποσπάσματα (${passages.length}), ο τίτλος και οι θέσεις τους από «${fileTitle}» στο ${apiName}; Ενδέχεται να υπάρξει χρέωση. Δεν στέλνεται το αρχικό αρχείο ή ιστορικό.`,
      ) : text(
        `Send ${passages.length} readable excerpts from “${fileTitle}” with its title and source locations to your connected ChatGPT account to create a quiz? These excerpts can contain all the text of a short file. The original file is not uploaded.`,
        `Να σταλούν ${passages.length} αναγνώσιμα αποσπάσματα από «${fileTitle}», μαζί με τον τίτλο και τις θέσεις τους, στο συνδεδεμένο ChatGPT για δημιουργία κουίζ; Σε μικρό αρχείο μπορεί να περιλαμβάνουν όλο το κείμενο. Το πρωτότυπο αρχείο δεν αποστέλλεται.`))) {
        setMessage(text("Cancelled. No source text was sent.", "Ακυρώθηκε. Δεν στάλθηκε κείμενο από την πηγή."));
        return;
      }
      controller.signal.throwIfAborted();
      const result = provider === "chatgpt" || directApi
        ? await generateChatGptPlanQuiz(passages, language, model, controller.signal, directApi)
        : await askLocalModel("ollama", { model, message: quizPrompt(language), agent: false, passages }, controller.signal);
      const questions = parseQuizDraft(result.answer, passages);
      if (active.current === controller) setDraft({ id: `quiz-${crypto.randomUUID()}`,
        title: text(`AI quiz: ${fileTitle}`, `Κουίζ AI: ${fileTitle}`).slice(0, 200), sourceTitle: fileTitle, questions });
    } catch (failure) {
      if (active.current === controller && !controller.signal.aborted) setError((provider === "chatgpt" ? structuredChatGptError(failure, text) : undefined) ?? text(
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
      <p>{text("Quiz source", "Πηγή κουίζ")}: {file.name}</p>
      <button type="button" className="button secondary" aria-description={betaDescription} disabled={!ready || pending || saving}
        onClick={() => void generate()}>{text("Create quiz with AI", "Δημιούργησε κουίζ με AI")}<FeatureBetaBadge /></button>
      <p>{!supported ? text("Choose a supported file up to 50 MB.", "Επίλεξε υποστηριζόμενο αρχείο έως 50 MB.")
        : !ready ? text("Select an Ollama model or a connected ChatGPT model.", "Επίλεξε μοντέλο Ollama ή συνδεδεμένο μοντέλο ChatGPT.")
        : provider === "ollama" ? text("Ollama uses up to three sampled excerpts on this computer.", "Το Ollama χρησιμοποιεί έως τρία αποσπάσματα σε αυτόν τον υπολογιστή.")
        : text("ChatGPT receives up to three sampled excerpts only after confirmation.", "Το ChatGPT λαμβάνει έως τρία αποσπάσματα μόνο αφού επιβεβαιώσεις.")}</p>
    </>}
    {pending && <p role="status">{text("Creating draft quiz…", "Δημιουργία πρόχειρου κουίζ…")}</p>}
    {message && <p role="status">{message}</p>}
    {error && <p role="alert">{error}</p>}
    {output.notice}
    {saved && <p role="status">{text("Saved in Quiz. Choose the saved quiz to play.", "Αποθηκεύτηκε στα Κουίζ. Επίλεξε το αποθηκευμένο κουίζ για να παίξεις.")}{" "}
      <button type="button" className="button secondary" onClick={openQuiz}>{text("Open Quiz", "Άνοιγμα Κουίζ")}</button></p>}
    {draft && <>
      <h4>{text("Review draft quiz", "Έλεγχος πρόχειρου κουίζ")}</h4>
      <p>{text("Questions cover sampled excerpts, not the whole file.", "Οι ερωτήσεις καλύπτουν επιλεγμένα αποσπάσματα, όχι ολόκληρο το αρχείο.")}</p>
      <ol>{draft.questions.map((question) => <li key={question.question}>
        <strong>{question.question}</strong>
        <ul>{question.options.map((option, index) => <li key={option}>{option}
          {index === question.correctIndex ? text(" (correct)", " (σωστό)") : ""}</li>)}</ul>
        <p>{question.explanation}</p><p>{text("Source excerpt", "Απόσπασμα πηγής")} {question.source}: {question.quote}</p>
      </li>)}</ol>
      <button type="button" className="button primary" disabled={saving} onClick={() => void save()}>{text("Save quiz", "Αποθήκευση κουίζ")}</button>
      <button type="button" className="button secondary" disabled={saving} onClick={() => setDraft(null)}>{text("Discard quiz", "Απόρριψη κουίζ")}</button>
    </>}
  </section>;
}
