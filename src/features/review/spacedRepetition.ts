import {
  createEmptyCard,
  fsrs,
  Rating as FsrsRating,
  State,
  type Card,
  type Grade,
} from "ts-fsrs";
import type { CardProgress, Rating } from "../../shared/types/models";
import { isFsrsMemory } from "../../shared/utils/fsrsMemory";

// FSRS-6, on-device, deterministic for transactional retries. The one short
// learning step preserves StudyApp's familiar ten-minute Again interval.
const scheduler = fsrs({
  request_retention: 0.9,
  enable_fuzz: false,
  learning_steps: ["10m"],
  relearning_steps: ["10m"],
});
const grades: Record<Rating, Grade> = {
  0: FsrsRating.Again,
  1: FsrsRating.Hard,
  2: FsrsRating.Good,
};

function existingCard(previous: CardProgress, now: Date): Card {
  const last = new Date(previous.lastReviewedAt);
  const lastReview = Number.isFinite(last.getTime()) && last <= now ? last : now;
  const due = new Date(previous.nextReviewAt);
  const common = {
    due: Number.isFinite(due.getTime()) ? due : lastReview,
    scheduled_days: previous.intervalDays,
    elapsed_days: 0,
    reps: previous.repetitions,
    lapses: previous.lapses,
    last_review: lastReview,
  };

  if (isFsrsMemory(previous.fsrs)) {
    return {
      ...common,
      stability: previous.fsrs.stability,
      difficulty: previous.fsrs.difficulty,
      state: previous.fsrs.state,
      learning_steps: previous.fsrs.learningSteps,
    };
  }

  // Lazy legacy transition: old schedules and history remain unchanged until an
  // actual new rating. The previous interval is only an approximate stability
  // seed, not invented FSRS history. Seed difficulty from the last real rating.
  const seeded = scheduler.next(createEmptyCard(lastReview), lastReview, grades[previous.score]).card;
  return {
    ...seeded,
    ...common,
    ...(previous.intervalDays > 0
      ? { stability: Math.min(36500, Math.max(0.001, previous.intervalDays)), state: State.Review, learning_steps: 0 }
      : {}),
  };
}

export function scheduleReview(cardId: string, rating: Rating, previous?: CardProgress, now = new Date()): CardProgress {
  const card = previous && previous.repetitions > 0
    ? existingCard(previous, now)
    : createEmptyCard(now);
  const next = scheduler.next(card, now, grades[rating]).card;
  const memory = {
    version: 1 as const,
    stability: next.stability,
    difficulty: next.difficulty,
    state: next.state,
    learningSteps: next.learning_steps,
  };
  if (!isFsrsMemory(memory)) throw new Error("FSRS returned invalid memory state.");

  return {
    cardId,
    score: rating,
    repetitions: (previous?.repetitions ?? 0) + 1,
    intervalDays: next.scheduled_days,
    nextReviewAt: next.due.toISOString(),
    lastReviewedAt: now.toISOString(),
    // Preserve StudyApp's existing count of all Again ratings for Progress.
    lapses: (previous?.lapses ?? 0) + (rating === 0 ? 1 : 0),
    fsrs: memory,
  };
}
