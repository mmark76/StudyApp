import { useState } from "react";
import { useLanguage } from "../../i18n/LanguageContext";
import {
  checkWriterFolder, findDefaultWriterFolder, LocalCompanionError, openWriterFromFolder, WRITER_FOLDER_KEY,
} from "../../infrastructure/local-companion/localCompanionClient";

function readFolder() {
  try { return localStorage.getItem(WRITER_FOLDER_KEY) ?? ""; } catch { return ""; }
}

export function WorkspaceWriterLauncher({ enabled }: { enabled: boolean }) {
  const { text } = useLanguage();
  const [folder, setFolder] = useState(readFolder);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const folderHelp = text(
    "Choose the Writer-Translator folder that contains Start Local Writer.bat, not its parent. You can paste a custom installation path.",
    "Επίλεξε τον φάκελο Writer-Translator που περιέχει το Start Local Writer.bat, όχι τον γονικό φάκελο. Μπορείς να επικολλήσεις τη δική σου διαδρομή εγκατάστασης.",
  );

  async function findFolder() {
    if (busy || !enabled) return;
    setBusy(true); setMessage("");
    try {
      const detected = await findDefaultWriterFolder();
      if (detected) {
        setFolder(detected);
        setMessage(text("Found the default installation. Review the path and select Open Writer & Translator.", "Βρέθηκε η προεπιλεγμένη εγκατάσταση. Έλεγξε τη διαδρομή και επίλεξε Άνοιγμα Writer & Translator."));
      } else setMessage(text("No Writer installation was found in the default Documents folder.", "Δεν βρέθηκε Writer στον προεπιλεγμένο φάκελο Εγγράφων."));
    } catch { setMessage(text("The default folder could not be checked. Enter the installation folder manually.", "Δεν ελέγχθηκε ο προεπιλεγμένος φάκελος. Πληκτρολόγησε τη διαδρομή εγκατάστασης.")); }
    finally { setBusy(false); }
  }

  async function launch() {
    if (busy || !enabled) return;
    setBusy(true); setMessage("");
    let target = folder.trim();
    try {
      if (target) {
        try {
          const checked = await checkWriterFolder(target, AbortSignal.timeout(10_000));
          if (checked.valid !== true) throw new Error("Invalid folder");
          target = checked.folder ?? target;
        } catch (error) {
          // A stale saved folder may be replaced by the one known installer
          // location, but never silently override a manually entered path.
          if (target !== readFolder().trim() || !(error instanceof LocalCompanionError) || error.code !== "writer_folder_invalid") throw error;
          target = await findDefaultWriterFolder() ?? "";
        }
      } else {
        target = await findDefaultWriterFolder() ?? "";
      }
      if (!target) {
        setMessage(text("Writer was not found. Enter the installation folder or install Writer from Plugins.", "Δεν βρέθηκε ο Writer. Πληκτρολόγησε τον φάκελο εγκατάστασης ή εγκατέστησέ τον από τα Πρόσθετα."));
        return;
      }
      setFolder(target);
      if (!window.confirm(text(`Open the Writer from this trusted folder?\n${target}`, `Να ανοίξει ο Writer από αυτόν τον έμπιστο φάκελο;\n${target}`))) return;
      try { localStorage.setItem(WRITER_FOLDER_KEY, target); } catch { /* a storage failure cannot launch an unapproved target */ }
      const result = await openWriterFromFolder(target);
      if (result.state !== "START_REQUESTED") throw new Error("Unexpected launch response");
      setMessage(text("Writer start requested. Check your browser.", "Ζητήθηκε η εκκίνηση του Writer. Έλεγξε τον browser."));
    } catch (error) {
      const code = error instanceof LocalCompanionError ? error.code : undefined;
      setMessage(code === "writer_folder_invalid"
        ? text("The selected folder does not contain Writer. Try Find default Writer folder or enter the correct path.", "Ο επιλεγμένος φάκελος δεν περιέχει τον Writer. Επίλεξε Εύρεση προεπιλεγμένου φακέλου Writer ή πληκτρολόγησε τη σωστή διαδρομή.")
        : code === "writer_exited_early"
          ? text("Writer stopped during startup. Open Start Local Writer.bat in its folder to see the startup error.", "Ο Writer σταμάτησε κατά την εκκίνηση. Άνοιξε το Start Local Writer.bat στον φάκελό του για να δεις το σφάλμα.")
          : code === "writer_python_unavailable"
            ? text("Python is unavailable for Writer. Check your Python installation.", "Η Python δεν είναι διαθέσιμη για τον Writer. Έλεγξε την εγκατάστασή της.")
            : text("Could not start Writer. Check Local Server and the Writer installation, or run Start Local Writer.bat directly.", "Δεν ήταν δυνατή η εκκίνηση. Έλεγξε τον Local Server και την εγκατάσταση Writer ή εκτέλεσε απευθείας το Start Local Writer.bat."));
    } finally { setBusy(false); }
  }

  return <>
    <div className="workspace-plugin-folder">
      <label htmlFor="writer-launch-folder">{text("Trusted Writer folder", "Έμπιστος φάκελος Writer")}</label>
      <input id="writer-launch-folder" aria-describedby="writer-launch-help" value={folder}
        disabled={busy || !enabled} onChange={(event) => { setFolder(event.target.value); setMessage(""); }} />
      <p className="field-help" id="writer-launch-help">{folderHelp}</p>
    </div>
    <div className="workspace-plugin-actions">
      <button className="button secondary" type="button" disabled={busy || !enabled} onClick={() => void launch()}>{text("Open Writer & Translator", "Άνοιγμα Writer & Translator")}</button>
      <button className="button secondary" type="button" disabled={busy || !enabled} onClick={() => void findFolder()}>{text("Find default Writer folder", "Εύρεση προεπιλεγμένου φακέλου Writer")}</button>
    </div>
    {busy && <p role="status">{text("Checking Writer…", "Έλεγχος Writer…")}</p>}
    {message && <p role="status">{message}</p>}
  </>;
}
