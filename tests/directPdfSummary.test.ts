import { describe, expect, it } from "vitest";
import { parseDirectPdfSummary } from "../src/features/summary/directPdfSummary";

describe("direct PDF summary page validation", () => {
  it("accepts physical PDF page references", () => {
    const result = parseDirectPdfSummary(JSON.stringify({ summary: "First [S1, p. 1]", mainPoints: ["Last [S1, p. 2]"] }), "source.pdf", 2);
    expect(result.sources).toEqual([{ id: "S1", title: "source.pdf", location: "PDF pages 1–2" }]);
  });
  it.each(["[S1]", "[S1, p. 3]", "[S2, p. 1]", "[S1, p. 0]", "no citation"])("rejects %s", citation => {
    expect(() => parseDirectPdfSummary(JSON.stringify({ summary: "First [S1, p. 1]", mainPoints: [citation] }), "source.pdf", 2))
      .toThrow(expect.objectContaining({ code: "pdf-summary-citations" }));
  });
  it("formats explicit page arrays without misreading academic brackets as StudyApp references", () => {
    const result = parseDirectPdfSummary(JSON.stringify({
      summary: [{ text: "First [2026]", pages: [1, 2, 1] }, { text: "Second paragraph", pages: [2] }],
      mainPoints: [{ text: "Key finding [1]", pages: [2] }],
    }), "source.pdf", 2);
    expect(result.summary).toBe("First [2026] [S1, p. 1] [S1, p. 2]\n\nSecond paragraph [S1, p. 2]");
    expect(result.mainPoints).toEqual(["Key finding [1] [S1, p. 2]"]);
  });
  it.each([undefined, null, [], [0], [3], [-1], [1.5], ["1"], [true], ["1–2"]].map(pages => ({ pages })))(
    "rejects missing or invalid explicit page arrays (%j)", ({ pages }) => {
      const answer = JSON.stringify({ summary: [{ text: "Evidence", pages: [1] }], mainPoints: [{ text: "Claim", pages }] });
      expect(() => parseDirectPdfSummary(answer, "source.pdf", 2))
        .toThrow(expect.objectContaining({ code: "pdf-summary-citations" }));
    });
  it("rejects embedded conflicting source markers and sections without pages", () => {
    for (const section of [{ text: "Evidence [S2, p. 1]", pages: [1] }, { text: "Uncited paragraph" }]) {
      expect(() => parseDirectPdfSummary(JSON.stringify({
        summary: [section], mainPoints: [{ text: "Valid", pages: [1] }],
      }), "source.pdf", 2)).toThrow(expect.objectContaining({ code: "pdf-summary-citations" }));
    }
  });
  it("accepts a single-page PDF and fenced JSON", () => {
    const answer = JSON.stringify({ summary: [{ text: "Evidence", pages: [1] }], mainPoints: [{ text: "Point", pages: [1] }] });
    expect(parseDirectPdfSummary("```json\n" + answer + "\n```", "source.pdf", 1).summary).toBe("Evidence [S1, p. 1]");
  });
  it("rejects malformed or incomplete response", () => {
    expect(() => parseDirectPdfSummary("not json", "source.pdf", 2)).toThrow(expect.objectContaining({ code: "pdf-summary-format" }));
  });
});
