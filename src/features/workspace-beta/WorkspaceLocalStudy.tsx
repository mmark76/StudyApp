import { isDirectApiProvider } from "../../infrastructure/local-companion/localCompanionClient";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useLanguage } from "../../i18n/LanguageContext";
import type { LocalPdfExcerpt, LocalStudySource } from "../../infrastructure/local-companion/localCompanionClient";
import { isLocalStudyFileName, LOCAL_STUDY_FILE_ACCEPT } from "./localStudyFileExtraction";
import { prepareLocalPdfStudy, type PdfIndexRef } from "./localStudyPdfs";
import { providerNames, type LocalStudyTalk } from "./useLocalStudyTalk";
import { supportedStudyFiles, studyFileNames } from "./completeStudyMaterial";
import { openLocalStudyFile } from "../study-materials/localFilePolicy";
import { WorkspaceImportDialog, type MoodleConnector } from "./WorkspaceCloudImports";

export function WorkspaceLocalStudyTools({ talk, status, source, onSourceChange, moodle }: { moodle?: MoodleConnector; talk: LocalStudyTalk; status: string; source: File[] | null; onSourceChange: (source: File[] | null) => void }) {
  const { text } = useLanguage();
  const fileInput = useRef<HTMLInputElement>(null);
  const [sourceError, setSourceError] = useState("");
  const [importKind, setImportKind] = useState<"cloud" | "moodle" | null>(null);
  function chooseToolSource(files: File[]) {
    if (!files.length) { onSourceChange(null); setSourceError(""); return; }
    if (!supportedStudyFiles(files)) {
      setSourceError(text("Choose readable PDF, DOCX, PPTX, TXT or MD files (non-PDF files 50 MB total).", "Επίλεξε αναγνώσιμα αρχεία PDF, DOCX, PPTX, TXT ή MD (αρχεία εκτός PDF 50 MB συνολικά)."));
      return;
    }
    onSourceChange(files);
    setSourceError("");
    if (talk.provider !== "chatgpt" && !isDirectApiProvider(talk.provider)) talk.chooseFiles(files);
  }
  function chooseImported(file: File) { chooseToolSource([...(source ?? []), file]); }
  return <section className="studyapp-left-tools" aria-label={text("Source files", "Αρχεία πηγής")}>
    <input ref={fileInput} hidden aria-label={text("Select source file", "Επιλογή αρχείου πηγής")}
      type="file" multiple accept={LOCAL_STUDY_FILE_ACCEPT} onChange={(event) => {
        const files = Array.from(event.currentTarget.files ?? []);
        event.currentTarget.value = "";
        if (!files.length) return;
        chooseToolSource([...(source ?? []), ...files]);
      }} />
    <fieldset className="studyapp-talk-sources" disabled={Boolean(talk.pending)} aria-label={text("Sources and material", "Πηγές και υλικό")}>
      <button type="button" className="button secondary studyapp-import-button" data-import-source="device" onClick={() => fileInput.current?.click()}>{text("Import from this device", "Εισαγωγή από αυτή τη συσκευή")}</button>
      {moodle && <>
        <button type="button" className="button secondary studyapp-import-button" data-import-source="cloud" onClick={() => setImportKind("cloud")}>{text("Import from cloud", "Εισαγωγή από cloud")}</button>
        <button type="button" className="button secondary studyapp-import-button" data-import-source="moodle" onClick={() => setImportKind("moodle")}>{text("Import from Moodle", "Εισαγωγή από Moodle")}</button>
      </>}
      {(Boolean(talk.files.length) || Boolean(source) || talk.fileError) && <button type="button" className="button secondary" onClick={() => { talk.clearFiles(); chooseToolSource([]); }}>{text("Clear files", "Αφαίρεση αρχείων")}</button>}
      {(source || talk.files.length > 0) && <span className="studyapp-talk-files" title={studyFileNames(source ?? talk.files)}>
        {studyFileNames(source ?? talk.files)}
      </span>}
      {!!source?.some(file => /\.pdf$/iu.test(file.name)) && <details className="studyapp-original-pdfs">
        <summary>{text("Open original PDFs", "Άνοιγμα πρωτότυπων PDF")}</summary>
        {source.filter(file => /\.pdf$/iu.test(file.name)).map((file, index) => <button key={index} type="button" className="button secondary" onClick={async () => {
          try {
            await openLocalStudyFile({ id: String(index), title: file.name, fileName: file.name,
              data: file, size: file.size, mimeType: file.type || undefined, createdAt: "" });
          } catch { setSourceError(text("Could not open the original PDF.", "Δεν ήταν δυνατό το άνοιγμα του πρωτότυπου PDF.")); }
        }}>{text(`Open ${file.name}`, `Άνοιγμα ${file.name}`)}</button>)}
      </details>}
      {talk.provider !== "chatgpt" && !isDirectApiProvider(talk.provider) && talk.fileError && <span role="alert">{talk.fileError}</span>}
    </fieldset>
    {sourceError && (talk.provider === "chatgpt" || isDirectApiProvider(talk.provider) || !talk.fileError) && <p role="alert">{sourceError}</p>}
    {importKind && moodle && <WorkspaceImportDialog kind={importKind} moodle={moodle} onImport={chooseImported} onClose={() => setImportKind(null)} />}
    {status && <p role="status">{status}</p>}
  </section>;
}

