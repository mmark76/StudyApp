import { useWindowsCloudSupport } from "./useWindowsCloudSupport";
import { Link } from "react-router-dom";
import { getStudyAppAssistantUrl } from "./assistantDestination";
import { useLanguage } from "../../i18n/LanguageContext";
import { directApiProviders, directApiProviderNames, directApiProviderMetadata } from "../../infrastructure/local-companion/localCompanionClient";

function isWorkspaceAiFrame(): boolean {
  return typeof window !== "undefined" && window.name === "studyapp-workspace-ai";
}

export function AssistantGuidePage() {
  const { text } = useLanguage();
  const windowsCloudSupported = useWindowsCloudSupport();

  if (isWorkspaceAiFrame()) {
    return (
      <div className="assistant-guide-page assistant-guide-page--workspace stack-lg">
        <section className="assistant-guide-workspace-primary">
          <p className="eyebrow">{text("AI options", "Επιλογές AI")}</p>
          <h2>{text("AI Assistant", "Βοηθός AI")}</h2>
          <div className="ai-studio-options">
            <section className="ai-studio-option">
              <div className="ai-studio-option-heading">
                <strong>1. Custom GPT / Plugin</strong>
                <span className="assistant-comparison-status available">{text("Available", "Διαθέσιμο")}</span>
              </div>
              <p>{text("StudyApp AI Assistant in ChatGPT.", "Βοηθός AI του StudyApp στο ChatGPT.")}</p>
              <a className="button secondary ai-studio-open-action" href={getStudyAppAssistantUrl()} rel="noopener noreferrer" target="_blank">
                {text("Open StudyApp AI Assistant", "Άνοιγμα Βοηθού AI")}
              </a>
            </section>
            <section className="ai-studio-option">
              <div className="ai-studio-option-heading">
                <strong>2. Sign in with ChatGPT</strong>
                <span className="assistant-comparison-status available">{text("Available", "Διαθέσιμο")}</span>
              </div>
              <p>{text("Available only in StudyApp Local (Windows download required).", "Διαθέσιμο μόνο στο StudyApp Local (απαιτείται λήψη για Windows).")}</p>
              <Link className="button secondary ai-studio-open-action" to="/local-chatgpt-plan">
                {windowsCloudSupported
                  ? text("Sign in with ChatGPT", "Σύνδεση με ChatGPT")
                  : text("Download the app to use", "Κατέβασε την εφαρμογή για χρήση")}
              </Link>
              {windowsCloudSupported ? (
                <p>{text("Chat and attach PDF or text files with + (BETA).", "Συνομιλία και προσθήκη PDF ή αρχείων κειμένου με + (BETA).")}</p>
              ) : null}
            </section>
            {[
              ...directApiProviders.map((api, index) => [`${index + 3}. ${directApiProviderNames[api]}`,
                api === "openai-api" ? text("Your own OpenAI API key and separate API billing.", "Δικό σου κλειδί OpenAI API και ξεχωριστή χρέωση API.")
                  : api === "runpod-api" ? text("Your own existing Serverless vLLM endpoint ID and restricted key; billable worker usage.", "ID δικού σου υφιστάμενου Serverless vLLM endpoint και περιορισμένο κλειδί· χρέωση χρήσης workers.")
                  : text(`Your own ${directApiProviderMetadata[api].company} API key; provider terms and fees apply.`, `Δικό σου κλειδί API ${directApiProviderMetadata[api].company}· ισχύουν όροι και χρεώσεις παρόχου.`)]),
              [`${directApiProviders.length + 3}. Ollama`, text("Optional local models on your computer.", "Προαιρετικά τοπικά μοντέλα στον υπολογιστή σου.")],
              [`${directApiProviders.length + 4}. LM Studio`, text("Optional local model chat and selected-file questions.", "Προαιρετική τοπική συνομιλία και ερωτήσεις για επιλεγμένα αρχεία.")],
            ].map(([label, detail]) => (
              <section className="ai-studio-option" key={label}>
                <div className="ai-studio-option-heading">
                  <strong>{label}</strong>
                  <span className="assistant-comparison-status available">{label.endsWith(". Ollama") || label.endsWith(". LM Studio") ? text("StudyApp Local desktop", "StudyApp Local για υπολογιστές") : text("Windows Local only", "Μόνο Windows Local")}</span>
                </div>
                <p>{detail}</p>
              </section>
            ))}
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="assistant-guide-page stack-lg">
      <header className="assistant-guide-hero">
        <div>
          <p className="eyebrow">{text("AI options", "Επιλογές AI")}</p>
          <h2>{text("AI Assistant", "Βοηθός AI")}</h2>
          <p>
            {text(
              "Open the StudyApp AI Assistant in ChatGPT or compare fourteen in-app AI connections. Direct cloud APIs and ChatGPT sign-in require Windows Local; local models also work in Linux and macOS packages.",
              "Άνοιξε τον Βοηθό AI του StudyApp στο ChatGPT ή σύγκρινε δεκατέσσερις συνδέσεις AI. Τα απευθείας cloud API και η σύνδεση ChatGPT απαιτούν Windows Local· τα τοπικά μοντέλα λειτουργούν και στα πακέτα Linux και macOS.",
            )}
          </p>
          <div className="button-row">
            <Link className="button secondary" to="/">
              {text("Back to Home", "Πίσω στην Αρχική")}
            </Link>
            <Link className="button secondary" to="/ai-assistant-comparison">
              {text("Compare AI options", "Σύγκριση επιλογών AI")}
            </Link>
          </div>
        </div>
        <img alt="" src="/study-assistant-avatar.svg" />
      </header>

      <section
        aria-label={text("AI Assistant options", "Επιλογές Βοηθού AI")}
        className="assistant-guide-grid"
      >
        <article className="assistant-guide-card">
          <p className="eyebrow">StudyApp Local</p>
          <h3>{text("ChatGPT plan connection", "Σύνδεση με πλάνο ChatGPT")}</h3>
          <p>{text(
            "In the optional local Windows edition, connect your ChatGPT account and use its eligible subscription or available ChatGPT credits without an API key. Study material stays local until you explicitly approve sending it.",
            "Στην προαιρετική τοπική έκδοση Windows, σύνδεσε τον λογαριασμό ChatGPT και χρησιμοποίησε το επιλέξιμο subscription ή τα διαθέσιμα ChatGPT credits του χωρίς API key. Το υλικό μελέτης παραμένει τοπικό μέχρι να εγκρίνεις ρητά την αποστολή του.",
          )}</p>
          <div className="button-row">
            <Link className="button secondary" to="/local-chatgpt-plan">{text("Open local connection", "Άνοιγμα τοπικής σύνδεσης")}</Link>
          </div>
        </article>

        <article className="assistant-guide-card">
          <p className="eyebrow">{text("Available", "Διαθέσιμο")}</p>
          <h3>{text("StudyApp AI Assistant", "Βοηθός AI του StudyApp")}</h3>
          <p>
            {text(
              "Open the dedicated StudyApp AI Assistant in ChatGPT. Choose and share any study material directly in ChatGPT.",
              "Άνοιξε τον ειδικό Βοηθό AI του StudyApp στο ChatGPT. Επίλεξε και μοιράσου οποιοδήποτε υλικό μελέτης απευθείας στο ChatGPT.",
            )}
          </p>
          <div className="button-row">
            <Link className="button secondary" to="/instructions">
              {text(
                "Step-by-step StudyApp instructions",
                "Οδηγίες StudyApp βήμα προς βήμα",
              )}
            </Link>
          </div>
        </article>

        {[
          ...directApiProviders.map(api => [directApiProviderNames[api],
            api === "openai-api" ? text("Your own API key. OpenAI API usage is billed separately from ChatGPT plans. Approve cloud requests before sending.", "Δικό σου κλειδί API. Η χρήση OpenAI API χρεώνεται χωριστά από τα πλάνα ChatGPT. Ενέκρινε τα αιτήματα πριν αποσταλούν στο cloud.")
              : api === "runpod-api" ? text("Use your own existing Serverless vLLM endpoint ID and restricted API key. Model checks and approved requests may wake billable workers. No Pod management.", "Χρησιμοποίησε δικό σου υφιστάμενο Serverless vLLM endpoint και περιορισμένο κλειδί API. Έλεγχοι μοντέλων και εγκεκριμένα αιτήματα μπορεί να ενεργοποιήσουν χρεώσιμους workers. Χωρίς διαχείριση Pods.")
              : text(`Your own ${directApiProviderMetadata[api].company} key. Approve cloud requests; provider charges may apply.`, `Δικό σου κλειδί API ${directApiProviderMetadata[api].company}. Έγκριση αιτημάτων cloud· ενδέχεται να υπάρξουν χρεώσεις.`)]),
          ["Ollama", text("Local models and dedicated study tools. Optional web search requires separate approval and a provider key.", "Τοπικά μοντέλα και ειδικά εργαλεία μελέτης. Η προαιρετική αναζήτηση ιστού απαιτεί ξεχωριστή έγκριση και κλειδί παρόχου.")],
          ["LM Studio", text("Local model chat and selected-file questions. Optional approved web search; dedicated AI tools have different support.", "Τοπική συνομιλία και ερωτήσεις για επιλεγμένα αρχεία. Προαιρετική εγκεκριμένη αναζήτηση ιστού· τα ειδικά εργαλεία AI έχουν διαφορετική υποστήριξη.")],
        ].map(([label, detail]) => (
          <article className="assistant-guide-card" key={label}>
            <p className="eyebrow">{label === "Ollama" || label === "LM Studio" ? text("StudyApp Local desktop", "StudyApp Local για υπολογιστές") : text("Windows Local only", "Μόνο Windows Local")}</p>
            <h3>{label}</h3>
            <p>{detail}</p>
          </article>
        ))}
      </section>

      <section className="assistant-guide-note">
        <h3>{text("Your data stays under your control", "Τα δεδομένα σου παραμένουν υπό τον έλεγχό σου")}</h3>
        <p>
          {text(
            "Opening ChatGPT does not make StudyApp read, copy, or send your library or study material. StudyApp does not use the clipboard or access IndexedDB for this handoff.",
            "Το άνοιγμα του ChatGPT δεν επιτρέπει στο StudyApp να διαβάσει, να αντιγράψει ή να στείλει τη βιβλιοθήκη ή το υλικό μελέτης σου. Το StudyApp δεν χρησιμοποιεί το πρόχειρο ούτε προσπελαύνει το IndexedDB για αυτή τη μετάβαση.",
          )}
        </p>
      </section>
    </div>
  );
}
