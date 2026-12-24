import { useLanguage } from "../../i18n/LanguageContext";
import type { DirectApiProvider, WebSearchProvider } from "../../infrastructure/local-companion/localCompanionClient";
import "./connectionCostBadge.css";

// Pricing categories, not account-specific billing state. Check official provider
// pricing before using a service; quotas and model access may change.
export type ConnectionCost = "free-tier" | "initial-quota" | "usage-charges" | "plan-dependent" | "local";

export const directApiCosts: Readonly<Record<DirectApiProvider, ConnectionCost>> = {
  "openai-api": "usage-charges",
  "claude-api": "usage-charges",
  "gemini-api": "free-tier",
  "grok-api": "usage-charges",
  "deepseek-api": "usage-charges",
  "qwen-api": "initial-quota",
  "kimi-api": "usage-charges",
  "mistral-api": "usage-charges",
  "minimax-api": "usage-charges",
  // Only the currently offered GLM 5.x catalog is classified here.
  "glm-api": "usage-charges",
  "runpod-api": "usage-charges",
};

export const webSearchCosts: Readonly<Record<WebSearchProvider, ConnectionCost>> = {
  ollama: "plan-dependent",
  tavily: "free-tier",
  exa: "free-tier",
  brave: "free-tier",
};

export function useConnectionCostCopy(cost: ConnectionCost) {
  const { text } = useLanguage();
  switch (cost) {
    case "free-tier": return { label: text("Free tier", "Δωρεάν όριο"), detail: text("Limited free usage may be available; model, account and provider limits apply. Extra usage may incur charges.", "Ενδέχεται να διατίθεται περιορισμένη δωρεάν χρήση· ισχύουν όρια μοντέλου, λογαριασμού και παρόχου. Η επιπλέον χρήση μπορεί να χρεωθεί.") };
    case "initial-quota": return { label: text("Trial quota", "Αρχικό δωρεάν όριο"), detail: text("Eligible new accounts in the configured region may receive a one-time free quota. Usage after the quota is billed by the provider.", "Επιλέξιμοι νέοι λογαριασμοί στη ρυθμισμένη περιοχή ενδέχεται να λάβουν εφάπαξ δωρεάν ποσόστωση. Η χρήση μετά το όριο χρεώνεται από τον πάροχο.") };
    case "usage-charges": return { label: text("Usage charges", "Χρέωση χρήσης"), detail: text("Provider billing or available credits are required for usage. Creating a key does not include free inference.", "Για τη χρήση απαιτείται χρέωση παρόχου ή διαθέσιμα credits. Η δημιουργία κλειδιού δεν συνεπάγεται δωρεάν επεξεργασία.") };
    case "plan-dependent": return { label: text("Plan dependent", "Ανάλογα με πλάνο"), detail: text("Access and prices depend on your provider account and plan.", "Η πρόσβαση και οι τιμές εξαρτώνται από τον λογαριασμό και το πλάνο του παρόχου.") };
    case "local": return { label: text("No API fee", "Χωρίς τέλος API"), detail: text("Local inference needs no cloud API fee; hardware and electricity costs still apply. Online search is separate.", "Η τοπική επεξεργασία δεν απαιτεί χρέωση cloud API· ισχύει κόστος εξοπλισμού και ρεύματος. Η διαδικτυακή αναζήτηση είναι ξεχωριστή.") };
  }
}

export function ConnectionCostBadge({ cost }: { cost: ConnectionCost }) {
  const { label, detail } = useConnectionCostCopy(cost);
  return <span className="studyapp-connection-cost" data-cost-kind={cost} title={detail}>{label}</span>;
}
export function ConnectionCostDetail({ cost }: { cost: ConnectionCost }) {
  const { detail } = useConnectionCostCopy(cost);
  return <p className="studyapp-connection-cost-detail">{detail}</p>;
}