function CopyMessage({ message }: { message: string }) {
  const { text } = useLanguage();
  const [status, setStatus] = useState("");
  return <div className="studyapp-chat-copy">
    <button type="button" onClick={async () => {
      try {
        await navigator.clipboard.writeText(message);
        setStatus(text("Copied", "Αντιγράφηκε"));
      } catch {
        setStatus(text("Could not copy", "Η αντιγραφή απέτυχε"));
      }
    }}>{text("Copy message", "Αντιγραφή μηνύματος")}</button>
    {status && <small role="status">{status}</small>}
  </div>;
}

function sourceUrl(source: LocalStudySource) {
  if (source.type !== "web") return null;
  try {
    const url = new URL(source.url);
    return ["http:", "https:"].includes(url.protocol) && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

export function WorkspaceStudyConversation({ talk }: { talk: LocalStudyTalk }) {
  const { text } = useLanguage();
  const scroll = useRef<HTMLDivElement>(null);
  const provider = providerNames[talk.provider];
  const stage = {
    read: text("Reading the selected files…", "Ανάγνωση των επιλεγμένων αρχείων…"),
    index: text("Finding relevant excerpts…", "Αναζήτηση σχετικών αποσπασμάτων…"),
    web: text("Searching the web and preparing the answer…", "Αναζήτηση στον ιστό και προετοιμασία απάντησης…"),
    answer: text(`Waiting for ${provider} to answer…`, `Αναμονή απάντησης από ${provider}…`),
  }[talk.stage];
  useEffect(() => {
    if (scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight;
  }, [talk.messages, talk.pending, talk.stage, talk.provisional]);

  function userMessage(question: string, pending = false) {
    return <div className="studyapp-chat-user-row">
      <article className="studyapp-chat-user" aria-label={text("Your message", "Το μήνυμά σου")}><p>{question}</p></article>
      {!pending && <CopyMessage message={question} />}
    </div>;
  }

  return <section className="studyapp-talk-answers" aria-label={text("Answers in Workspace", "Απαντήσεις στον χώρο εργασίας")}>
    {talk.hasSavedHistory && <div className="studyapp-chat-history-controls">
      <small>{text("Saved local conversation", "Αποθηκευμένη τοπική συνομιλία")}</small>
      <button className="button secondary" type="button" disabled={Boolean(talk.pending)} onClick={() => talk.changeSavedContext(!talk.savedContextResumed)}>
        {talk.savedContextResumed ? text("Stop using saved context", "Διακοπή χρήσης αποθηκευμένου ιστορικού") : text("Resume saved conversation", "Συνέχιση αποθηκευμένης συνομιλίας")}
      </button>
    </div>}
    {talk.historyNotice && <p role="status">{talk.historyNotice}</p>}
    <div className="studyapp-talk-conversation" role="log" aria-label={text("Conversation", "Συνομιλία")} ref={scroll}>
      {talk.messages.map((turn, index) => <div className="studyapp-chat-turn" key={index}>
        {userMessage(turn.question)}
        <article className="studyapp-chat-assistant" aria-label={text(`Answer from ${provider}`, `Απάντηση από ${provider}`)}>
          {turn.structured && <strong>{text("Structured study draft", "Προσχέδιο δομημένης μελέτης")}</strong>}
          {turn.webWithoutLocalMatches && <p role="note">{text(
            "No relevant excerpts were found in the selected files. Web search continued without using their content.",
            "Δεν βρέθηκαν σχετικά αποσπάσματα στα επιλεγμένα αρχεία. Η αναζήτηση στον ιστό συνεχίστηκε χωρίς να χρησιμοποιήσει το περιεχόμενό τους.",
          )}</p>}
          <p className="studyapp-chat-answer">{turn.answer}</p>
          {!!turn.skippedPages && <p role="note">{text(`${turn.skippedPages} PDF pages without extractable text were not analyzed. Use OCR to include scanned text.`, `${turn.skippedPages} σελίδες PDF χωρίς αναγνώσιμο κείμενο δεν αναλύθηκαν. Χρησιμοποίησε OCR για σαρωμένο κείμενο.`)}</p>}
          {turn.sampled && <p role="note">{turn.structured
            ? text("This draft covers sampled excerpts from the selected files.", "Το προσχέδιο καλύπτει επιλεγμένα αποσπάσματα από τα αρχεία.")
            : text("This summary covers sampled excerpts from the selected files.", "Η περίληψη καλύπτει επιλεγμένα αποσπάσματα από τα αρχεία.")}</p>}
          {Boolean(turn.sources.length) && <details open>
            <summary>{text("Sources", "Πηγές")}</summary>
            <ol>{turn.sources.map((source, position) => {
              const url = sourceUrl(source);
              return <li key={position}>
                {url ? <a href={url} target="_blank" rel="noopener noreferrer">{source.title}</a>
                  : <strong>{source.type === "pdf" ? `${source.title} · ${text("Page", "Σελίδα")} ${source.page}` : source.type === "document" ? `${source.title} · ${source.format === "pptx" ? text("Slide", "Διαφάνεια") : text("Part", "Μέρος")} ${source.part}` : source.title}</strong>}
                <p>{source.text}</p>
              </li>;
            })}</ol>
          </details>}
          <CopyMessage message={turn.answer} />
        </article>
      </div>)}
      {talk.pending && <div className="studyapp-chat-turn">
        {userMessage(talk.pending, true)}
        {talk.provisional && <article className="studyapp-chat-assistant" aria-label={text("Provisional answer", "Προσωρινή απάντηση")}>
          <p className="studyapp-chat-answer">{talk.provisional}</p>
        </article>}
        <p className="studyapp-chat-pending" role="status">{talk.provisional
          ? text("Generating… incomplete until finished.", "Δημιουργία… η απάντηση δεν έχει ολοκληρωθεί.")
          : stage}</p>
      </div>}
    </div>
  </section>;
}

export function WorkspacePdfSearch() {
  const { text } = useLanguage();
  const [files, setFiles] = useState<File[]>([]);
  const [query, setQuery] = useState("");
  const [mode, setMode] = useState<"text" | "semantic">("text");
  const [results, setResults] = useState<LocalPdfExcerpt[] | null>(null);
  const [resultPage, setResultPage] = useState(0);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const active = useRef<AbortController | null>(null);
  const cache: PdfIndexRef = useRef(null);
  useEffect(() => () => active.current?.abort(), []);

  async function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (active.current || !query.trim() || !files.length) return;
    const controller = new AbortController();
    active.current = controller;
    setPending(true);
    setResults(null);
    setResultPage(0);
    setError("");
    try {
      const { passages } = await prepareLocalPdfStudy(mode === "text" ? "pdf-search-text" : "pdf-search", files, query.trim(), controller.signal, cache, () => {});
      if (!controller.signal.aborted) setResults(passages);
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : text("The search failed.", "Η αναζήτηση απέτυχε."));
    } finally {
      if (active.current === controller) {
        active.current = null;
        if (!controller.signal.aborted) setPending(false);
      }
    }
  }

  return <section className="workspace-beta-study-material studyapp-pdf-search" aria-label={text("Search selected PDFs", "Αναζήτηση σε επιλεγμένα PDF")}>
    <h3>{text("Search selected PDFs", "Αναζήτηση σε επιλεγμένα PDF")}</h3>
    <p>{text("Search selected PDFs locally without a model, or use semantic search with LM Studio.", "Αναζήτησε τοπικά στα PDF χωρίς μοντέλο ή χρησιμοποίησε σημασιολογική αναζήτηση με LM Studio.")}</p>
    <form onSubmit={search}>
      <label className="field-label">{text("Choose PDFs", "Επιλογή PDF")}
        <input type="file" accept=".pdf,application/pdf" multiple disabled={pending} onChange={(event) => {
          const next = Array.from(event.currentTarget.files ?? []);
          cache.current = null;
          setFiles(next);
          setResults(null);
    setResultPage(0);
          setError("");
        }} />
      </label>
      <label className="field-label">{text("Search mode", "Τρόπος αναζήτησης")}
        <select value={mode} disabled={pending} onChange={(event) => {
          setMode(event.currentTarget.value === "semantic" ? "semantic" : "text");
          setResults(null);
    setResultPage(0);
          setError("");
        }}>
          <option value="text">{text("Text (no AI model)", "Κείμενο (χωρίς μοντέλο AI)")}</option>
          <option value="semantic">{text("Semantic (LM Studio)", "Σημασιολογική (LM Studio)")}</option>
        </select>
      </label>
      <label className="field-label">{text("Search query", "Ερώτημα αναζήτησης")}
        <input type="search" value={query} required maxLength={500} disabled={pending} onChange={(event) => {
          setQuery(event.currentTarget.value);
          setResults(null);
    setResultPage(0);
        }} />
      </label>
      <div className="button-row">
        <button className="button secondary" type="submit" disabled={pending || !query.trim() || !files.length}>{text("Search PDFs", "Αναζήτηση στα PDF")}</button>
        {pending && <button className="button secondary" type="button" onClick={() => {
          active.current?.abort();
          active.current = null;
          setPending(false);
        }}>{text("Cancel search", "Ακύρωση αναζήτησης")}</button>}
      </div>
    </form>
    {error && <p role="alert">{error}</p>}
    {pending && <p role="status">{text("Searching locally…", "Τοπική αναζήτηση…")}</p>}
    {results?.length === 0 && <p role="status">{text("No relevant passages found.", "Δεν βρέθηκαν σχετικά αποσπάσματα.")}</p>}
    {results && results.length > 0 && <>
      <p>{text(`${results.length} matching passages`, `${results.length} σχετικά αποσπάσματα`)}</p>
      <ol start={resultPage * 25 + 1} aria-label={text("Search results", "Αποτελέσματα αναζήτησης")}>
      {results.slice(resultPage * 25, (resultPage + 1) * 25).map((result, index) => <li key={index}><strong>{result.title} · {text("Page", "Σελίδα")} {result.page}</strong><blockquote>{result.text}</blockquote></li>)}
    </ol>
    {results.length > 25 && <div>
      <button type="button" className="button secondary" disabled={resultPage === 0} onClick={() => setResultPage(page => page - 1)}>{text("Previous results", "Προηγούμενα αποτελέσματα")}</button>{" "}
      <span>{resultPage + 1}/{Math.ceil(results.length / 25)}</span>{" "}
      <button type="button" className="button secondary" disabled={(resultPage + 1) * 25 >= results.length} onClick={() => setResultPage(page => page + 1)}>{text("Next results", "Επόμενα αποτελέσματα")}</button>
    </div>}</>}
  </section>;
}
