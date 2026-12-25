import { beforeEach, describe, expect, it } from "vitest";
import "fake-indexeddb/auto";
import { StudyDatabase } from "../src/infrastructure/database/studyDatabase";
import { formatSummary, parseGeneratedSummary, saveSummary } from "../src/features/summary/summaryService";

const sources = [{ id: "S1", title: "Introduction", location: "chapter summary" }];

describe("Summary and Main Points", () => {
  let database: StudyDatabase;
  beforeEach(() => { database = new StudyDatabase(`summary-test-${crypto.randomUUID()}`); });

  it("rejects malformed or uncited AI output", () => {
    expect(() => parseGeneratedSummary("not json", sources)).toThrow();
    expect(() => parseGeneratedSummary('{"summary":"Unsupported [S2]","mainPoints":["Point [S2]"]}', sources)).toThrow();
    expect(() => parseGeneratedSummary('{"summary":"Claim [S1]","mainPoints":["Point without citation"]}', sources)).toThrow();
    expect(parseGeneratedSummary('{"summary":"Claim [S1]","mainPoints":["Point [S1]"]}', sources).mainPoints).toEqual(["Point [S1]"]);
  });

  it("labels one-source extraction by known provenance but never assigns an invented source to a combination", () => {
    const allowed = new Set(["[S1, p. 10]"]);
    const single = JSON.stringify({ summary: "Theory in interval [0, 1] [12]", mainPoints: ["A definition"] });
    expect(parseGeneratedSummary(single, sources, allowed, true)).toEqual({
      summary: "Theory in interval [0, 1] [12] [S1, p. 10]", mainPoints: ["A definition [S1, p. 10]"],
    });
    expect(() => parseGeneratedSummary(single, sources, allowed)).toThrow();
    expect(() => parseGeneratedSummary(JSON.stringify({summary:"Wrong [S1, p. 9]",mainPoints:["Point"]}), sources, allowed, true)).toThrow();
    expect(() => parseGeneratedSummary(single, sources, new Set(["[S1, p. 10]", "[S1, p. 11]"]), true)).toThrow();
    const combined = JSON.stringify({ summary: { text: "Concept [0, 1]", sourceIds: [2, 1] },
      mainPoints: [{ text: "Point", sourceIds: [2] }] });
    const combinedAllowed = new Set(["[S1, p. 10]", "[S1, p. 11]"]);
    expect(parseGeneratedSummary(combined, sources, combinedAllowed)).toEqual({ summary:"Concept [0, 1] [S1, p. 11] [S1, p. 10]", mainPoints:["Point [S1, p. 11]"] });
    for (const id of [0, 3, "1", true]) expect(() => parseGeneratedSummary(JSON.stringify({
      summary: {text:"Concept",sourceIds:[id]}, mainPoints:[{text:"Point",sourceIds:[1]}],
    }), sources, combinedAllowed)).toThrow();
  });

  it("saves only an explicit validated summary in the existing local file store", async () => {
    const draft = { title: "Introduction", summary: "A short overview [S1]", mainPoints: ["Main concept [S1]"], sources };
    expect(formatSummary(draft)).toContain("[S1] Introduction — chapter summary");
    const saved = await saveSummary(draft, database);
    expect(saved.materialType).toBe("summary");
    expect((await database.studyFiles.get(saved.id))?.data.size).toBeGreaterThan(0);
    expect((await database.studyFiles.get(saved.id))?.fileName).toMatch(/\.txt$/u);
    await expect(saveSummary({ ...draft, mainPoints: [] }, database)).rejects.toThrow();
    expect(await database.studyFiles.count()).toBe(1);
    await database.delete();
  });
});
