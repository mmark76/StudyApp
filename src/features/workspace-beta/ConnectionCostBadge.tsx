import type { ReactNode } from "react";
import { useLanguage } from "../../i18n/LanguageContext";
import type { DirectApiProvider, WebSearchProvider } from "../../infrastructure/local-companion/localCompanionClient";
import "./connectionCostBadge.css";

// Pricing categories, not account-specific billing state. Check official provider
// pricing before using a service; quotas and model access may change.
export type ConnectionCost = "free-tier" | "initial-quota" | "usage-charges" | "plan-dependent" | "region-dependent" | "local";

export const directApiCosts: Readonly<Record<DirectApiProvider, ConnectionCost>> = {
  "openai-api": "usage-charges",
  "claude-api": "usage-charges",
  "gemini-api": "region-dependent",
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
    case "initial-quota": return { label: text("Trial quota", "Αρχικό δωρεάν όριο"), detail: text("Eligible new accounts in the configured region may receive a one-time free quota. The provider switches to paid usage when the quota ends unless Free Quota Only is enabled in the provider console.", "Επιλέξιμοι νέοι λογαριασμοί στη ρυθμισμένη περιοχή ενδέχεται να λάβουν εφάπαξ δωρεάν ποσόστωση. Μετά το όριο ο πάροχος χρεώνει αυτόματα, εκτός αν ενεργοποιηθεί το Free Quota Only στη δική του κονσόλα.") };
    case "usage-charges": return { label: text("Usage charges", "Χρέωση χρήσης"), detail: text("Provider billing or available credits are required for usage. Creating a key does not include free inference.", "Για τη χρήση απαιτείται χρέωση παρόχου ή διαθέσιμα credits. Η δημιουργία κλειδιού δεν συνεπάγεται δωρεάν επεξεργασία.") };
    case "plan-dependent": return { label: text("Plan dependent", "Ανάλογα με πλάνο"), detail: text("Access and prices depend on your provider account and plan.", "Η πρόσβαση και οι τιμές εξαρτώνται από τον λογαριασμό και το πλάνο του παρόχου.") };
    case "region-dependent": return { label: text("Region / billing", "Περιοχή / χρέωση"), detail: text("Free models exist, but Google's API client terms require active Cloud Billing for apps made available in the EEA, UK or Switzerland. Use is restricted to adult professional or business purposes; check eligibility before connecting.", "Υπάρχουν δωρεάν μοντέλα, αλλά οι όροι Google για εφαρμογές API απαιτούν ενεργή χρέωση Cloud στον ΕΟΧ, στο Ηνωμένο Βασίλειο ή στην Ελβετία. Η χρήση αφορά ενήλικους για επαγγελματικούς ή επιχειρηματικούς σκοπούς· έλεγξε την επιλεξιμότητα πριν συνδεθείς.") };
    case "local": return { label: text("No API fee", "Χωρίς τέλος API"), detail: text("Local inference has no cloud API fee. Online search is separate.", "Η τοπική επεξεργασία δεν έχει χρέωση cloud API. Η αναζήτηση ιστού είναι ξεχωριστή.") };
  }
}

export function ConnectionCostBadge({ cost }: { cost: ConnectionCost }) {
  const { label, detail } = useConnectionCostCopy(cost);
  return <span className="studyapp-connection-cost" data-cost-kind={cost} title={detail}>{label}</span>;
}
export function ConnectionCostDetail({ cost, provider }: { cost: ConnectionCost; provider?: string }) {
  const { text } = useLanguage();
  const { detail } = useConnectionCostCopy(cost);
  return <p className="studyapp-connection-cost-detail">{detail}
    {cost === "region-dependent" && <>{" "}<a href="https://aistudio.google.com/docs/terms#use-restrictions" target="_blank" rel="noopener noreferrer">{text("Provider terms", "Όροι παρόχου")}</a></>}
    {cost === "initial-quota" && <>{" "}<a href="https://www.alibabacloud.com/help/en/model-studio/new-free-quota" target="_blank" rel="noopener noreferrer">{text("Quota rules", "Κανόνες δωρεάν ορίου")}</a></>}
    {provider === "brave" && <>{" "}{text("A payment card is required even with zero prepayment.", "Απαιτείται κάρτα πληρωμής ακόμη και χωρίς προπληρωμή.")}</>}
  </p>;
}

export function ConnectionHelp({ children }: { children: ReactNode }) {
  const { text } = useLanguage();
  return <details className="studyapp-connection-help"><summary>{text("Help ?", "Βοήθεια ?")}</summary><div>{children}</div></details>;
}
