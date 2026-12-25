import { useRef } from "react";
import { useLanguage } from "../../i18n/LanguageContext";
import "./WorkspaceSourceGuide.css";

const categories = [
  ["Study guides and syllabus", "Οδηγοί μελέτης και πρόγραμμα ύλης", "Weekly guides, topics and learning objectives.", "Εβδομαδιαίοι οδηγοί, ενότητες και μαθησιακοί στόχοι."],
  ["Textbooks, articles and theory", "Συγγράμματα, άρθρα και θεωρία", "Chapters, academic papers and readings.", "Κεφάλαια, επιστημονικά άρθρα και αναγνώσματα."],
  ["Lecture presentations and notes", "Παρουσιάσεις και σημειώσεις διαλέξεων", "Slides and lecture notes.", "Διαφάνειες και σημειώσεις διαλέξεων."],
  ["Recordings and transcripts", "Ηχογραφήσεις, βίντεο και απομαγνητοφωνήσεις", "Import a readable transcript; direct audio and video analysis is not supported yet.", "Εισαγωγή αναγνώσιμης απομαγνητοφώνησης· η άμεση ανάλυση ήχου και βίντεο δεν υποστηρίζεται ακόμη."],
  ["Exercises, examples and lab material", "Ασκήσεις, παραδείγματα και εργαστηριακό υλικό", "Worked examples, problem sheets and readable exports from notebooks.", "Λυμένα παραδείγματα, φύλλα ασκήσεων και αναγνώσιμες εξαγωγές από notebooks."],
  ["Assignment and project briefs", "Εκφωνήσεις εργασιών και projects", "Requirements and assessment criteria.", "Απαιτήσεις και κριτήρια αξιολόγησης."],
  ["Past exams and practice tests", "Παλαιά θέματα εξετάσεων και δοκιμαστικά τεστ", "When available and permitted by your institution.", "Εφόσον διατίθενται και επιτρέπονται από το ίδρυμά σου."],
] as const;

export function WorkspaceSourceGuide() {
  const { text } = useLanguage();
  const opener = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const title = text("What material can I import?", "Τι υλικό μπορώ να εισαγάγω?");
  return <>
    <button ref={opener} className="workspace-source-guide-trigger" aria-label={title} title={title}
      aria-haspopup="dialog" aria-controls="workspace-source-guide"
      type="button" onClick={() => { dialog.current?.showModal(); close.current?.focus({ preventScroll: true }); }}>
      <span aria-hidden="true">ⓘ</span>
    </button>
    <dialog ref={dialog} className="workspace-source-guide-dialog" id="workspace-source-guide" aria-labelledby="workspace-source-guide-title"
      onClose={() => opener.current?.focus({ preventScroll: true })}
      onKeyDown={event => { if (event.key === "Tab") { event.preventDefault(); close.current?.focus(); } }}
      onClick={event => { if (event.target !== event.currentTarget) return; const b = event.currentTarget.getBoundingClientRect();
        if (event.clientX < b.left || event.clientX > b.right || event.clientY < b.top || event.clientY > b.bottom) event.currentTarget.close(); }}>
      <header><h3 id="workspace-source-guide-title">{title}</h3>
        <button ref={close} type="button" onClick={() => dialog.current?.close()}>{text("Close", "Κλείσιμο")}</button>
      </header>
      <div className="workspace-source-guide-content">
        <p>{text("A course may include any of these categories. Not all courses provide every type of material.", "Ένα μάθημα μπορεί να περιλαμβάνει οποιαδήποτε από αυτές τις κατηγορίες. Δεν διαθέτουν όλα τα μαθήματα κάθε είδος υλικού.")}</p>
        <ol>{categories.map(([en, el, descEn, descEl]) => <li key={en}><strong>{text(en, el)}</strong><p>{text(descEn, descEl)}</p></li>)}</ol>
        <p><strong>{text("Supported study file formats today:", "Υποστηριζόμενοι τύποι αρχείων μελέτης σήμερα:")}</strong> PDF, DOCX, PPTX, TXT, MD.</p>
        <p>{text("Study tools analyze readable theory text only. Open the original PDF to see images and diagrams; scanned text needs OCR. Worked exercises and direct image/audio/video analysis are not supported in these tools. Convert other materials to a supported readable format.", "Τα εργαλεία μελέτης αναλύουν μόνο αναγνώσιμο θεωρητικό κείμενο. Άνοιξε το πρωτότυπο PDF για εικόνες και διαγράμματα· το σαρωμένο κείμενο χρειάζεται OCR. Η παραγωγή λυμένων ασκήσεων και η άμεση ανάλυση εικόνων, ήχου και βίντεο δεν υποστηρίζονται από αυτά τα εργαλεία. Μετέτρεψε τα άλλα υλικά σε υποστηριζόμενη αναγνώσιμη μορφή.")}</p>
      </div>
    </dialog>
  </>;
}
