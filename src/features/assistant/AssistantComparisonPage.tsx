import { useWindowsCloudSupport } from "./useWindowsCloudSupport";
import { Link } from "react-router-dom";
import { FeatureBetaBadge, useFeatureBetaDescription } from "../workspace-beta/FeatureBetaBadge";
import { useLanguage } from "../../i18n/LanguageContext";
import { isStudyAppLocalEdition, directApiProviders, directApiProviderMetadata, directApiProviderNames } from "../../infrastructure/local-companion/localCompanionClient";

type LocalizedCopy = { en: string; el: string };
type ComparisonRow = {
  label: LocalizedCopy;
  cells: readonly [LocalizedCopy, LocalizedCopy, LocalizedCopy, LocalizedCopy, LocalizedCopy];
};

export const AI_OPTION_COLUMNS = [
  "Custom GPT / Plugin", "Sign in with ChatGPT",
  ...directApiProviders.map(provider => directApiProviderNames[provider]),
  "Ollama", "LM Studio",
] as const;

// Ten model-provider APIs plus the optional user-owned RunPod endpoint
// share the cloud tool/consent boundary. Keep a compact category table.
export const AI_COMPARISON_GROUPS = ["Custom GPT / Plugin", "Sign in with ChatGPT", "Cloud API connections (11)", "Ollama", "LM Studio"] as const;

