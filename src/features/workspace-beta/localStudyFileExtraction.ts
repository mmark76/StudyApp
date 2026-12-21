import { extractPdfChunks, splitPageIntoChunks, tokenizeStudyText, type PdfChunk } from "../assistant/localPdfRag";
import { validateLocalStudyFile } from "../study-materials/localFilePolicy";
import type { LocalDocumentFormat } from "../../infrastructure/local-companion/localCompanionClient";
import { extractOfficeTextParts } from "./officeTextExtraction";

export const LOCAL_STUDY_FILE_ACCEPT = ".pdf,.docx,.pptx,.txt,.md";
export const isLocalStudyFileName = (name: string) => /\.(pdf|docx|pptx|txt|md)$/i.test(name);
export type LocalStudyChunk = PdfChunk & { format?: LocalDocumentFormat };
const MAX_CHUNKS = 320;
const CHUNK_SIZE = 1000;

export async function extractLocalStudyChunks(files: readonly File[], options: {
  overlap: number;
  signal: AbortSignal;
  cleanPage: (text: string) => string;
}): Promise<LocalStudyChunk[]> {
  const chunks: LocalStudyChunk[] = [];
  for (const [index, file] of files.entries()) {
    options.signal.throwIfAborted();
    if (!isLocalStudyFileName(file.name)) throw new Error("Unsupported study file.");
    const { format, canonicalMimeType, fileKind } = await validateLocalStudyFile(file);
    const remaining = MAX_CHUNKS - chunks.length;
    if (remaining <= 0) throw new Error("The selection contains too much text for this search.");
    if (format === "pdf") {
      const pdf = await extractPdfChunks([{
        id: String(index), title: file.name, fileName: file.name, size: file.size, data: file,
        mimeType: canonicalMimeType, fileKind, createdAt: "",
      }], { ...options, chunkSize: CHUNK_SIZE, maxChunks: remaining });
      if (!pdf.length) throw new Error(`${file.name} contains no readable text. Scans need OCR.`);
      chunks.push(...pdf.map((chunk, offset) => ({ ...chunk, sourceId: `S${chunks.length + offset + 1}` })));
      continue;
    }
    if (format !== "docx" && format !== "pptx" && format !== "txt" && format !== "markdown") {
      throw new Error("Unsupported study file.");
    }
    const parts = format === "docx" || format === "pptx"
      ? await extractOfficeTextParts(file, format, { complete: true, bounded: true })
      : [{ part: 1, text: new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer()) }];
    const first = chunks.length;
    for (const part of parts) {
      options.signal.throwIfAborted();
      const normalized = part.text.replace(/\s+/g, " ").trim();
      if (normalized.length > (MAX_CHUNKS - chunks.length) * CHUNK_SIZE) {
        throw new Error("The selection contains too much text for this search.");
      }
      for (const text of splitPageIntoChunks(normalized, CHUNK_SIZE, options.overlap)) {
        if (chunks.length >= MAX_CHUNKS) throw new Error("The selection contains too much text for this search.");
        chunks.push({ sourceId: `S${chunks.length + 1}`, documentId: String(index), documentTitle: file.name,
          page: part.part, text, terms: tokenizeStudyText(text), format });
      }
    }
    if (chunks.length === first) throw new Error(`${file.name} contains no readable text.`);
  }
  return chunks;
}
