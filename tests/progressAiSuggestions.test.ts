import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { StudyDatabase } from "../src/infrastructure/database/studyDatabase";
import { exportBackup } from "../src/infrastructure/backup/backup";
import type { StudySession } from "../src/shared/types/models";
import {
  cleanStudySuggestions, progressSnapshot, PROGRESS_SUGGESTIONS_KEY, removeStudySuggestions, saveStudySuggestions,
} from "../src/features/progress/progressAiSuggestions";

const session: StudySession = { id: "private-id", mode: "quiz", startedAt: "2026-03-19T10:00:00Z",
  completedAt: "2026-03-19T11:00:00Z", reviewedCards: 4, correctAnswers: 2 };
const now = Date.parse("2026-04-01T10:00:00Z");

describe("progress suggestions", () => {
  it("uses only validated completed totals in the rolling 30-day window", () => {
    expect(progressSnapshot([session, { ...session, mode: "review", reviewedCards: 5 },
      { ...session, completedAt: undefined }, { ...session, completedAt: "2026-02-01T10:00:00Z" },
      { ...session, completedAt: "2026-05-01T10:00:00Z" }], now)).toEqual({
      days: 30, flashcards: { sessions: 0, reviewed: 0 }, quiz: { sessions: 1, reviewed: 4, correct: 2 },
      review: { sessions: 1, reviewed: 5 },
    });
    expect(() => progressSnapshot([{ ...session, correctAnswers: 5 }], now)).toThrow();
    expect(() => progressSnapshot([{ ...session, reviewedCards: Number.NaN }], now)).toThrow();
    expect(() => cleanStudySuggestions("Visit https://test.example for help.")).toThrow();
  });

  it("keeps backup-compatible notes without replacing the earlier note or writing progress", async () => {
    const db = new StudyDatabase("progress-ai-suggestions-test");
    const a = "Review a small batch of cards tomorrow.";
    const b = "Try one short quiz at the end of the week.";
    try {
      expect(await saveStudySuggestions(a, db)).toBe(true);
      expect(await saveStudySuggestions(b, db)).toBe(true);
      expect(await saveStudySuggestions(a, db)).toBe(false);
      expect(await exportBackup(db)).toMatchObject({ cardProgress: [], studySessions: [],
        settings: [{ key: PROGRESS_SUGGESTIONS_KEY, value: [b, a] }] });
      await removeStudySuggestions(b, db);
      expect(await exportBackup(db)).toMatchObject({ cardProgress: [], studySessions: [],
        settings: [{ key: PROGRESS_SUGGESTIONS_KEY, value: [a] }] });
    } finally { await db.delete(); }
  });
});
