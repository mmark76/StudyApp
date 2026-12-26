import { isDirectApiProvider, directApiDisplayName, type DirectApiProvider } from "../../infrastructure/local-companion/localCompanionClient";
import { useEffect, useRef, useState } from "react";
import { useStudyOutput } from "./useStudyOutput";
import { useLanguage } from "../../i18n/LanguageContext";
import { FeatureBetaBadge, useFeatureBetaDescription } from "./FeatureBetaBadge";
import { askLocalModel, generateChatGptPlanFlashcards, type LocalPdfExcerpt, structuredChatGptError } from "../../infrastructure/local-companion/localCompanionClient";
import { savePracticeFlashcardBatch } from "../content-import/practiceContentRepository";
import { supportedStudyFiles, studyFileNames, studyFileTitle, isLocalStudyProvider } from "./completeStudyMaterial";
import { flashcardPrompt, type AiFlashcardDraft } from "./localAiFlashcards";
import { generateLocalCompleteFlashcards, LocalFlashcardBatchError, LocalFlashcardCoverageError, type FlashcardCoverage, type FlashcardProgress } from "./localCompleteFlashcards";

const CARDS_PER_PAGE = 25;

export function WorkspaceAiFlashcards({ file, provider, ready, model, connectionId, openFlashcards }: { file: File[]; provider: "ollama" | "chatgpt" | "lm-studio" | DirectApiProvider; ready: boolean; model?: string; connectionId?: string | null; openFlashcards: () => void }) {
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
    if (!pending) return;
    const start = Date.now();
    const timer = window.setInterval(() => setElapsed(Math.floor((Date.now() - start) / 1000)), 1000);
    return () => window.clearInterval(timer);
  }, [pending, provider]);

  if (!supportedStudyFiles(file)) return null;

  async function generate() {
    if (!ready || (isLocalStudyProvider(provider) && !model) || request.current || saveInProgress.current) return;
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
      const requestBatch = async (passages: LocalPdfExcerpt[], retry?: boolean) => {
        const { answer } = isLocalStudyProvider(provider)
          ? await askLocalModel(provider === "lm-studio" ? "lm-studio" : "ollama", { model: model!, message: flashcardPrompt(language, retry),
            agent: false, passages, pdfOverview: "sampled" }, controller.signal)
          : await generateChatGptPlanFlashcards(passages, language, model, controller.signal, directApi);
        return answer;
      };
      const report = (next: FlashcardProgress) => { if (request.current === controller) setProgress(next); };
      const result = isLocalStudyProvider(provider)
        ? await generateLocalCompleteFlashcards(file, requestBatch, report, controller.signal)
        : await generateLocalCompleteFlashcards(file, requestBatch, report, controller.signal, (passages, sections, batches, skippedPages) => window.confirm(text(
          `Send ${passages.length} readable excerpts covering all ${sections} pages or sections of “${studyFileNames(file)}” to ${directApi ? apiName : "your connected ChatGPT account"} in ${batches} requests? ${directApi ? "Charges may apply. " : ""}${skippedPages ? skippedPages + " PDF pages had no extractable text and will not be analyzed. " : ""}The original files and chat history are not sent.`,
          `Να σταλούν ${passages.length} αναγνώσιμα αποσπάσματα από όλες τις ${sections} σελίδες ή ενότητες του «${studyFileNames(file)}» στο ${directApi ? apiName : "συνδεδεμένο ChatGPT"} σε ${batches} αιτήματα; ${directApi ? "Ενδέχεται να υπάρξει χρέωση. " : ""}${skippedPages ? skippedPages + " σελίδες PDF δεν είχαν αναγνώσιμο κείμενο και δεν θα αναλυθούν. " : ""}Τα πρωτότυπα αρχεία και το ιστορικό δεν αποστέλλονται.`,
        )));
      if (request.current === controller) {
        if (result) setDraft(result);
        else { setCancelled(true); setMessage(text("Cancelled. No source text was sent.", "Ακυρώθηκε. Δεν στάλθηκε κείμενο από την πηγή.")); }
      }
    } catch (failure) {
      if (request.current !== controller || controller.signal.aborted) return;
      if (failure instanceof LocalFlashcardCoverageError) {
        setError(failure.reason === "incomplete" ? text("Some pages or sections had no readable text or failed extraction. No cards were generated or saved.",
            "Ορισμένες σελίδες ή ενότητες δεν είχαν αναγνώσιμο κείμενο ή δεν εξήχθησαν. Δεν δημιουργήθηκαν ούτε αποθηκεύτηκαν κάρτες.")
          : text(`All ${failure.batches} batches returned no supported cards. Elapsed: ${Math.floor(failure.elapsedSeconds / 60)}:${String(failure.elapsedSeconds % 60).padStart(2, "0")}. Nothing was saved.`, `Και οι ${failure.batches} ομάδες δεν επέστρεψαν τεκμηριωμένες κάρτες. Χρόνος: ${Math.floor(failure.elapsedSeconds / 60)}:${String(failure.elapsedSeconds % 60).padStart(2, "0")}. Δεν αποθηκεύτηκε τίποτα.`));
      } else if (isLocalStudyProvider(provider) && failure instanceof LocalFlashcardBatchError) {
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
      await savePracticeFlashcardBatch(studyFileTitle(file), draft.cards);
      await output.copy(studyFileTitle(file), { cards: draft.cards.map(({ question, answer }) => ({ question, answer, tags: [] })) });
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
    <button className="button secondary" type="button" aria-description={betaDescription} disabled={!ready || pending || saving}
      onClick={() => void generate()}>{isLocalStudyProvider(provider) && (cancelled || error) && !draft
        ? text("Retry flashcards", "Νέα προσπάθεια καρτών") : text("Create flashcards with AI", "Δημιούργησε κάρτες με AI")}<FeatureBetaBadge /></button>
    <p>{text("Flashcard source", "Πηγή καρτών")}: {studyFileNames(file)}</p>
    <p>{!ready ? text("Choose a connected AI provider and model in the Talk Bar.", "Επίλεξε συνδεδεμένο πάροχο AI και μοντέλο στη γραμμή συνομιλίας.")
      : isLocalStudyProvider(provider) ? text(`The local AI reads all selected files locally in batches, with up to 15 minutes per request and one corrective retry for invalid output. Large files can take a long time. Nothing is saved until review.`,
        `Το τοπικό AI διαβάζει όλα τα επιλεγμένα αρχεία τοπικά σε ομάδες, με έως 15 λεπτά ανά αίτημα και μία διορθωτική προσπάθεια για μη έγκυρη απάντηση. Τα μεγάλα αρχεία μπορεί να χρειαστούν πολύ χρόνο. Τίποτα δεν αποθηκεύεται πριν τον έλεγχο.`)
      : directApi ? text(`${apiName} receives all readable text in batches only after confirmation. API charges may apply.`, `Το ${apiName} λαμβάνει όλο το αναγνώσιμο κείμενο σε ομάδες μόνο μετά από επιβεβαίωση. Ενδέχεται να υπάρξει χρέωση.`)
      : text("After confirmation, sends all readable text in batches to your connected ChatGPT account. Nothing is saved until you choose Save.", "Μετά την επιβεβαίωση, στέλνει όλο το αναγνώσιμο κείμενο σε ομάδες στον λογαριασμό ChatGPT. Δεν αποθηκεύεται τίποτα πριν επιλέξεις Αποθήκευση.")}</p>
    {pending && <>
      <p role="status">{progress?.phase === "extract" ? text("Reading the selected file locally…", "Ανάγνωση του αρχείου τοπικά…")
        : progress?.phase === "batch" && progress.retrying ? text(`Retrying batch ${progress.completed + 1}/${progress.total}: checking card format and evidence again (${progress.completed} completed).`, `Νέα προσπάθεια ομάδας ${progress.completed + 1}/${progress.total}: έλεγχος μορφής και τεκμηρίων (${progress.completed} ολοκληρώθηκαν).`)
        : progress?.phase === "batch" ? text(`${isLocalStudyProvider(provider) ? "Local batches" : "Batches"}: ${progress.completed}/${progress.total} completed (${progress.total - progress.completed} remaining).`,
          `Ομάδες: ${progress.completed}/${progress.total} ολοκληρώθηκαν (${progress.total - progress.completed} απομένουν).`)
        : text("Creating draft cards…", "Δημιουργία πρόχειρων καρτών…")}</p>
      {<>
        <p>{text("Elapsed", "Χρόνος που πέρασε")}: {Math.floor(elapsed / 60)}:{String(elapsed % 60).padStart(2, "0")}</p>
        <button type="button" className="button secondary" onClick={() => {
          request.current?.abort(); request.current = null; setPending(false); setCancelled(true);
          setMessage(text(isLocalStudyProvider(provider) ? "Cancelled. No further local batches will run; the current model request may still be finishing. Nothing was saved." : "Cancelled. No further batches will run; the current model request may still be finishing. Nothing was saved.",
            "Ακυρώθηκε. Δεν θα εκτελεστούν άλλες ομάδες· το τρέχον αίτημα του μοντέλου μπορεί ακόμη να ολοκληρώνεται. Δεν αποθηκεύτηκε τίποτα."));
        }}>{text("Cancel flashcards", "Ακύρωση καρτών")}</button>
      </>}
    </>}
    {error && <p role="alert">{error}</p>}
    {output.notice}
    {message && <p role="status">{message}{" "}
      {!cancelled && <button className="button secondary" type="button" onClick={openFlashcards}>{text("Open Flashcards", "Άνοιγμα καρτών")}</button>}</p>}
    {draft && <>
      {!!draft.coverage?.skippedPages && <p role="note">{text(`${draft.coverage.skippedPages} PDF pages had no extractable text and were not analyzed.`, `${draft.coverage.skippedPages} σελίδες PDF δεν είχαν αναγνώσιμο κείμενο και δεν αναλύθηκαν.`)}</p>}
      <h4>{text("Review draft cards", "Έλεγχος πρόχειρων καρτών")}</h4>
      {draft.coverage && <p>{text(`Processed all ${draft.coverage.sections} readable pages or sections, ${draft.coverage.chunks} excerpts in ${draft.coverage.batches} batches. ${draft.cards.length} cards; ${draft.coverage.emptyBatches} batches returned no cards, ${draft.coverage.duplicates} duplicate questions omitted.`,
        `Επεξεργάστηκαν και οι ${draft.coverage.sections} αναγνώσιμες σελίδες ή ενότητες, ${draft.coverage.chunks} αποσπάσματα σε ${draft.coverage.batches} ομάδες. ${draft.cards.length} κάρτες· ${draft.coverage.emptyBatches} ομάδες δεν επέστρεψαν κάρτες, ${draft.coverage.duplicates} διπλές ερωτήσεις παραλείφθηκαν.`)}</p>}
      {draft.coverage && draft.coverage.rejected > 0 && <p role="note">{text(`${draft.coverage.rejected} candidate cards were omitted because their format or source evidence was invalid. All source batches were processed.`, `Παραλείφθηκαν ${draft.coverage.rejected} προτεινόμενες κάρτες με μη έγκυρη μορφή ή τεκμηρίωση. Επεξεργάστηκαν όλες οι ομάδες πηγών.`)}</p>}
      <ol start={page * CARDS_PER_PAGE + 1}>{draft.cards.slice(page * CARDS_PER_PAGE, (page + 1) * CARDS_PER_PAGE).map((card) => <li key={card.question}>
        <strong>{card.question}</strong><p>{card.answer}</p>
        <p>{text("Excerpt", "Απόσπασμα")} {card.source}{file.length > 1 && <> · {draft.passages[card.source - 1].title}</>}{draft.coverage && <> · {draft.passages[card.source - 1].format === "pptx" ? text("Slide", "Διαφάνεια") : draft.passages[card.source - 1].format ? text("Part", "Μέρος") : text("Page", "Σελίδα")} {draft.passages[card.source - 1].page}</>}: {card.quote}</p>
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
