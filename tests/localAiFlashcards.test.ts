import "fake-indexeddb/auto";
import { describe, expect, it, vi } from "vitest";
import { generateLocalCompleteFlashcards } from "../src/features/workspace-beta/localCompleteFlashcards";
import { savePracticeFlashcardBatch } from "../src/features/content-import/practiceContentRepository";
import { IMPORTED_FLASHCARDS_SETTING_KEY, IMPORTED_UNITS_SETTING_KEY } from "../src/features/content-import/importedContent";
import { StudyDatabase } from "../src/infrastructure/database/studyDatabase";
import { readAiFlashcardDrafts, readAiFlashcardBatch } from "../src/features/workspace-beta/localAiFlashcards";

const text = "Mitochondria produce most ATP in many eukaryotic cells.";
const passages = [{ title: "Biology", page: 1, text }];
const sample = { question: "Which organelles produce most ATP?", answer: "Mitochondria.", source: 1, quote: text };

describe("local AI flashcards", () => {
  it("only accepts bounded JSON cards with a quote from the cited supplied excerpt", () => {
    expect(readAiFlashcardDrafts(JSON.stringify([sample]), passages)).toEqual([sample]);
    expect(readAiFlashcardDrafts("[]", passages, true)).toEqual([]);
    for (const draft of [[], [sample, sample], [{ ...sample, source: 2 }],
      [{ ...sample, quote: "Unrelated and unsupported text." }],
      [{ ...sample, answer: "a".repeat(701) }], [{ ...sample, extra: "untrusted" }]]) {
      expect(() => readAiFlashcardDrafts(JSON.stringify(draft), passages)).toThrow();
    }
  });

  it("keeps verified cards from a mixed response, repairs only a unique exact quote, and fails wholly invalid batches", async () => {
    const other = { title: "Biology", page: 2, text: "Ribosomes synthesize proteins according to genetic information." };
    const valid = { question: "What do ribosomes synthesize?", answer: "Proteins.", source: 1, quote: other.text };
    const invalid = { ...sample, question: "Unsupported?", quote: "These words were never in the study source." };
    expect(readAiFlashcardBatch(JSON.stringify([sample, invalid, valid]), [...passages, other]))
      .toEqual({ cards: [sample, { ...valid, source: 2 }], rejected: 1 });
    expect(() => readAiFlashcardBatch(JSON.stringify([invalid]), passages)).toThrow();
    expect(() => readAiFlashcardBatch(JSON.stringify([valid]), [...passages, other, other])).toThrow();
    const source = new File([text + " ".repeat(1)], "mixed.txt", { type: "text/plain" });
    const request = vi.fn(async () => JSON.stringify([sample, invalid]));
    const result = await generateLocalCompleteFlashcards(source, request, () => undefined, new AbortController().signal, () => true);
    expect(result?.cards).toEqual([sample]);
    expect(result?.coverage.rejected).toBe(1);
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("processes beyond the former 320 chunk cap without truncation", async () => {
    const source = new File(["x".repeat(320_000) + text], "large.txt", { type: "text/plain" });
    const request = vi.fn(async batch => batch.some((part: { text: string }) => part.text === text) ? JSON.stringify([sample]) : "[]");
    const result = await generateLocalCompleteFlashcards(source, request, () => undefined, new AbortController().signal);
    expect(request).toHaveBeenCalledTimes(65);
    expect(result.coverage.chunks).toBe(321);
    expect(result.cards[0].source).toBe(321);
  });

  it("reports a batch with no cards, keeps all chunks, and remaps local citations", async () => {
    const content = "x".repeat(5000) + text;
    const source = new File([content], "long.txt", { type: "text/plain" });
    const calls: string[] = [];
    const result = await generateLocalCompleteFlashcards(source, async batch => {
      calls.push(batch.map(part => part.text).join(""));
      return calls.length === 1 ? "[]" : JSON.stringify([sample]);
    }, () => undefined, new AbortController().signal);
    expect(calls.join("")).toBe(content);
    expect(result.cards).toEqual([{ ...sample, source: 6 }]);
    expect(result.coverage).toMatchObject({ chunks: 6, batches: 2, emptyBatches: 1 });
  });

  it("does not start a corrective attempt after cancel and exposes only safe failure categories", async () => {
    const source = new File([text], "synthetic.txt", { type: "text/plain" });
    const abort = new AbortController();
    const request = vi.fn(async () => "not valid JSON, with private text");
    await expect(generateLocalCompleteFlashcards(source, request, progress => {
      if (progress.retrying) abort.abort();
    }, abort.signal)).rejects.toMatchObject({ name: "AbortError" });
    expect(request).toHaveBeenCalledTimes(1);
    request.mockClear();
    await expect(generateLocalCompleteFlashcards(source, request, () => undefined, new AbortController().signal))
      .rejects.toMatchObject({ reason: "format", batch: 1, total: 1 });
    expect(request).toHaveBeenCalledTimes(2);
  });

  it("reports all valid empty batches distinctly from malformed output", async () => {
    const source = new File(["x".repeat(5000) + text], "front-matter.txt", { type: "text/plain" });
    const request = vi.fn(async () => "[]");
    await expect(generateLocalCompleteFlashcards(source, request, () => undefined, new AbortController().signal))
      .rejects.toMatchObject({ reason: "no-cards", batches: 2 });
    expect(request).toHaveBeenCalledTimes(2);
  });

  it("saves each approved batch in a distinct chapter without replacing existing cards", async () => {
    const db = new StudyDatabase(`local-ai-flashcards-${Date.now()}`);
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
      await savePracticeFlashcardBatch("Full reviewed set", Array.from({ length: 513 }, (_, i) => ({ ...sample, question: "Unique question " + i })), db);
      expect((await db.settings.get(IMPORTED_FLASHCARDS_SETTING_KEY))?.value).toHaveLength(515);
      expect((await db.settings.get(IMPORTED_UNITS_SETTING_KEY))?.value).toHaveLength(3);
    } finally { await db.delete(); }
  });
});
