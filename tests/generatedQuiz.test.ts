import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { StudyDatabase } from "../src/infrastructure/database/studyDatabase";
import { exportBackup } from "../src/infrastructure/backup/backup";
import { GENERATED_QUIZZES_SETTING, parseQuizDraft, sampleQuizExcerpts } from "../src/features/quiz/generatedQuiz";
import { saveGeneratedQuiz, savedGeneratedQuizzes } from "../src/features/quiz/generatedQuizRepository";
import { buildGeneratedQuiz } from "../src/features/quiz/quiz";

const quote = "Mitochondria produce most ATP in many eukaryotic cells.";
const passage = { title: "Biology", page: 1, text: quote };
const item = { question: "Which organelles produce most ATP?", options: ["Mitochondria", "Nucleoli", "Centrioles", "Lysosomes"],
  correctIndex: 0, explanation: "Mitochondria produce most ATP from cellular respiration.", source: 1, quote };
const deck = { id: "quiz-12", title: "AI quiz: Biology", sourceTitle: "Biology", questions: [item] };

describe("generated quiz", () => {
  it("only keeps bounded questions with unique options, a correct answer and verified source evidence", () => {
    expect(parseQuizDraft(JSON.stringify([item]), [passage])).toEqual([item]);
    for (const invalid of [{ ...item, correctIndex: 4 }, { ...item, options: ["ATP", "ATP.", "ADP", "AMP"] },
      { ...item, source: 2 }, { ...item, quote: "Unrelated and unsupported text." }]) {
      expect(() => parseQuizDraft(JSON.stringify([invalid]), [passage])).toThrow();
    }
    expect(sampleQuizExcerpts([1, 2, 3, 4, 5])).toEqual([1, 3, 5]);
    expect(buildGeneratedQuiz(deck)[0]).toMatchObject({ correctAnswer: "Mitochondria", feedback: { quote } });
  });

  it("stores approved quizzes without a migration and includes them in validated backup", async () => {
    const db = new StudyDatabase(`generated-quiz-test-${Date.now()}`);
    try {
      expect(await savedGeneratedQuizzes(db)).toEqual([]);
      await saveGeneratedQuiz(deck, db);
      await expect(saveGeneratedQuiz(deck, db)).rejects.toThrow();
      expect(await savedGeneratedQuizzes(db)).toEqual([deck]);
      expect((await exportBackup(db)).settings).toContainEqual({ key: GENERATED_QUIZZES_SETTING, value: [deck] });
    } finally { await db.delete(); }
  });
});
