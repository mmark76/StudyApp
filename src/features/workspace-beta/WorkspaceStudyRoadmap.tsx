import { isDirectApiProvider, directApiDisplayName } from "../../infrastructure/local-companion/localCompanionClient";
import { useLiveQuery } from "dexie-react-hooks";
import { useEffect, useRef, useState } from "react";
import { useStudyOutput } from "./useStudyOutput";
import { useLanguage } from "../../i18n/LanguageContext";
import { FeatureBetaBadge, useFeatureBetaDescription } from "./FeatureBetaBadge";
import { studyDatabase } from "../../infrastructure/database/studyDatabase";
import { askLocalModel, generateChatGptPlanRoadmap, structuredChatGptError } from "../../infrastructure/local-companion/localCompanionClient";
import { IncompleteStudyMaterialError, supportedStudyFiles, studyFileNames, studyFileTitle, isLocalStudyProvider, prepareFullStudyMaterial, processStudyBatches, mergeCitedRows, studyBatchCount, type StudyMaterialProgress } from "./completeStudyMaterial";
import {
  emptyManual, manualFromAi, parseRoadmapBatch, parseSavedRoadmaps, removeRoadmap, ROADMAP_SECTIONS,
  roadmapPrompt, saveRoadmap, STUDY_ROADMAPS_KEY, type ManualSections, type Roadmap, type AiSections,
} from "./studyRoadmap";
import type { StudyProvider } from "./useLocalStudyTalk";

function RoadmapContents({ roadmap, locations }: { roadmap: Roadmap; locations?: {title: string; page: number}[] }) {
  const { text } = useLanguage();
  const absent = roadmap.kind === "ai" ? text("Not found in reviewed excerpts.", "Δεν βρέθηκε στα αποσπάσματα που εξετάστηκαν.")
    : text("Not entered.", "Δεν συμπληρώθηκε.");
  const quote = (item: { source: number; quote: string }) =>
    <span>{text("Excerpt", "Απόσπασμα")} {item.source}{locations?.[item.source - 1] && <> · {locations[item.source - 1].title} · {locations[item.source - 1].page}</>}: <q>{item.quote}</q></span>;

  return <>
    <p>{roadmap.kind === "ai"
      ? roadmap.fullCoverage ? text("All readable pages or sections were processed. Images were not inspected.", "Επεξεργάστηκαν όλες οι αναγνώσιμες σελίδες ή ενότητες. Δεν εξετάστηκαν εικόνες.") : text("Earlier AI draft based on sampled excerpts. Images were not inspected.", "Προηγούμενος χάρτης AI από επιλεγμένα αποσπάσματα. Δεν εξετάστηκαν εικόνες.")
      : text("Manually entered or edited roadmap.", "Χάρτης που συμπληρώθηκε ή επεξεργάστηκε χειροκίνητα.")}</p>
    {ROADMAP_SECTIONS.map(([key, english, greek]) => <section key={key} aria-label={text(english, greek)}>
      <h4>{text(english, greek)}</h4>
      {roadmap.kind === "ai" ? (
        roadmap.sections[key].length ? <ol>{roadmap.sections[key].map((item) => <li key={item.title}>
          <strong>{item.title}</strong>
          <p>{text("Objective", "Στόχος")}: {item.objective}</p>
          <p>{text("Next action", "Επόμενη ενέργεια")}: {item.action}</p>
          <p>{quote(item)}</p>
        </li>)}</ol> : <p>{absent}</p>
      ) : <p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{roadmap.sections[key] || absent}</p>}
      {key === "concepts" && (["keywords", "keyPhrases"] as const).map((field) => <div key={field}>
        <h5>{field === "keywords" ? text("Keywords", "Λέξεις-κλειδιά") : text("Key phrases", "Φράσεις-κλειδιά")}</h5>
        {roadmap.kind === "ai" ? (
          roadmap.sections[field].length ? <ul>{roadmap.sections[field].map((item) => <li key={item.text}>
            <strong>{item.text}</strong>{" · "}{quote(item)}
          </li>)}</ul> : <p>{absent}</p>
        ) : <p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{roadmap.sections[field] || absent}</p>}
      </div>)}
    </section>)}
  </>;
}

