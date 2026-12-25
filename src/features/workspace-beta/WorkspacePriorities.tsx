import { type FormEvent, useRef, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { useLanguage } from "../../i18n/LanguageContext";
import { studyDatabase } from "../../infrastructure/database/studyDatabase";
import type { MoodleConnector } from "./WorkspaceCloudImports";
import { WorkspacePriorityCalendar, type WorkspacePriority } from "./WorkspacePriorityCalendar";
import { createId } from "../../shared/utils/id";

const settingKey = "workspace-priorities";
const maxTitleLength = 160;

function validDueDate(value: string) {
  if (!value) return true;
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(value)) return false;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function parsePriorities(value: unknown): WorkspacePriority[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || !value.every((priority: unknown): priority is WorkspacePriority => (
    typeof priority === "object" && priority !== null
    && "id" in priority && typeof priority.id === "string"
    && "title" in priority && typeof priority.title === "string"
    && "due" in priority && typeof priority.due === "string" && validDueDate(priority.due)
    && "completed" in priority && typeof priority.completed === "boolean"
  ))) throw new Error("Saved priorities cannot be read.");
  return value;
}

async function updatePriorities(update: (items: WorkspacePriority[]) => WorkspacePriority[]) {
  await studyDatabase.transaction("rw", studyDatabase.settings, async () => {
    const previous = await studyDatabase.settings.get(settingKey);
    await studyDatabase.settings.put({ key: settingKey, value: update(parsePriorities(previous?.value)) });
  });
}

export function WorkspacePriorities({ localLayout = false, moodle }: { localLayout?: boolean; moodle?: MoodleConnector } = {}) {
  const { language, text } = useLanguage();
  const result = useLiveQuery(async () => {
    try {
      const setting = await studyDatabase.settings.get(settingKey);
      const items = parsePriorities(setting?.value)
        .sort((a, b) => (a.due || "9999-99-99").localeCompare(b.due || "9999-99-99"));
      return { items: items.filter((item) => !item.completed), scheduled: items.filter((item) => item.due), failed: false };
    } catch {
      return { items: [], scheduled: [], failed: true };
    }
  }, []);
  const [title, setTitle] = useState("");
  const [due, setDue] = useState("");
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const next = result?.items[0];
  const dateFormat = new Intl.DateTimeFormat(language, { dateStyle: "medium", timeZone: "UTC" });

  async function save(update: (items: WorkspacePriority[]) => WorkspacePriority[]) {
    if (lock.current) return false;
    lock.current = true;
    setBusy(true);
    setError(false);
    try {
      await updatePriorities(update);
      return true;
    } catch {
      setError(true);
      return false;
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = title.trim();
    if (!value || value.length > maxTitleLength || !validDueDate(due)) return;
    if (await save((items) => [...items, { id: createId("priority"), title: value, due, completed: false }])) {
      setTitle("");
      setDue("");
    }
  }

  return (
    <div className="workspace-beta-panel-heading workspace-beta-priorities-heading">
      <details className="workspace-beta-column-menu workspace-beta-priorities">
        <summary>
          <h2 id="workspace-timeline-title">{localLayout ? text("Priorities & Calendar", "Προτεραιότητες και ημερολόγιο") : text("Priorities - must do next", "Προτεραιότητες - Τι πρέπει να γίνει μετά")}</h2>
          <span className="workspace-beta-next-priority">{result?.failed
            ? text("Could not load priorities.", "Δεν φορτώθηκαν οι προτεραιότητες.")
            : next?.title ?? (result ? text("Nothing pending", "Καμία εκκρεμότητα") : text("Loading…", "Φόρτωση…"))}</span>
        </summary>
        <div className="workspace-beta-column-choices workspace-beta-priority-list">
          <h3>{text("Timeline / Priorities", "Χρονολόγιο / Προτεραιότητες")}</h3>
          {result?.items.length ? <ul>
            {result.items.map((priority) => (
              <li key={priority.id}>
                <div>
                  <span>{priority.title}</span>
                  {priority.due ? <time dateTime={priority.due}>{dateFormat.format(new Date(priority.due))}</time> : null}
                </div>
                <button
                  aria-label={text(`Complete ${priority.title}`, `Ολοκλήρωση: ${priority.title}`)}
                  className="workspace-beta-nav-link"
                  disabled={busy}
                  onClick={() => void save((items) => items.map((item) => item.id === priority.id ? { ...item, completed: true } : item))}
                  type="button"
                >{text("Done", "Έγινε")}</button>
              </li>
            ))}
          </ul> : null}
          <form onSubmit={(event) => void add(event)}>
            <label>{text("Priority", "Προτεραιότητα")}
              <input maxLength={maxTitleLength} onChange={(event) => setTitle(event.target.value)} required value={title} />
            </label>
            <label>{text("Due date (optional)", "Προθεσμία (προαιρετική)")}
              <input max="9999-12-31" onChange={(event) => setDue(event.target.value)} type="date" value={due} />
            </label>
            <button className="workspace-beta-nav-link" disabled={busy || !result || result.failed} type="submit">
              {text("Add priority", "Προσθήκη προτεραιότητας")}
            </button>
          </form>
          {error ? <p role="alert">{text("The change could not be saved.", "Η αλλαγή δεν αποθηκεύτηκε.")}</p> : null}
        </div>
      </details>
      <WorkspacePriorityCalendar items={result?.scheduled} failed={result?.failed ?? false} moodle={moodle} />
    </div>
  );
}
