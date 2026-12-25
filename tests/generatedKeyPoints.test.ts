import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { StudyDatabase } from "../src/infrastructure/database/studyDatabase";
import { IMPORTED_UNITS_SETTING_KEY, parseStoredUnits } from "../src/features/content-import/importedContent";
import { parseKeyPoints, saveGeneratedKeyPoints } from "../src/features/workspace-beta/generatedKeyPoints";

const quote = "A triangle has three sides. A square has four equal sides. A hexagon has six sides.";
const passage = { title: "Geometry", page: 1, text: quote };
const points = ["Triangles have three sides.", "All four sides of a square have equal length.", "A hexagon has six sides."];
const goals = points.map((point) => ({ point, source: 1, quote }));

describe("generated key points", () => {
  it("accepts distinct concise points only with specific evidence", () => {
    expect(parseKeyPoints(JSON.stringify(goals), [passage])).toEqual(goals);
    for (const bad of [goals.slice(0, 2), [goals[0], goals[0], goals[2]],
      [{ ...goals[0], point: "Too short." }, ...goals.slice(1)],
      [{ ...goals[0], source: 2 }, ...goals.slice(1)], [{ ...goals[0], quote: "Unrelated text from somewhere else." }, ...goals.slice(1)]]) {
      expect(() => parseKeyPoints(JSON.stringify(bad), [passage])).toThrow();
    }
    expect(parseKeyPoints(JSON.stringify(goals.slice(0, 1)), [passage], true)).toEqual(goals.slice(0, 1));
    expect(parseKeyPoints("[]", [passage], true)).toEqual([]);
  });

  it("corrects a wrong existing excerpt id only with a unique verbatim match", () => {
    const second = { title: "Geometry", page: 2, text: "A rectangle has four angles. A pentagon has five sides." };
    const corrected = [{ ...goals[0], point: "A rectangle has four angles.", quote: "A rectangle has four angles." }, ...goals.slice(1)];
    expect(parseKeyPoints(JSON.stringify(corrected), [passage, second])[0]).toEqual({ ...corrected[0], source: 2 });
    expect(() => parseKeyPoints(JSON.stringify(corrected), [passage, second, { ...second, page: 3 }])).toThrow();
    expect(() => parseKeyPoints(JSON.stringify(corrected), [passage])).toThrow();
  });

  it("adds a new key points chapter without replacing a manual chapter", async () => {
    const db = new StudyDatabase(`generated-key-points-test-${Date.now()}`);
    const manual = { id: "manual-chapter", number: 31, title: "Manual", objectives: ["Review existing notes."], summary: [], keyTerms: [] };
    try {
      await db.settings.put({ key: IMPORTED_UNITS_SETTING_KEY, value: [manual] });
      await saveGeneratedKeyPoints("Geometry key points", points, db);
      const chapters = parseStoredUnits((await db.settings.get(IMPORTED_UNITS_SETTING_KEY))?.value);
      expect(chapters).toHaveLength(2);
      expect(chapters[0]).toEqual(manual);
      expect(chapters[1]).toMatchObject({ title: "Geometry key points", objectives: [], summary: points, keyTerms: [] });
      await expect(saveGeneratedKeyPoints("Invalid", [], db)).rejects.toThrow();
      expect((await db.settings.get(IMPORTED_UNITS_SETTING_KEY))?.value).toHaveLength(2);
    } finally { await db.delete(); }
  });
});
