import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { StudyDatabase } from "../src/infrastructure/database/studyDatabase";
import { IMPORTED_UNITS_SETTING_KEY, parseStoredUnits } from "../src/features/content-import/importedContent";
import { parseLearningGoals, saveGeneratedLearningGoals } from "../src/features/workspace-beta/generatedLearningGoals";

const quote = "Mitochondria produce most ATP in many eukaryotic cells.";
const passage = { title: "Biology", page: 1, text: quote };
const objectives = ["Explain the role of mitochondria in ATP production.", "Identify the organelles that produce most ATP in eukaryotic cells.",
  "Describe ATP production in many eukaryotic cells."];
const goals = objectives.map((objective) => ({ objective, source: 1, quote }));

describe("generated learning goals", () => {
  it("accepts measurable objectives only with specific evidence", () => {
    expect(parseLearningGoals(JSON.stringify(goals), [passage])).toEqual(goals);
    for (const bad of [goals.slice(0, 2), [goals[0], goals[0], goals[2]],
      [{ ...goals[0], objective: "Understand ATP production deeply." }, ...goals.slice(1)],
      [{ ...goals[0], source: 2 }, ...goals.slice(1)], [{ ...goals[0], quote: "Unrelated text from somewhere else." }, ...goals.slice(1)]]) {
      expect(() => parseLearningGoals(JSON.stringify(bad), [passage])).toThrow();
    }
    expect(parseLearningGoals(JSON.stringify(goals.slice(0, 1)), [passage], true)).toEqual(goals.slice(0, 1));
    expect(parseLearningGoals("[]", [passage], true)).toEqual([]);
  });

  it("adds a new objectives chapter without replacing a manual chapter", async () => {
    const db = new StudyDatabase(`generated-goals-test-${Date.now()}`);
    const manual = { id: "manual-chapter", number: 31, title: "Manual", objectives: ["Review existing notes."], summary: [], keyTerms: [] };
    try {
      await db.settings.put({ key: IMPORTED_UNITS_SETTING_KEY, value: [manual] });
      await saveGeneratedLearningGoals("Biology goals", objectives, db);
      const chapters = parseStoredUnits((await db.settings.get(IMPORTED_UNITS_SETTING_KEY))?.value);
      expect(chapters).toHaveLength(2);
      expect(chapters[0]).toEqual(manual);
      expect(chapters[1]).toMatchObject({ title: "Biology goals", objectives, summary: [], keyTerms: [] });
      await expect(saveGeneratedLearningGoals("Invalid", [], db)).rejects.toThrow();
      expect((await db.settings.get(IMPORTED_UNITS_SETTING_KEY))?.value).toHaveLength(2);
    } finally { await db.delete(); }
  });
});
