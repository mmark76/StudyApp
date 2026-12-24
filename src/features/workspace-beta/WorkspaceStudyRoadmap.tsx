import { isDirectApiProvider, directApiDisplayName } from "../../infrastructure/local-companion/localCompanionClient";
import { useLiveQuery } from "dexie-react-hooks";
import { useEffect, useRef, useState } from "react";
import { useStudyOutput } from "./useStudyOutput";
import { useLanguage } from "../../i18n/LanguageContext";
import { FeatureBetaBadge, useFeatureBetaDescription } from "./FeatureBetaBadge";
import { studyDatabase } from "../../infrastructure/database/studyDatabase";
import { askLocalModel, generateChatGptPlanRoadmap, type LocalPdfExcerpt, structuredChatGptError } from "../../infrastructure/local-companion/localCompanionClient";
import { extractLocalStudyChunks, isLocalStudyFileName } from "./localStudyFileExtraction";
import { MAX_STUDY_PDF_BYTES } from "./localStudyPdfs";
import {
  emptyManual, manualFromAi, parseRoadmapResponse, parseSavedRoadmaps, removeRoadmap, ROADMAP_SECTIONS, roadmapExcerpts,
  roadmapPrompt, saveRoadmap, STUDY_ROADMAPS_KEY, type ManualSections, type Roadmap,
} from "./studyRoadmap";
import type { StudyProvider } from "./useLocalStudyTalk";

