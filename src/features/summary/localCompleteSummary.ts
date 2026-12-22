import type { LocalSummaryPart, LocalSummaryRequest } from "../../infrastructure/local-companion/localCompanionClient";
import { DEFAULT_SUMMARY_LIMITS, type PreparedSummaryJob, type SummaryProgress } from "./fullDocumentSummary";
import { parseGeneratedSummary, type SummaryDraft } from "./summaryService";
import { LocalCompanionError } from "../../infrastructure/local-companion/localCompanionClient";

const BATCH_PARTS = 6;
const CHUNK_CHARACTERS = 1000;
const INTERMEDIATE_CHARACTERS = 2600;
const COMBINE_CHARACTERS = 6000;
export const LOCAL_COMPLETE_SUMMARY_LIMITS = { ...DEFAULT_SUMMARY_LIMITS, maxChunkCharacters: CHUNK_CHARACTERS };

type SummaryValue = Pick<SummaryDraft, "summary" | "mainPoints">;
type Request = (request: LocalSummaryRequest) => Promise<string>;

function citationIds(value: SummaryValue): number[] {
  return [...new Set([value.summary, ...value.mainPoints].flatMap((text) =>
    [...text.matchAll(/\[S(\d+)\]/gu)].map((match) => Number(match[1]))))];
}

function grouped(parts: readonly LocalSummaryPart[], maxCharacters: number): LocalSummaryPart[][] {
  const groups: LocalSummaryPart[][] = [];
  let group: LocalSummaryPart[] = [], size = 0;
  for (const part of parts) {
    if (part.text.length > maxCharacters) throw new Error("A local summary part exceeds its input budget.");
    if (group.length && (group.length === BATCH_PARTS || size + part.text.length > maxCharacters)) {
      groups.push(group);
      group = []; size = 0;
    }
    group.push(part); size += part.text.length;
  }
  if (group.length) groups.push(group);
  return groups;
}

/** All original chunks are submitted once, in source order. No draft is returned until every group succeeds. */
export async function generateLocalCompleteSummary(
  job: PreparedSummaryJob,
  request: Request,
  onProgress: (progress: SummaryProgress) => void = () => undefined,
  signal?: AbortSignal,
): Promise<SummaryValue & Pick<SummaryDraft, "sources">> {
  if (!job.complete || !job.chunks.length) throw new Error("Complete readable coverage is required.");
  signal?.throwIfAborted();
  const sources = job.chunks.map((chunk, index) => ({
    id: `S${index + 1}`, title: chunk.documentTitle, location: `${chunk.section} · excerpt ${index + 1}`,
  }));
  const originalParts = job.chunks.map((chunk, index) => {
    if (!chunk.text.trim() || chunk.text.length > CHUNK_CHARACTERS) throw new Error("Invalid local summary chunk.");
    return { text: chunk.text, sourceIds: [index + 1], location: chunk.section.slice(0, 200) };
  });
  const extractGroups = grouped(originalParts, BATCH_PARTS * CHUNK_CHARACTERS);

  async function summarize(phase: "extract" | "combine", parts: LocalSummaryPart[], final: boolean): Promise<SummaryValue> {
    signal?.throwIfAborted();
    const ids = new Set(parts.flatMap((part) => part.sourceIds));
    const permitted = [...ids].map((id) => sources[id - 1]);
    const answer = await request({ phase, parts, final });
    signal?.throwIfAborted();
    let value: SummaryValue;
    try {
      if (answer.length > 12000) throw new Error("Local response exceeds its output budget.");
      value = parseGeneratedSummary(answer, permitted, new Set(permitted.map((source) => `[${source.id}]`)));
      if (value.mainPoints.length > (final ? 8 : 4)) throw new Error("Too many main points.");
    } catch (failure) {
      // The companion normally returns a specific citation error; retain the
      // parser's own diagnostic for a malformed response reaching the browser.
      const badReference = failure instanceof Error && failure.message.includes("source locations");
      throw new LocalCompanionError("Invalid local summary response.", false,
        badReference ? "sampled-summary-citations" : "sampled-summary-format");
    }
    if (!final && JSON.stringify(value).length > INTERMEDIATE_CHARACTERS) {
      throw new LocalCompanionError("Local intermediate summary exceeds its input budget.", false, "sampled-summary-format");
    }
    return value;
  }

  function intermediate(value: SummaryValue): LocalSummaryPart {
    return { text: JSON.stringify(value), sourceIds: citationIds(value) };
  }

  let level: SummaryValue[] = [];
  onProgress({ phase: "summarize", completed: 0, total: extractGroups.length });
  for (const [index, parts] of extractGroups.entries()) {
    level.push(await summarize("extract", parts, extractGroups.length === 1));
    onProgress({ phase: "summarize", completed: index + 1, total: extractGroups.length });
  }
  while (level.length > 1) {
    const groups = grouped(level.map(intermediate), COMBINE_CHARACTERS);
    // Each intermediate is at most 2600 characters, so two always fit within
    // 6000. A reduction with no progress is a contract error, never a fallback.
    if (groups.length >= level.length) throw new Error("The local summaries could not be combined within their input budget.");
    const requestCount = groups.filter((group) => group.length > 1).length;
    onProgress({ phase: "combine", completed: 0, total: requestCount });
    const next: SummaryValue[] = [];
    let completed = 0, offset = 0;
    for (const parts of groups) {
      signal?.throwIfAborted();
      if (parts.length === 1) {
        next.push(level[offset]);
      } else {
        next.push(await summarize("combine", parts, groups.length === 1));
        onProgress({ phase: "combine", completed: ++completed, total: requestCount });
      }
      offset += parts.length;
    }
    level = next;
  }
  signal?.throwIfAborted();
  const used = new Set(citationIds(level[0]));
  return { ...level[0], sources: sources.filter((source) => used.has(Number(source.id.slice(1)))) };
}
