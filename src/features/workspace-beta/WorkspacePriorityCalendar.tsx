import { useId, useRef, useState } from "react";
import type { MoodleConnector } from "./WorkspaceCloudImports";
import { useLanguage } from "../../i18n/LanguageContext";

export interface WorkspacePriority {
  id: string;
  title: string;
  due: string;
  completed: boolean;
  source?: "Moodle";
  start?: number;
}

function currentMonth() {
  const now = new Date();
  return now.getFullYear() * 12 + now.getMonth();
}

export function WorkspacePriorityCalendar({ items, failed, moodle }: { items: WorkspacePriority[] | undefined; failed: boolean; moodle?: MoodleConnector }) {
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
  const scheduled = [...(items ?? []), ...(moodle?.events ?? [])].filter((item) => item.due.startsWith(`${key}-`)).sort((a,b) => a.due.localeCompare(b.due) || (a.start ?? 0) - (b.start ?? 0));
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
        <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round">
          <path d="M21.8 5.7V22H8.5v-2m12-7.9V20H4.4l1.5-2.1" />
          <path d="M5.5 5.7h16.3c-.9 4.7-2.7 8.6-5.5 12.2H2c2.6-3.4 3.8-7.4 3.5-12.2Z" />
          <path d="M9.6 3.2c-.4-1.6-2.3-1.3-2.3.8 0 1.6.4 2.8 1.3 2.8m5-3.6c-.4-1.6-2.3-1.3-2.3.8 0 1.6.4 2.8 1.3 2.8m5-3.6c-.4-1.6-2.3-1.3-2.3.8 0 1.6.4 2.8 1.3 2.8" />
          <path fill="currentColor" stroke="none" d="M8.2 9h2.1l-.5 1.3H7.7zm3.8 0h2.1l-.5 1.3h-2.1zm3.8 0h2.1l-.5 1.3h-2.1zM7.1 12h2.1l-.6 1.3H6.5zm3.8 0H13l-.6 1.3h-2.1zm3.8 0h2.1l-.6 1.3h-2.1zM5.7 15h2.1l-.6 1.3H5.1zm3.8 0h2.1l-.6 1.3H8.9zm3.8 0h2.1l-.6 1.3h-2.1z" />
        </svg>
      </button>
      <dialog aria-labelledby={titleId} className="workspace-beta-priority-calendar" ref={dialog}>
        <header>
          <h2 id={titleId}>{calendarLabel}</h2>
          <button aria-label={text("Close calendar", "Κλείσιμο ημερολογίου")} onClick={() => dialog.current?.close()} ref={close} type="button">
            ×
          </button>
        </header>
        {moodle && <div className="workspace-beta-calendar-sync">
          <button type="button" disabled={!moodle.session || moodle.calendarBusy || !moodle.online} onClick={moodle.syncCalendar}>{moodle.calendarBusy ? text("Syncing Moodle…", "Συγχρονισμός Moodle…") : text("Sync Moodle Calendar", "Συγχρονισμός ημερολογίου Moodle")}</button>
          {!moodle.session ? <small>{text("Connect Moodle first.", "Συνδέστε πρώτα το Moodle.")}</small> : moodle.lastSync && <small>{text("Last synchronized", "Τελευταίος συγχρονισμός")}: {new Date(moodle.lastSync).toLocaleString(language)}</small>}
          {moodle.calendarError && <p role="alert">{moodle.calendarError}</p>}
        </div>}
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
                <span>{item.title}{item.source === "Moodle" && <small> · Moodle{item.start !== undefined && " · " + new Date(item.start * 1000).toLocaleTimeString(language, { hour: "2-digit", minute: "2-digit" })}</small>}{item.completed ? <small> · {text("Done", "Έγινε")}</small> : null}</span>
              </li>
            ))}
          </ul>
        ) : <p>{text("No dated priorities this month.", "Καμία προτεραιότητα με ημερομηνία αυτόν τον μήνα.")}</p>}
      </dialog>
    </>
  );
}
