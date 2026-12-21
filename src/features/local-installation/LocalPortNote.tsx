import { type ReactNode, useId, useRef } from "react";
import { useLanguage } from "../../i18n/LanguageContext";
import { STUDYAPP_LOCAL_STOP_PROTOCOL_URL } from "../../infrastructure/local-companion/localCompanionClient";

export function LocalPortNote({ noteIcon, stopIcon, showStop = true }: { noteIcon?: ReactNode; stopIcon?: ReactNode; showStop?: boolean }) {
  const { text } = useLanguage();
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  return (
    <span className="workspace-local-port-note">
      <button className="workspace-local-port-note-trigger" onClick={() => dialog.current?.showModal()} type="button">
        {noteIcon}{text("IMPORTANT NOTE", "ΣΗΜΑΝΤΙΚΗ ΣΗΜΕΙΩΣΗ")}
      </button>
      {showStop && <a className="workspace-local-port-note-trigger" href={STUDYAPP_LOCAL_STOP_PROTOCOL_URL}>
        {stopIcon}{text("Stop StudyApp Local", "Διακοπή StudyApp Local")}
      </a>}
      <dialog aria-labelledby={titleId} className="workspace-local-port-note-dialog" ref={dialog}>
        <h2 id={titleId}>{text("Starting StudyApp Local", "Εκκίνηση του StudyApp Local")}</h2>
        <p>{text(
          "StudyApp Local cannot start until port 8767 is available. If another app is using it, close that app and its server window, then try again.",
          "Το StudyApp Local δεν μπορεί να ξεκινήσει μέχρι να είναι διαθέσιμη η θύρα 8767. Αν τη χρησιμοποιεί άλλη εφαρμογή, κλείσε την και το παράθυρο του server της και δοκίμασε ξανά.",
        )}</p>
        <p>{text(
          "Even when all windows are closed, an app may still be running in the background and using the port. Stop displays the process name when it can be identified.",
          "Ακόμη κι αν όλα τα παράθυρα είναι κλειστά, μια εφαρμογή μπορεί να παραμένει ενεργή στο παρασκήνιο και να χρησιμοποιεί τη θύρα. Η Διακοπή εμφανίζει το όνομα της διεργασίας, όταν μπορεί να εντοπιστεί.",
        )}</p>
        <p>{text(
          "Use Stop StudyApp Local to stop the verified server, even if its window is hidden. If an identified app holds the port, Stop may offer to close it only after your confirmation. Unsaved work may be lost.",
          "Χρησιμοποίησε τη Διακοπή StudyApp Local για να σταματήσεις τον επιβεβαιωμένο server, ακόμη κι αν το παράθυρό του είναι κρυφό. Αν μια αναγνωρισμένη εφαρμογή κρατά τη θύρα, η Διακοπή μπορεί να προτείνει το κλείσιμό της μόνο μετά την επιβεβαίωσή σου. Μη αποθηκευμένη εργασία μπορεί να χαθεί.",
        )}</p>
        <p>{text(
          "In StudyApp Local, use Stop server under Local in the header after disconnecting ChatGPT. Run Enable Launch Button.bat only if you want to use the start and stop controls from the Web version.",
          "Στο StudyApp Local, αποσύνδεσε το ChatGPT και πάτησε Διακοπή server από το Τοπικό στο header. Εκτέλεσε το Enable Launch Button.bat μόνο αν θέλεις να χρησιμοποιείς τα κουμπιά εκκίνησης και διακοπής από τη Web έκδοση.",
        )}</p>
        <button autoFocus onClick={() => dialog.current?.close()} type="button">{text("Close", "Κλείσιμο")}</button>
      </dialog>
    </span>
  );
}
