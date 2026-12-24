import { isDirectApiProvider, directApiDisplayName } from "../../infrastructure/local-companion/localCompanionClient";
import { useEffect, useRef, useState } from "react";
import { useStudyOutput } from "./useStudyOutput";
import { useLanguage } from "../../i18n/LanguageContext";
import { FeatureBetaBadge, useFeatureBetaDescription } from "./FeatureBetaBadge";
import { askLocalModel, generateChatGptPlanGoals, type LocalPdfExcerpt, structuredChatGptError } from "../../infrastructure/local-companion/localCompanionClient";
import { parseLearningGoals, learningGoalsPrompt, sampleGoalExcerpts, saveGeneratedLearningGoals, type LearningGoalDraft } from "./generatedLearningGoals";
import { extractLocalStudyChunks, isLocalStudyFileName } from "./localStudyFileExtraction";
import { MAX_STUDY_PDF_BYTES } from "./localStudyPdfs";
import type { StudyProvider } from "./useLocalStudyTalk";

export function WorkspaceAiLearningGoals({ file, provider, model, connected, connectionId, openGoals }: {
  file: File | null; provider: StudyProvider; model: string; connected: boolean;
  connectionId?: string | null; openGoals: () => void;
}) {
  const { text, language } = useLanguage();
  const betaDescription = useFeatureBetaDescription();
  const output = useStudyOutput("learning-goals");
  const directApi = isDirectApiProvider(provider) ? provider : false;
  const apiName = directApiDisplayName(provider);
  const [draft, setDraft] = useState<{ title: string; goals: LearningGoalDraft[] } | null>(null);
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
      const passages: LocalPdfExcerpt[] = sampleGoalExcerpts(chunks).map((chunk) => ({
        title: fileTitle, page: chunk.page, text: chunk.text, ...(chunk.format ? { format: chunk.format } : {}),
      }));
      controller.signal.throwIfAborted();
      if (!passages.length) throw new Error("No readable excerpts");
      if ((provider === "chatgpt" || directApi) && !window.confirm(directApi ? text(
        `Send ${passages.length} readable excerpts, the title and excerpt locations from “${fileTitle}” to ${apiName}? Charges may apply. No original file or chat history is sent.`,
        `Να σταλούν αναγνώσιμα αποσπάσματα (${passages.length}), ο τίτλος και οι θέσεις τους από «${fileTitle}» στο ${apiName}; Ενδέχεται να υπάρξει χρέωση. Δεν στέλνεται το αρχικό αρχείο ή ιστορικό.`,
      ) : text(
        `Send ${passages.length} readable excerpts from “${fileTitle}” with its title and source locations to your connected ChatGPT account to create learning goals? These excerpts can contain all the text of a short file. The original file is not uploaded.`,
        `Να σταλούν ${passages.length} αναγνώσιμα αποσπάσματα από «${fileTitle}», μαζί με τον τίτλο και τις θέσεις τους, στο συνδεδεμένο ChatGPT για δημιουργία στόχων μάθησης; Σε μικρό αρχείο μπορεί να περιλαμβάνουν όλο το κείμενο. Το πρωτότυπο αρχείο δεν αποστέλλεται.`))) {
        setMessage(text("Cancelled. No source text was sent.", "Ακυρώθηκε. Δεν στάλθηκε κείμενο από την πηγή."));
        return;
      }
      controller.signal.throwIfAborted();
      const result = provider === "chatgpt" || directApi
        ? await generateChatGptPlanGoals(passages, language, model, controller.signal, directApi)
        : await askLocalModel("ollama", { model, message: learningGoalsPrompt(language), agent: false, passages }, controller.signal);
      const goals = parseLearningGoals(result.answer, passages);
      if (active.current === controller) setDraft({
        title: text(`Learning goals: ${fileTitle}`, `Στόχοι μάθησης: ${fileTitle}`).slice(0, 200), goals });
    } catch (failure) {
      if (active.current === controller && !controller.signal.aborted) setError((provider === "chatgpt" ? structuredChatGptError(failure, text) : undefined) ?? text(
        "Could not create source-supported learning goals. Check the file and selected AI, then try again.",
        "Δεν δημιουργήθηκαν τεκμηριωμένοι στόχοι μάθησης. Έλεγξε το αρχείο και το επιλεγμένο AI και δοκίμασε ξανά."));
    } finally {
      if (active.current === controller) { active.current = null; setPending(false); }
    }
  }

  async function save() {
    if (!draft || saveActive.current || active.current) return;
    saveActive.current = true;
    setSaving(true);
    setError("");
    try { await saveGeneratedLearningGoals(draft.title, draft.goals.map((goal) => goal.objective)); await output.copy(draft.title, { items: draft.goals.map(goal => goal.objective) }); setDraft(null); setSaved(true); }
    catch { setError(text("Could not save these goals. Existing chapters were not changed.", "Οι στόχοι δεν αποθηκεύτηκαν. Τα υπάρχοντα κεφάλαια δεν άλλαξαν.")); }
    finally { saveActive.current = false; setSaving(false); }
  }

  return <section className="workspace-beta-study-material" aria-label={text("AI learning goals", "Στόχοι μάθησης με AI")}>
    {!file && <p>{text("Choose a study file in Sources and Tools.", "Επίλεξε αρχείο στις Πηγές και τα εργαλεία.")}</p>}
    {file && <>
      <p>{text("Learning goals source", "Πηγή στόχων μάθησης")}: {file.name}</p>
      <button type="button" className="button secondary" aria-description={betaDescription} disabled={!ready || pending || saving}
        onClick={() => void generate()}>{text("Create learning goals with AI", "Δημιούργησε στόχους μάθησης με AI")}<FeatureBetaBadge /></button>
      <p>{!supported ? text("Choose a supported file up to 50 MB.", "Επίλεξε υποστηριζόμενο αρχείο έως 50 MB.")
        : !ready ? text("Select an Ollama model or a connected ChatGPT model.", "Επίλεξε μοντέλο Ollama ή συνδεδεμένο μοντέλο ChatGPT.")
        : provider === "ollama" ? text("Ollama uses up to three sampled excerpts on this computer.", "Το Ollama χρησιμοποιεί έως τρία αποσπάσματα σε αυτόν τον υπολογιστή.")
        : text("ChatGPT receives up to three sampled excerpts only after confirmation.", "Το ChatGPT λαμβάνει έως τρία αποσπάσματα μόνο αφού επιβεβαιώσεις.")}</p>
    </>}
    {pending && <p role="status">{text("Creating draft learning goals…", "Δημιουργία πρόχειρων στόχων μάθησης…")}</p>}
    {message && <p role="status">{message}</p>}
    {error && <p role="alert">{error}</p>}
    {output.notice}
    {saved && <p role="status">{text("Saved in a new practice chapter.", "Αποθηκεύτηκαν σε νέο κεφάλαιο εξάσκησης.")}{" "}
      <button type="button" className="button secondary" onClick={openGoals}>{text("Open Learning Goals", "Άνοιγμα στόχων μάθησης")}</button></p>}
    {draft && <>
      <h4>{text("Review draft learning goals", "Έλεγχος πρόχειρων στόχων μάθησης")}</h4>
      <p>{text("Goals are based on sampled excerpts, not the whole file.", "Οι στόχοι βασίζονται σε επιλεγμένα αποσπάσματα, όχι ολόκληρο το αρχείο.")}</p>
      <ol>{draft.goals.map((goal) => <li key={goal.objective}>
        <strong>{goal.objective}</strong>
        <p>{text("Source excerpt", "Απόσπασμα πηγής")} {goal.source}: {goal.quote}</p>
      </li>)}</ol>
      <button type="button" className="button primary" disabled={saving} onClick={() => void save()}>{text("Save learning goals", "Αποθήκευση στόχων μάθησης")}</button>
      <button type="button" className="button secondary" disabled={saving} onClick={() => setDraft(null)}>{text("Discard learning goals", "Απόρριψη στόχων μάθησης")}</button>
    </>}
  </section>;
}
