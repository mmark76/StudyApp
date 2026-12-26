import { describe, expect, it } from "vitest";
import { createEmptyCard, fsrs, Rating as FsrsRating, State } from "ts-fsrs";
import { scheduleReview } from "../src/features/review/spacedRepetition";
import { isFsrsMemory } from "../src/shared/utils/fsrsMemory";
import type { CardProgress } from "../src/shared/types/models";

const now = new Date("2026-01-01T10:00:00.000Z");
const reference = fsrs({ request_retention: 0.9, enable_fuzz: false, learning_steps: ["10m"], relearning_steps: ["10m"] });

describe("FSRS scheduleReview", () => {
  it.each([[0, FsrsRating.Again], [1, FsrsRating.Hard], [2, FsrsRating.Good]] as const)(
    "matches the actual library for initial StudyApp grade %s",
    (rating, libraryGrade) => {
      const expected = reference.next(createEmptyCard(now), now, libraryGrade).card;
      const result = scheduleReview("card-1", rating, undefined, now);
      expect(result).toMatchObject({
        score: rating,
        repetitions: 1,
        intervalDays: expected.scheduled_days,
        nextReviewAt: expected.due.toISOString(),
        lastReviewedAt: now.toISOString(),
        lapses: rating === 0 ? 1 : 0,
        fsrs: {
          version: 1, stability: expected.stability, difficulty: expected.difficulty,
          state: expected.state, learningSteps: expected.learning_steps,
        },
      });
    },
  );

  it("schedules Again after ten minutes and marks the learning phase", () => {
    const result = scheduleReview("card-1", 0, undefined, now);
    expect(result.nextReviewAt).toBe("2026-01-01T10:10:00.000Z");
    expect(result.fsrs?.state).toBe(State.Learning);
  });

  it("uses restored memory state and the actual elapsed time at each review", () => {
    let studyCard = scheduleReview("card-1", 2, undefined, now);
    let fsrsCard = reference.next(createEmptyCard(now), now, FsrsRating.Good).card;
    for (const [rating, grade, daysLate] of [
      [2, FsrsRating.Good, 3], [1, FsrsRating.Hard, 0],
      [0, FsrsRating.Again, 5], [2, FsrsRating.Good, 0], [2, FsrsRating.Good, 0],
    ] as const) {
      const when = new Date(fsrsCard.due.getTime() + daysLate * 86400000);
      fsrsCard = reference.next(fsrsCard, when, grade).card;
      studyCard = scheduleReview("card-1", rating, JSON.parse(JSON.stringify(studyCard)), when);
      expect(studyCard.nextReviewAt).toBe(fsrsCard.due.toISOString());
      expect(studyCard.fsrs).toMatchObject({ stability: fsrsCard.stability, difficulty: fsrsCard.difficulty, state: fsrsCard.state });
      expect(isFsrsMemory(studyCard.fsrs)).toBe(true);
    }
    expect(studyCard.repetitions).toBe(6);
    expect(studyCard.lapses).toBe(1);
  });

  it("migrates a legacy card only upon a real rating and retains counters", () => {
    const legacy: CardProgress = {
      cardId: "card-1", score: 2, repetitions: 7, intervalDays: 12,
      lastReviewedAt: "2025-12-20T10:00:00.000Z", nextReviewAt: now.toISOString(), lapses: 3,
    };
    const original = structuredClone(legacy);
    const result = scheduleReview(legacy.cardId, 2, legacy, now);
    expect(legacy).toEqual(original);
    expect(result).toMatchObject({ repetitions: 8, lapses: 3, score: 2 });
    expect(result.fsrs?.state).toBe(State.Review);
    expect(new Date(result.nextReviewAt).getTime()).toBeGreaterThan(now.getTime());
    expect(scheduleReview(legacy.cardId, 2, legacy, now)).toEqual(result);
  });

  it("handles a previous review dated ahead of the current clock without negative elapsed time", () => {
    const first = scheduleReview("card-1", 2, undefined, now);
    const earlier = new Date(now.getTime() - 60000);
    const result = scheduleReview("card-1", 2, first, earlier);
    expect(isFsrsMemory(result.fsrs)).toBe(true);
    expect(new Date(result.nextReviewAt).getTime()).toBeGreaterThan(earlier.getTime());
  });
});
