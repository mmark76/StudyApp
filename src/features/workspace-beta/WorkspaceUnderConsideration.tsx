import { useLanguage } from "../../i18n/LanguageContext";
import "./WorkspaceUnderConsideration.css";

// Candidate titles only: deliberately no routes, handlers, state, provider,
// settings or promise of implementation.
const titles = [
  ["Notation and Formula Sheet", "Συμβολισμοί και Τυπολόγιο"],
  ["Video Lessons", "Βιντεομαθήματα"],
  ["Worked Exercises", "Λυμένες ασκήσεις"],
  ["Short Exercises", "Σύντομες ασκήσεις"],
  ["My Submissions", "Οι υποβολές μου"],
  ["Practice Exams", "Προσομοιώσεις εξετάσεων"],
  ["Related Theory Hints", "Υποδείξεις σχετικής θεωρίας"],
  ["Review Mistakes", "Επανάληψη λαθών"],
] as const;

export function WorkspaceUnderConsideration() {
  const { text } = useLanguage();
  return <details className="studyapp-under-consideration" aria-labelledby="studyapp-under-consideration-heading">
    <summary id="studyapp-under-consideration-heading">{text("Under consideration", "Υπό εξέταση")}</summary>
    <ul>
      {titles.map(([english, greek]) => <li key={english}>{text(english, greek)}</li>)}
    </ul>
  </details>;
}
