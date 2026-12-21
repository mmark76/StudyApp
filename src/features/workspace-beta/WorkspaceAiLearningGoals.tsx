import { useEffect, useRef, useState } from "react";
import { useLanguage } from "../../i18n/LanguageContext";
import { askLocalModel, generateChatGptPlanGoals, type LocalPdfExcerpt } from "../../infrastructure/local-companion/localCompanionClient";
import { parseLearningGoals, learningGoalsPrompt, sampleGoalExcerpts, saveGeneratedLearningGoals, type LearningGoalDraft } from "./generatedLearningGoals";
import { extractLocalStudyChunks, isLocalStudyFileName, LOCAL_STUDY_FILE_ACCEPT } from "./localStudyFileExtraction";
import { MAX_STUDY_PDF_BYTES } from "./localStudyPdfs";
import type { StudyProvider } from "./useLocalStudyTalk";

export function WorkspaceAiLearningGoals({ files, provider, model, connected, connectionId, openGoals }: {
  files: File[]; provider: StudyProvider; model: string; connected: boolean;
  connectionId?: string | null; openGoals: () => void;
}) {
  const { text, language } = useLanguage();
  const [file, setFile] = useState<File | null>(null);
  const [draft, setDraft] = useState<{ title: string; goals: LearningGoalDraft[] } | null>(null);
  const [pending, setPending] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const previousProvider = useRef(provider);
  const active = useRef<AbortController | null>(null);
  const saveActive = useRef(false);

  useEffect(() => {
    const changed = previousProvider.current !== provider;
    previousProvider.current = provider;
    // Keep an explicitly selected source on provider changes. The separate
    // goals file never enters the ordinary ChatGPT composer.
    if (!changed || files.length) {
      if (provider !== "chatgpt") setFile(files.length === 1 ? files[0] : null);
    }
  }, [provider, files]);
  useEffect(() => {
    setPending(false);
    return () => { active.current?.abort(); active.current = null; };
  }, [provider, model, connected, connectionId, file]);
  useEffect(() => { setDraft(null); setSaved(false); setMessage(""); setError(""); }, [file]);

  const supported = file && isLocalStudyFileName(file.name) && file.size <= MAX_STUDY_PDF_BYTES;
  const ready = Boolean(supported && model && (provider === "ollama" || provider === "chatgpt" && connected));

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
      const fileTitle = file.name.trim().slice(0, 240);
      const chunks = await extractLocalStudyChunks([file], { overlap: 80, signal: controller.signal, cleanPage: (part) => part.trim() });
      const passages: LocalPdfExcerpt[] = sampleGoalExcerpts(chunks).map((chunk) => ({
        title: fileTitle, page: chunk.page, text: chunk.text, ...(chunk.format ? { format: chunk.format } : {}),
      }));
      controller.signal.throwIfAborted();
      if (!passages.length) throw new Error("No readable excerpts");
      if (provider === "chatgpt" && !window.confirm(text(
        `Send ${passages.length} readable excerpts from “${fileTitle}” with its title and source locations to your connected ChatGPT account to create learning goals? These excerpts can contain all the text of a short file. The original file is not uploaded.`,
        `Να σταλούν ${passages.length} αναγνώσιμα αποσπάσματα από «${fileTitle}», μαζί με τον τίτλο και τις θέσεις τους, στο συνδεδεμένο ChatGPT για δημιουργία στόχων μάθησης; Σε μικρό αρχείο μπορεί να περιλαμβάνουν όλο το κείμενο. Το πρωτότυπο αρχείο δεν αποστέλλεται.`))) {
        setMessage(text("Cancelled. No source text was sent.", "Ακυρώθηκε. Δεν στάλθηκε κείμενο από την πηγή."));
        return;
      }
      controller.signal.throwIfAborted();
      const result = provider === "chatgpt"
        ? await generateChatGptPlanGoals(passages, language, model, controller.signal)
        : await askLocalModel("ollama", { model, message: learningGoalsPrompt(language), agent: false, passages }, controller.signal);
      const goals = parseLearningGoals(result.answer, passages);
      if (active.current === controller) setDraft({
        title: text(`Learning goals: ${fileTitle}`, `Στόχοι μάθησης: ${fileTitle}`).slice(0, 200), goals });
    } catch {
      if (active.current === controller && !controller.signal.aborted) setError(text(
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
    try { await saveGeneratedLearningGoals(draft.title, draft.goals.map((goal) => goal.objective)); setDraft(null); setSaved(true); }
    catch { setError(text("Could not save these goals. Existing chapters were not changed.", "Οι στόχοι δεν αποθηκεύτηκαν. Τα υπάρχοντα κεφάλαια δεν άλλαξαν.")); }
    finally { saveActive.current = false; setSaving(false); }
  }

  if (!file && provider !== "chatgpt" && !saved) return null;
  return <section className="workspace-beta-study-material" aria-label={text("AI learning goals", "Στόχοι μάθησης με AI")}>
    {!file && provider === "chatgpt" && <label>
      {text("Choose file for learning goals only", "Επιλογή αρχείου μόνο για στόχους μάθησης")}
      <input type="file" accept={LOCAL_STUDY_FILE_ACCEPT} onChange={(event) => {
        if (event.currentTarget.files?.[0]) setFile(event.currentTarget.files[0]);
        event.currentTarget.value = "";
      }} />
    </label>}
    {file && <>
      <p>{text("Learning goals source", "Πηγή στόχων μάθησης")}: {file.name}</p>
      <button type="button" className="button secondary" disabled={!ready || pending || saving}
        onClick={() => void generate()}>{text("Create learning goals with AI", "Δημιούργησε στόχους μάθησης με AI")}</button>
      {provider === "chatgpt" && <button type="button" className="button secondary" disabled={saving}
        onClick={() => setFile(null)}>{text("Clear learning goals source", "Αφαίρεση πηγής στόχων μάθησης")}</button>}
      <p>{!supported ? text("Choose a supported file up to 50 MB.", "Επίλεξε υποστηριζόμενο αρχείο έως 50 MB.")
        : !ready ? text("Select an Ollama model or a connected ChatGPT model.", "Επίλεξε μοντέλο Ollama ή συνδεδεμένο μοντέλο ChatGPT.")
        : provider === "ollama" ? text("Ollama uses up to three sampled excerpts on this computer.", "Το Ollama χρησιμοποιεί έως τρία αποσπάσματα σε αυτόν τον υπολογιστή.")
        : text("ChatGPT receives up to three sampled excerpts only after confirmation.", "Το ChatGPT λαμβάνει έως τρία αποσπάσματα μόνο αφού επιβεβαιώσεις.")}</p>
    </>}
    {pending && <p role="status">{text("Creating draft learning goals…", "Δημιουργία πρόχειρων στόχων μάθησης…")}</p>}
    {message && <p role="status">{message}</p>}
    {error && <p role="alert">{error}</p>}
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
