import { useEffect, useRef, useState } from "react";
import { useLanguage } from "../../i18n/LanguageContext";
import { askLocalModel, type LocalPdfExcerpt } from "../../infrastructure/local-companion/localCompanionClient";
import type { LocalStudyFile } from "../../shared/types/models";
import { savePracticeFlashcardBatch } from "../content-import/practiceContentRepository";
import { extractLocalStudyChunks, isLocalStudyFileName } from "./localStudyFileExtraction";
import { MAX_STUDY_PDF_BYTES } from "./localStudyPdfs";
import { flashcardPrompt, pickFlashcardExcerpts, readAiFlashcardDrafts, type AiFlashcardDraft } from "./localAiFlashcards";

export function WorkspaceAiFlashcards({ file, model }: { file: LocalStudyFile; model: string }) {
  const { language, text } = useLanguage();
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
  }, [model, file.id]);

  if (!isLocalStudyFileName(file.fileName)) return null;

  async function generate() {
    if (!model || request.current || saveInProgress.current || file.size > MAX_STUDY_PDF_BYTES) return;
    const controller = new AbortController();
    request.current = controller;
    setPending(true);
    setDraft(null);
    setMessage("");
    setError("");
    try {
      const source = new File([file.data], file.fileName, { type: file.mimeType });
      const chunks = await extractLocalStudyChunks([source], {
        overlap: 80, signal: controller.signal, cleanPage: (part) => part.trim(),
      });
      const passages: LocalPdfExcerpt[] = pickFlashcardExcerpts(chunks).map((chunk) => ({
        title: file.title.slice(0, 240) || file.fileName.slice(0, 240), page: chunk.page,
        text: chunk.text, ...(chunk.format ? { format: chunk.format } : {}),
      }));
      controller.signal.throwIfAborted();
      if (!passages.length) throw new Error("No readable selected text");
      const { answer } = await askLocalModel("ollama", {
        model, message: flashcardPrompt(language), agent: false, passages, pdfOverview: "sampled",
      }, controller.signal);
      const cards = readAiFlashcardDrafts(answer, passages);
      if (request.current === controller) setDraft({ cards, passages });
    } catch {
      if (request.current === controller) setError(text(
        "Could not create source-supported cards. Check that the selected file has readable text and Ollama is running locally, then try again.",
        "Δεν δημιουργήθηκαν κάρτες τεκμηριωμένες από το υλικό. Έλεγξε αν το αρχείο έχει αναγνώσιμο κείμενο και αν το Ollama τρέχει τοπικά και δοκίμασε ξανά."));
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
    <button className="button secondary" type="button" disabled={!model || pending || saving || file.size > MAX_STUDY_PDF_BYTES}
      onClick={() => void generate()}>{text("Create flashcards with AI", "Δημιούργησε κάρτες με AI")}</button>
    <p>{!model ? text("Select a model in Ollama to create cards from this file.", "Επίλεξε μοντέλο στο Ollama για να φτιάξεις κάρτες από το αρχείο.")
      : file.size > MAX_STUDY_PDF_BYTES ? text("This file exceeds the 50 MB limit.", "Το αρχείο υπερβαίνει το όριο των 50 MB.")
      : text("Uses readable excerpts from this file with Ollama on this computer.", "Χρησιμοποιεί αναγνώσιμα αποσπάσματα του αρχείου με το Ollama σε αυτόν τον υπολογιστή.")}</p>
    {pending && <p role="status">{text("Creating draft cards…", "Δημιουργία πρόχειρων καρτών…")}</p>}
    {error && <p role="alert">{error}</p>}
    {message && <p role="status">{message}</p>}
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
