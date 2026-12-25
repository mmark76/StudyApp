import { describe, expect, it, vi } from "vitest";
import { prepareFullStudyMaterial, supportedStudyFiles, processStudyBatches, mergeCitedRows, parseCitedBatchRows } from "../src/features/workspace-beta/completeStudyMaterial";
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

  it("covers every selected text file in order and disambiguates identical names", async () => {
    const first = "First document content. ".repeat(120);
    const second = "Second document final distinctive passage.";
    const files = [new File([first], "same.txt", { type: "text/plain" }), new File([second], "same.txt", { type: "text/plain" })];
    const material = await prepareFullStudyMaterial(files, new AbortController().signal);
    expect(material.sections).toBe(2);
    expect(material.passages.filter(p => p.title === "(1) same.txt").map(p => p.text).join("")).toBe(first);
    expect(material.passages.at(-1)).toEqual({ title: "(2) same.txt", page: 1, text: second, format: "txt" });
    await expect(prepareFullStudyMaterial([...files, new File(["  "], "empty.txt")], new AbortController().signal)).rejects.toThrow();
  });

  it("does not cap course material at eight files", async () => {
    const files = Array.from({length: 12}, (_, index) => new File(["Document " + index], "file-" + index + ".txt"));
    expect(supportedStudyFiles(files)).toBe(true);
    expect((await prepareFullStudyMaterial(files, new AbortController().signal)).passages.map(p => p.title)).toEqual(files.map(f => f.name));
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
