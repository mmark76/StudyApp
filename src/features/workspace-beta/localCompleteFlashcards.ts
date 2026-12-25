import { LocalCompanionError, type LocalDocumentFormat, type LocalPdfExcerpt } from "../../infrastructure/local-companion/localCompanionClient";
import { DEFAULT_SUMMARY_LIMITS, prepareCompleteSummary, type SummaryProgress } from "../summary/fullDocumentSummary";
import { MAX_STUDY_PDF_BYTES } from "./localStudyPdfs";
import { studySummaryInputs } from "./completeStudyMaterial";
import { FLASHCARD_EXCERPT_LIMIT, readAiFlashcardBatch, FlashcardDraftError, type AiFlashcardDraft } from "./localAiFlashcards";

export type FlashcardCoverage = { sections: number; skippedPages?: number; chunks: number; batches: number; emptyBatches: number; duplicates: number; rejected: number };
export type CompleteFlashcardDraft = { cards: AiFlashcardDraft[]; passages: LocalPdfExcerpt[]; coverage: FlashcardCoverage };
export type FlashcardProgress = { phase: "extract" | "batch"; completed: number; total: number; retrying?: boolean };

export class LocalFlashcardCoverageError extends Error {
  readonly reason: "incomplete" | "too-large" | "no-cards";
  constructor(reason: "incomplete" | "too-large" | "no-cards", readonly batches = 0, readonly elapsedSeconds = 0) { super(reason); this.reason = reason; }
}

export class LocalFlashcardBatchError extends Error {
  constructor(
    readonly reason: "timeout" | "format" | "unsupported" | "request" | "extraction",
    readonly batch: number,
    readonly total: number,
    readonly elapsedSeconds: number,
  ) { super(reason); }
}

function requestFailure(failure: unknown): LocalFlashcardBatchError["reason"] {
  // Match only the fixed local companion timeout messages, never expose the upstream error.
  if (failure instanceof LocalCompanionError) {
    if (failure.code === "local-model-timeout" ||
      /^(?:The local model did not respond within the allotted 15 minutes\.|Ollama \([^\r\n]*\) did not finish in 15 minutes\.)/u.test(failure.message)) return "timeout";
    if (failure.message === "The model returned no answer." || failure.message === "Ollama did not return a usable reply." || failure.message === "Ollama returned no final answer. Try rephrasing the question or choosing another model.") return "format";
  }
  return "request";
}

const limits = { ...DEFAULT_SUMMARY_LIMITS, maxFileBytes: MAX_STUDY_PDF_BYTES,
  maxJobBytes: MAX_STUDY_PDF_BYTES, rangeReadPdfs: true, allowTextlessPdfPages: true, maxChunkCharacters: 1000 };

function documentFormat(name: string): LocalDocumentFormat | undefined {
  const extension = name.split(".").pop()?.toLowerCase();
  if (extension === "docx" || extension === "pptx" || extension === "txt") return extension;
  if (extension === "md") return "markdown";
  return undefined;
}

/** All readable, complete source chunks go to a model in source order. */
export function generateLocalCompleteFlashcards(
  file: File | readonly File[], request: (passages: LocalPdfExcerpt[], retry?: boolean) => Promise<string>,
  onProgress: (progress: FlashcardProgress) => void, signal: AbortSignal,
): Promise<CompleteFlashcardDraft>;
export function generateLocalCompleteFlashcards(
  file: File | readonly File[], request: (passages: LocalPdfExcerpt[], retry?: boolean) => Promise<string>,
  onProgress: (progress: FlashcardProgress) => void, signal: AbortSignal,
  confirm: (passages: LocalPdfExcerpt[], sections: number, batches: number, skippedPages: number) => boolean,
): Promise<CompleteFlashcardDraft | null>;

export async function generateLocalCompleteFlashcards(
  file: File | readonly File[],
  request: (passages: LocalPdfExcerpt[], retry?: boolean) => Promise<string>,
  onProgress: (progress: FlashcardProgress) => void,
  signal: AbortSignal,
  confirm?: (passages: LocalPdfExcerpt[], sections: number, batches: number, skippedPages: number) => boolean,
): Promise<CompleteFlashcardDraft | null> {
  const started = Date.now();
  const elapsed = () => Math.floor((Date.now() - started) / 1000);
  const files = file instanceof File ? [file] : file;
  const onExtract = (progress: SummaryProgress) => {
    if (progress.phase === "extract") onProgress({ phase: "extract", completed: progress.completed, total: progress.total });
  };
  onProgress({ phase: "extract", completed: 0, total: 0 });
  const job = await prepareCompleteSummary(studySummaryInputs(files), onExtract, limits, signal).catch(() => {
    signal.throwIfAborted();
    throw new LocalFlashcardBatchError("extraction", 0, 0, elapsed());
  });
  signal.throwIfAborted();
  if (!job.complete) throw new LocalFlashcardCoverageError("incomplete");
  const formats = new Map(files.map((item, index) => [`S${index + 1}`, documentFormat(item.name)]));
  const passages: LocalPdfExcerpt[] = job.chunks.map(chunk => {
    const format = formats.get(chunk.sourceId);
    return { title: chunk.documentTitle, page: chunk.page, text: chunk.text, ...(format ? { format } : {}) };
  });
  const total = Math.ceil(passages.length / FLASHCARD_EXCERPT_LIMIT);
  const sections = job.coverage.filter(c => c.status === "readable").length;
  const skippedPages = job.coverage.filter(c => c.status === "no-text").length;
  if (confirm && !confirm(passages, sections, total, skippedPages)) return null;
  signal.throwIfAborted();
  const cards: AiFlashcardDraft[] = [];
  const seen = new Set<string>();
  let emptyBatches = 0, duplicates = 0, rejected = 0;
  onProgress({ phase: "batch", completed: 0, total });
  for (let index = 0; index < total; index++) {
    signal.throwIfAborted();
    const offset = index * FLASHCARD_EXCERPT_LIMIT;
    const batch = passages.slice(offset, offset + FLASHCARD_EXCERPT_LIMIT);
    let reviewed: AiFlashcardDraft[] = [];
    // One corrective attempt for invalid output, not a retry of an unavailable or timed-out model.
    for (let attempt = 0; attempt < 2; attempt++) {
      signal.throwIfAborted();
      try {
        const raw = await request(batch, attempt === 1);
        signal.throwIfAborted();
        const result = readAiFlashcardBatch(raw, batch);
        reviewed = result.cards;
        rejected += result.rejected;
        break;
      } catch (failure) {
        signal.throwIfAborted();
        const reason = failure instanceof FlashcardDraftError ? failure.reason : requestFailure(failure);
        if (!confirm && attempt === 0 && (reason === "format" || reason === "unsupported")) {
          onProgress({ phase: "batch", completed: index, total, retrying: true });
          continue;
        }
        throw new LocalFlashcardBatchError(reason, index + 1, total, elapsed());
      }
    }
    if (!reviewed.length) emptyBatches++;
    for (const card of reviewed) {
      const key = card.question.normalize("NFC").toLowerCase();
      if (seen.has(key)) { duplicates++; continue; }
      seen.add(key);
      // The model's 1-based reference is local to this batch.
      cards.push({ ...card, source: card.source + offset });
    }
    onProgress({ phase: "batch", completed: index + 1, total });
  }
  signal.throwIfAborted();
  if (!cards.length) throw new LocalFlashcardCoverageError("no-cards", total, elapsed());
  return { cards, passages, coverage: { sections, ...(skippedPages ? { skippedPages } : {}), chunks: passages.length, batches: total, emptyBatches, duplicates, rejected } };
}
