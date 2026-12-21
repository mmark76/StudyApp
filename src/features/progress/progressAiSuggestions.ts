import type { StudySession } from "../../shared/types/models";
import { studyDatabase, type StudyDatabase } from "../../infrastructure/database/studyDatabase";

export const PROGRESS_SUGGESTIONS_KEY = "progress-ai-suggestions";
const MAX_NOTES = 20;
const WINDOW_DAYS = 30;
const MS_PER_DAY = 86_400_000;
const LIMIT = 1_000_000;
export const PROGRESS_MODES = ["flashcards", "quiz", "review"] as const;
type Counts = { sessions: number; reviewed: number };
export type ProgressSnapshot = { days: 30; flashcards: Counts; quiz: Counts & { correct: number }; review: Counts };

const validCount = (value: number) => Number.isSafeInteger(value) && value >= 0 && value <= LIMIT;

export function progressSnapshot(sessions: readonly StudySession[], now = Date.now()): ProgressSnapshot {
  if (!Number.isFinite(now)) throw new Error("Invalid snapshot window.");
  const start = now - WINDOW_DAYS * MS_PER_DAY;
  const snapshot: ProgressSnapshot = {
    days: WINDOW_DAYS, flashcards: { sessions: 0, reviewed: 0 },
    quiz: { sessions: 0, reviewed: 0, correct: 0 }, review: { sessions: 0, reviewed: 0 },
  };
  for (const session of sessions) {
    if (!session.completedAt || !PROGRESS_MODES.includes(session.mode)) continue;
    const time = Date.parse(session.completedAt);
    if (!Number.isFinite(time) || time < start || time > now) continue;
    if (!validCount(session.reviewedCards) || (session.mode === "quiz" &&
        (!validCount(session.correctAnswers) || session.correctAnswers > session.reviewedCards))) {
      throw new Error("Invalid recent session counts.");
    }
    const totals = snapshot[session.mode];
    totals.sessions++;
    totals.reviewed += session.reviewedCards;
    if (session.mode === "quiz") snapshot.quiz.correct += session.correctAnswers;
    if (!validCount(totals.sessions) || !validCount(totals.reviewed) || !validCount(snapshot.quiz.correct)) {
      throw new Error("Recent totals exceed the limit.");
    }
  }
  return snapshot;
}

export function cleanStudySuggestions(value: string) {
  const clean = value.trim().replace(/\r\n?/gu, "\n");
  if (clean.length < 20 || clean.length > 720 || /[<>]|https?:\/\/|[\u0000-\u0009\u000b-\u001f]/iu.test(clean)) {
    throw new Error("Invalid suggestions.");
  }
  return clean;
}

export function parseSavedStudySuggestions(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > MAX_NOTES) throw new Error("Invalid saved suggestions.");
  const notes = value.map((note: unknown) => {
    if (typeof note !== "string") throw new Error("Invalid note.");
    return cleanStudySuggestions(note);
  });
  if (new Set(notes).size !== notes.length) throw new Error("Duplicate saved suggestion.");
  return notes;
}

export async function saveStudySuggestions(note: string, database: StudyDatabase = studyDatabase) {
  const validated = cleanStudySuggestions(note);
  return database.transaction("rw", database.settings, async () => {
    const current = parseSavedStudySuggestions((await database.settings.get(PROGRESS_SUGGESTIONS_KEY))?.value ?? []);
    if (current.includes(validated)) return false;
    await database.settings.put({ key: PROGRESS_SUGGESTIONS_KEY, value: parseSavedStudySuggestions([validated, ...current]) });
    return true;
  });
}

export async function removeStudySuggestions(note: string, database: StudyDatabase = studyDatabase) {
  await database.transaction("rw", database.settings, async () => {
    const current = parseSavedStudySuggestions((await database.settings.get(PROGRESS_SUGGESTIONS_KEY))?.value ?? []);
    const next = current.filter((entry) => entry !== note);
    if (next.length === 0) await database.settings.delete(PROGRESS_SUGGESTIONS_KEY);
    else await database.settings.put({ key: PROGRESS_SUGGESTIONS_KEY, value: next });
  });
}
