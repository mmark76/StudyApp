import { useEffect, useRef, useState } from "react";
import { useLanguage } from "../../i18n/LanguageContext";
import { askLocalModel, generateChatGptPlanFlashcards, type LocalPdfExcerpt, structuredChatGptError } from "../../infrastructure/local-companion/localCompanionClient";
import { savePracticeFlashcardBatch } from "../content-import/practiceContentRepository";
import { extractLocalStudyChunks, isLocalStudyFileName } from "./localStudyFileExtraction";
import { MAX_STUDY_PDF_BYTES } from "./localStudyPdfs";
import { flashcardPrompt, pickFlashcardExcerpts, readAiFlashcardDrafts, type AiFlashcardDraft } from "./localAiFlashcards";

export function WorkspaceAiFlashcards({ file, provider, ready, model, connectionId, openFlashcards }: { file: File; provider: "ollama" | "chatgpt" | "lm-studio" | "openai-api"; ready: boolean; model?: string; connectionId?: string | null; openFlashcards: () => void }) {
  const { language, text } = useLanguage();
  const directApi = provider === "openai-api";
  const [pending, setPending] = useState(false);
  const [saving, setSaving] = useState(false);
  const [draft, setDraft] = useState<{ cards: AiFlashcardDraft[]; passages: LocalPdfExcerpt[] } | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const request = useRef<AbortController | null>(null);
  const saveInProgress = useRef(false);

  useEffect(() => {
    setPending(false);
    return () => { request.current?.abort(); request.current = null; };
  }, [ready, provider, model, connectionId, file]);

  if (!isLocalStudyFileName(file.name)) return null;

  async function generate() {
    if (!ready || provider === "lm-studio" || (provider === "ollama" && !model) || request.current || saveInProgress.current || file.size > MAX_STUDY_PDF_BYTES) return;
    if ((provider === "chatgpt" || directApi) && !window.confirm(directApi ? text(
        `Send up to five readable excerpts, the title and excerpt locations from “${file.name}” to OpenAI API? Charges may apply. No original file or chat history is sent.`,
        `Να σταλούν αναγνώσιμα αποσπάσματα (έως πέντε), ο τίτλος και οι θέσεις τους από «${file.name}» στο OpenAI API; Ενδέχεται να υπάρξει χρέωση. Δεν στέλνεται το αρχικό αρχείο ή ιστορικό.`,
      ) : text(
      `Send up to five readable excerpts and the file title of “${file.name}” to your connected ChatGPT account to create draft flashcards? The original file is not uploaded; excerpts may contain all the text of a short file. Review before saving.`,
      `Να σταλούν έως πέντε αναγνώσιμα αποσπάσματα και ο τίτλος του αρχείου «${file.name}» στο συνδεδεμένο ChatGPT για πρόχειρες κάρτες; Το πρωτότυπο αρχείο δεν αποστέλλεται· τα αποσπάσματα μπορεί να περιέχουν όλο το κείμενο ενός μικρού αρχείου. Ελέγχεις τις κάρτες πριν τις αποθηκεύσεις.`))) return;
    const controller = new AbortController();
    request.current = controller;
    setPending(true);
    setDraft(null);
    setMessage("");
    setError("");
    try {
      const chunks = await extractLocalStudyChunks([file], {
        overlap: 80, signal: controller.signal, cleanPage: (part) => part.trim(),
      });
      const passages: LocalPdfExcerpt[] = pickFlashcardExcerpts(chunks).map((chunk) => ({
        title: file.name.slice(0, 240), page: chunk.page,
        text: chunk.text, ...(chunk.format ? { format: chunk.format } : {}),
      }));
      controller.signal.throwIfAborted();
      if (!passages.length) throw new Error("No readable selected text");
      const { answer } = provider === "chatgpt" || directApi
        ? await generateChatGptPlanFlashcards(passages, language, model, controller.signal, directApi)
        : await askLocalModel("ollama", { model: model!, message: flashcardPrompt(language),
          agent: false, passages, pdfOverview: "sampled" }, controller.signal);
      const cards = readAiFlashcardDrafts(answer, passages);
      if (request.current === controller) setDraft({ cards, passages });
    } catch (failure) {
      if (request.current === controller) setError((provider === "chatgpt" ? structuredChatGptError(failure, text) : undefined) ?? text(
        "Could not create source-supported cards. Check that the selected file has readable text and the selected AI is available, then try again.",
        "Δεν δημιουργήθηκαν κάρτες τεκμηριωμένες από το υλικό. Έλεγξε αν το αρχείο έχει αναγνώσιμο κείμενο και αν το επιλεγμένο AI είναι διαθέσιμο και δοκίμασε ξανά."));
    } finally {
      if (request.current === controller) { request.current = null; setPending(false); }
    }
  }

  async function save() {
    if (!draft || saveInProgress.current || request.current) return;
    saveInProgress.current = true;
    setSaving(true);
    setError("");
    try {
      await savePracticeFlashcardBatch(draft.passages[0].title, draft.cards);
      setDraft(null);
      setMessage(text("Cards saved in a new practice chapter.", "Οι κάρτες αποθηκεύτηκαν σε νέο κεφάλαιο εξάσκησης."));
    } catch {
      setError(text("Could not save your cards. Existing cards were not changed.", "Δεν αποθηκεύτηκαν οι κάρτες. Οι υπάρχουσες κάρτες δεν άλλαξαν."));
    } finally {
      saveInProgress.current = false;
      setSaving(false);
    }
  }

  return <section aria-label={text("AI flashcards", "Κάρτες με AI")}>
    <button className="button secondary" type="button" disabled={!ready || pending || saving || file.size > MAX_STUDY_PDF_BYTES}
      onClick={() => void generate()}>{text("Create flashcards with AI", "Δημιούργησε κάρτες με AI")}</button>
    <p>{text("Flashcard source", "Πηγή καρτών")}: {file.name}</p>
    <p>{!ready ? text("Choose an Ollama model or connected ChatGPT in the Talk Bar.", "Επίλεξε μοντέλο Ollama ή συνδεδεμένο ChatGPT στη γραμμή συνομιλίας.")
      : file.size > MAX_STUDY_PDF_BYTES ? text("This file exceeds the 50 MB limit.", "Το αρχείο υπερβαίνει το όριο των 50 MB.")
      : provider === "ollama" ? text("Ollama on this computer uses up to five readable excerpts from this file.", "Το Ollama σε αυτόν τον υπολογιστή χρησιμοποιεί έως πέντε αναγνώσιμα αποσπάσματα του αρχείου.")
      : directApi ? text("OpenAI API receives up to five readable excerpts and the file title only after confirmation. API charges may apply.", "Το OpenAI API λαμβάνει έως πέντε αναγνώσιμα αποσπάσματα και τον τίτλο μόνο μετά από επιβεβαίωση. Ενδέχεται να υπάρξει χρέωση.")
      : text("After confirmation, sends up to five readable excerpts and the title to your connected ChatGPT account. Nothing is saved until you choose Save.", "Μετά την επιβεβαίωση, στέλνει έως πέντε αναγνώσιμα αποσπάσματα και τον τίτλο στον λογαριασμό ChatGPT. Δεν αποθηκεύεται τίποτα πριν επιλέξεις Αποθήκευση.")}</p>
    {pending && <p role="status">{text("Creating draft cards…", "Δημιουργία πρόχειρων καρτών…")}</p>}
    {error && <p role="alert">{error}</p>}
    {message && <p role="status">{message}{" "}
      <button className="button secondary" type="button" onClick={openFlashcards}>{text("Open Flashcards", "Άνοιγμα καρτών")}</button></p>}
    {draft && <>
      <h4>{text("Review draft cards", "Έλεγχος πρόχειρων καρτών")}</h4>
      <ol>{draft.cards.map((card) => <li key={card.question}>
        <strong>{card.question}</strong><p>{card.answer}</p>
        <p>{text("Excerpt", "Απόσπασμα")} {card.source}: {card.quote}</p>
      </li>)}</ol>
      <button className="button primary" type="button" disabled={saving} onClick={() => void save()}>{text("Save cards", "Αποθήκευση καρτών")}</button>
      <button className="button secondary" type="button" disabled={saving} onClick={() => { setDraft(null); setError(""); }}>{text("Discard draft", "Απόρριψη πρόχειρου")}</button>
    </>}
  </section>;
}
