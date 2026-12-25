import { useEffect, useState } from "react";
import { useLanguage } from "../../i18n/LanguageContext";
import { CHAT_HISTORY_SETTINGS_EVENT, clearChatHistory, configureChatHistory, getChatHistorySettings,
  openChatHistoryFolder, type ChatHistorySettings } from "../../infrastructure/local-companion/localCompanionClient";

export function LocalChatHistorySettings() {
  const { text } = useLanguage();
  const [settings, setSettings] = useState<ChatHistorySettings | null>(null);
  const [baseFolder, setBaseFolder] = useState("");
  const [busy, setBusy] = useState(true);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)]);
    void getChatHistorySettings(signal).then((value) => {
      if (!controller.signal.aborted) { setSettings(value); setBaseFolder(value.baseFolder); }
    }).catch(() => { /* Display unavailable state below. */ })
      .finally(() => { if (!controller.signal.aborted) setBusy(false); });
    return () => controller.abort();
  }, []);

  function update(value: ChatHistorySettings) {
    setSettings(value);
    setBaseFolder(value.baseFolder);
    try { localStorage.setItem(CHAT_HISTORY_SETTINGS_EVENT, crypto.randomUUID()); } catch { /* settings are already saved locally */ }
  }

  async function configure(enabled: boolean, folder = settings?.baseFolder ?? "") {
    if (busy || !settings) return;
    const changing = folder !== settings.baseFolder;
    const changingMessage = changing ? text(" Existing saved history will remain in its previous folder.",
      " Το υπάρχον αποθηκευμένο ιστορικό θα παραμείνει στον προηγούμενο φάκελο.") : "";
    if ((enabled || changing) && !window.confirm((enabled ? text(
      "Save successful ordinary questions and answers as readable JSON in this computer's StudyApp Chat History folder? No study files or tool results will be saved here. Folder synchronization (such as OneDrive) can make these files available online. History is never automatically sent to a cloud AI.",
      "Αποθήκευση ολοκληρωμένων απλών ερωτήσεων και απαντήσεων ως αναγνώσιμο JSON στον φάκελο Chat History του StudyApp; Δεν αποθηκεύονται εδώ αρχεία μελέτης ή αποτελέσματα εργαλείων. Συγχρονισμός φακέλου (π.χ. OneDrive) μπορεί να κάνει τα αρχεία διαθέσιμα online. Το ιστορικό δεν αποστέλλεται αυτόματα σε AI cloud.",
    ) : text("Change the parent folder?", "Αλλαγή γονικού φακέλου;")) + changingMessage)) return;
    setBusy(true); setNotice("");
    try {
      update(await configureChatHistory(enabled, folder));
      setNotice(enabled ? text("Local history enabled.", "Το τοπικό ιστορικό ενεργοποιήθηκε.")
        : text("History is off. Existing saved files are kept.", "Το ιστορικό είναι ανενεργό. Τα αποθηκευμένα αρχεία διατηρούνται."));
    } catch { setNotice(text("Could not save history settings. Choose an existing local folder.", "Δεν αποθηκεύτηκαν οι ρυθμίσεις. Επίλεξε έναν υπάρχοντα τοπικό φάκελο.")); }
    finally { setBusy(false); }
  }

  async function clear() {
    if (busy || !settings || !window.confirm(text(
      "Delete all saved chat history for every provider in the current folder? Current in-memory conversations and other files are not changed.",
      "Διαγραφή όλου του αποθηκευμένου ιστορικού όλων των παρόχων στον τρέχοντα φάκελο; Οι τρέχουσες συνομιλίες στη μνήμη και τα άλλα αρχεία δεν αλλάζουν.",
    ))) return;
    setBusy(true); setNotice("");
    try { update(await clearChatHistory()); setNotice(text("Saved chat history deleted.", "Το αποθηκευμένο ιστορικό διαγράφηκε.")); }
    catch { setNotice(text("Could not delete the saved history.", "Δεν διαγράφηκε το αποθηκευμένο ιστορικό.")); }
    finally { setBusy(false); }
  }

  async function openFolder() {
    if (busy) return;
    setBusy(true); setNotice("");
    try { await openChatHistoryFolder(); }
    catch { setNotice(text("Could not open the folder. Enable history first to create it.", "Δεν άνοιξε ο φάκελος. Ενεργοποίησε πρώτα το ιστορικό για να δημιουργηθεί.")); }
    finally { setBusy(false); }
  }

  return <section className="content-panel appearance-settings-section" aria-label={text("Chat history", "Ιστορικό συνομιλιών")}>
    <h3>{text("Chat history", "Ιστορικό συνομιλιών")}</h3>
    <p>{text("On by default. You can turn it off at any time. Save ordinary completed chat pairs on this computer as readable JSON; no attachment, web or study tool results are included. Saved history is only used as AI context if you explicitly resume it.", "Ενεργό από προεπιλογή. Μπορείς να το απενεργοποιήσεις ανά πάσα στιγμή. Αποθήκευση ολοκληρωμένων απλών συνομιλιών ως αναγνώσιμο JSON στον υπολογιστή, χωρίς αρχεία, αποτελέσματα ιστού ή εργαλείων μελέτης. Το αποθηκευμένο ιστορικό χρησιμοποιείται ως πλαίσιο AI μόνο αν το συνεχίσεις ρητά.")}</p>
    {!settings ? <p role="status">{busy ? text("Checking local history…", "Έλεγχος τοπικού ιστορικού…") : text("Local history is unavailable.", "Το τοπικό ιστορικό δεν είναι διαθέσιμο.")}</p> : <>
      <label className="appearance-history-toggle"><input type="checkbox" checked={settings.enabled} disabled={busy}
        onChange={(event) => void configure(event.currentTarget.checked)} /> {text("Save chat history on this computer", "Αποθήκευση ιστορικού στον υπολογιστή")}</label>
      <p>{text("History folder:", "Φάκελος ιστορικού:")} <code style={{ overflowWrap: "anywhere" }}>{settings.folder}</code></p>
      <p>{text("Choose a parent folder. StudyApp creates its own StudyApp / Chat History subfolder on the first save or when opened. Documents may be redirected or synced by your operating system; choose an unsynced folder for private local storage.", "Επίλεξε γονικό φάκελο. Το StudyApp δημιουργεί τον υποφάκελο StudyApp / Chat History κατά την πρώτη αποθήκευση ή όταν τον ανοίξεις. Τα Έγγραφα μπορεί να ανακατευθύνονται ή να συγχρονίζονται από το λειτουργικό σύστημα· επίλεξε μη συγχρονισμένο φάκελο για ιδιωτική τοπική αποθήκευση.")}</p>
      <div className="field-label appearance-settings-row">
        <label htmlFor="chat-history-base-folder">{text("Parent folder", "Γονικός φάκελος")}</label>
        <div className="appearance-writer-controls">
          <input id="chat-history-base-folder" value={baseFolder} onChange={(event) => setBaseFolder(event.target.value)} />
          <button type="button" className="button secondary" disabled={busy || !baseFolder.trim() || baseFolder === settings.baseFolder}
            onClick={() => void configure(settings.enabled, baseFolder.trim())}>{text("Change folder", "Αλλαγή φακέλου")}</button>
        </div>
      </div>
      <div className="appearance-writer-controls">
        <button type="button" className="button secondary" disabled={busy} onClick={() => void openFolder()}>{text("Open folder", "Άνοιγμα φακέλου")}</button>
        <button type="button" className="button secondary" disabled={busy} onClick={() => void clear()}>{text("Delete saved history", "Διαγραφή αποθηκευμένου ιστορικού")}</button>
      </div>
      <p>{text("Up to 200 pairs or 4 MB. When full, existing saved pairs are not overwritten. Use Open folder to copy the JSON archive before deleting or changing folders.", "Έως 200 ζεύγη ή 4 MB. Όταν γεμίσει, τα υπάρχοντα ζεύγη δεν αντικαθίστανται. Χρησιμοποίησε το Άνοιγμα φακέλου για να αντιγράψεις το αρχείο JSON πριν διαγράψεις ή αλλάξεις φάκελο.")}</p>
      {notice && <p role="status">{notice}</p>}
    </>}
  </section>;
}
