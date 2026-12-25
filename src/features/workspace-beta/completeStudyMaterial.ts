import type { LocalDocumentFormat, LocalPdfExcerpt } from "../../infrastructure/local-companion/localCompanionClient";
import { DEFAULT_SUMMARY_LIMITS, prepareCompleteSummary } from "../summary/fullDocumentSummary";
import { MAX_STUDY_PDF_BYTES } from "./studyFileLimits";

export type StudyMaterialProgress = { phase: "extract" | "batch"; completed: number; total: number };
export type CompleteStudyMaterial = { passages: LocalPdfExcerpt[]; sections: number };


function formatOf(name: string): LocalDocumentFormat | undefined {
  const ext = name.split(".").pop()?.toLowerCase();
  if (ext === "docx" || ext === "pptx" || ext === "txt") return ext;
  if (ext === "md") return "markdown";
  return undefined;
}

/** All readable sections are partitioned once; no relevance selection or fixed sample. */
export async function prepareFullStudyMaterial(file: File, signal: AbortSignal, progress: (value: StudyMaterialProgress) => void = () => undefined): Promise<CompleteStudyMaterial> {
  const limits = { ...DEFAULT_SUMMARY_LIMITS, maxFileBytes: MAX_STUDY_PDF_BYTES, maxJobBytes: MAX_STUDY_PDF_BYTES, maxChunkCharacters: 1000 };
  const title = file.name.trim().slice(0, 240);
  progress({ phase: "extract", completed: 0, total: 0 });
  const result = await prepareCompleteSummary([{ kind: "file", file: {
    id: "full-study-source", title, fileName: file.name, size: file.size, data: file, mimeType: file.type || undefined, createdAt: "",
  } }], value => { if (value.phase === "extract") progress({ phase: "extract", completed: value.completed, total: value.total }); }, limits, signal);
  signal.throwIfAborted();
  if (!result.complete) throw new Error("Some source sections could not be read. Use OCR if needed; no partial draft was generated.");
  const format = formatOf(file.name);
  return { sections: result.coverage.length, passages: result.chunks.map(chunk => ({
    title, page: chunk.page, text: chunk.text, ...(format ? { format } : {}),
  })) };
}

export const studyBatchCount = (passages: readonly LocalPdfExcerpt[], batchSize: number) => Math.ceil(passages.length / batchSize);

/** Request sizes remain bounded; each original excerpt is processed, including the last batch. */
export async function processStudyBatches<T>(
  passages: readonly LocalPdfExcerpt[], batchSize: number, signal: AbortSignal,
  request: (batch: LocalPdfExcerpt[]) => Promise<string>,
  parse: (raw: string, batch: LocalPdfExcerpt[]) => T,
  merge: (value: T, offset: number) => void,
  progress: (value: StudyMaterialProgress) => void = () => undefined,
): Promise<void> {
  if (!passages.length || !Number.isSafeInteger(batchSize) || batchSize < 1) throw new Error("No readable material.");
  const total = studyBatchCount(passages, batchSize);
  progress({ phase: "batch", completed: 0, total });
  for (let offset = 0; offset < passages.length; offset += batchSize) {
    signal.throwIfAborted();
    const batch = passages.slice(offset, offset + batchSize);
    const raw = await request(batch);
    signal.throwIfAborted();
    const result = parse(raw, batch);
    merge(result, offset);
    progress({ phase: "batch", completed: Math.ceil((offset + batch.length) / batchSize), total });
  }
}

export function mergeCitedRows<T extends { source: number }>(target: T[], rows: readonly T[], offset: number, key: (entry: T) => string, seen: Set<string>) {
  for (const row of rows) {
    const normalized = key(row).normalize("NFKC").toLowerCase().replace(/[\p{P}\p{S}]+$/gu, "").trim();
    if (seen.has(normalized)) continue;
    seen.add(normalized);
    target.push({ ...row, source: row.source + offset });
  }
}

/** One hallucinated evidence quote must not erase the other validated items.
 * A wholly invalid, nonempty reply remains a failed batch, not a successful empty one.
 * Callers disclose the number of rejected candidates and never save them.
 */
export function parseCitedBatchRows<T>(
  raw: string, passages: readonly LocalPdfExcerpt[],
  parse: (raw: string, passages: readonly LocalPdfExcerpt[], allowPartial: boolean) => T[],
  maximum: number,
): { rows: T[]; rejected: number } {
  const values: unknown = JSON.parse(raw.trim().replace(/^```(?:json)?\s*/iu, "").replace(/\s*```$/u, ""));
  if (!Array.isArray(values) || values.length > maximum || raw.length > 12_000) throw new Error("Invalid batch format.");
  const rows: T[] = [];
  let rejected = 0;
  for (const value of values) {
    try {
      const validated = parse(JSON.stringify([value]), passages, true);
      if (validated.length !== 1) throw new Error("Invalid row.");
      rows.push(validated[0]);
    } catch { rejected++; }
  }
  if (rejected && !rows.length) throw new Error("No returned items have valid evidence.");
  return { rows, rejected };
}
