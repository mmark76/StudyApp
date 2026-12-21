import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { StudyDatabase } from "../src/infrastructure/database/studyDatabase";
import { exportBackup, parseBackup } from "../src/infrastructure/backup/backup";
import {
  cleanExplanation, getReviewExplanation, REVIEW_EXPLANATIONS_KEY, reviewCardText, saveReviewExplanation,
} from "../src/features/review/reviewAiExplanation";

describe("review explanations", () => {
  it("uses only the current card text and rejects oversized and invalid results", () => {
    expect(reviewCardText({ question: "Why?", answer: "Because." })).toEqual({ question: "Why?", answer: "Because." });
    expect(() => reviewCardText({ question: "x".repeat(1601), answer: "Because." })).toThrow();
    expect(() => cleanExplanation("See https://example.test for details.")).toThrow();
    expect(() => cleanExplanation("x".repeat(651))).toThrow();
  });

  it("never overwrites a revision's saved aid and keeps valid notes in backup", async () => {
    const db = new StudyDatabase("review-ai-explanation-test");
    const revision = "a".repeat(64);
    try {
      expect(await saveReviewExplanation("card-a", revision, "The original saved explanation.", db)).toBe(true);
      expect(await saveReviewExplanation("card-a", revision, "A different explanation.", db)).toBe(false);
      expect(await getReviewExplanation("card-a", revision, db)).toBe("The original saved explanation.");
      expect(await getReviewExplanation("card-a", "b".repeat(64), db)).toBeUndefined();
      expect(await db.cardProgress.count()).toBe(0);
      expect(await db.studySessions.count()).toBe(0);
      const backup = await exportBackup(db);
      expect(backup.settings).toEqual([{ key: REVIEW_EXPLANATIONS_KEY,
        value: [{ cardId: "card-a", revision, explanation: "The original saved explanation." }] }]);
      const value = [{ cardId: "card-a", revision, explanation: "The original saved explanation." }];
      expect(() => parseBackup({ ...backup, settings: [{ key: REVIEW_EXPLANATIONS_KEY, value: [...value, ...value] }] })).toThrow();
    } finally { await db.delete(); }
  });
});
