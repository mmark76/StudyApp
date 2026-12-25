import { getDocument } from "pdfjs-dist";
import { parseGeneratedSummary, validateSummaryDraft, type SummaryDraft } from "./summaryService";
import { LocalCompanionError } from "../../infrastructure/local-companion/localCompanionClient";

export const DIRECT_PDF_MAX_BYTES = 50_000_000;

/** Read PDF structure (page count) locally; never extract document text. */
export async function inspectDirectPdf(file: File, signal: AbortSignal): Promise<number> {
  if (!file.name.toLowerCase().endsWith(".pdf") || !file.size || file.size > DIRECT_PDF_MAX_BYTES) {
    throw new Error("Invalid PDF size or filename");
  }
  signal.throwIfAborted();
  const task = getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  const abort = () => { void task.destroy(); };
  signal.addEventListener("abort", abort, { once: true });
  try {
    signal.throwIfAborted();
    const pdf = await task.promise;
    if (!Number.isSafeInteger(pdf.numPages) || pdf.numPages < 1 || pdf.numPages > 100_000) {
      throw new Error("Invalid PDF page count");
    }
    return pdf.numPages;
  } finally {
    signal.removeEventListener("abort", abort);
    await task.destroy();
  }
}

export function originalPdfBase64(file: File, signal: AbortSignal): Promise<string> {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const reader = new FileReader();
    const abort = () => reader.abort();
    const cleanup = () => signal.removeEventListener("abort", abort);
    reader.onload = () => {
      cleanup();
      if (typeof reader.result !== "string" || !reader.result.startsWith("data:application/pdf;base64,")) {
        reject(new Error("PDF encoding failed")); return;
      }
      resolve(reader.result.slice("data:application/pdf;base64,".length));
    };
    reader.onerror = () => { cleanup(); reject(new Error("PDF encoding failed")); };
    reader.onabort = () => { cleanup(); reject(new DOMException("Aborted", "AbortError")); };
    signal.addEventListener("abort", abort, { once: true });
    reader.readAsDataURL(new Blob([file], { type: "application/pdf" }));
  });
}

/** Convert explicit, physical PDF page numbers into StudyApp source markers.
 * The model supplies page numbers, never the display syntax. Do not invent references.
 */
function citedText(value: unknown, pages: number): string {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid PDF summary section");
  const section = value as Record<string, unknown>;
  if (typeof section.text !== "string" || !section.text.trim()) throw new Error("Invalid PDF summary section");
  if (!Array.isArray(section.pages) || !section.pages.length
      || section.pages.some((page) => !Number.isSafeInteger(page) || page < 1 || page > pages)
      || /\[\s*S\s*\d/iu.test(section.text)) {
    throw new Error("The AI result has missing or unknown source locations.");
  }
  const markers = [...new Set<number>(section.pages)].map((page) => `[S1, p. ${page}]`).join(" ");
  return `${section.text.trim()} ${markers}`;
}

/** Check page numbers and format, not semantic support; the user reviews the draft. */
export function parseDirectPdfSummary(answer: string, title: string, pages: number): Pick<SummaryDraft, "summary" | "mainPoints" | "sources"> {
  const sources = [{ id: "S1", title, location: `PDF pages 1–${pages}` }];
  try {
    const result = JSON.parse(answer.trim().replace(/^```(?:json)?\s*/iu, "").replace(/\s*```$/u, ""));
    // Retain strict compatibility with the earlier response shape; never infer missing pages.
    if (typeof result?.summary === "string") {
      const allowed = new Set(Array.from({ length: pages }, (_, index) => `[S1, p. ${index + 1}]`));
      const value = parseGeneratedSummary(answer, sources, allowed);
      if (value.mainPoints.length > 8) throw new Error("Too many main points");
      return { ...value, sources };
    }
    if (!Array.isArray(result?.summary) || !result.summary.length || result.summary.length > 30
      || !Array.isArray(result.mainPoints) || !result.mainPoints.length || result.mainPoints.length > 8) {
      throw new Error("Invalid PDF summary structure");
    }
    const value = validateSummaryDraft({
      title: "Generated summary",
      summary: result.summary.map((section: unknown) => citedText(section, pages)).join("\n\n"),
      mainPoints: result.mainPoints.map((point: unknown) => citedText(point, pages)),
      sources,
    });
    return { summary: value.summary, mainPoints: value.mainPoints, sources };
  } catch (failure) {
    const citation = failure instanceof Error && failure.message.includes("source locations");
    throw new LocalCompanionError("Invalid PDF summary response", false, citation ? "pdf-summary-citations" : "pdf-summary-format");
  }
}
