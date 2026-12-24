import { useRef } from "react";
import { useLanguage } from "../../i18n/LanguageContext";
import "./WorkspaceUnderConsideration.css";

// Candidate titles only: deliberately no tool routes, actions, providers,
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
  const trigger = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const label = text("Under consideration", "Υπό εξέταση");

  function open() {
    if (!dialog.current || dialog.current.open) return;
    dialog.current.showModal();
    closeButton.current?.focus({ preventScroll: true });
  }

  return <div className="studyapp-under-consideration">
    <button ref={trigger} className="studyapp-under-consideration-trigger" type="button"
      aria-haspopup="dialog" aria-controls="studyapp-under-consideration-dialog" onClick={open}>
      {label}
    </button>
    <dialog ref={dialog} id="studyapp-under-consideration-dialog" className="studyapp-under-consideration-dialog"
      aria-labelledby="studyapp-under-consideration-heading"
      onClose={() => trigger.current?.focus({ preventScroll: true })}
      onKeyDown={(event) => {
        // This read-only list has precisely one focusable element.
        if (event.key === "Tab") {
          event.preventDefault();
          closeButton.current?.focus({ preventScroll: true });
        }
      }}
      onClick={(event) => {
        if (event.target !== event.currentTarget) return;
        const bounds = event.currentTarget.getBoundingClientRect();
        if (event.clientX < bounds.left || event.clientX > bounds.right ||
            event.clientY < bounds.top || event.clientY > bounds.bottom) {
          event.currentTarget.close();
        }
      }}>
      <header>
        <h3 id="studyapp-under-consideration-heading">{label}</h3>
        <button ref={closeButton} className="studyapp-under-consideration-close" type="button"
          onClick={() => dialog.current?.close()}>{text("Close", "Κλείσιμο")}</button>
      </header>
      <ul>
        {titles.map(([english, greek]) => <li key={english}>{text(english, greek)}</li>)}
      </ul>
    </dialog>
  </div>;
}