export function WorkspaceStudyRoadmap({ file, provider, model, connected, connectionId, visible, onBack, aiAvailable = true }: {
  file: File[] | null; provider: StudyProvider; model: string; connected: boolean; connectionId?: string | null; visible: boolean; aiAvailable?: boolean; onBack: () => void;
}) {
  const { text, language } = useLanguage();
  const betaDescription = useFeatureBetaDescription();
  const output = useStudyOutput("study-roadmaps");
  const directApi = isDirectApiProvider(provider) ? provider : false;
  const apiName = directApiDisplayName(provider);
  const [mode, setMode] = useState<"choose" | "manual" | "ai" | "saved">("choose");
  const [manual, setManual] = useState<ManualSections | null>(null);
  const [manualTitle, setManualTitle] = useState("");
  const [sourceLocations, setSourceLocations] = useState<{title: string; page: number}[]>([]);
  const [draft, setDraft] = useState<Roadmap | null>(null);
  const [skippedPages, setSkippedPages] = useState(0);
  const [rejectedItems, setRejectedItems] = useState(0);
  const [pending, setPending] = useState(false);
  const [progress, setProgress] = useState<StudyMaterialProgress | null>(null);
  const [writing, setWriting] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const active = useRef<AbortController | null>(null);
  const saveActive = useRef(false);

  const saved = useLiveQuery(async () => {
    if (!visible) return { items: [], valid: true };
    const value = (await studyDatabase.settings.get(STUDY_ROADMAPS_KEY))?.value ?? [];
    try { return { items: parseSavedRoadmaps(value), valid: true }; }
    catch { return { items: [], valid: false }; }
  }, [visible]);

  useEffect(() => {
    setPending(false);
    return () => { active.current?.abort(); active.current = null; };
  }, [visible, provider, model, connectionId, connected, file, aiAvailable]);
  useEffect(() => { setDraft(null); }, [file, provider, connectionId, connected, model, aiAvailable]);

  const supported = supportedStudyFiles(file);
  const ready = Boolean(aiAvailable && supported && model && (isLocalStudyProvider(provider) || (provider === "chatgpt" || directApi) && connected));

  async function generate() {
    if (!file || !ready || !visible || active.current || saveActive.current || manual) return;
    const controller = new AbortController();
    active.current = controller;
    setMode("ai");
    setPending(true);
    setProgress(null);
    setDraft(null);
    setMessage("");
    setError("");
    try {
      await output.prepare(controller.signal);
      controller.signal.throwIfAborted();
      const fileTitle = studyFileTitle(file);
      const report = (value: StudyMaterialProgress) => { if (active.current === controller) setProgress(value); };
      const { passages, sections: count, skippedPages: skipped } = await prepareFullStudyMaterial(file, controller.signal, report);
      const batches = studyBatchCount(passages, 3);
      setSkippedPages(skipped);
      setRejectedItems(0);
      if ((provider === "chatgpt" || directApi) && !window.confirm(text(
        `Send ${passages.length} readable excerpts covering all ${count} pages or sections of “${studyFileNames(file)}” to ${directApi ? apiName : "your connected ChatGPT account"} in ${batches} requests? ${directApi ? "Charges may apply. " : ""}${skipped ? skipped + " PDF pages had no extractable text and will not be analyzed. " : ""}The original files and images are not uploaded.`,
        `Να σταλούν ${passages.length} αναγνώσιμα αποσπάσματα από όλες τις ${count} σελίδες ή ενότητες του «${studyFileNames(file)}» στο ${directApi ? apiName : "συνδεδεμένο ChatGPT"} σε ${batches} αιτήματα; ${directApi ? "Ενδέχεται να υπάρξει χρέωση. " : ""}${skipped ? skipped + " σελίδες PDF δεν είχαν αναγνώσιμο κείμενο και δεν θα αναλυθούν. " : ""}Τα πρωτότυπα αρχεία και οι εικόνες δεν αποστέλλονται.`,
      ))) {
        setMessage(text("Cancelled. No source text was sent.", "Ακυρώθηκε. Δεν στάλθηκε κείμενο από την πηγή."));
        return;
      }
      const sections: AiSections = { contents: [], chapters: [], sections: [], concepts: [], references: [], diagrams: [], keywords: [], keyPhrases: [] };
      const seen = new Map(Object.keys(sections).map(key => [key, new Set<string>()]));
      let rejected = 0;
      await processStudyBatches(passages, 3, controller.signal, async batch => {
        const response = provider === "chatgpt" || directApi
          ? await generateChatGptPlanRoadmap(batch, language, model, controller.signal, directApi)
          : await askLocalModel(provider === "lm-studio" ? "lm-studio" : "ollama", { model, message: roadmapPrompt(language), agent: false, passages: batch }, controller.signal);
        return response.answer;
      }, parseRoadmapBatch, (value, offset) => {
        rejected += value.rejected;
        for (const [key] of ROADMAP_SECTIONS) mergeCitedRows(sections[key], value.sections[key], offset, item => item.title, seen.get(key)!);
        for (const key of ["keywords", "keyPhrases"] as const) mergeCitedRows(sections[key], value.sections[key], offset, item => item.text, seen.get(key)!);
      }, report);
      if (!Object.values(sections).some(items => items.length)) throw new Error("No grounded roadmap items.");
      if (active.current === controller) { setRejectedItems(rejected); setSourceLocations(passages.map(({ title, page }) => ({ title, page }))); setDraft({ kind: "ai", title: fileTitle.slice(0, 200), sections, fullCoverage: true }); }
    } catch (failure) {
      if (active.current === controller && !controller.signal.aborted) setError(failure instanceof IncompleteStudyMaterialError ? text("Some pages or sections had no readable text or failed extraction. Use OCR if needed; no partial draft was generated.", "Ορισμένες σελίδες ή ενότητες δεν είχαν αναγνώσιμο κείμενο ή δεν εξήχθησαν. Χρησιμοποίησε OCR αν χρειάζεται· δεν δημιουργήθηκε μερικό προσχέδιο.") : (provider === "chatgpt" ? structuredChatGptError(failure, text) : undefined) ?? text(
        "Could not create a roadmap supported by the excerpts. Try another readable source or create it manually.",
        "Δεν δημιουργήθηκε χάρτης που να τεκμηριώνεται από τα αποσπάσματα. Δοκίμασε άλλη αναγνώσιμη πηγή ή συμπλήρωσέ τον χειροκίνητα."));
    } finally { if (active.current === controller) { active.current = null; setPending(false); } }
  }

  function startManual(source?: Roadmap & { kind: "ai" }) {
    void output.prepare();
    setMode("manual");
    setManual(source ? manualFromAi(source.sections) : emptyManual());
    setManualTitle(source?.title ?? "");
    setDraft(null);
    setMessage("");
    setError("");
  }

  async function save(entry: Roadmap) {
    if (active.current || saveActive.current) return;
    saveActive.current = true;
    setWriting(true);
    setError("");
    try {
      const created = await saveRoadmap(entry);
      if (created) {
        const valid = parseSavedRoadmaps([entry])[0];
        await output.copy(valid.title, { kind: valid.kind, sections: valid.kind === "ai" ? manualFromAi(valid.sections) : valid.sections });
      }
      setMessage(created ? text("Roadmap saved.", "Ο χάρτης μελέτης αποθηκεύτηκε.")
        : text("This roadmap is already saved.", "Αυτός ο χάρτης έχει ήδη αποθηκευτεί."));
      setDraft(null);
      setManual(null);
      setMode("saved");
    } catch {
      setError(text("Could not save. Check the title, entries and available storage.",
        "Η αποθήκευση δεν έγινε. Έλεγξε τον τίτλο, τα πεδία και τον διαθέσιμο χώρο."));
    } finally { saveActive.current = false; setWriting(false); }
  }

  async function remove(entry: Roadmap) {
    if (saveActive.current || !window.confirm(text("Remove this saved roadmap?", "Να αφαιρεθεί αυτός ο αποθηκευμένος χάρτης;"))) return;
    saveActive.current = true;
    setWriting(true);
    try { await removeRoadmap(entry); }
    catch { setError(text("Could not remove the roadmap.", "Ο χάρτης δεν αφαιρέθηκε.")); }
    finally { saveActive.current = false; setWriting(false); }
  }

  return <section className="workspace-beta-study-material" aria-label={text("Study Roadmaps", "Χάρτες μελέτης")}>
    <h3>{text("Study Roadmaps", "Χάρτες μελέτης")}</h3>
    <button className="button secondary" type="button" onClick={onBack}>{text("Back to Workspace", "Πίσω στον χώρο εργασίας")}</button>
    {mode === "choose" && <><p>{text("Use the six Structured Study sections. Fill them in yourself or create an AI draft from all selected files.",
      "Χρησιμοποίησε τις έξι ενότητες της δομημένης μελέτης. Συμπλήρωσέ τες μόνος σου ή δημιούργησε προσχέδιο AI από όλα τα επιλεγμένα αρχεία.")}</p>
      <button className="button secondary" type="button" disabled={pending || writing}
        onClick={() => startManual()}>{text("Create manually", "Χειροκίνητη δημιουργία")}</button>
      {aiAvailable && <>
      <p className="workspace-beta-ai-text-note" role="note">{text("AI studies readable text only. Images and diagrams stay in the original PDF. Scanned text needs OCR; worked exercises are not generated.", "Το AI μελετά μόνο αναγνώσιμο κείμενο. Εικόνες και διαγράμματα παραμένουν στο πρωτότυπο PDF. Το σαρωμένο κείμενο χρειάζεται OCR· δεν παράγονται λυμένες ασκήσεις.")}</p>
      <p>{file ? <>{text("Roadmap source", "Πηγή χάρτη")}: {studyFileNames(file)}</>
        : text("Choose a study file in Sources and Tools to create an AI roadmap.", "Επίλεξε αρχείο στις Πηγές και τα εργαλεία για χάρτη με AI.")}</p>
      <button className="button secondary" type="button" aria-description={betaDescription} disabled={!ready || pending || writing}
        onClick={() => void generate()}>{text("Create a Study Roadmap", "Φτιάξε χάρτη μελέτης")}<FeatureBetaBadge /></button>
      <p>{text("Processes all readable text in batches. Cloud AI receives it only if you confirm.",
        "Επεξεργάζεται όλο το αναγνώσιμο κείμενο σε ομάδες. Το AI στο cloud το λαμβάνει μόνο αν επιβεβαιώσεις.")}</p>
      </>}
    </>}
    {mode === "ai" && <>
      <p className="workspace-beta-ai-text-note" role="note">{text("AI studies readable text only. Images and diagrams stay in the original PDF. Scanned text needs OCR; worked exercises are not generated.", "Το AI μελετά μόνο αναγνώσιμο κείμενο. Εικόνες και διαγράμματα παραμένουν στο πρωτότυπο PDF. Το σαρωμένο κείμενο χρειάζεται OCR· δεν παράγονται λυμένες ασκήσεις.")}</p>
      <p>{file ? <>{text("Roadmap source", "Πηγή χάρτη")}: {studyFileNames(file)}</>
        : text("Choose a study file in Sources and Tools to create an AI roadmap.", "Επίλεξε αρχείο στις Πηγές και τα εργαλεία για χάρτη με AI.")}</p>
      {!pending && !draft && <button className="button secondary" type="button" aria-description={betaDescription} disabled={!ready || writing}
        onClick={() => void generate()}>{text("Retry roadmap", "Επανάληψη δημιουργίας χάρτη")}<FeatureBetaBadge /></button>}
      {pending && <button className="button secondary" type="button" onClick={() => {
        active.current?.abort(); active.current = null; setPending(false);
        setMessage(text("Cancelled. No draft was saved.", "Ακυρώθηκε. Δεν αποθηκεύτηκε προσχέδιο."));
      }}>{text("Cancel roadmap", "Ακύρωση χάρτη")}</button>}
    </>}
    {mode === "saved" && <button className="button secondary" type="button" onClick={() => {
      setMode("choose"); setMessage(""); setError("");
    }}>{text("Create another roadmap", "Δημιουργία άλλου χάρτη")}</button>}
    {manual && <>
      <p>{text("Manual editing does not use AI. Enter keywords and key phrases, one per line.",
        "Η χειροκίνητη επεξεργασία δεν χρησιμοποιεί AI. Γράψε λέξεις-κλειδιά και φράσεις-κλειδιά, μία ανά γραμμή.")}</p>
      <label>{text("Roadmap title", "Τίτλος χάρτη")}
        <input value={manualTitle} maxLength={200} onChange={(event) => setManualTitle(event.currentTarget.value)} />
      </label>
      {ROADMAP_SECTIONS.map(([key, english, greek]) => <section key={key}>
        <label>{text(english, greek)}
          <textarea aria-label={text(english, greek)} value={manual[key]} onChange={(event) => {
            const value = event.currentTarget.value;
            setManual({ ...manual, [key]: value });
          }} />
        </label>
        {key === "concepts" && (["keywords", "keyPhrases"] as const).map((field) => <label key={field}>
          {field === "keywords" ? text("Keywords", "Λέξεις-κλειδιά") : text("Key phrases", "Φράσεις-κλειδιά")}
          <textarea aria-label={field === "keywords" ? text("Keywords", "Λέξεις-κλειδιά") : text("Key phrases", "Φράσεις-κλειδιά")} value={manual[field]} onChange={(event) => {
            const value = event.currentTarget.value;
            setManual({ ...manual, [field]: value });
          }} />
        </label>)}
      </section>)}
      <button type="button" className="button primary" disabled={!manualTitle.trim() || writing || !saved?.valid}
        onClick={() => void save({ kind: "manual", title: manualTitle, sections: manual })}>{text("Save roadmap", "Αποθήκευση χάρτη")}</button>
      <button type="button" className="button secondary" disabled={writing}
        onClick={() => { setManual(null); setMode("choose"); setMessage(""); setError(""); }}>{text("Cancel manual editing", "Ακύρωση χειροκίνητης επεξεργασίας")}</button>
    </>}
    {pending && <p role="status">{progress?.phase === "batch" ? text(`Batches: ${progress.completed}/${progress.total} completed.`, `Ομάδες: ${progress.completed}/${progress.total} ολοκληρώθηκαν.`) : text("Reading all pages or sections locally…", "Ανάγνωση όλων των σελίδων ή ενοτήτων τοπικά…")}</p>}
    {message && <p role="status">{message}</p>}
    {error && <p role="alert">{error}</p>}
    {output.notice}
    {draft && <section aria-label={text("Review roadmap draft", "Έλεγχος προσχεδίου χάρτη")}>
      <h4>{text("Review roadmap draft", "Έλεγχος προσχεδίου χάρτη")}: {draft.title}</h4>
      {skippedPages > 0 && <p role="note">{text(`${skippedPages} PDF pages had no extractable text and were not analyzed.`, `${skippedPages} σελίδες PDF δεν είχαν αναγνώσιμο κείμενο και δεν αναλύθηκαν.`)}</p>}
      {rejectedItems > 0 && <p role="note">{text(`${rejectedItems} candidate items were omitted because their format or source evidence was invalid. All source batches were processed.`, `Παραλείφθηκαν ${rejectedItems} προτεινόμενα στοιχεία με μη έγκυρη μορφή ή τεκμηρίωση. Επεξεργάστηκαν όλες οι ομάδες πηγών.`)}</p>}
      <RoadmapContents roadmap={draft} locations={file && file.length > 1 ? sourceLocations : undefined} />
      <button type="button" className="button primary" disabled={writing || !saved?.valid}
        onClick={() => void save(draft)}>{text("Save roadmap", "Αποθήκευση χάρτη")}</button>
      {draft.kind === "ai" && <button type="button" className="button secondary" disabled={writing}
        onClick={() => startManual(draft)}>{text("Edit as a manual roadmap", "Χειροκίνητη επεξεργασία χάρτη")}</button>}
      <button type="button" className="button secondary" disabled={writing} onClick={() => { setDraft(null); setMode("choose"); setMessage(""); setError(""); }}>
        {text("Discard draft", "Απόρριψη προσχεδίου")}</button>
    </section>}
    <h4>{text("Saved roadmaps", "Αποθηκευμένοι χάρτες")}</h4>
    {saved?.valid === false && <p role="alert">{text("Saved roadmaps could not be read.", "Δεν ήταν δυνατή η ανάγνωση των χαρτών.")}</p>}
    {saved?.items.map((entry) => <details key={JSON.stringify(entry)}>
      <summary>{entry.title}</summary>
      <RoadmapContents roadmap={entry} />
      <button className="button secondary" type="button" disabled={writing}
        onClick={() => void remove(entry)}>{text("Remove roadmap", "Αφαίρεση χάρτη")}</button>
    </details>)}
  </section>;
}
