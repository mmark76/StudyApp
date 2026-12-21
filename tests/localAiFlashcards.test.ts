import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { savePracticeFlashcardBatch } from "../src/features/content-import/practiceContentRepository";
import { IMPORTED_FLASHCARDS_SETTING_KEY, IMPORTED_UNITS_SETTING_KEY } from "../src/features/content-import/importedContent";
import { StudyDatabase } from "../src/infrastructure/database/studyDatabase";
import { flashcardPrompt, pickFlashcardExcerpts, readAiFlashcardDrafts } from "../src/features/workspace-beta/localAiFlashcards";

const text = "Mitochondria produce most ATP in many eukaryotic cells.";
const passages = [{ title: "Biology", page: 1, text }];
const sample = { question: "Which organelles produce most ATP?", answer: "Mitochondria.", source: 1, quote: text };

describe("local AI flashcards", () => {
  it("only accepts bounded JSON cards with a quote from the cited supplied excerpt", () => {
    expect(readAiFlashcardDrafts(JSON.stringify([sample]), passages)).toEqual([sample]);
    for (const draft of [[], [sample, sample], [{ ...sample, source: 2 }],
      [{ ...sample, quote: "Unrelated and unsupported text." }],
      [{ ...sample, answer: "a".repeat(701) }], [{ ...sample, extra: "untrusted" }]]) {
      expect(() => readAiFlashcardDrafts(JSON.stringify(draft), passages)).toThrow();
    }
  });

  it("samples up to five chunks over the selected file and uses the UI language", () => {
    expect(pickFlashcardExcerpts([0, 1, 2, 3, 4, 5, 6, 7, 8])).toEqual([0, 2, 4, 6, 8]);
    expect(pickFlashcardExcerpts([])).toEqual([]);
    expect(flashcardPrompt("el")).toContain("in Greek");
  });

  it("saves each approved batch in a distinct chapter without replacing existing cards", async () => {
    const db = new StudyDatabase();
    try {
      await savePracticeFlashcardBatch("Biology notes", [sample], db);
      await savePracticeFlashcardBatch("Biology notes", [sample], db);
      const chapters = (await db.settings.get(IMPORTED_UNITS_SETTING_KEY))?.value;
      const cards = (await db.settings.get(IMPORTED_FLASHCARDS_SETTING_KEY))?.value;
      expect(chapters).toHaveLength(2);
      expect(cards).toHaveLength(2);
      expect(cards).toEqual(expect.arrayContaining([expect.objectContaining({ answer: sample.answer })]));
      await expect(savePracticeFlashcardBatch("Invalid", [], db)).rejects.toThrow();
      expect((await db.settings.get(IMPORTED_FLASHCARDS_SETTING_KEY))?.value).toEqual(cards);
    } finally { await db.delete(); }
  });
});
