import { useWindowsCloudSupport } from "../assistant/useWindowsCloudSupport";
import { useLiveQuery } from "dexie-react-hooks";
import { useEffect, useMemo, useRef, useState } from "react";
import { getStudyModeLabel } from "../../i18n/domainLabels";
import { useStudyOutput } from "../workspace-beta/useStudyOutput";
import { useLanguage } from "../../i18n/LanguageContext";
import { FeatureBetaBadge, useFeatureBetaDescription } from "../workspace-beta/FeatureBetaBadge";
import { studyDatabase } from "../../infrastructure/database/studyDatabase";
import { askLocalModel, directApiRequest, isDirectApiProvider, directApiDisplayName, directApiModelPreference, directApiProviders, directApiProviderNames, type DirectApiProvider, type ChatGptPlanAnswer, getLocalModels, requestChatGptPlanStudySuggestions } from "../../infrastructure/local-companion/localCompanionClient";
import type { StudySession } from "../../shared/types/models";
import {
  cleanStudySuggestions, parseSavedStudySuggestions, progressSnapshot, PROGRESS_MODES, PROGRESS_SUGGESTIONS_KEY,
  removeStudySuggestions, saveStudySuggestions,
} from "./progressAiSuggestions";

export function ProgressAiSuggestions({ sessions }: { sessions: readonly StudySession[] }) {
  const { text, language } = useLanguage();
  const betaDescription = useFeatureBetaDescription();
  const output = useStudyOutput("progress");
  const windowsCloudSupported = useWindowsCloudSupport();
  const [provider, setProvider] = useState<"" | "ollama" | "chatgpt" | DirectApiProvider>("");
  const apiName = directApiDisplayName(provider);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [pending, setPending] = useState(false);
  const [writing, setWriting] = useState(false);
  const request = useRef<AbortController | null>(null);
  const writeActive = useRef(false);
  const localeNotes = useLiveQuery(async () => {
    const value = (await studyDatabase.settings.get(PROGRESS_SUGGESTIONS_KEY))?.value ?? [];
    try { return { notes: parseSavedStudySuggestions(value), valid: true }; }
    catch { return { notes: [], valid: false }; }
  }, []);
  const snapshot = useMemo(() => {
    try { return progressSnapshot(sessions); } catch { return null; }
  }, [sessions]);
  const active = Boolean(snapshot && PROGRESS_MODES.some((mode) => snapshot[mode].sessions > 0));

  useEffect(() => () => { request.current?.abort(); request.current = null; }, []);
  useEffect(() => {
    request.current?.abort();
    request.current = null;
    setPending(false);
    setDraft("");
  }, [snapshot]);

  async function generate() {
    if (!snapshot || !active || !provider || request.current || writeActive.current
      || ((provider === "chatgpt" || isDirectApiProvider(provider)) && !windowsCloudSupported)) return;
    const apiModel = isDirectApiProvider(provider) ? window.localStorage.getItem(directApiModelPreference(provider)) : null;
    if (isDirectApiProvider(provider) && !apiModel) {
      setError(text(`Select an ${apiName} model in the Talk Bar first.`, `Επίλεξε πρώτα μοντέλο ${apiName} στην Talk Bar.`));
      return;
    }
    if (isDirectApiProvider(provider) && !window.confirm(text(
      `Send only the displayed totals for completed sessions in the last 30 days to ${apiName}? Charges may apply. No dates, titles, IDs, individual activity, card text, or files are sent.`,
      `Να σταλούν στο ${apiName} μόνο τα εμφανιζόμενα σύνολα ολοκληρωμένων συνεδριών των τελευταίων 30 ημερών; Ενδέχεται να υπάρξει χρέωση. Δεν στέλνονται ημερομηνίες, τίτλοι, αναγνωριστικά, μεμονωμένες δραστηριότητες, κείμενο καρτών ή αρχεία.`))) return;
    if (provider === "chatgpt" && !window.confirm(text(
      "Send only the displayed totals for completed sessions in the last 30 days to your connected ChatGPT account: sessions and reviewed items by mode, plus correct quiz answers? No dates, titles, IDs, individual activity, card text, or files will be sent.",
      "Να σταλούν στο συνδεδεμένο ChatGPT μόνο τα σύνολα που βλέπεις για τις ολοκληρωμένες συνεδρίες των τελευταίων 30 ημερών: συνεδρίες και στοιχεία μελέτης ανά τρόπο, μαζί με τις σωστές απαντήσεις κουίζ; Δεν στέλνονται ημερομηνίες, τίτλοι, αναγνωριστικά, μεμονωμένες δραστηριότητες, κείμενο καρτών ή αρχεία.",
    ))) {
      setNotice(text("Cancelled. No progress totals were sent.", "Ακυρώθηκε. Δεν στάλθηκαν σύνολα προόδου."));
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    setError("");
    setNotice("");
    setDraft("");
    setPending(true);
    try {
      await output.prepare(controller.signal);
      controller.signal.throwIfAborted();
      let result;
      if (provider === "chatgpt") {
        result = await requestChatGptPlanStudySuggestions(snapshot, language, controller.signal);
      } else if (isDirectApiProvider(provider)) {
        result = await directApiRequest<ChatGptPlanAnswer>(provider, "progress-suggestions", { snapshot, language, model: apiModel, confirmExternalRequest: true }, controller.signal);
      } else {
        const { models } = await getLocalModels("ollama", controller.signal);
        controller.signal.throwIfAborted();
        if (!models.length) throw new Error("No local model available.");
        const instruction = "Suggest two or three small study actions for the next week using only these 30-day totals. " +
          "Low counts do not measure ability. Explain uncertainty with limited activity. Do not restate counts, invent details, or use tools or web. " +
          "Return plain text only, 20–720 characters, no links or markup. " +
          (language === "el" ? "Write in Greek. " : "Write in English. ");
        result = await askLocalModel("ollama", { model: models[0], message: instruction + JSON.stringify(snapshot),
          agent: false, passages: [] }, controller.signal);
      }
      if (request.current === controller) setDraft(cleanStudySuggestions(result.answer));
    } catch (failure) {
      if (request.current === controller && !controller.signal.aborted) setError(isDirectApiProvider(provider) ? (failure instanceof Error ? failure.message : text(`${apiName} was unavailable.`, `Το ${apiName} δεν ήταν διαθέσιμο.`)) : provider === "chatgpt"
        ? text("Could not get suggestions. Check your ChatGPT connection in Workspace.", "Δεν δημιουργήθηκαν προτάσεις. Έλεγξε τη σύνδεση ChatGPT στον χώρο εργασίας.")
        : text("Could not get suggestions. Check that Ollama is running with a local model.", "Δεν δημιουργήθηκαν προτάσεις. Έλεγξε ότι τρέχει το Ollama με τοπικό μοντέλο."));
    } finally {
      if (request.current === controller) { request.current = null; setPending(false); }
    }
  }

  async function save() {
    if (!draft || writeActive.current) return;
    writeActive.current = true;
    setWriting(true);
    setError("");
    try {
      const created = await saveStudySuggestions(draft);
      if (created) await output.copy(text("Study suggestions", "Προτάσεις μελέτης"), draft);
      setNotice(created ? text("Suggestions saved.", "Οι προτάσεις αποθηκεύτηκαν.")
        : text("These suggestions are already saved.", "Αυτές οι προτάσεις έχουν ήδη αποθηκευτεί."));
      setDraft("");
    } catch {
      setError(text("Could not save your suggestions. If you have 20 notes, remove one first.",
        "Οι προτάσεις δεν αποθηκεύτηκαν. Αν έχεις 20 σημειώσεις, αφαίρεσε πρώτα μία."));
    } finally { writeActive.current = false; setWriting(false); }
  }

  async function remove(note: string) {
    if (writeActive.current || !window.confirm(text("Remove this saved suggestion note?", "Να αφαιρεθεί αυτή η αποθηκευμένη σημείωση προτάσεων;"))) return;
    writeActive.current = true;
    setWriting(true);
    setError("");
    try {
      await removeStudySuggestions(note);
      setNotice(text("Suggestion note removed.", "Η σημείωση προτάσεων αφαιρέθηκε."));
    } catch { setError(text("Could not remove the note.", "Η σημείωση δεν αφαιρέθηκε.")); }
    finally { writeActive.current = false; setWriting(false); }
  }

  return <section className="content-panel" aria-label={text("AI study suggestions", "Προτάσεις μελέτης με AI")}>
    <h3>{text("AI study suggestions", "Προτάσεις μελέτης με AI")}</h3>
    <p>{text("Only the totals shown below are used. They come from completed sessions in the last 30 days and do not measure ability.",
      "Χρησιμοποιούνται μόνο τα παρακάτω σύνολα, από ολοκληρωμένες συνεδρίες των τελευταίων 30 ημερών. Δεν μετρούν ικανότητα.")}</p>
    {snapshot ? <div className="table-scroll"><table>
      <thead><tr><th scope="col">{text("Activity", "Δραστηριότητα")}</th><th scope="col">{text("Sessions", "Συνεδρίες")}</th>
        <th scope="col">{text("Items studied", "Στοιχεία που μελετήθηκαν")}</th><th scope="col">{text("Correct quiz answers", "Σωστές απαντήσεις κουίζ")}</th></tr></thead>
      <tbody>{PROGRESS_MODES.map((mode) => <tr key={mode}>
        <th scope="row">{getStudyModeLabel(mode, language)}</th><td>{snapshot[mode].sessions}</td>
        <td>{snapshot[mode].reviewed}</td><td>{mode === "quiz" ? snapshot.quiz.correct : text("Not applicable", "Δεν ισχύει")}</td>
      </tr>)}</tbody>
    </table></div> : <p>{text("The recent totals are unavailable.", "Τα πρόσφατα σύνολα δεν είναι διαθέσιμα.")}</p>}
    {snapshot && !active && <p>{text("Complete a recent study session first.", "Ολοκλήρωσε πρώτα μια πρόσφατη συνεδρία μελέτης.")}</p>}
    <label>{text("AI provider for suggestions", "Πάροχος AI για προτάσεις")}
      <select value={provider} disabled={pending || writing}
        onChange={(event) => {
          const value = event.currentTarget.value;
          setProvider(value === "ollama" || (windowsCloudSupported && (isDirectApiProvider(value) || value === "chatgpt")) ? value : "");
          setDraft(""); setError(""); setNotice("");
        }}>
        <option value="">{text("Choose a provider (optional)", "Επίλεξε πάροχο (προαιρετικό)")}</option>
        <option value="ollama">{text("Ollama (first installed local model)", "Ollama (πρώτο εγκατεστημένο τοπικό μοντέλο)")}</option>
        {windowsCloudSupported && <option value="chatgpt">{text("Connected ChatGPT", "Συνδεδεμένο ChatGPT")}</option>}
        {windowsCloudSupported && directApiProviders.map(api => <option key={api} value={api}>{directApiProviderNames[api]}</option>)}
      </select>
    </label>
    <button className="button secondary" type="button" aria-description={betaDescription} disabled={!active || !provider || pending || writing}
      onClick={() => void generate()}>{text("Get AI study suggestions", "Λάβε προτάσεις μελέτης από AI")}<FeatureBetaBadge /></button>
    {pending && <p role="status">{text("Creating suggestions…", "Δημιουργία προτάσεων…")}</p>}
    {notice && <p role="status">{notice}</p>}
    {error && <p role="alert">{error}</p>}
    {output.notice}
    {localeNotes?.valid === false && <p role="alert">{text("Saved suggestions could not be read.", "Δεν ήταν δυνατή η ανάγνωση των αποθηκευμένων προτάσεων.")}</p>}
    {draft && <>
      <h4>{text("Review draft suggestions", "Έλεγχος πρόχειρων προτάσεων")}</h4>
      <p className="progress-suggestions-note">{draft}</p>
      <p>{text("Saved suggestions are separate notes. Clearing progress does not remove them; you can remove them here.",
        "Οι προτάσεις αποθηκεύονται ως ξεχωριστές σημειώσεις. Η διαγραφή προόδου δεν τις αφαιρεί· μπορείς να τις αφαιρέσεις εδώ.")}</p>
      <button className="button primary" type="button" disabled={writing || !localeNotes?.valid}
        onClick={() => void save()}>{text("Save suggestions", "Αποθήκευση προτάσεων")}</button>
      <button className="button secondary" type="button" disabled={writing}
        onClick={() => setDraft("")}>{text("Discard draft", "Απόρριψη προσχεδίου")}</button>
    </>}
    {Boolean(localeNotes?.notes.length) && <>
      <h4>{text("Saved study suggestions", "Αποθηκευμένες προτάσεις μελέτης")}</h4>
      <ul>{localeNotes?.notes.map((note) => <li key={note}>
        <p className="progress-suggestions-note">{note}</p>
        <button className="button secondary" type="button" disabled={writing}
          onClick={() => void remove(note)}>{text("Remove note", "Αφαίρεση σημείωσης")}</button>
      </li>)}</ul>
    </>}
  </section>;
}