export const AI_OPTION_COMPARISON_ROWS: readonly ComparisonRow[] = [
  {
    label: { en: "Where it runs", el: "Πού λειτουργεί" },
    cells: [
      { en: "In ChatGPT (external assistant)", el: "Στο ChatGPT (εξωτερικός βοηθός)" },
      { en: "OpenAI cloud via Windows Local", el: "Cloud της OpenAI μέσω Windows Local" },
      { en: "Selected provider’s cloud via Windows Local; direct official API", el: "Cloud επιλεγμένου παρόχου μέσω Windows Local· απευθείας επίσημο API" },
      { en: "On your computer (StudyApp Local desktop)", el: "Στον υπολογιστή σου (StudyApp Local για υπολογιστές)" },
      { en: "On your computer (StudyApp Local desktop)", el: "Στον υπολογιστή σου (StudyApp Local για υπολογιστές)" },
    ],
  },
  {
    label: { en: "Requirements", el: "Απαιτήσεις" },
    cells: [
      { en: "Your ChatGPT account; feature access depends on plan", el: "Δικός σου λογαριασμός ChatGPT· πρόσβαση ανάλογα με το πλάνο" },
      { en: "Eligible ChatGPT account and plan or credits", el: "Επιλέξιμος λογαριασμός ChatGPT και πλάνο ή credits" },
      { en: "Your own separate provider API key and account; RunPod also requires your existing Serverless endpoint", el: "Δικό σου ανεξάρτητο κλειδί API και λογαριασμός παρόχου· το RunPod απαιτεί επίσης δικό σου υφιστάμενο Serverless endpoint" },
      { en: "Installed Ollama and a suitable local model", el: "Εγκατεστημένο Ollama και κατάλληλο τοπικό μοντέλο" },
      { en: "Installed LM Studio and a loaded local model/server", el: "Εγκατεστημένο LM Studio και φορτωμένο τοπικό μοντέλο/server" },
    ],
  },
  {
    label: { en: "Talk Bar / questions", el: "Talk Bar / ερωτήσεις" },
    cells: [
      { en: "Ask in ChatGPT; manually return results", el: "Ερωτήσεις στο ChatGPT· χειροκίνητη επιστροφή αποτελεσμάτων" },
      { en: "In-app questions; recent chat context only with approval", el: "Ερωτήσεις στην εφαρμογή· πρόσφατο ιστορικό μόνο με έγκριση" },
      { en: "In-app questions; approve each message; no files or previous messages", el: "Ερωτήσεις στην εφαρμογή· έγκριση κάθε μηνύματος· χωρίς αρχεία ή προηγούμενα μηνύματα" },
      { en: "Local chat and relevant excerpts from selected files", el: "Τοπική συνομιλία και σχετικά αποσπάσματα επιλεγμένων αρχείων" },
      { en: "Local chat and relevant excerpts from selected files", el: "Τοπική συνομιλία και σχετικά αποσπάσματα επιλεγμένων αρχείων" },
    ],
  },
  {
    label: { en: "Summary", el: "Περίληψη" },
    cells: [
      { en: "Choose and upload material yourself in ChatGPT", el: "Επιλέγεις και ανεβάζεις το υλικό στο ChatGPT" },
      { en: "Original PDF after explicit approval; other supported files: extracted readable text", el: "Πρωτότυπο PDF μετά από ρητή έγκριση· άλλα υποστηριζόμενα αρχεία: εξαγόμενο αναγνώσιμο κείμενο" },
      { en: "All extracted readable text in batches after approval; not the original PDF", el: "Όλο το εξαγόμενο αναγνώσιμο κείμενο σε ομάδες μετά από έγκριση· όχι το πρωτότυπο PDF" },
      { en: "All readable extracted text processed locally in batches", el: "Όλο το αναγνώσιμο εξαγόμενο κείμενο σε τοπικές ομάδες επεξεργασίας" },
      { en: "Dedicated Summary tool not supported; ask questions on selected excerpts", el: "Δεν υποστηρίζεται το ειδικό εργαλείο περίληψης· ερωτήσεις σε επιλεγμένα αποσπάσματα" },
    ],
  },
  {
    label: { en: "Other AI study tools", el: "Άλλα εργαλεία μελέτης AI" },
    cells: [
      { en: "Generate results in ChatGPT and import supported formats manually", el: "Δημιουργία στο ChatGPT και χειροκίνητη εισαγωγή υποστηριζόμενων μορφών" },
      { en: "In-app goals, key points, terms, cards, quizzes and roadmaps; tool-specific input limits", el: "Στόχοι, βασικά σημεία, όροι, κάρτες, κουίζ και χάρτες στην εφαρμογή· όρια εισόδου ανά εργαλείο" },
      { en: "In-app goals, key points, terms, cards, quizzes and roadmaps; tool-specific input limits", el: "Στόχοι, βασικά σημεία, όροι, κάρτες, κουίζ και χάρτες στην εφαρμογή· όρια εισόδου ανά εργαλείο" },
      { en: "In-app goals, points, terms, quizzes and roadmaps use samples; Flashcards use readable text in batches", el: "Στόχοι, σημεία, όροι, κουίζ και χάρτες με δείγματα· Flashcards με αναγνώσιμο κείμενο σε ομάδες" },
      { en: "Talk Bar / selected-file questions; not all dedicated AI tools supported", el: "Talk Bar / ερωτήσεις για επιλεγμένα αρχεία· δεν υποστηρίζονται όλα τα ειδικά εργαλεία AI" },
    ],
  },
  {
    label: { en: "Privacy / consent", el: "Απόρρητο / συγκατάθεση" },
    cells: [
      { en: "StudyApp sends no material when opening the assistant; you decide what to share", el: "Το StudyApp δεν στέλνει υλικό στο άνοιγμα του βοηθού· εσύ επιλέγεις τι μοιράζεσαι" },
      { en: "Explicit approval for sending source material; no automatic full Library access", el: "Ρητή έγκριση για αποστολή υλικού· όχι αυτόματη πρόσβαση σε όλη τη Βιβλιοθήκη" },
      { en: "Explicit approval for each cloud request or generation; no automatic full Library access", el: "Ρητή έγκριση κάθε αιτήματος ή δημιουργίας στο cloud· όχι αυτόματη πρόσβαση σε όλη τη Βιβλιοθήκη" },
      { en: "Inference and selected-file content stay local; optional web search is separate", el: "Η επεξεργασία AI και το υλικό παραμένουν τοπικά· ξεχωριστή προαιρετική αναζήτηση ιστού" },
      { en: "Inference and selected-file content stay local; optional web search is separate", el: "Η επεξεργασία AI και το υλικό παραμένουν τοπικά· ξεχωριστή προαιρετική αναζήτηση ιστού" },
    ],
  },
  {
    label: { en: "Online web search", el: "Διαδικτυακή αναζήτηση" },
    cells: [
      { en: "In ChatGPT if available for your account", el: "Στο ChatGPT αν διατίθεται στον λογαριασμό σου" },
      { en: "StudyApp Search web control not available", el: "Το Search web του StudyApp δεν διατίθεται" },
      { en: "StudyApp Search web control not available", el: "Το Search web του StudyApp δεν διατίθεται" },
      { en: "Optional separate search provider/key; only the exact approved query is sent", el: "Προαιρετικός ξεχωριστός πάροχος/κλειδί· αποστέλλεται μόνο το ακριβές εγκεκριμένο ερώτημα" },
      { en: "Same optional online search as Ollama; only the exact approved query is sent", el: "Ίδια προαιρετική διαδικτυακή αναζήτηση με το Ollama· μόνο το ακριβές εγκεκριμένο ερώτημα" },
    ],
  },
  {
    label: { en: "Limits", el: "Όρια" },
    cells: [
      { en: "ChatGPT account, model and plan limits", el: "Όρια λογαριασμού, μοντέλου και πλάνου ChatGPT" },
      { en: "Eligible plan usage, model and file/tool limits", el: "Χρήση επιλέξιμου πλάνου, όρια μοντέλου και αρχείων/εργαλείων" },
      { en: "API rate/usage limits, model and file/tool limits", el: "Όρια ρυθμού/χρήσης API, μοντέλου και αρχείων/εργαλείων" },
      { en: "Hardware, model, context and tool limits", el: "Όρια υλικού υπολογιστή, μοντέλου, παραθύρου κειμένου και εργαλείων" },
      { en: "Hardware, model, context and tool limits", el: "Όρια υλικού υπολογιστή, μοντέλου, παραθύρου κειμένου και εργαλείων" },
    ],
  },
  {
    label: { en: "Cost for the user", el: "Κόστος για τον χρήστη" },
    cells: [
      { en: "According to your ChatGPT plan", el: "Σύμφωνα με το πλάνο ChatGPT σου" },
      { en: "According to your eligible plan or available credits", el: "Σύμφωνα με το επιλέξιμο πλάνο ή τα διαθέσιμα credits σου" },
      { en: "Provider account rates and limits; OpenAI API usage billed separately from ChatGPT Plus", el: "Χρεώσεις και όρια λογαριασμού παρόχου· η χρήση OpenAI API χρεώνεται χωριστά από το ChatGPT Plus" },
      { en: "No model API usage charges for local inference; hardware/electricity; optional web search may charge", el: "Χωρίς χρεώσεις API μοντέλου για τοπική επεξεργασία· υλικό/ρεύμα· πιθανή χρέωση αναζήτησης ιστού" },
      { en: "No model API usage charges for local inference; hardware/electricity; optional web search may charge", el: "Χωρίς χρεώσεις API μοντέλου για τοπική επεξεργασία· υλικό/ρεύμα· πιθανή χρέωση αναζήτησης ιστού" },
    ],
  },
];

