import { isDirectApiProvider, directApiDisplayName, type DirectApiProvider } from "../../infrastructure/local-companion/localCompanionClient";
import { useEffect, useRef, useState } from "react";
import { useStudyOutput } from "./useStudyOutput";
import { useLanguage } from "../../i18n/LanguageContext";
import { FeatureBetaBadge, useFeatureBetaDescription } from "./FeatureBetaBadge";
import { askLocalModel, generateChatGptPlanFlashcards, type LocalPdfExcerpt, structuredChatGptError } from "../../infrastructure/local-companion/localCompanionClient";
import { savePracticeFlashcardBatch } from "../content-import/practiceContentRepository";
import { extractLocalStudyChunks, isLocalStudyFileName } from "./localStudyFileExtraction";
import { MAX_STUDY_PDF_BYTES } from "./localStudyPdfs";
import { flashcardPrompt, pickFlashcardExcerpts, readAiFlashcardDrafts, MAX_LOCAL_FLASHCARD_BATCHES, type AiFlashcardDraft } from "./localAiFlashcards";
import { generateLocalCompleteFlashcards, LocalFlashcardBatchError, LocalFlashcardCoverageError, type FlashcardCoverage, type FlashcardProgress } from "./localCompleteFlashcards";

const CARDS_PER_PAGE = 25;

