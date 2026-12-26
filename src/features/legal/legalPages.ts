export type LocalizedLegalText = {
  en: string;
  el: string;
};

export type LegalPageContent = {
  title: LocalizedLegalText;
  summary: LocalizedLegalText;
  lastUpdated: LocalizedLegalText;
  sections: readonly {
    heading: LocalizedLegalText;
    paragraphs: readonly LocalizedLegalText[];
  }[];
};

function copy(en: string, el: string): LocalizedLegalText {
  return { en, el };
}

export const legalPages = {
  license: {
    title: copy("License", "Άδεια"),
    summary: copy("The project is publicly visible but is not open source.", "Το έργο είναι δημόσια ορατό αλλά δεν είναι ανοικτού κώδικα."),
    lastUpdated: copy("26 December 2026", "26 Δεκεμβρίου 2026"),
    sections: [
      {
        heading: copy("All Rights Reserved", "Με επιφύλαξη παντός δικαιώματος"),
        paragraphs: [
          copy("Copyright © 2026 Markellos Markides. All rights reserved.", "Copyright © 2026 Markellos Markides. Με επιφύλαξη παντός δικαιώματος."),
          copy("Copying, modifying, distributing or selling the project requires prior written permission.", "Η αντιγραφή, τροποποίηση, διανομή ή πώληση απαιτεί προηγούμενη γραπτή άδεια."),
        ],
      },
      {
        heading: copy("Third-party material", "Υλικό τρίτων"),
        paragraphs: [
          copy("Third-party software and material remain subject to their own licences.", "Το λογισμικό και το υλικό τρίτων διέπονται από τις δικές τους άδειες."),
          copy("The on-device review scheduler uses ts-fsrs, licensed under MIT. The full notice is included with the application at licenses/ts-fsrs-MIT.txt.", "Ο τοπικός προγραμματιστής επαναλήψεων χρησιμοποιεί τη βιβλιοθήκη ts-fsrs με άδεια MIT. Το πλήρες κείμενο περιλαμβάνεται στην εφαρμογή στο licenses/ts-fsrs-MIT.txt."),
        ],
      },
    ],
  },
  privacy: {
    title: copy("Privacy", "Απόρρητο"),
    summary: copy("StudyApp is local-first and sends no study content automatically.", "Το StudyApp είναι local-first και δεν αποστέλλει αυτόματα υλικό μελέτης."),
    lastUpdated: copy("8 November 2026", "8 Νοεμβρίου 2026"),
    sections: [
      {
        heading: copy("Local data", "Τοπικά δεδομένα"),
        paragraphs: [
          copy("Progress, settings, chapters, flashcards, links and local files are stored locally in this browser and device. Available storage depends on the browser and device.", "Η πρόοδος, οι ρυθμίσεις, τα κεφάλαια, οι κάρτες, οι σύνδεσμοι και τα τοπικά αρχεία αποθηκεύονται τοπικά σε αυτόν τον browser και τη συσκευή. Ο διαθέσιμος χώρος εξαρτάται από τον browser και τη συσκευή."),
          copy("Data can be lost if site data is cleared or the browser or device fails. StudyApp is not permanent storage or a complete backup service. Keep original files and required copies outside StudyApp. The JSON backup does not include uploaded or generated file copies.", "Τα δεδομένα μπορεί να χαθούν αν διαγραφούν τα δεδομένα ιστοτόπου ή αν παρουσιαστεί βλάβη στον browser ή στη συσκευή. Το StudyApp δεν είναι υπηρεσία μόνιμης αποθήκευσης ούτε πλήρης υπηρεσία backup. Κράτησε τα πρωτότυπα αρχεία και τα απαραίτητα αντίγραφα εκτός StudyApp. Το JSON backup δεν περιλαμβάνει αρχεία που προστέθηκαν ή δημιουργήθηκαν."),
        ],
      },
      {
        heading: copy("Optional local chat history", "Προαιρετικό τοπικό ιστορικό συνομιλιών"),
        paragraphs: [
          copy("In StudyApp Local, history is enabled by default unless you turn it off. When enabled, ordinary completed chat pairs are stored as readable JSON in Documents / StudyApp / Chat History or another selected parent. Folder permissions and synchronization (for example OneDrive) apply. Disable keeps existing files; confirmed deletion removes the current archive only. Provider and connection archives remain separate, and saved messages are not automatically sent to a cloud AI. Resuming ChatGPT requires explicit session consent.", "Στο StudyApp Local, το ιστορικό είναι ενεργό από προεπιλογή εκτός αν το απενεργοποιήσεις. Όταν είναι ενεργό, ολοκληρωμένες απλές συνομιλίες αποθηκεύονται σε αναγνώσιμο JSON στα Έγγραφα / StudyApp / Chat History ή σε άλλον επιλεγμένο γονικό φάκελο. Ισχύουν τα δικαιώματα και ο συγχρονισμός φακέλου (π.χ. OneDrive). Η απενεργοποίηση διατηρεί τα αρχεία· η επιβεβαιωμένη διαγραφή αφαιρεί μόνο το τρέχον ιστορικό. Τα ιστορικά παρόχων και συνδέσεων μένουν χωριστά και δεν αποστέλλονται αυτόματα σε AI cloud. Η συνέχιση ChatGPT απαιτεί ρητή συγκατάθεση για τη συνεδρία."),
        ],
      },
      {
        heading: copy("Optional plugins", "Προαιρετικά πρόσθετα"),
        paragraphs: [
          copy("Plugin preferences and the configured Writer folder stay on this device. Checking the Writer installer contacts its official public GitHub release repository only on request, without sending study material or credentials. Opening the installer or an external download is a separate user action.", "Οι επιλογές προσθέτων και ο ρυθμισμένος φάκελος Writer παραμένουν σε αυτή τη συσκευή. Ο έλεγχος εγκαταστάτη Writer επικοινωνεί με το επίσημο δημόσιο αποθετήριο εκδόσεων GitHub μόνο κατόπιν αιτήματος, χωρίς αποστολή υλικού μελέτης ή διαπιστευτηρίων. Το άνοιγμα εγκαταστάτη ή εξωτερικής λήψης είναι ξεχωριστή ενέργεια του χρήστη."),
        ],
      },
      {
        heading: copy("AI Assistant", "Βοηθός AI"),
        paragraphs: [
          copy("StudyApp AI Assistant provides a normal external link to the dedicated Custom GPT. You provide study material directly in ChatGPT; StudyApp does not read, copy or send your library or study material for this handoff.", "Ο Βοηθός AI του StudyApp παρέχει έναν κανονικό εξωτερικό σύνδεσμο προς το ειδικό Custom GPT. Προσθέτεις το υλικό μελέτης απευθείας στο ChatGPT· το StudyApp δεν διαβάζει, δεν αντιγράφει και δεν στέλνει τη βιβλιοθήκη ή το υλικό μελέτης σου για αυτή τη μετάβαση."),
          copy("Files created in ChatGPT must be downloaded to your device and added or imported into StudyApp manually. StudyApp does not receive or discover those files automatically.", "Τα αρχεία που δημιουργούνται στο ChatGPT πρέπει να κατεβαίνουν στη συσκευή σου και να προστίθενται ή να εισάγονται χειροκίνητα στο StudyApp. Το StudyApp δεν λαμβάνει ούτε εντοπίζει αυτά τα αρχεία αυτόματα."),
          copy("The AI options comparison page is informational only. Opening it does not read study data, contact ChatGPT or activate a remote AI service.", "Η σελίδα σύγκρισης επιλογών AI είναι μόνο ενημερωτική. Το άνοιγμά της δεν διαβάζει δεδομένα μελέτης, δεν επικοινωνεί με το ChatGPT και δεν ενεργοποιεί απομακρυσμένη υπηρεσία AI."),
          copy("Summary and Main Points saves summaries locally as files. In StudyApp Local only, you may review coverage and explicitly approve sending all readable text from selected documents to ChatGPT through multiple requests for an editable draft. Saved summaries are excluded from the JSON backup.", "Η Περίληψη και βασικά σημεία αποθηκεύει περιλήψεις τοπικά ως αρχεία. Μόνο στο StudyApp Local μπορείς να ελέγξεις την κάλυψη και να εγκρίνεις ρητά την αποστολή όλου του αναγνώσιμου κειμένου των επιλεγμένων εγγράφων στο ChatGPT με πολλαπλά αιτήματα για επεξεργάσιμο πρόχειρο. Οι αποθηκευμένες περιλήψεις δεν περιλαμβάνονται στο αντίγραφο JSON."),
          copy("When you choose PDF, DOCX, PPTX, TXT or Markdown files under Tools, the Local companion sends relevant excerpts to your selected Ollama or LM Studio model. Use LM Studio models loaded on this device and keep LM Link disconnected for on-device processing. For web search, only the Talk Bar message explicitly confirmed as the exact query and the selected provider's own API key are sent to that provider (Ollama, Tavily, Exa or Brave). Provider terms and possible charges apply; there is no automatic fallback. Selected study files and conversation history are not sent to the search service. You can paste your own key for each provider in Windows Local; each is separately protected with Windows DPAPI for the current Windows user, never stored in browser storage or returned by the app. You can replace or remove the saved key; a valid Windows environment key is then the fallback. ChatGPT in the Talk Bar receives the question you submit.", "Όταν επιλέγεις PDF, DOCX, PPTX, TXT / Markdown από τα Tools, ο τοπικός companion στέλνει σχετικά αποσπάσματα στο μοντέλο Ollama ή LM Studio που επέλεξες. Για επεξεργασία στη συσκευή, χρησιμοποίησε μοντέλο LM Studio που έχει φορτωθεί εδώ και αποσύνδεσε το LM Link. Στη διαδικτυακή αναζήτηση αποστέλλονται μόνο το μήνυμα της Talk Bar που εγκρίνεις ρητά ως το ακριβές ερώτημα και το δικό του κλειδί API στον επιλεγμένο πάροχο (Ollama, Tavily, Exa ή Brave). Ισχύουν οι όροι και οι πιθανές χρεώσεις του παρόχου· δεν γίνεται αυτόματη μετάβαση. Τα επιλεγμένα αρχεία μελέτης και το ιστορικό συνομιλίας δεν αποστέλλονται στην υπηρεσία αναζήτησης. Μπορείς να επικολλήσεις το δικό σου κλειδί για κάθε πάροχο στο Windows Local· καθένα προστατεύεται χωριστά με Windows DPAPI για τον τρέχοντα χρήστη, δεν αποθηκεύεται στον browser και δεν επιστρέφεται από την εφαρμογή. Μπορείς να αντικαταστήσεις ή να αφαιρέσεις το αποθηκευμένο κλειδί· τότε χρησιμοποιείται έγκυρο κλειδί περιβάλλοντος Windows, αν υπάρχει. Το ChatGPT στην Talk Bar λαμβάνει την ερώτηση που υποβάλλεις."),
          copy("The Ollama and LM Studio connection indicators check model availability on this device only. They send no study files, questions or messages and do not start a model.", "Οι ενδείξεις σύνδεσης Ollama και LM Studio ελέγχουν τη διαθεσιμότητα μοντέλων μόνο σε αυτή τη συσκευή. Δεν στέλνουν αρχεία μελέτης, ερωτήσεις ή μηνύματα και δεν εκκινούν μοντέλα."),
          copy("In StudyApp Local, closing its tab stops the local server after a short delay. A timeout also handles a lost close signal. Approved ChatGPT authorization stays protected for the current Windows user and is reused on restart. Disconnect removes it and attempts to revoke the session, without signing you out of ChatGPT itself.", "Στο StudyApp Local, το κλείσιμο της καρτέλας σταματά τον τοπικό server μετά από λίγο. Αν χαθεί το σήμα κλεισίματος, ο server σταματά με χρονικό όριο. Η εγκεκριμένη σύνδεση ChatGPT παραμένει προστατευμένη για τον τρέχοντα χρήστη Windows και επαναχρησιμοποιείται στην επανεκκίνηση. Η Αποσύνδεση την αφαιρεί και επιχειρεί ανάκληση της συνεδρίας, χωρίς να σε αποσυνδέει από το ίδιο το ChatGPT."),
          copy("StudyApp AI and the separate ChatGPT App / MCP mode are not active. The StudyApp AI Assistant external link (listed as a Plugin in ChatGPT) is available.", "Το StudyApp AI και η ξεχωριστή λειτουργία ChatGPT App / MCP δεν είναι ενεργά. Ο εξωτερικός σύνδεσμος του Βοηθού AI του StudyApp (που εμφανίζεται ως Plugin στο ChatGPT) είναι διαθέσιμος."),
          copy("No paid AI request or charge is currently available.", "Δεν είναι ακόμη διαθέσιμη επί πληρωμή κλήση AI ή χρέωση."),
        ],
      },
      {
        heading: copy("External links", "Εξωτερικοί σύνδεσμοι"),
        paragraphs: [copy("External services apply their own privacy and sharing rules.", "Οι εξωτερικές υπηρεσίες εφαρμόζουν τους δικούς τους κανόνες απορρήτου και κοινοποίησης.")],
      },
    ],
  },
  analytics: {
    title: copy("Analytics information", "Πληροφορίες analytics"),
    summary: copy(
      "No analytics cookies are used. Only aggregate visit counts help the administrator understand overall traffic.",
      "Δεν χρησιμοποιούνται cookies analytics. Μόνο συγκεντρωτικές μετρήσεις επισκέψεων βοηθούν τον διαχειριστή να κατανοεί τη συνολική επισκεψιμότητα.",
    ),
    lastUpdated: copy("19 October 2026", "19 Οκτωβρίου 2026"),
    sections: [
      {
        heading: copy("Current behaviour", "Τρέχουσα λειτουργία"),
        paragraphs: [
          copy(
            "On the production StudyApp domain, the site uses a cookie-less analytics collector. The first-visit informational notice may remember only that it was closed; this is not consent and never changes collection.",
            "Στο production domain του StudyApp, η σελίδα χρησιμοποιεί έναν cookie-less συλλέκτη analytics. Η ενημέρωση της πρώτης επίσκεψης μπορεί να θυμάται μόνο ότι έκλεισε· αυτό δεν είναι συγκατάθεση και δεν αλλάζει ποτέ τη συλλογή.",
          ),
          copy(
            "The collector records only aggregate visit counts by UTC hour, domain and country. It does not store visitor identifiers, page paths, referrers, device details or events.",
            "Ο συλλέκτης καταγράφει μόνο συγκεντρωτικές μετρήσεις επισκέψεων ανά ώρα UTC, domain και χώρα. Δεν αποθηκεύει αναγνωριστικά επισκεπτών, διαδρομές σελίδων, referrers, στοιχεία συσκευής ή events.",
          ),
          copy(
            "Study content, uploaded files, flashcards, local library data, AI prompts and generated study material are never read or transmitted for analytics. The aggregate counts are used only for the administrator's traffic understanding.",
            "Το υλικό μελέτης, τα αρχεία, οι κάρτες, τα τοπικά δεδομένα βιβλιοθήκης, τα AI prompts και το παραγόμενο υλικό μελέτης δεν διαβάζονται ούτε μεταδίδονται για analytics. Οι συγκεντρωτικές μετρήσεις χρησιμοποιούνται μόνο για την κατανόηση της επισκεψιμότητας από τον διαχειριστή.",
          ),
        ],
      },
    ],
  },
  copyright: {
    title: copy("Copyright protected", "Πνευματικά δικαιώματα"),
    summary: copy("The original project work is protected.", "Το πρωτότυπο έργο προστατεύεται."),
    lastUpdated: copy("30 July 2026", "30 Ιουλίου 2026"),
    sections: [
      {
        heading: copy("Protected material", "Προστατευόμενο υλικό"),
        paragraphs: [copy("The source code, interface, documentation and original content are protected.", "Ο πηγαίος κώδικας, η διεπαφή, η τεκμηρίωση και το πρωτότυπο περιεχόμενο προστατεύονται.")],
      },
      {
        heading: copy("User-added material", "Υλικό χρήστη"),
        paragraphs: [copy("Users are responsible for having permission to use material they add.", "Οι χρήστες είναι υπεύθυνοι για το δικαίωμα χρήσης του υλικού που προσθέτουν.")],
      },
    ],
  },
} as const satisfies Record<string, LegalPageContent>;

export const privacyAndAnalytics: LegalPageContent = {
  ...legalPages.privacy,
  title: copy("Privacy & Analytics", "Απόρρητο & Analytics"),
  lastUpdated: copy("21 December 2026", "21 Δεκεμβρίου 2026"),
  sections: [
    ...legalPages.privacy.sections,
    {
      heading: copy("Analytics", "Analytics"),
      paragraphs: [
        legalPages.analytics.summary,
        ...legalPages.analytics.sections.flatMap(section => section.paragraphs),
        copy("This information does not store an analytics choice in your browser. It describes aggregate visit counts only.", "Η ενημέρωση αυτή δεν αποθηκεύει επιλογή analytics στον browser σου. Περιγράφει μόνο συγκεντρωτικές μετρήσεις επισκέψεων."),
      ],
    },
  ],
};
