import { useLanguage } from "../../i18n/LanguageContext";
import "./LocalInstallationGuidePage.css";
import { LocalPortGuidance } from "./LocalPortNote";

interface GuideStep {
  title: string;
  description: string;
}

function GuideSteps({ steps }: { steps: readonly GuideStep[] }) {
  return (
    <ol className="local-installation-guide-steps">
      {steps.map((step, index) => (
        <li key={step.title}>
          <span aria-hidden="true">{index + 1}</span>
          <div>
            <h4>{step.title}</h4>
            <p>{step.description}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}

export function LocalInstallationGuidePage() {
  const { text } = useLanguage();
  const installationSteps: readonly GuideStep[] = [
    {
      title: text("Check the requirements", "Έλεγξε τις προϋποθέσεις"),
      description: text(
        "Use Windows, Python 3 (with the py launcher) and a web browser. Git and Node.js are not required. Ollama and LM Studio are optional. Internet access is needed for downloads and online features.",
        "Χρειάζεσαι Windows, Python 3 (με τον εκκινητή py) και πρόγραμμα περιήγησης. Δεν απαιτούνται Git ή Node.js. Ollama και LM Studio είναι προαιρετικά. Σύνδεση στο διαδίκτυο χρειάζεται για λήψεις και διαδικτυακές λειτουργίες.",
      ),
    },
    {
      title: text("Download Windows Setup or the portable ZIP", "Λήψη Windows Setup ή φορητού ZIP"),
      description: text(
        "Use Download for Windows in the header for the official GitHub release. Sign in with authorized repository access. If the matching Setup EXE and SHA-256 are both listed, download and verify them; otherwise use the complete Windows ZIP.",
        "Χρησιμοποίησε τη Λήψη για Windows στο header για την επίσημη έκδοση στο GitHub. Συνδέσου με εξουσιοδοτημένη πρόσβαση. Αν διατίθενται το αντίστοιχο Setup EXE και SHA-256, κατέβασέ τα και έλεγξε το checksum· αλλιώς χρησιμοποίησε ολόκληρο το ZIP.",
      ),
    },
    {
      title: text("Run Setup, or extract the portable ZIP", "Εκτέλεσε το Setup ή αποσυμπίεσε το φορητό ZIP"),
      description: text(
        "Open the verified Setup EXE yourself and select Install. It is unsigned, defaults to Documents / StudyApp / App, and will not overwrite an existing App folder or touch other data. Setup installs no Python or models. For the portable ZIP, extract every file into a permanent folder; do not run the launcher from inside the ZIP.",
        "Άνοιξε εσύ το επαληθευμένο Setup EXE και επίλεξε Εγκατάσταση. Είναι ανυπόγραφο, δημιουργεί από προεπιλογή Έγγραφα / StudyApp / App και δεν αντικαθιστά υπάρχοντα φάκελο ή δεδομένα. Δεν εγκαθιστά Python ή μοντέλα. Για φορητό ZIP, αποσυμπίεσε όλα τα αρχεία σε μόνιμο φάκελο· μην εκτελείς τον launcher μέσα από το ZIP.",
      ),
    },
    {
      title: text("Start StudyApp Local", "Άνοιξε το StudyApp Local"),
      description: text(
        "Run Start StudyApp Local.bat directly from the installed or extracted folder. It opens the Local Workspace in your default browser at http://127.0.0.1:8767.",
        "Εκτέλεσε απευθείας το Start StudyApp Local.bat από τον φάκελο εγκατάστασης ή αποσυμπίεσης. Ανοίγει τον Τοπικό Χώρο εργασίας στον προεπιλεγμένο browser στη διεύθυνση http://127.0.0.1:8767.",
      ),
    },
    {
      title: text("Set up the Start button and shortcuts (optional)", "Ρύθμισε το Start και τις συντομεύσεις (προαιρετικά)"),
      description: text(
        "Run Configure StudyApp Start.bat in your installed package, or choose Connections → Local Server → Configure Start launcher while Local is running. Confirm the Windows window to enable the Start button and Desktop / Start Menu shortcuts. Each browser Start requires native confirmation. Use the same configuration to remove both; Start and Stop BAT files remain. If the browser tab is no longer available, use the Windows shortcut or the BAT directly.",
        "Εκτέλεσε Configure StudyApp Start.bat στο εγκατεστημένο πακέτο ή επίλεξε Συνδέσεις → Τοπικός Server → Ρύθμιση εκκίνησης Start όταν λειτουργεί. Επιβεβαίωσε στα Windows την ενεργοποίηση του Start και των συντομεύσεων στην επιφάνεια εργασίας και το μενού Έναρξη. Κάθε εκκίνηση από τον browser απαιτεί επιβεβαίωση. Η ίδια ρύθμιση αφαιρεί και τα δύο· τα BAT Start και Stop παραμένουν. Αν η καρτέλα δεν είναι διαθέσιμη, χρησιμοποίησε τη συντόμευση ή το BAT.",
      ),
    },
    {
      title: text("Connect ChatGPT (optional)", "Σύνδεσε το ChatGPT (προαιρετικά)"),
      description: text(
        "Open ChatGPT in the header, prepare the connection and authorize it in the browser. Once connected, choose ChatGPT in the Talk Bar or select Open Chat.",
        "Άνοιξε το ChatGPT στο header, προετοίμασε τη σύνδεση και εξουσιοδότησέ την στον browser. Μόλις συνδεθεί, επίλεξε ChatGPT στην Talk Bar ή πάτησε Άνοιγμα συνομιλίας.",
      ),
    },
    {
      title: text("Questions about selected study files", "Ερωτήσεις για επιλεγμένα αρχεία μελέτης"),
      description: text(
        "ChatGPT receives only your question, with store: false. To ask about selected PDF, DOCX, PPTX, TXT or Markdown files, choose Ollama or LM Studio.",
        "Το ChatGPT λαμβάνει μόνο την ερώτησή σου, με store: false. Για ερωτήσεις σχετικά με επιλεγμένα PDF, DOCX, PPTX, TXT ή Markdown, διάλεξε Ollama ή LM Studio.",
      ),
    },
  ];

  const updateSteps: readonly GuideStep[] = [
    {
      title: text("Stop the previous server", "Σταμάτησε τον προηγούμενο server"),
      description: text(
        "Run Stop StudyApp Local Server.bat from the previous extracted folder. It checks that the process belongs to StudyApp Local and will not stop an unrelated process.",
        "Εκτέλεσε το Stop StudyApp Local Server.bat από τον προηγούμενο αποσυμπιεσμένο φάκελο. Ελέγχει ότι η διεργασία ανήκει στο StudyApp Local και δεν σταματά άσχετες διεργασίες.",
      ),
    },
    {
      title: text("Download the latest Windows Local ZIP", "Κατέβασε το πιο πρόσφατο Windows Local ZIP"),
      description: text(
        "Use Download for Windows in the header for the official release while signed in to GitHub with authorized access, or use the newer pilot ZIP provided to you. In-app Update may be unavailable for private releases.",
        "Χρησιμοποίησε τη Λήψη για Windows στο header για την επίσημη έκδοση με εξουσιοδοτημένη σύνδεση στο GitHub ή το νεότερο δοκιμαστικό ZIP που σου δόθηκε. Η ενημέρωση εντός εφαρμογής μπορεί να μην είναι διαθέσιμη για ιδιωτικές εκδόσεις.",
      ),
    },
    {
      title: text("Extract into a separate folder", "Αποσυμπίεσε σε ξεχωριστό φάκελο"),
      description: text(
        "Use a new version-specific folder and keep the previous folder temporarily in case you need to return to it.",
        "Χρησιμοποίησε νέο φάκελο με την έκδοση και κράτησε προσωρινά τον προηγούμενο φάκελο, σε περίπτωση που χρειαστεί να επιστρέψεις σε αυτόν.",
      ),
    },
    {
      title: text("Start and verify the new version", "Άνοιξε και έλεγξε τη νέα έκδοση"),
      description: text(
        "Run Start StudyApp Local.bat, then check the version= value in RELEASE.txt in the new folder, confirm the server opens at http://127.0.0.1:8767, check ChatGPT connection status and try basic functionality. Reconnect and approve again if needed; a previous authorization may not remain active.",
        "Εκτέλεσε το Start StudyApp Local.bat και έλεγξε την τιμή version= στο RELEASE.txt του νέου φακέλου. Επιβεβαίωσε ότι ανοίγει ο server στη διεύθυνση http://127.0.0.1:8767, έλεγξε την κατάσταση σύνδεσης ChatGPT και δοκίμασε τις βασικές λειτουργίες. Αν χρειάζεται, συνδέσου και ενέκρινε ξανά· η προηγούμενη εξουσιοδότηση μπορεί να μην παραμένει ενεργή.",
      ),
    },
    {
      title: text("Retire the previous package when ready", "Αφαίρεσε το προηγούμενο πακέτο όταν είσαι έτοιμος"),
      description: text(
        "After successful checks, you may remove the old extracted application folder in File Explorer. If you registered the old Web launcher, remove that registration using the previous version’s own uninstall file first. Do not remove browser profile data or other personal files. The update does not automatically delete files, credentials or study data.",
        "Μετά τους επιτυχείς ελέγχους, μπορείς να αφαιρέσεις τον παλιό φάκελο της εφαρμογής από την Εξερεύνηση αρχείων. Αν είχες καταχωρίσει την παλιά εκκίνηση από τη Web έκδοση, κατάργησέ την πρώτα με το αρχείο απεγκατάστασης της προηγούμενης έκδοσης. Μην αφαιρέσεις δεδομένα προφίλ περιήγησης ή άλλα προσωπικά αρχεία. Η ενημέρωση δεν διαγράφει αυτόματα αρχεία, διαπιστευτήρια ή δεδομένα μελέτης.",
      ),
    },
  ];

  return (
    <main className="local-installation-guide instructions-page stack-lg">
      <header className="content-panel instructions-hero">
        <p className="eyebrow">{text("StudyApp Local · Windows", "StudyApp Local · Windows")}</p>
        <h2>{text("Installation and update guide", "Οδηγός εγκατάστασης και ενημέρωσης")}</h2>
        <p className="instructions-introduction">
          {text(
            "Follow the first-time steps to install StudyApp Local, or use the separate update steps if you already have it.",
            "Ακολούθησε τα βήματα πρώτης εγκατάστασης ή τα ξεχωριστά βήματα ενημέρωσης αν έχεις ήδη το StudyApp Local.",
          )}
        </p>
        <aside className="local-installation-guide-server-notice" role="note">
          <strong>{text("Important — Keep the Local Server Running", "Σημαντικό — Διατήρησε τον Τοπικό Server σε Λειτουργία")}</strong>
          <p>{text(
            "StudyApp Local requires its Command Prompt window to remain open while the application is in use. Closing the window stops the local server.",
            "Το StudyApp Local απαιτεί το παράθυρο γραμμής εντολών (Command Prompt) να παραμένει ανοιχτό κατά τη χρήση της εφαρμογής. Το κλείσιμο του παραθύρου διακόπτει τη λειτουργία του τοπικού server.",
          )}</p>
          <strong>{text(
            "Keep this Terminal running. You can minimize it, but do not close it.",
            "Διατήρησε το παράθυρο ανοιχτό. Μπορείς να το ελαχιστοποιήσεις, αλλά όχι να το κλείσεις.",
          )}</strong>
        </aside>
      </header>

      <section aria-labelledby="local-installation-title" className="content-panel instructions-case">
        <div className="instructions-case-heading">
          <p className="eyebrow">{text("New user", "Νέος χρήστης")}</p>
          <h3 id="local-installation-title">{text("First-time installation", "Πρώτη εγκατάσταση")}</h3>
        </div>
        <GuideSteps steps={installationSteps} />
      </section>

      <section aria-labelledby="local-update-title" className="content-panel instructions-case">
        <div className="instructions-case-heading">
          <p className="eyebrow">{text("Existing user", "Υφιστάμενος χρήστης")}</p>
          <h3 id="local-update-title">{text("Update StudyApp Local", "Ενημέρωση StudyApp Local")}</h3>
        </div>
        <GuideSteps steps={updateSteps} />
      </section>

      <LocalPortGuidance />
    </main>
  );
}
