import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { StudyDatabase } from "../src/infrastructure/database/studyDatabase";
import { IMPORTED_UNITS_SETTING_KEY, parseStoredUnits } from "../src/features/content-import/importedContent";
import { parseImportantTerms, saveGeneratedImportantTerms } from "../src/features/workspace-beta/generatedImportantTerms";

const quote = "A triangle has three sides. A square has four equal sides. A hexagon has six sides.";
const passage = { title: "Geometry", page: 1, text: quote };
const pairs = [{ term: "Triangle", definition: "A polygon with three sides." },
  { term: "Square", definition: "A shape with four equal sides." },
  { term: "Hexagon", definition: "A polygon with six sides." }];
const entries = pairs.map(({ term, definition }) => `${term} — ${definition}`);
const draft = pairs.map((pair) => ({ ...pair, source: 1, quote }));

describe("generated important terms", () => {
  it("accepts distinct concise terms only with specific evidence", () => {
    expect(parseImportantTerms(JSON.stringify(draft), [passage])).toEqual(draft);
    for (const bad of [draft.slice(0, 2), [draft[0], draft[0], draft[2]],
      [{ ...draft[0], definition: "Short." }, ...draft.slice(1)],
      [{ ...draft[0], source: 2 }, ...draft.slice(1)], [{ ...draft[0], quote: "Unrelated text from somewhere else." }, ...draft.slice(1)]]) {
      expect(() => parseImportantTerms(JSON.stringify(bad), [passage])).toThrow();
    }
    expect(parseImportantTerms(JSON.stringify(draft.slice(0, 1)), [passage], true)).toEqual(draft.slice(0, 1));
    expect(parseImportantTerms("[]", [passage], true)).toEqual([]);
  });

  it("adds a new important terms chapter without replacing a manual chapter", async () => {
    const db = new StudyDatabase(`generated-important-terms-test-${Date.now()}`);
    const manual = { id: "manual-chapter", number: 31, title: "Manual", objectives: ["Review existing notes."], summary: [], keyTerms: [] };
    try {
      await db.settings.put({ key: IMPORTED_UNITS_SETTING_KEY, value: [manual] });
      await saveGeneratedImportantTerms("Geometry important terms", pairs, db);
      const chapters = parseStoredUnits((await db.settings.get(IMPORTED_UNITS_SETTING_KEY))?.value);
      expect(chapters).toHaveLength(2);
      expect(chapters[0]).toEqual(manual);
      expect(chapters[1]).toMatchObject({ title: "Geometry important terms", objectives: [], summary: [], keyTerms: entries });
      await expect(saveGeneratedImportantTerms("Invalid", [], db)).rejects.toThrow();
      expect((await db.settings.get(IMPORTED_UNITS_SETTING_KEY))?.value).toHaveLength(2);
    } finally { await db.delete(); }
  });
});
