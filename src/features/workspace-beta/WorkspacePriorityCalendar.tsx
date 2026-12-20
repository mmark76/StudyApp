import { useId, useRef, useState } from "react";
import { useLanguage } from "../../i18n/LanguageContext";

export interface WorkspacePriority {
  id: string;
  title: string;
  due: string;
  completed: boolean;
}

function currentMonth() {
  const now = new Date();
  return now.getFullYear() * 12 + now.getMonth();
}

export function WorkspacePriorityCalendar({ items, failed }: { items: WorkspacePriority[] | undefined; failed: boolean }) {
  const { language, text } = useLanguage();
  const dialog = useRef<HTMLDialogElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const monthId = useId();
  const [month, setMonth] = useState(currentMonth);
  const key = `${String(Math.floor(month / 12)).padStart(4, "0")}-${String(month % 12 + 1).padStart(2, "0")}`;
  const first = new Date(`${key}-01T00:00:00Z`);
  const end = new Date(first);
  end.setUTCMonth(end.getUTCMonth() + 1, 0);
  const monthLabel = new Intl.DateTimeFormat(language, { month: "long", year: "numeric", timeZone: "UTC" });
  const weekdayLabel = new Intl.DateTimeFormat(language, { weekday: "short", timeZone: "UTC" });
  const dateLabel = new Intl.DateTimeFormat(language, { dateStyle: "medium", timeZone: "UTC" });
  const scheduled = items?.filter((item) => item.due.startsWith(`${key}-`)) ?? [];
  const countByDate = new Map<string, number>();
  for (const { due } of scheduled) countByDate.set(due, (countByDate.get(due) ?? 0) + 1);

  const startOffset = (first.getUTCDay() + 6) % 7;
  const weekCount = Math.ceil((startOffset + end.getUTCDate()) / 7);
  const calendarLabel = text("Calendar", "Ημερολόγιο");

  return (
    <>
      <button
        aria-label={calendarLabel}
        aria-haspopup="dialog"
        className="workspace-beta-calendar-trigger"
        onClick={() => {
          setMonth(currentMonth());
          dialog.current?.showModal();
          close.current?.focus();
        }}
        title={calendarLabel}
        type="button"
      >
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round">
          <rect x="3" y="4" width="14" height="13" rx="2" />
          <path d="M3 8h14M7 2.5v3M13 2.5v3m-6 6.5h2m2 0h2" />
        </svg>
      </button>
      <dialog aria-labelledby={titleId} className="workspace-beta-priority-calendar" ref={dialog}>
        <header>
          <h2 id={titleId}>{calendarLabel}</h2>
          <button aria-label={text("Close calendar", "Κλείσιμο ημερολογίου")} onClick={() => dialog.current?.close()} ref={close} type="button">
            ×
          </button>
        </header>
        <div className="workspace-beta-calendar-month">
          <button aria-label={text("Previous month", "Προηγούμενος μήνας")} disabled={month === 0} onClick={() => setMonth((value) => value - 1)} type="button">‹</button>
          <h3 aria-live="polite" id={monthId}>{monthLabel.format(first)}</h3>
          <button aria-label={text("Next month", "Επόμενος μήνας")} disabled={month === 119999} onClick={() => setMonth((value) => value + 1)} type="button">›</button>
        </div>
        <table aria-labelledby={monthId}>
          <thead><tr>{Array.from({ length: 7 }, (_, index) =>
            <th key={index} scope="col">{weekdayLabel.format(new Date(Date.UTC(2024, 0, index + 1)))}</th>,
          )}</tr></thead>
          <tbody>{Array.from({ length: weekCount }, (_, week) => (
            <tr key={week}>{Array.from({ length: 7 }, (_, weekday) => {
              const day = week * 7 + weekday - startOffset + 1;
              if (day < 1 || day > end.getUTCDate()) return <td key={weekday} />;
              const date = `${key}-${String(day).padStart(2, "0")}`;
              const count = countByDate.get(date);
              return (
                <td key={weekday}>
                  <time dateTime={date}>{day}</time>
                  {count ? <span className="workspace-beta-calendar-count" aria-label={text(`Scheduled priorities: ${count}`, `Προγραμματισμένες προτεραιότητες: ${count}`)}>{count}</span> : null}
                </td>
              );
            })}</tr>
          ))}</tbody>
        </table>
        {failed ? <p>{text("Could not load priorities.", "Δεν φορτώθηκαν οι προτεραιότητες.")}</p> : !items ? <p>{text("Loading…", "Φόρτωση…")}</p> : scheduled.length ? (
          <ul className="workspace-beta-calendar-agenda">
            {scheduled.map((item) => (
              <li key={item.id}>
                <time dateTime={item.due}>{dateLabel.format(new Date(item.due))}</time>
                <span>{item.title}{item.completed ? <small> · {text("Done", "Έγινε")}</small> : null}</span>
              </li>
            ))}
          </ul>
        ) : <p>{text("No dated priorities this month.", "Καμία προτεραιότητα με ημερομηνία αυτόν τον μήνα.")}</p>}
      </dialog>
    </>
  );
}
