import { useEffect, useState } from "react";
import { useLanguage } from "../../i18n/LanguageContext";
import {
  checkWriterFolder, checkWriterRelease, installWriterRelease, WRITER_FOLDER_KEY,
  type WriterCatalogRelease, type LocalRunner,
} from "../../infrastructure/local-companion/localCompanionClient";
import type { useLocalProviderStatus } from "./useLocalProviderStatus";
import type { OptionalPlugin } from "./pluginPreferences";

interface Props {
  writerEnabled: boolean;
  windowsFeatures?: boolean;
  pdfEnabled: boolean;
  onToggle: (id: OptionalPlugin, enabled: boolean) => boolean;
  onOpenWriter: () => void;
  onOpenPdf: () => void;
  serverConfirmed: boolean;
  providers: ReturnType<typeof useLocalProviderStatus>;
}
function readFolder() {
  try { return localStorage.getItem(WRITER_FOLDER_KEY) ?? ""; } catch { return ""; }
}

export function WorkspacePlugins({ writerEnabled, pdfEnabled, onToggle, onOpenWriter, onOpenPdf, serverConfirmed, providers, windowsFeatures = true }: Props) {
  const { text } = useLanguage();
  const [folder, setFolder] = useState(readFolder);
  const [savedFolder, setSavedFolder] = useState(readFolder);
  const [folderState, setFolderState] = useState<"checking" | "valid" | "unconfirmed">("checking");
  const [release, setRelease] = useState<WriterCatalogRelease | null>(null);
  const [busy, setBusy] = useState<"checking" | "installing" | null>(null);
  const [message, setMessage] = useState("");
  const [preferenceMessage, setPreferenceMessage] = useState("");

  useEffect(() => {
    setFolderState("unconfirmed");
    if (!windowsFeatures || !writerEnabled || !savedFolder || !serverConfirmed) return;
    const controller = new AbortController();
    setFolderState("checking");
    void checkWriterFolder(savedFolder, AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)]))
      .then((result) => { if (!controller.signal.aborted) setFolderState(result.valid === true ? "valid" : "unconfirmed"); })
      .catch(() => { if (!controller.signal.aborted) setFolderState("unconfirmed"); });
    return () => controller.abort();
  }, [savedFolder, serverConfirmed, writerEnabled, windowsFeatures]);

  function toggle(id: OptionalPlugin, enabled: boolean) {
    setPreferenceMessage(onToggle(id, enabled) ? "" : text("Could not save your preference.", "Δεν αποθηκεύτηκε η επιλογή σου."));
  }
  async function checkRelease() {
    if (busy) return;
    setRelease(null); setBusy("checking"); setMessage("");
    try {
      const result = await checkWriterRelease();
      setRelease(result);
      if (!result) setMessage(text("No verified Windows installer is available.", "Δεν υπάρχει επαληθευμένος εγκαταστάτης Windows."));
    } catch { setMessage(text("Could not verify an official Writer release. Try again.", "Δεν επαληθεύτηκε επίσημη έκδοση Writer. Δοκίμασε ξανά.")); }
    finally { setBusy(null); }
  }
  async function install() {
    if (!release || busy || !writerEnabled) return;
    if (!window.confirm(text(
      `Download, verify and open the unsigned Windows setup for Writer ${release.tag}? You choose the installation folder in the installer.`,
      `Λήψη, επαλήθευση και άνοιγμα του μη υπογεγραμμένου εγκαταστάτη Windows Writer ${release.tag}; Ορίζεις τον φάκελο στον εγκαταστάτη.`,
    ))) return;
    setBusy("installing"); setMessage("");
    try {
      const result = await installWriterRelease(release);
      if (result.state !== "SETUP_REQUESTED") throw new Error("Unexpected setup response");
      setMessage(text("Setup requested. Finish the Windows installer, then use Open Writer to find its default folder or enter your chosen folder.", "Ζητήθηκε ο εγκαταστάτης. Ολοκλήρωσε την εγκατάσταση Windows και επίλεξε Άνοιγμα Writer για εύρεση του προεπιλεγμένου φακέλου ή πληκτρολόγησε τη διαδρομή που επέλεξες."));
    } catch {
      setRelease(null);
      setMessage(text("Could not verify or open the installer. Check releases again.", "Δεν επαληθεύτηκε ή δεν άνοιξε ο εγκαταστάτης. Έλεγξε ξανά τις εκδόσεις."));
    } finally { setBusy(null); }
  }
  function saveFolder() {
    try {
      localStorage.setItem(WRITER_FOLDER_KEY, folder.trim());
      setSavedFolder(folder.trim());
      setMessage(text("Folder saved.", "Ο φάκελος αποθηκεύτηκε."));
    } catch { setMessage(text("Could not save folder.", "Δεν αποθηκεύτηκε ο φάκελος.")); }
  }
  function provider(id: LocalRunner, label: string, homepage: string) {
    const status = providers.statuses[id];
    const state = !serverConfirmed ? text("Unconfirmed", "Ανεπιβεβαίωτο")
      : status.state === "checking" ? text("Checking…", "Έλεγχος…")
      : status.state === "available" ? text("Available", "Διαθέσιμο")
      : status.state === "empty" ? text("No models", "Χωρίς μοντέλα")
      : text("Unavailable", "Μη διαθέσιμο");
    return <article className="workspace-plugin-card" aria-label={label}>
      <strong>{label}</strong>
      <span>{text("External application", "Εξωτερική εφαρμογή")} · {state}</span>
      <p>{id === "ollama" ? text("Start Ollama locally with cloud inference off; install a chat model.", "Εκκίνησε το Ollama τοπικά χωρίς cloud και εγκατάστησε μοντέλο συνομιλίας.")
        : text("Start the local server and load a chat model. Disconnect LM Link for fully local processing.", "Εκκίνησε τον τοπικό server και φόρτωσε μοντέλο συνομιλίας. Αποσύνδεσε το LM Link για τοπική επεξεργασία.")}</p>
      <div className="workspace-plugin-actions">
        <a href={homepage} target="_blank" rel="noopener noreferrer">{text("Official download", "Επίσημη λήψη")}</a>
        {serverConfirmed && <button className="button secondary" type="button" disabled={providers.checking} onClick={providers.refresh}>{text("Check connection", "Έλεγχος σύνδεσης")}</button>}
      </div>
    </article>;
  }

  return <section className="workspace-plugins" aria-label={text("Optional plugins", "Προαιρετικά πρόσθετα")}>
    <p>{text("Choose only what you need. Nothing is installed automatically.", "Επίλεξε μόνο ό,τι χρειάζεσαι. Τίποτα δεν εγκαθίσταται αυτόματα.")}</p>
    <p role="status">{preferenceMessage}</p>
    <article className="workspace-plugin-card workspace-plugin-writer" aria-label="Writer & Translator">
      <strong>Writer &amp; Translator</strong>
      {!windowsFeatures ? <p>{text("Writer is currently available only on Windows.", "Ο Writer είναι προς το παρόν διαθέσιμος μόνο στα Windows.")}</p> : <>
      <span>{text("Optional Windows application", "Προαιρετική εφαρμογή Windows")} · {
        !writerEnabled ? text("Disabled", "Απενεργοποιημένο")
        : folderState === "valid" ? text("Folder verified", "Επαληθευμένος φάκελος")
        : !savedFolder ? text("Not configured", "Χωρίς ρύθμιση")
        : folderState === "checking" ? text("Checking folder…", "Έλεγχος φακέλου…")
        : text("Folder unconfirmed", "Ανεπιβεβαίωτος φάκελος")}</span>
      <p>{text("Write and translate locally. Disable hides the shortcut and keeps your installation and files.", "Σύνταξη και μετάφραση τοπικά. Η απενεργοποίηση κρύβει τη συντόμευση και διατηρεί την εγκατάσταση και τα αρχεία.")}</p>
      <div className="workspace-plugin-actions">
        <button className="button secondary" type="button" disabled={busy !== null} onClick={() => toggle("writer", !writerEnabled)}>{writerEnabled ? text("Disable", "Απενεργοποίηση") : text("Enable", "Ενεργοποίηση")}</button>
        {writerEnabled && <button className="button secondary" type="button" onClick={onOpenWriter}>{text("Open Writer", "Άνοιγμα Writer")}</button>}
        {writerEnabled && serverConfirmed && <button className="button secondary" type="button" disabled={busy !== null} onClick={() => void checkRelease()}>{busy === "checking" ? text("Checking…", "Έλεγχος…") : text("Check installer", "Έλεγχος εγκαταστάτη")}</button>}
        {writerEnabled && serverConfirmed && release && <button className="button secondary" type="button" disabled={busy !== null} onClick={() => void install()}>{busy === "installing" ? text("Verifying installer…", "Επαλήθευση εγκαταστάτη…") : text(`Install ${release.tag}`, `Εγκατάσταση ${release.tag}`)}</button>}
      </div>
      {release && <p>{text("Official release and checksum verified. The unsigned installer opens normally; installation is not automatic.", "Η επίσημη έκδοση και το checksum επαληθεύτηκαν. Ο μη υπογεγραμμένος εγκαταστάτης ανοίγει κανονικά· η εγκατάσταση δεν γίνεται αυτόματα.")}</p>}
      <p role="status">{busy === "checking" ? text("Checking official releases and checksum…", "Έλεγχος επίσημων εκδόσεων και checksum…")
        : busy === "installing" ? text("Downloading and verifying the installer…", "Λήψη και επαλήθευση εγκαταστάτη…") : message}</p>
      {writerEnabled && <div className="workspace-plugin-folder">
        <label htmlFor="writer-plugin-folder">{text("Trusted Writer folder", "Έμπιστος φάκελος Writer")}</label>
        <input id="writer-plugin-folder" value={folder} onChange={(event) => setFolder(event.target.value)} />
        <button className="button secondary" type="button" onClick={saveFolder}>{text("Save folder", "Αποθήκευση φακέλου")}</button>
      </div>}
      <p>{text("Remove via Writer’s uninstaller (if available) or Windows settings. StudyApp does not delete Writer folders or saved texts.", "Αφαίρεση μέσω απεγκατάστασης Writer (αν υπάρχει) ή ρυθμίσεων Windows. Το StudyApp δεν διαγράφει φακέλους Writer ή αποθηκευμένα κείμενα.")}</p>
      </>}
    </article>
    <article className="workspace-plugin-card" aria-label={text("Split PDF Tool", "Εργαλείο χωρισμού PDF")}>
      <strong>{text("Split PDF Tool", "Εργαλείο χωρισμού PDF")}</strong>
      <span>{text("Bundled plugin", "Ενσωματωμένο πρόσθετο")} · {pdfEnabled ? text("Enabled", "Ενεργοποιημένο") : text("Disabled", "Απενεργοποιημένο")}</span>
      <p>{text("Split PDFs locally, without installation. Disable keeps existing PDFs and split files.", "Χωρισμός PDF τοπικά, χωρίς εγκατάσταση. Η απενεργοποίηση διατηρεί τα PDF και τα αρχεία.")}</p>
      <div className="workspace-plugin-actions">
        <button className="button secondary" type="button" onClick={() => toggle("pdf-split", !pdfEnabled)}>{pdfEnabled ? text("Disable", "Απενεργοποίηση") : text("Enable", "Ενεργοποίηση")}</button>
        {pdfEnabled && <button className="button secondary" type="button" onClick={onOpenPdf}>{text("Open Split PDF", "Άνοιγμα εργαλείου PDF")}</button>}
      </div>
    </article>
    {provider("ollama", "Ollama", windowsFeatures ? "https://ollama.com/download/windows" : "https://ollama.com/download")}
    {provider("lm-studio", "LM Studio", "https://lmstudio.ai/download")}
    <p>{text("Ollama and LM Studio: unavailable does not mean uninstalled. Manage installation and removal in the external app or your operating system.", "Οllama και LM Studio: μη διαθέσιμο δεν σημαίνει μη εγκατεστημένο. Εγκατάσταση και αφαίρεση στην εξωτερική εφαρμογή ή στο λειτουργικό σύστημα.")}</p>
  </section>;
}
