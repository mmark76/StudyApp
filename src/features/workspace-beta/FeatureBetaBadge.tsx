import { useLanguage } from "../../i18n/LanguageContext";
import "./featureBetaBadge.css";

// Release-level maturity marker, independent of a provider's connection health.
export function useFeatureBetaDescription() {
  const { text } = useLanguage();
  return text("BETA: automated checks passed; real-world use is not yet fully verified.", "BETA: πέρασε τους αυτοματοποιημένους ελέγχους· εκκρεμεί πλήρης επιβεβαίωση σε πραγματική χρήση.");
}
export function FeatureBetaBadge() {
  const description = useFeatureBetaDescription();
  return <span className="studyapp-feature-beta" title={description} aria-hidden="true">BETA</span>;
}
