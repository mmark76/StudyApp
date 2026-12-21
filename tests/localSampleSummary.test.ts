import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import type { SummaryChunk } from "../src/features/summary/fullDocumentSummary";
import { localSampleSummaryPrompt, makeLocalSummarySample, readLocalSampleSummary } from "../src/features/summary/localSampleSummary";

const chunks: SummaryChunk[] = Array.from({ length: 9 }, (_, i) => ({
  sourceId: "S1", documentId: "one", documentTitle: "source.pptx", page: i + 1,
  section: `slide ${i + 1}`, citation: `[S1, slide ${i + 1}]`, text: `Readable text of slide ${i + 1}`,
}));

describe("sampled Ollama quick summary", () => {
  it("samples up to five bounded excerpts and relabels their exact source references", () => {
    const { passages, sources } = makeLocalSummarySample(chunks);
    expect(passages.map((passage) => passage.page)).toEqual([1, 3, 5, 7, 9]);
    expect(passages[1].format).toBe("pptx");
    expect(sources.at(-1)).toEqual({ id: "S5", title: "source.pptx", location: "slide 9" });
    expect(() => makeLocalSummarySample([{ ...chunks[0], text: "x".repeat(1001) }])).toThrow();
    expect(localSampleSummaryPrompt("el")).toContain("Write in Greek");
  });

  it("rejects unknown and misleading citations", () => {
    const { sources } = makeLocalSummarySample(chunks);
    const valid = { summary: "Supported text [S1]", mainPoints: ["Source detail [S5]"] };
    expect(readLocalSampleSummary(JSON.stringify(valid), sources)).toEqual(valid);
    expect(() => readLocalSampleSummary(JSON.stringify({ ...valid, mainPoints: ["Unsupported [S9]"] }), sources)).toThrow();
    expect(() => readLocalSampleSummary(JSON.stringify({ ...valid, summary: "Wrong location [S1, p. 34]" }), sources)).toThrow();
  });
});
