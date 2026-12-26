import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { StudyDatabase } from "../src/infrastructure/database/studyDatabase";
import { exportBackup } from "../src/infrastructure/backup/backup";
import { emptyManual, manualFromAi, parseRoadmapBatch, parseRoadmapResponse, saveRoadmap, STUDY_ROADMAPS_KEY } from "../src/features/workspace-beta/studyRoadmap";

const quote = "Working memory temporarily holds information while you reason.";
const step = { title: "Working memory", objective: "Explain temporary information storage.", action: "Write down one example of a reasoning task.", source: 1, quote };
const response = { contents: [], chapters: [], sections: [], concepts: [step], references: [], diagrams: [],
  keywords: [{ text: "memory", quote, source: 1 }], keyPhrases: [{ text: "Working memory", quote, source: 1 }] };
const excerpts = [{ title: "Memory", page: 1, text: quote }];

describe("Study Roadmaps", () => {
  it("keeps all six spaces and rejects invented evidence and keyword/phrase mistakes", () => {
    const result = parseRoadmapResponse(JSON.stringify(response), excerpts);
    expect(result).toEqual(response);
    expect(manualFromAi(result)).toMatchObject({ concepts: expect.stringContaining(step.action),
      references: "", keywords: "memory", keyPhrases: "Working memory" });
    for (const invalid of [{ ...response, references: [{ ...step, quote: "Unrelated fabricated evidence." }] },
      { ...response, keywords: [{ text: "working memory", quote, source: 1 }] },
      { ...response, keyPhrases: [{ text: "unrelated search phrase", quote, source: 1 }] },
      { ...response, diagrams: [{ ...step, source: 2 }] },
      { ...response, diagrams: [{ ...step, title: "Working memory", source: 1 }] },
      { ...response, references: [{ ...step, title: "Working memory", source: 1 }] }]) {
      expect(() => parseRoadmapResponse(JSON.stringify(invalid), excerpts)).toThrow();
    }
  });

  it("rejects text-only roadmap steps and repairs a uniquely grounded source id", () => {
    const other = { title: "Memory", page: 2, text: "Long-term memory preserves learned information over time." };
    const concept = { ...step, title: "Long-term memory", quote: other.text };
    expect(parseRoadmapResponse(JSON.stringify({ ...response, concepts: [concept] }), [...excerpts, other]).concepts[0]).toMatchObject({ source: 2 });
    expect(() => parseRoadmapResponse(JSON.stringify({ ...response, concepts: [{ text: concept.title, source: 2, quote: other.text }] }), [...excerpts, other])).toThrow();
  });

  it("keeps source-verified rows despite overlong sections or individual invalid evidence", () => {
    const bad = { ...step, title: "Unsupported", quote: "A fabricated passage never found in our source." };
    const valid = Array.from({ length: 4 }, (_, i) => ({ ...step, title: "Working memory " + i }));
    const result = parseRoadmapBatch(JSON.stringify({ ...response, concepts: [bad, ...valid], diagrams: [bad] }), excerpts);
    expect(result.sections.concepts).toEqual(valid);
    expect(result.sections.diagrams).toEqual([]);
    expect(result.sections.keywords).toEqual(response.keywords);
    expect(result.rejected).toBe(2);
    expect(() => parseRoadmapBatch(JSON.stringify({ ...response, concepts: [bad], keywords: [], keyPhrases: [] }), excerpts)).toThrow();
    expect(() => parseRoadmapBatch(JSON.stringify({ ...response, concepts: "invalid" }), excerpts)).toThrow();
  });

  it("stores manual and reviewed AI roadmaps separately without overwriting", async () => {
    const db = new StudyDatabase("study-roadmap-test");
    const sections = { ...emptyManual(), chapters: "Chapter written by the learner.", keywords: "memory", keyPhrases: "working memory" };
    const manual = { kind: "manual", title: "Manual", sections } as const;
    const ai = { kind: "ai", title: "From selected source", sections: parseRoadmapResponse(JSON.stringify(response), excerpts) } as const;
    try {
      expect(await saveRoadmap(manual, db)).toBe(true);
      expect(await saveRoadmap(ai, db)).toBe(true);
      expect(await saveRoadmap(manual, db)).toBe(false);
      expect(await exportBackup(db)).toMatchObject({ cardProgress: [], studySessions: [],
        settings: [{ key: STUDY_ROADMAPS_KEY, value: [ai, manual] }] });
    } finally { await db.delete(); }
  });
});
