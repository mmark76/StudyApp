import { describe, expect, it, vi } from "vitest";
import { prepareFullStudyMaterial, processStudyBatches, mergeCitedRows, parseCitedBatchRows } from "../src/features/workspace-beta/completeStudyMaterial";
import { parseImportantTerms, type ImportantTermDraft } from "../src/features/workspace-beta/generatedImportantTerms";

describe("complete source material batches", () => {
  it("partitions input beyond the old 320-chunk cap and preserves the final chunk", async () => {
    const source = "a".repeat(320_000) + "Unique last section of the document.";
    const material = await prepareFullStudyMaterial(new File([source], "source.txt", { type: "text/plain" }), new AbortController().signal);
    expect(material.passages.map(p => p.text).join("")).toBe(source);
    expect(material.passages).toHaveLength(321);
    const received: string[] = [];
    await processStudyBatches(material.passages, 3, new AbortController().signal, async batch => {
      received.push(...batch.map(p => p.text));
      return "[]";
    }, () => [], () => undefined);
    expect(received.join("")).toBe(source);
  });

  it("retains verified rows and reports invalid evidence, never inventing a reference", () => {
    const text = "A synthetic source contains a clear definition of this concept.";
    const passages = [{ title: "Test", page: 1, text }];
    const valid = { term: "Concept", definition: "A distinct definition from the source.", source: 1, quote: text };
    const invalid = { ...valid, term: "Unsupported", quote: "Nonexistent evidence fabricated by the model." };
    const result = parseCitedBatchRows(JSON.stringify([valid, invalid]), passages, parseImportantTerms, 6);
    expect(result).toEqual({ rows: [valid], rejected: 1 });
    expect(() => parseCitedBatchRows(JSON.stringify([invalid]), passages, parseImportantTerms, 6)).toThrow();
    expect(parseCitedBatchRows("[]", passages, parseImportantTerms, 6)).toEqual({ rows: [], rejected: 0 });
    const combined: ImportantTermDraft[] = [];
    const seen = new Set<string>();
    mergeCitedRows(combined, result.rows, 9, item => item.term, seen);
    mergeCitedRows(combined, result.rows, 12, item => item.term, seen);
    expect(combined).toEqual([{ ...valid, source: 10 }]);
  });

  it("does not start any later batches after cancellation", async () => {
    const controller = new AbortController();
    const passages = Array.from({ length: 10 }, (_, i) => ({ title: "Test", page: i + 1, text: "Source page " + i }));
    const request = vi.fn(async () => { controller.abort(); return "[]"; });
    const merge = vi.fn();
    await expect(processStudyBatches(passages, 3, controller.signal, request, () => [], merge)).rejects.toMatchObject({ name: "AbortError" });
    expect(request).toHaveBeenCalledTimes(1);
    expect(merge).not.toHaveBeenCalled();
  });
});
