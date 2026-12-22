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
  it("rejects malformed or incomplete response", () => {
    expect(() => parseDirectPdfSummary("not json", "source.pdf", 2)).toThrow(expect.objectContaining({ code: "pdf-summary-format" }));
  });
});
