import { useLanguage } from "../../i18n/LanguageContext";
export function LocalPortGuidance() {
  const { text } = useLanguage();
  return (
    <section className="content-panel instructions-case" aria-labelledby="local-port-guidance-title">
      <h3 id="local-port-guidance-title">{text("Start / Stop & Troubleshooting — Port 8767", "Εκκίνηση / Διακοπή & αντιμετώπιση προβλημάτων — Θύρα 8767")}</h3>
        <p>{text(
          "StudyApp Local cannot start until port 8767 is available. If another app is using it, close that app and its server window, then try again.",
          "Το StudyApp Local δεν μπορεί να ξεκινήσει μέχρι να είναι διαθέσιμη η θύρα 8767. Αν τη χρησιμοποιεί άλλη εφαρμογή, κλείσε την και το παράθυρο του server της και δοκίμασε ξανά.",
        )}</p>
        <p>{text(
          "Even when all windows are closed, an app may still be running in the background and using the port. Close the other app yourself before starting StudyApp.",
          "Ακόμη κι αν όλα τα παράθυρα είναι κλειστά, μια εφαρμογή μπορεί να παραμένει ενεργή στο παρασκήνιο και να χρησιμοποιεί τη θύρα. Κλείσε την άλλη εφαρμογή πριν εκκινήσεις το StudyApp.",
        )}</p>
        <p>{text(
          "Save your work, then run Stop StudyApp Local Server.bat from the extracted folder to stop the StudyApp server, even if its window is hidden. It refuses to stop unrelated processes.",
          "Αποθήκευσε την εργασία σου και εκτέλεσε το Stop StudyApp Local Server.bat από τον αποσυμπιεσμένο φάκελο για να σταματήσεις τον server του StudyApp, ακόμη κι αν το παράθυρό του είναι κρυφό. Δεν σταματά άσχετες διεργασίες.",
        )}</p>
        <p>{text(
          "In StudyApp Local, disconnect ChatGPT and choose Stop server from the local server menu in the header. The public website is for downloads only.",
          "Στο StudyApp Local, αποσύνδεσε το ChatGPT και πάτησε Διακοπή server από το μενού του τοπικού server στο header. Ο δημόσιος ιστότοπος είναι μόνο για λήψεις.",
        )}</p>
    </section>
  );
}
