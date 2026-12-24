import { getLocalPdfEmbeddings, type LocalPdfExcerpt, type LocalRunner } from "../../infrastructure/local-companion/localCompanionClient";
import { extractLocalStudyChunks, type LocalStudyChunk } from "./localStudyFileExtraction";
import { rankPdfPassages } from "../assistant/localPdfRag";

type PdfRunner = LocalRunner | "pdf-search" | "pdf-search-text";
type VectorEntry = { chunk: LocalStudyChunk; vector: number[] };
type PdfIndex = { files: readonly File[]; runner: PdfRunner; overview: boolean; chunks: LocalStudyChunk[]; model?: string; entries?: VectorEntry[] };
export interface PdfIndexRef { current: PdfIndex | null }
export interface PreparedPdfStudy { passages: LocalPdfExcerpt[]; overview?: "complete" | "sampled" }
export const MAX_STUDY_PDF_BYTES = 50 * 1024 * 1024;
export const MAX_STUDY_PDFS = 8;

const normalize = (value: string) => value.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");

export function wantsStructuredStudy(question: string) {
  return /δομημενη\s+μελετη|\bstructured\s+study\b/i.test(normalize(question));
}

export function asksAboutAttachments(question: string) {
  const wording = normalize(question).replace(/[’']/gu, "").replace(/\s+/gu, " ").trim().replace(/[?!.,;]+$/u, "").trim();
  const english = /^(?:(?:can|do) you see (?:what (?:i have|ive|i) (?:uploaded|attached|selected)|(?:my|the) (?:uploaded |selected |attached )?(?:files?|pdfs?))|(?:what|which) (?:files?|pdfs?) (?:did i|have i) (?:upload|attach|select|uploaded|attached|selected)|(?:list|show) (?:me )?(?:my|the) (?:uploaded|attached|selected) (?:files?|pdfs?))$/u.test(wording);
  const greek = /^(?:(?:μπορεισ να δεισ|βλεπεισ) (?:τι (?:εχω )?(?:ανεβασει|επισυναψει|επιλεξει)|τα (?:αρχεια|pdf) μου)|(?:ποια (?:αρχεια|pdf) (?:εχω )?(?:ανεβασει|επισυναψει|επιλεξει|ανεβασα|επελεξα)|(?:δειξε|πεσ) μου ποια (?:αρχεια|pdf) (?:εχω )?(?:ανεβασει|επισυναψει|επιλεξει)))$/u.test(wording.replace(/ς/gu, "σ"));
  return english || greek;
}

function wantsOverview(question: string) {
  const query = normalize(question).trim();
  return /\b(summary|summari[sz](e|ation)|synopsis|overview)\b|περιληψ|συνοψ/.test(query) ||
    wantsStructuredStudy(question) ||
    /^(?:(?:please|can you|could you)\s+)?(?:study|read|review|analy[sz]e)\s+(?:(?:the|this|my|these|all)\s+)?(?:(?:attached|selected|uploaded)\s+)?(?:pdfs?|documents?|files?)(?:\s+please)?[.!?]*$/i.test(query) ||
    /^(?:μελετησε|διαβασε|αναλυσε)\s+(?:(?:το|τα|αυτο το|αυτα τα)\s+)?(?:pdf|αρχειο|αρχεια|εγγραφο|εγγραφα)[.!?;]*$/.test(query);
}

function cleanPdfPage(text: string) {
  if (/\bStable\s+URL:\s*https?:\/\/(?:www\.)?jstor\.org\/stable\//i.test(text) &&
      /\bJSTOR\s+is\s+a\s+not-for-profit\s+service\b/i.test(text) &&
      /\b(?:Author\(s\)|Source):\s*/i.test(text)) return "";
  return text.replace(/\bThis\s+content\s+downloaded\s+from\s+(?:\d{1,3}(?:\.\d{1,3}){3}|[\da-f]{0,4}(?::[\da-f]{0,4}){2,})\s+on\s+[^\n]{1,100}?\bUTC\b/gi, " ")
    .replace(/\bAll\s+use\s+subject\s+to\s+(?:https?:\/\/)?(?:about\.)?jstor\.org\/terms\b\.?/gi, " ");
}

function unitVector(vector: number[]) {
  const length = Math.hypot(...vector);
  if (!length || !Number.isFinite(length)) throw new Error("The provider returned an invalid PDF vector.");
  return vector.map((value) => value / length);
}

export type PdfProgress = (stage: "read" | "index") => void;
export async function prepareLocalPdfStudy(
  runner: PdfRunner, files: readonly File[], question: string, signal: AbortSignal, cache: PdfIndexRef, progress: PdfProgress,
): Promise<PreparedPdfStudy> {
  if (!files.length) return { passages: [] };
  if ((runner === "pdf-search" || runner === "pdf-search-text") && files.some((file) => !/\.pdf$/i.test(file.name))) {
    throw new Error("Only selected PDF files can be used for PDF search.");
  }
  if (files.length > MAX_STUDY_PDFS || files.reduce((total, file) => total + file.size, 0) > MAX_STUDY_PDF_BYTES) {
    throw new Error("Choose up to eight files, 50 MB total.");
  }
  const overview = runner !== "pdf-search" && runner !== "pdf-search-text" && wantsOverview(question);
  if (cache.current?.files !== files || cache.current.runner !== runner || cache.current.overview !== overview) {
    progress("read");
    const chunks = await extractLocalStudyChunks(files, { overlap: overview ? 0 : 200, signal, cleanPage: cleanPdfPage });
    signal.throwIfAborted();
    if (!chunks.length) throw new Error("These files have no readable text. Images and scans need OCR.");
    cache.current = { runner, files, overview, chunks };
  }
  const index = cache.current;
  const asSource = (chunk: LocalStudyChunk): LocalPdfExcerpt => ({
    title: chunk.documentTitle.slice(0, 240), page: chunk.page, text: chunk.text,
    ...(chunk.format ? { format: chunk.format } : {}),
  });
  if (overview) {
    const { chunks } = index;
    const count = Math.min(chunks.length, 5);
    const sampled = chunks.length > count || new Set(chunks.map((chunk) => chunk.documentId)).size < files.length;
    const selected = sampled && chunks.length > count
      ? Array.from({ length: count }, (_, position) => chunks[Math.round(position * (chunks.length - 1) / (count - 1))])
      : chunks;
    return { passages: selected.map(asSource), overview: sampled ? "sampled" : "complete" };
  }

  progress("index");
  if (runner === "pdf-search-text") {
    // Existing local term ranking, with no server/model calls or cloud fallback.
    return { passages: rankPdfPassages(question, index.chunks, 3).map(chunk => ({
      title: chunk.documentTitle.slice(0, 240), page: chunk.page, text: chunk.text,
    })) };
  }
  if (!index.entries) {
    const entries: VectorEntry[] = [];
    let model: string | undefined;
    for (let offset = 0; offset < index.chunks.length; offset += 12) {
      signal.throwIfAborted();
      const batch = index.chunks.slice(offset, offset + 12);
      const result = await getLocalPdfEmbeddings(runner, batch.map((chunk) => chunk.text), model, signal);
      if (model && model !== result.model) throw new Error("The embedding model changed. Re-select the files and try again.");
      model = result.model;
      entries.push(...batch.map((chunk, position) => ({ chunk, vector: unitVector(result.vectors[position]) })));
    }
    signal.throwIfAborted();
    index.model = model;
    index.entries = entries;
  }
  const result = await getLocalPdfEmbeddings(runner, [question.slice(0, 1000)], index.model, signal);
  if (index.model && index.model !== result.model) throw new Error("The embedding model changed. Re-select the files and try again.");
  const vector = unitVector(result.vectors[0]);
  const minimumScore = runner === "pdf-search" ? 0.55 : 0.45;
  return { passages: index.entries.filter((entry) => entry.vector.length === vector.length)
    .map((entry) => ({ chunk: entry.chunk, score: entry.vector.reduce((sum, value, position) => sum + value * vector[position], 0) }))
    .filter((entry) => entry.score >= minimumScore).sort((a, b) => b.score - a.score).slice(0, 3)
    .map(({ chunk }) => asSource(chunk)) };
}
