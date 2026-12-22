import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import type { LocalSummaryRequest } from "../src/infrastructure/local-companion/localCompanionClient";
import type { PreparedSummaryJob, SummaryProgress } from "../src/features/summary/fullDocumentSummary";
import { generateLocalCompleteSummary } from "../src/features/summary/localCompleteSummary";

function job(count: number): PreparedSummaryJob {
  return {
    complete: true, bytes: 1000, coverage: [], sources: [],
    chunks: Array.from({ length: count }, (_, index) => ({
      sourceId: "S1", documentId: "synthetic", documentTitle: "synthetic.pdf",
      page: index + 1, section: `page ${index + 1}`, citation: `[S1, p. ${index + 1}]`,
      text: `Original chunk ${index + 1} — distinct synthetic study content.`,
    })),
  };
}

function answer(request: LocalSummaryRequest) {
  const ids = [...new Set(request.parts.flatMap((part) => part.sourceIds))];
  return JSON.stringify({ summary: `Details [S${ids[0]}] [S${ids.at(-1)}]`,
    mainPoints: [`Point [S${ids[0]}]`] });
}

describe("complete local summary", () => {
  it("processes all 104 original chunks exactly once, batches and reduces preserving real first/last IDs", async () => {
    const source = job(104), requests: LocalSummaryRequest[] = [], progress: SummaryProgress[] = [];
    const result = await generateLocalCompleteSummary(source, async (request) => {
      requests.push(request);
      return answer(request);
    }, (next) => progress.push(next));
    const extract = requests.filter((request) => request.phase === "extract");
    const combine = requests.filter((request) => request.phase === "combine");
    expect(extract).toHaveLength(18);
    expect(extract.flatMap((request) => request.parts.map((part) => part.text))).toEqual(source.chunks.map((chunk) => chunk.text));
    expect(extract.flatMap((request) => request.parts.flatMap((part) => part.sourceIds))).toEqual(Array.from({ length: 104 }, (_, i) => i + 1));
    expect(combine.length).toBeGreaterThan(0);
    expect(requests.every(({ parts }) => parts.length <= 6 && parts.reduce((sum, part) => sum + part.text.length, 0) <= 6000)).toBe(true);
    expect(requests.filter(({ final }) => final)).toHaveLength(1);
    expect(requests.at(-1)?.final).toBe(true);
    expect(result.summary).toContain("[S1]");
    expect(result.summary).toContain("[S104]");
    expect(result.sources.map(({ id, location }) => ({ id, location }))).toEqual([
      { id: "S1", location: "page 1 · excerpt 1" }, { id: "S104", location: "page 104 · excerpt 104" },
    ]);
    expect(progress.filter(({ phase }) => phase === "summarize").at(-1)).toEqual({ phase: "summarize", completed: 18, total: 18 });
    expect(progress.at(-1)?.phase).toBe("combine");
  });

  it("rejects a known document ID that was not provided to the current batch", async () => {
    let calls = 0;
    await expect(generateLocalCompleteSummary(job(8), async () => {
      calls += 1;
      return JSON.stringify({ summary: "Claim [S8]", mainPoints: ["Point [S8]"] });
    })).rejects.toMatchObject({ code: "sampled-summary-citations" });
    expect(calls).toBe(1);
  });

  it("does not allow combination to revive references omitted from intermediate drafts", async () => {
    const requests: LocalSummaryRequest[] = [];
    await expect(generateLocalCompleteSummary(job(8), async (request) => {
      requests.push(request);
      return request.phase === "combine"
        ? JSON.stringify({ summary: "Unsupported [S2]", mainPoints: ["Unsupported [S2]"] })
        : answer(request);
    })).rejects.toMatchObject({ code: "sampled-summary-citations" });
    expect(requests).toHaveLength(3);
    expect(requests[2].parts.flatMap((part) => part.sourceIds)).not.toContain(2);
  });

  it("stops scheduling on cancellation or any failed batch, without partial results", async () => {
    const controller = new AbortController();
    let calls = 0;
    await expect(generateLocalCompleteSummary(job(104), async (request) => {
      calls += 1;
      controller.abort();
      return answer(request);
    }, undefined, controller.signal)).rejects.toMatchObject({ name: "AbortError" });
    expect(calls).toBe(1);
    calls = 0;
    await expect(generateLocalCompleteSummary(job(104), async (request) => {
      if (++calls === 2) throw new Error("local model failed");
      return answer(request);
    })).rejects.toThrow("local model failed");
    expect(calls).toBe(2);
  });
});
