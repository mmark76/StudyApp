import type { LocalDocumentFormat, LocalPdfExcerpt } from "../../infrastructure/local-companion/localCompanionClient";
import { DEFAULT_SUMMARY_LIMITS, prepareCompleteSummary, type SummaryProgress } from "../summary/fullDocumentSummary";
import { MAX_STUDY_PDF_BYTES } from "./localStudyPdfs";
import { FLASHCARD_EXCERPT_LIMIT, MAX_LOCAL_FLASHCARD_CHUNKS, readAiFlashcardDrafts, type AiFlashcardDraft } from "./localAiFlashcards";

export type FlashcardCoverage = { sections: number; chunks: number; batches: number; emptyBatches: number; duplicates: number };
export type CompleteFlashcardDraft = { cards: AiFlashcardDraft[]; passages: LocalPdfExcerpt[]; coverage: FlashcardCoverage };
export type FlashcardProgress = { phase: "extract" | "batch"; completed: number; total: number };

export class LocalFlashcardCoverageError extends Error {
  readonly reason: "incomplete" | "too-large" | "no-cards";
  constructor(reason: "incomplete" | "too-large" | "no-cards") { super(reason); this.reason = reason; }
}

const limits = { ...DEFAULT_SUMMARY_LIMITS, maxFileBytes: MAX_STUDY_PDF_BYTES,
  maxJobBytes: MAX_STUDY_PDF_BYTES, maxChunkCharacters: 1000 };

function documentFormat(name: string): LocalDocumentFormat | undefined {
  const extension = name.split(".").pop()?.toLowerCase();
  if (extension === "docx" || extension === "pptx" || extension === "txt") return extension;
  if (extension === "md") return "markdown";
  return undefined;
}

/** All readable, complete source chunks go to the local model in source order. */
export async function generateLocalCompleteFlashcards(
  file: File,
  request: (passages: LocalPdfExcerpt[]) => Promise<string>,
  onProgress: (progress: FlashcardProgress) => void,
  signal: AbortSignal,
): Promise<CompleteFlashcardDraft> {
  const title = file.name.slice(0, 240);
  const onExtract = (progress: SummaryProgress) => {
    if (progress.phase === "extract") onProgress({ phase: "extract", completed: progress.completed, total: progress.total });
  };
  onProgress({ phase: "extract", completed: 0, total: 0 });
  const job = await prepareCompleteSummary([{ kind: "file", file: {
    id: "workspace-flashcard-source", title, fileName: file.name, data: file,
    size: file.size, mimeType: file.type || undefined, createdAt: "",
  } }], onExtract, limits, signal);
  signal.throwIfAborted();
  if (!job.complete) throw new LocalFlashcardCoverageError("incomplete");
  if (job.chunks.length > MAX_LOCAL_FLASHCARD_CHUNKS) throw new LocalFlashcardCoverageError("too-large");
  const format = documentFormat(file.name);
  const passages: LocalPdfExcerpt[] = job.chunks.map(chunk => ({ title, page: chunk.page, text: chunk.text,
    ...(format ? { format } : {}) }));
  const total = Math.ceil(passages.length / FLASHCARD_EXCERPT_LIMIT);
  const cards: AiFlashcardDraft[] = [];
  const seen = new Set<string>();
  let emptyBatches = 0, duplicates = 0;
  onProgress({ phase: "batch", completed: 0, total });
  for (let index = 0; index < total; index++) {
    signal.throwIfAborted();
    const offset = index * FLASHCARD_EXCERPT_LIMIT;
    const batch = passages.slice(offset, offset + FLASHCARD_EXCERPT_LIMIT);
    const raw = await request(batch);
    signal.throwIfAborted();
    const reviewed = readAiFlashcardDrafts(raw, batch, true);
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
  if (!cards.length) throw new LocalFlashcardCoverageError("no-cards");
  return { cards, passages, coverage: { sections: job.coverage.length, chunks: passages.length, batches: total, emptyBatches, duplicates } };
}