export function AssistantComparisonPage() {
  const { text } = useLanguage();
  const betaDescription = useFeatureBetaDescription();
  const localEdition = isStudyAppLocalEdition();
  const windowsCloudSupported = useWindowsCloudSupport();
  return (
    <div className="assistant-comparison-page stack-lg">
      <header className="assistant-comparison-hero">
        <p className="eyebrow">{text("AI options", "Επιλογές AI")}</p>
        <h2>{text("Compare AI options", "Σύγκριση επιλογών AI")}</h2>
        <p>{text(
          "Fifteen AI options, grouped into Cloud AI (13) and Local AI (2). Ten direct cloud providers and your optional RunPod endpoint use separate keys; Ollama and LM Studio are local inference only.",
          "Δεκαπέντε επιλογές AI, χωρισμένες σε Cloud AI (13) και Local AI (2). Δέκα απευθείας πάροχοι cloud και το προαιρετικό δικό σου RunPod endpoint με ξεχωριστά κλειδιά· Ollama και LM Studio μόνο για τοπική επεξεργασία.",
        )}</p>
        <div className="button-row">
          <Link className="button secondary" to="/ai-assistant-guide">
            {text("Back to AI Assistant", "Πίσω στον Βοηθό AI")}
          </Link>
        </div>
      </header>

      <p className="assistant-comparison-scroll-hint">{text("Scroll sideways to compare connection types. Cloud API connections are listed below.", "Κάνε οριζόντια κύλιση για σύγκριση των τύπων σύνδεσης. Οι συνδέσεις cloud API αναφέρονται παρακάτω.")}</p>
      <div className="assistant-comparison-table-wrap" role="region" tabIndex={0}
        aria-label={text("Scrollable comparison table", "Πίνακας σύγκρισης με κύλιση")}>
        <table className="assistant-comparison-table" aria-label={text("Comparison of StudyApp AI options", "Σύγκριση επιλογών AI του StudyApp")}>
          <colgroup><col className="assistant-comparison-parameter-column" /></colgroup>
          <colgroup span={3} className="assistant-comparison-option-columns" />
          <colgroup span={2} className="assistant-comparison-option-columns" />
          <thead>
            <tr className="assistant-comparison-category-row">
              <th scope="col" rowSpan={2}>{text("Parameter", "Παράμετρος")}</th>
              <th scope="colgroup" colSpan={3}>Cloud AI (13)</th>
              <th scope="colgroup" colSpan={2}>Local AI (2)</th>
            </tr>
            <tr>
              {AI_COMPARISON_GROUPS.map((column, index) => (
                <th scope="col" key={column}>
                  <span className="assistant-comparison-status available">{index === 0 || (index >= 3 && localEdition) || ((index === 1 || index === 2) && windowsCloudSupported)
                    ? text("Available", "Διαθέσιμο") : index >= 3 ? text("StudyApp Local only", "Μόνο StudyApp Local") : text("Windows Local only", "Μόνο Windows Local")}</span>
                  <strong>{index === 2 ? text("3–13. Cloud API connections (11)", "3–13. Συνδέσεις cloud API (11)") : `${index > 2 ? index + directApiProviders.length : index + 1}. ${column}`}{index === 2 && <> <FeatureBetaBadge /></>}</strong>
                  <span className="assistant-comparison-location">{index === 0
                    ? text("External · Web and Local", "Εξωτερικό · Web και Local")
                    : index >= 3 ? text("StudyApp Local · Windows, Linux, macOS", "StudyApp Local · Windows, Linux, macOS") : text("StudyApp Local only · Windows", "Μόνο StudyApp Local · Windows")}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {AI_OPTION_COMPARISON_ROWS.map((row) => (
              <tr key={row.label.en}>
                <th scope="row">{text(row.label.en, row.label.el)}</th>
                {row.cells.map((cell, index) => <td key={AI_COMPARISON_GROUPS[index]}>{text(cell.en, cell.el)}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <section className="assistant-comparison-provider-list" aria-labelledby="direct-api-comparison-heading">
        <h3 id="direct-api-comparison-heading">{text("Cloud API connections (11)", "Συνδέσεις cloud API (11)")}</h3>
        <p>{betaDescription}</p>
        <p>{text("Available in StudyApp Local for Windows. Configure a separate key in Connections, choose a chat-capable model, and approve each request. Provider charges and model access vary.", "Διατίθενται στο StudyApp Local για Windows. Ρύθμισε ξεχωριστό κλειδί στις Συνδέσεις, επίλεξε μοντέλο συνομιλίας και ενέκρινε κάθε αίτημα. Οι χρεώσεις και η πρόσβαση διαφέρουν ανά πάροχο.")}</p>
        <ol start={3}>
          {directApiProviders.map(provider => {
            const meta = directApiProviderMetadata[provider];
            return <li key={provider}>
              <strong>{meta.label} <FeatureBetaBadge /> <span>· {meta.company}</span></strong>
              <p>{provider === "openai-api" ? text("Separate OpenAI API billing, not ChatGPT Plus.", "Ξεχωριστή χρέωση OpenAI API, όχι ChatGPT Plus.")
                : provider === "runpod-api" ? text("Your own existing Serverless vLLM endpoint ID and restricted key; billed worker usage. StudyApp never creates or stops Pods or endpoints.", "ID δικού σου υφιστάμενου Serverless vLLM endpoint και περιορισμένο κλειδί· χρέωση χρήσης workers. Το StudyApp δεν δημιουργεί ούτε σταματά Pods ή endpoints.")
                : provider === "qwen-api" ? text("Standard Singapore-region API key. Provider charges and supported models vary.", "Κανονικό κλειδί API περιοχής Σιγκαπούρης. Χρεώσεις και μοντέλα ανά πάροχο.")
                : text(`Your own ${meta.company} API account and key; applicable provider fees.`, `Δικός σου λογαριασμός και κλειδί API ${meta.company}· ισχύουν οι χρεώσεις του παρόχου.`)}</p>
              <p>{provider === "runpod-api" ? text("Explicit model-list check may wake billable workers; successful listing does not test inference.", "Ο ρητός έλεγχος λίστας μοντέλων μπορεί να ενεργοποιήσει χρεώσιμους workers· η επιτυχής λήψη λίστας δεν δοκιμάζει την παραγωγή απάντησης.") : meta.discovery === "catalog" ? text("Supported model catalog only; key access is checked when making an approved request.", "Μόνο κατάλογος υποστηριζόμενων μοντέλων· έλεγχος πρόσβασης κλειδιού στο εγκεκριμένο αίτημα.")
                : text("Authenticated text-model listing from the provider.", "Λίστα μοντέλων κειμένου με έλεγχο από τον πάροχο.")}</p>
              <a href={meta.keys} target="_blank" rel="noopener noreferrer">{text("API keys", "Κλειδιά API")}</a>{" · "}
              <a href={meta.pricing} target="_blank" rel="noopener noreferrer">{text("Models & pricing", "Μοντέλα και χρεώσεις")}</a>
            </li>;
          })}
        </ol>
      </section>
      <p className="assistant-comparison-note">{text(
        "Availability depends on your configuration and model. Review AI results and source references before saving. Local-only inference does not send study material online; optional web search sends only your approved query to the chosen search service (its own key, limits and possible charges apply).",
        "Η διαθεσιμότητα εξαρτάται από τη διαμόρφωση και το μοντέλο σου. Έλεγξε τα αποτελέσματα AI και τις παραπομπές πριν την αποθήκευση. Η αποκλειστικά τοπική επεξεργασία δεν στέλνει υλικό μελέτης στο διαδίκτυο· η προαιρετική αναζήτηση στέλνει μόνο το εγκεκριμένο ερώτημα στην επιλεγμένη υπηρεσία (ισχύουν δικό της κλειδί, όρια και πιθανές χρεώσεις).",
      )}</p>
    </div>
  );
}