export function WorkspaceAiFlashcards({ file, provider, ready, model, connectionId, openFlashcards }: { file: File; provider: "ollama" | "chatgpt" | "lm-studio" | DirectApiProvider; ready: boolean; model?: string; connectionId?: string | null; openFlashcards: () => void }) {
  const { language, text } = useLanguage();
  const betaDescription = useFeatureBetaDescription();
  const output = useStudyOutput("flashcards");
  const directApi = isDirectApiProvider(provider) ? provider : false;
  const apiName = directApiDisplayName(provider);
  const [pending, setPending] = useState(false);
  const [saving, setSaving] = useState(false);
  const [draft, setDraft] = useState<{ cards: AiFlashcardDraft[]; passages: LocalPdfExcerpt[]; coverage?: FlashcardCoverage } | null>(null);
  const [progress, setProgress] = useState<FlashcardProgress | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [cancelled, setCancelled] = useState(false);
  const [page, setPage] = useState(0);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const request = useRef<AbortController | null>(null);
  const saveInProgress = useRef(false);

  useEffect(() => {
    setPending(false);
    setDraft(null);
    setMessage("");
    setError("");
    setCancelled(false);
    return () => { request.current?.abort(); request.current = null; };
  }, [ready, provider, model, connectionId, file]);

  useEffect(() => {
    if (!pending || provider !== "ollama") return;
    const start = Date.now();
    const timer = window.setInterval(() => setElapsed(Math.floor((Date.now() - start) / 1000)), 1000);
    return () => window.clearInterval(timer);
  }, [pending, provider]);

  if (!isLocalStudyFileName(file.name)) return null;

  async function generate() {
    if (!ready || provider === "lm-studio" || (provider === "ollama" && !model) || request.current || saveInProgress.current || file.size > MAX_STUDY_PDF_BYTES) return;
    if ((provider === "chatgpt" || directApi) && !window.confirm(directApi ? text(
        `Send up to five readable excerpts, the title and excerpt locations from “${file.name}” to ${apiName}? Charges may apply. No original file or chat history is sent.`,
        `Να σταλούν αναγνώσιμα αποσπάσματα (έως πέντε), ο τίτλος και οι θέσεις τους από «${file.name}» στο ${apiName}; Ενδέχεται να υπάρξει χρέωση. Δεν στέλνεται το αρχικό αρχείο ή ιστορικό.`,
      ) : text(
      `Send up to five readable excerpts and the file title of “${file.name}” to your connected ChatGPT account to create draft flashcards? The original file is not uploaded; excerpts may contain all the text of a short file. Review before saving.`,
      `Να σταλούν έως πέντε αναγνώσιμα αποσπάσματα και ο τίτλος του αρχείου «${file.name}» στο συνδεδεμένο ChatGPT για πρόχειρες κάρτες; Το πρωτότυπο αρχείο δεν αποστέλλεται· τα αποσπάσματα μπορεί να περιέχουν όλο το κείμενο ενός μικρού αρχείου. Ελέγχεις τις κάρτες πριν τις αποθηκεύσεις.`))) return;
    const controller = new AbortController();
    request.current = controller;
    setPending(true);
    setDraft(null);
    setPage(0);
    setProgress(null);
    setElapsed(0);
    setCancelled(false);
    setMessage("");
    setError("");
    try {
      await output.prepare(controller.signal);
      controller.signal.throwIfAborted();
      if (provider === "ollama") {
        const result = await generateLocalCompleteFlashcards(file, async (passages, retry) => {
          const { answer } = await askLocalModel("ollama", { model: model!, message: flashcardPrompt(language, retry),
            agent: false, passages, pdfOverview: "sampled" }, controller.signal);
          return answer;
        }, next => { if (request.current === controller) setProgress(next); }, controller.signal);
        if (request.current === controller) setDraft(result);
        return;
      }
      const chunks = await extractLocalStudyChunks([file], {
        overlap: 80, signal: controller.signal, cleanPage: (part) => part.trim(),
      });
      const passages: LocalPdfExcerpt[] = pickFlashcardExcerpts(chunks).map((chunk) => ({
        title: file.name.slice(0, 240), page: chunk.page,
        text: chunk.text, ...(chunk.format ? { format: chunk.format } : {}),
      }));
      controller.signal.throwIfAborted();
      if (!passages.length) throw new Error("No readable selected text");
      const { answer } = await generateChatGptPlanFlashcards(passages, language, model, controller.signal, directApi);
      const cards = readAiFlashcardDrafts(answer, passages);
      if (request.current === controller) setDraft({ cards, passages });
    } catch (failure) {
      if (request.current !== controller || controller.signal.aborted) return;
      if (provider === "ollama" && failure instanceof LocalFlashcardCoverageError) {
        setError(failure.reason === "too-large" ? text(`This file needs more than ${MAX_LOCAL_FLASHCARD_BATCHES} local batches. Split the document and try again. Nothing was saved.`,
          `Το αρχείο χρειάζεται περισσότερες από ${MAX_LOCAL_FLASHCARD_BATCHES} τοπικές ομάδες. Χώρισε το έγγραφο και δοκίμασε ξανά. Δεν αποθηκεύτηκε τίποτα.`)
          : failure.reason === "incomplete" ? text("Some pages or sections had no readable text or failed extraction. No cards were generated or saved.",
            "Ορισμένες σελίδες ή ενότητες δεν είχαν αναγνώσιμο κείμενο ή δεν εξήχθησαν. Δεν δημιουργήθηκαν ούτε αποθηκεύτηκαν κάρτες.")
          : text(`All ${failure.batches} batches returned no supported cards. Elapsed: ${Math.floor(failure.elapsedSeconds / 60)}:${String(failure.elapsedSeconds % 60).padStart(2, "0")}. Nothing was saved.`, `Και οι ${failure.batches} ομάδες δεν επέστρεψαν τεκμηριωμένες κάρτες. Χρόνος: ${Math.floor(failure.elapsedSeconds / 60)}:${String(failure.elapsedSeconds % 60).padStart(2, "0")}. Δεν αποθηκεύτηκε τίποτα.`));
      } else if (provider === "ollama" && failure instanceof LocalFlashcardBatchError) {
        const duration = `${Math.floor(failure.elapsedSeconds / 60)}:${String(failure.elapsedSeconds % 60).padStart(2, "0")}`;
        const details = {
          timeout: text("The local model did not finish this request within 15 minutes. Try a faster model.", "Το τοπικό μοντέλο δεν ολοκλήρωσε το αίτημα σε 15 λεπτά. Δοκίμασε ταχύτερο μοντέλο."),
          format: text("The model did not return valid card JSON after two attempts. Try another local model.", "Το μοντέλο δεν επέστρεψε έγκυρο JSON καρτών μετά από δύο προσπάθειες. Δοκίμασε άλλο τοπικό μοντέλο."),
          unsupported: text("Evidence quotes did not match the cited text after validation and retry. Try another local model.", "Τα τεκμήρια δεν αντιστοιχούσαν στο κείμενο μετά τον έλεγχο και τη νέα προσπάθεια. Δοκίμασε άλλο τοπικό μοντέλο."),
          request: text("The local model request failed. Check that Ollama and the selected model are running.", "Το αίτημα του τοπικού μοντέλου απέτυχε. Έλεγξε ότι λειτουργούν το Ollama και το επιλεγμένο μοντέλο."),
          extraction: text("Readable text could not be extracted from the selected file.", "Δεν ήταν δυνατή η εξαγωγή αναγνώσιμου κειμένου από το επιλεγμένο αρχείο."),
        };
        const position = failure.batch ? text(`Batch ${failure.batch}/${failure.total} failed (${failure.batch - 1} completed).`, `Απέτυχε η ομάδα ${failure.batch}/${failure.total} (${failure.batch - 1} ολοκληρώθηκαν).`) : text("File extraction failed.", "Απέτυχε η εξαγωγή του αρχείου.");
        setError([position, text(`Elapsed: ${duration}.`, `Χρόνος: ${duration}.`), details[failure.reason], text("No cards were saved.", "Δεν αποθηκεύτηκαν κάρτες.")].join(" "));
      } else setError((provider === "chatgpt" ? structuredChatGptError(failure, text) : undefined) ?? text(
        "Could not create source-supported cards. Check that the selected file has readable text and the selected AI is available, then try again. No cards were saved.",
        "Δεν δημιουργήθηκαν κάρτες τεκμηριωμένες από το υλικό. Έλεγξε αν το αρχείο έχει αναγνώσιμο κείμενο και αν το επιλεγμένο AI είναι διαθέσιμο και δοκίμασε ξανά. Δεν αποθηκεύτηκαν κάρτες."));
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
      await output.copy(draft.passages[0].title, { cards: draft.cards.map(({ question, answer }) => ({ question, answer, tags: [] })) });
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
    <button className="button secondary" type="button" aria-description={betaDescription} disabled={!ready || pending || saving || file.size > MAX_STUDY_PDF_BYTES}
      onClick={() => void generate()}>{provider === "ollama" && (cancelled || error) && !draft
        ? text("Retry flashcards", "Νέα προσπάθεια καρτών") : text("Create flashcards with AI", "Δημιούργησε κάρτες με AI")}<FeatureBetaBadge /></button>
    <p>{text("Flashcard source", "Πηγή καρτών")}: {file.name}</p>
    <p>{!ready ? text("Choose an Ollama model or connected ChatGPT in the Talk Bar.", "Επίλεξε μοντέλο Ollama ή συνδεδεμένο ChatGPT στη γραμμή συνομιλίας.")
      : file.size > MAX_STUDY_PDF_BYTES ? text("This file exceeds the 50 MB limit.", "Το αρχείο υπερβαίνει το όριο των 50 MB.")
      : provider === "ollama" ? text(`Ollama reads the complete file locally in up to ${MAX_LOCAL_FLASHCARD_BATCHES} batches, with up to 15 minutes per request and one corrective retry for invalid output. Large files can take a long time. Nothing is saved until review.`,
        `Το Ollama διαβάζει ολόκληρο το αρχείο τοπικά σε έως ${MAX_LOCAL_FLASHCARD_BATCHES} ομάδες, με έως 15 λεπτά ανά αίτημα και μία διορθωτική προσπάθεια για μη έγκυρη απάντηση. Τα μεγάλα αρχεία μπορεί να χρειαστούν πολύ χρόνο. Τίποτα δεν αποθηκεύεται πριν τον έλεγχο.`)
      : directApi ? text(`${apiName} receives up to five readable excerpts and the file title only after confirmation. API charges may apply.`, `Το ${apiName} λαμβάνει έως πέντε αναγνώσιμα αποσπάσματα και τον τίτλο μόνο μετά από επιβεβαίωση. Ενδέχεται να υπάρξει χρέωση.`)
      : text("After confirmation, sends up to five readable excerpts and the title to your connected ChatGPT account. Nothing is saved until you choose Save.", "Μετά την επιβεβαίωση, στέλνει έως πέντε αναγνώσιμα αποσπάσματα και τον τίτλο στον λογαριασμό ChatGPT. Δεν αποθηκεύεται τίποτα πριν επιλέξεις Αποθήκευση.")}</p>
    {pending && <>
      <p role="status">{provider === "ollama" && progress?.phase === "extract" ? text("Reading the selected file locally…", "Ανάγνωση του αρχείου τοπικά…")
        : provider === "ollama" && progress?.phase === "batch" && progress.retrying ? text(`Retrying batch ${progress.completed + 1}/${progress.total}: checking card format and evidence again (${progress.completed} completed).`, `Νέα προσπάθεια ομάδας ${progress.completed + 1}/${progress.total}: έλεγχος μορφής και τεκμηρίων (${progress.completed} ολοκληρώθηκαν).`)
        : provider === "ollama" && progress?.phase === "batch" ? text(`Local batches: ${progress.completed}/${progress.total} completed (${progress.total - progress.completed} remaining).`,
          `Τοπικές ομάδες: ${progress.completed}/${progress.total} ολοκληρώθηκαν (${progress.total - progress.completed} απομένουν).`)
        : text("Creating draft cards…", "Δημιουργία πρόχειρων καρτών…")}</p>
      {provider === "ollama" && <>
        <p>{text("Elapsed", "Χρόνος που πέρασε")}: {Math.floor(elapsed / 60)}:{String(elapsed % 60).padStart(2, "0")}</p>
        <button type="button" className="button secondary" onClick={() => {
          request.current?.abort(); request.current = null; setPending(false); setCancelled(true);
          setMessage(text("Cancelled. No further local batches will run; the current model request may still be finishing. Nothing was saved.",
            "Ακυρώθηκε. Δεν θα εκτελεστούν άλλες τοπικές ομάδες· το τρέχον αίτημα του μοντέλου μπορεί ακόμη να ολοκληρώνεται. Δεν αποθηκεύτηκε τίποτα."));
        }}>{text("Cancel flashcards", "Ακύρωση καρτών")}</button>
      </>}
    </>}
    {error && <p role="alert">{error}</p>}
    {output.notice}
    {message && <p role="status">{message}{" "}
      {!cancelled && <button className="button secondary" type="button" onClick={openFlashcards}>{text("Open Flashcards", "Άνοιγμα καρτών")}</button>}</p>}
    {draft && <>
      <h4>{text("Review draft cards", "Έλεγχος πρόχειρων καρτών")}</h4>
      {draft.coverage && <p>{text(`Processed all ${draft.coverage.sections} readable pages or sections, ${draft.coverage.chunks} excerpts in ${draft.coverage.batches} batches. ${draft.cards.length} cards; ${draft.coverage.emptyBatches} batches returned no cards, ${draft.coverage.duplicates} duplicate questions omitted.`,
        `Επεξεργάστηκαν και οι ${draft.coverage.sections} αναγνώσιμες σελίδες ή ενότητες, ${draft.coverage.chunks} αποσπάσματα σε ${draft.coverage.batches} ομάδες. ${draft.cards.length} κάρτες· ${draft.coverage.emptyBatches} ομάδες δεν επέστρεψαν κάρτες, ${draft.coverage.duplicates} διπλές ερωτήσεις παραλείφθηκαν.`)}</p>}
      <ol start={page * CARDS_PER_PAGE + 1}>{draft.cards.slice(page * CARDS_PER_PAGE, (page + 1) * CARDS_PER_PAGE).map((card) => <li key={card.question}>
        <strong>{card.question}</strong><p>{card.answer}</p>
        <p>{text("Excerpt", "Απόσπασμα")} {card.source}{draft.coverage && <> · {draft.passages[card.source - 1].format === "pptx" ? text("Slide", "Διαφάνεια") : draft.passages[card.source - 1].format ? text("Part", "Μέρος") : text("Page", "Σελίδα")} {draft.passages[card.source - 1].page}</>}: {card.quote}</p>
      </li>)}</ol>
      {draft.cards.length > CARDS_PER_PAGE && <div>
        <button className="button secondary" type="button" disabled={page === 0} onClick={() => setPage(current => current - 1)}>{text("Previous cards", "Προηγούμενες κάρτες")}</button>{" "}
        <span>{page + 1}/{Math.ceil(draft.cards.length / CARDS_PER_PAGE)}</span>{" "}
        <button className="button secondary" type="button" disabled={page + 1 >= Math.ceil(draft.cards.length / CARDS_PER_PAGE)} onClick={() => setPage(current => current + 1)}>{text("Next cards", "Επόμενες κάρτες")}</button>
      </div>}
      <button className="button primary" type="button" disabled={saving} onClick={() => void save()}>{text("Save cards", "Αποθήκευση καρτών")}</button>
      <button className="button secondary" type="button" disabled={saving} onClick={() => { setDraft(null); setError(""); }}>{text("Discard draft", "Απόρριψη πρόχειρου")}</button>
    </>}
  </section>;
}