function RoadmapContents({ roadmap }: { roadmap: Roadmap }) {
  const { text } = useLanguage();
  const absent = roadmap.kind === "ai" ? text("Not found in reviewed excerpts.", "Δεν βρέθηκε στα αποσπάσματα που εξετάστηκαν.")
    : text("Not entered.", "Δεν συμπληρώθηκε.");
  const quote = (item: { source: number; quote: string }) =>
    <span>{text("Excerpt", "Απόσπασμα")} {item.source}: <q>{item.quote}</q></span>;

  return <>
    <p>{roadmap.kind === "ai"
      ? text("AI draft based on sampled excerpts. Images were not inspected.", "Χάρτης AI από επιλεγμένα αποσπάσματα. Δεν εξετάστηκαν εικόνες.")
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
  file: File | null; provider: StudyProvider; model: string; connected: boolean; connectionId?: string | null; visible: boolean; aiAvailable?: boolean; onBack: () => void;
}) {
  const { text, language } = useLanguage();
  const betaDescription = useFeatureBetaDescription();
  const output = useStudyOutput("study-roadmaps");
  const directApi = isDirectApiProvider(provider) ? provider : false;
  const apiName = directApiDisplayName(provider);
  const [mode, setMode] = useState<"choose" | "manual" | "ai" | "saved">("choose");
  const [manual, setManual] = useState<ManualSections | null>(null);
  const [manualTitle, setManualTitle] = useState("");
  const [draft, setDraft] = useState<Roadmap | null>(null);
  const [pending, setPending] = useState(false);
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

  const supported = file && isLocalStudyFileName(file.name) && file.size <= MAX_STUDY_PDF_BYTES;
  const ready = Boolean(aiAvailable && supported && model && (provider === "ollama" || (provider === "chatgpt" || directApi) && connected));

  async function generate() {
    if (!file || !ready || !visible || active.current || saveActive.current || manual) return;
    const controller = new AbortController();
    active.current = controller;
    setMode("ai");
    setPending(true);
    setDraft(null);
    setMessage("");
    setError("");
    try {
      await output.prepare(controller.signal);
      controller.signal.throwIfAborted();
      const fileTitle = file.name.trim().slice(0, 240);
      const chunks = await extractLocalStudyChunks([file], { overlap: 80, signal: controller.signal, cleanPage: (part) => part.trim() });
      const passages: LocalPdfExcerpt[] = roadmapExcerpts(chunks).map((chunk) => ({
        title: fileTitle, page: chunk.page, text: chunk.text, ...(chunk.format ? { format: chunk.format } : {}),
      }));
      controller.signal.throwIfAborted();
      if (!passages.length) throw new Error("No readable excerpts.");
      if ((provider === "chatgpt" || directApi) && !window.confirm(directApi ? text(
        `Send ${passages.length} readable excerpts, the title and excerpt locations from “${fileTitle}” to ${apiName}? Charges may apply. No original file or chat history is sent.`,
        `Να σταλούν αναγνώσιμα αποσπάσματα (${passages.length}), ο τίτλος και οι θέσεις τους από «${fileTitle}» στο ${apiName}; Ενδέχεται να υπάρξει χρέωση. Δεν στέλνεται το αρχικό αρχείο ή ιστορικό.`,
      ) : text(
        `Send ${passages.length} readable ${passages.length === 1 ? "excerpt" : "excerpts"} from “${fileTitle}” with its title and source locations to your connected ChatGPT account to create a roadmap? A short file may fit entirely in these excerpts. The original file and images are not uploaded.`,
        `Να σταλούν ${passages.length} αναγνώσιμα αποσπάσματα από «${fileTitle}», μαζί με τον τίτλο και τις θέσεις τους, στο συνδεδεμένο ChatGPT; Σε μικρό αρχείο μπορεί να χωρά όλο το κείμενο. Το πρωτότυπο αρχείο και οι εικόνες δεν αποστέλλονται.`,
      ))) {
        setMessage(text("Cancelled. No source text was sent.", "Ακυρώθηκε. Δεν στάλθηκε κείμενο από την πηγή."));
        return;
      }
      controller.signal.throwIfAborted();
      const result = provider === "chatgpt" || directApi
        ? await generateChatGptPlanRoadmap(passages, language, model, controller.signal, directApi)
        : await askLocalModel("ollama", { model, message: roadmapPrompt(language), agent: false, passages }, controller.signal);
      const sections = parseRoadmapResponse(result.answer, passages);
      if (active.current === controller) setDraft({ kind: "ai", title: fileTitle.slice(0, 200), sections });
    } catch (failure) {
      if (active.current === controller && !controller.signal.aborted) setError((provider === "chatgpt" ? structuredChatGptError(failure, text) : undefined) ?? text(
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
      setError(text("Could not save. Check the title, entries, and keyword or phrase limits. If you have 12 roadmaps, remove one first.",
        "Η αποθήκευση δεν έγινε. Έλεγξε τον τίτλο, τα πεδία και τα όρια λέξεων ή φράσεων. Αν έχεις 12 χάρτες, αφαίρεσε πρώτα έναν."));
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
    {mode === "choose" && <><p>{text("Use the six Structured Study sections. Fill them in yourself or create an AI draft from one selected file.",
      "Χρησιμοποίησε τις έξι ενότητες της δομημένης μελέτης. Συμπλήρωσέ τες μόνος σου ή δημιούργησε προσχέδιο AI από ένα επιλεγμένο αρχείο.")}</p>
      <button className="button secondary" type="button" disabled={pending || writing}
        onClick={() => startManual()}>{text("Create manually", "Χειροκίνητη δημιουργία")}</button>
      {aiAvailable && <>
      <p>{file ? <>{text("Roadmap source", "Πηγή χάρτη")}: {file.name}</>
        : text("Choose a study file in Sources and Tools to create an AI roadmap.", "Επίλεξε αρχείο στις Πηγές και τα εργαλεία για χάρτη με AI.")}</p>
      <button className="button secondary" type="button" aria-description={betaDescription} disabled={!ready || pending || writing}
        onClick={() => void generate()}>{text("Create a Study Roadmap", "Φτιάξε χάρτη μελέτης")}<FeatureBetaBadge /></button>
      <p>{text("Uses up to three readable excerpts, not a full scan. ChatGPT sends them only if you confirm.",
        "Χρησιμοποιεί έως τρία αναγνώσιμα αποσπάσματα, όχι πλήρη σάρωση. Το ChatGPT τα λαμβάνει μόνο αν επιβεβαιώσεις.")}</p>
      </>}
    </>}
    {mode === "ai" && <>
      <p>{file ? <>{text("Roadmap source", "Πηγή χάρτη")}: {file.name}</>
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
      <p>{text("Manual editing does not use AI. Enter up to three keywords and three key phrases, one per line.",
        "Η χειροκίνητη επεξεργασία δεν χρησιμοποιεί AI. Γράψε έως τρεις λέξεις-κλειδιά και τρεις φράσεις-κλειδιά, μία ανά γραμμή.")}</p>
      <label>{text("Roadmap title", "Τίτλος χάρτη")}
        <input value={manualTitle} maxLength={200} onChange={(event) => setManualTitle(event.currentTarget.value)} />
      </label>
      {ROADMAP_SECTIONS.map(([key, english, greek]) => <section key={key}>
        <label>{text(english, greek)}
          <textarea aria-label={text(english, greek)} maxLength={1000} value={manual[key]} onChange={(event) => {
            const value = event.currentTarget.value;
            setManual({ ...manual, [key]: value });
          }} />
        </label>
        {key === "concepts" && (["keywords", "keyPhrases"] as const).map((field) => <label key={field}>
          {field === "keywords" ? text("Keywords", "Λέξεις-κλειδιά") : text("Key phrases", "Φράσεις-κλειδιά")}
          <textarea aria-label={field === "keywords" ? text("Keywords", "Λέξεις-κλειδιά") : text("Key phrases", "Φράσεις-κλειδιά")} maxLength={400} value={manual[field]} onChange={(event) => {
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
    {pending && <p role="status">{text("Creating draft roadmap…", "Δημιουργία προσχεδίου…")}</p>}
    {message && <p role="status">{message}</p>}
    {error && <p role="alert">{error}</p>}
    {output.notice}
    {draft && <section aria-label={text("Review roadmap draft", "Έλεγχος προσχεδίου χάρτη")}>
      <h4>{text("Review roadmap draft", "Έλεγχος προσχεδίου χάρτη")}: {draft.title}</h4>
      <RoadmapContents roadmap={draft} />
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
