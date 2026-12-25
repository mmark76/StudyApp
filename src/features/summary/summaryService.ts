import { studyDatabase, type StudyDatabase } from "../../infrastructure/database/studyDatabase";
import type { LocalStudyFile } from "../../shared/types/models";

export interface SummaryDraft {
  title: string;
  summary: string;
  mainPoints: string[];
  sources: { id: string; title: string; location: string }[];
}

export function validateSummaryDraft(draft: SummaryDraft): SummaryDraft {
  const title = draft.title.trim();
  const summary = draft.summary.trim();
  const mainPoints = draft.mainPoints.map((point) => point.trim()).filter(Boolean);
  if (!title || title.length > 200 || !summary || summary.length > 20_000
    || !mainPoints.length || mainPoints.length > 30 || mainPoints.some((point) => point.length > 1_000)
    || !draft.sources.length
    || draft.sources.some((source) => !source.title || source.title.length > 300 || !source.location)) {
    throw new Error("Select a source and add a title, a summary and 1–30 main points within the size limits.");
  }
  return { title, summary, mainPoints, sources: draft.sources };
}

export function formatSummary(draft: SummaryDraft): string {
  const valid = validateSummaryDraft(draft);
  return `${valid.title}\n\nSummary\n${valid.summary}\n\nMain points\n${valid.mainPoints.map((point, index) => `${index + 1}. ${point}`).join("\n")}\n\nSources\n${valid.sources.map((source) => `[${source.id}] ${source.title} — ${source.location}`).join("\n")}\n`;
}

/** StudyApp source markers are distinct from ordinary brackets, e.g. [0, 1]
 * or academic references [12]. Never confuse those with a source citation. */
export function studyCitationMarkers(text: string): string[] {
  return [...text.matchAll(/\[S\s*\d[^\]]*\]/giu)].map(match => match[0]);
}

export function parseGeneratedSummary(answer: string, sources: SummaryDraft["sources"], allowedCitations?: ReadonlySet<string>,
  singleSourceAttribution = false): Pick<SummaryDraft, "summary" | "mainPoints"> {
  let value: unknown;
  try {
    value = JSON.parse(answer.trim().replace(/^```(?:json)?\s*/iu, "").replace(/\s*```$/u, ""));
  } catch {
    throw new Error("The AI result was not a valid summary. Try again with the selected excerpts.");
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("The AI result was invalid.");
  const result = value as Record<string, unknown>;
  if (!Array.isArray(result.mainPoints) || !result.mainPoints.length) throw new Error("The AI result needs a summary and main points.");
  const allowed = new Set(sources.map(source => source.id));
  const options = allowedCitations ? [...allowedCitations] : sources.map(source => `[${source.id}]`);
  if (singleSourceAttribution && (!allowedCitations || options.length !== 1)) throw new Error("Invalid single source attribution.");
  const validMarker = (marker: string) => allowedCitations
    ? allowedCitations.has(marker)
    : /^\[S[1-9]\d*(?:, (?:p\.|slide) [1-9]\d*)?\]$/u.test(marker) && allowed.has(marker.slice(1).split(/[,\]]/u)[0]);
  const invalid = () => new Error("The AI result has missing or unknown source locations. Try again.");

  function render(row: unknown): string {
    if (typeof row === "string") {
      const text = row.trim();
      const markers = studyCitationMarkers(text);
      if (!text || markers.some(marker => !validMarker(marker))) throw invalid();
      // Extraction has exactly one source chunk. Its receipt is known, not
      // inferred by the model: label each generated row with that location.
      if (!markers.length && singleSourceAttribution) return `${text} ${options[0]}`;
      if (!markers.length) throw invalid();
      return text;
    }
    // A combine step supplies an ordered list of actual source locations.
    // The model selects numeric IDs, then the app renders their exact markers.
    if (!row || typeof row !== "object" || Array.isArray(row)) throw invalid();
    const item = row as Record<string, unknown>;
    if (Object.keys(item).length !== 2 || typeof item.text !== "string" || !item.text.trim()
        || !Array.isArray(item.sourceIds) || !item.sourceIds.length
        || item.sourceIds.some(id => typeof id !== "number" || !Number.isSafeInteger(id) || id < 1 || id > options.length))
      throw invalid();
    const chosen = [...new Set((item.sourceIds as number[]).map(id => options[id - 1]))];
    const markers = studyCitationMarkers(item.text);
    if (markers.some(marker => !chosen.includes(marker) || !validMarker(marker))) throw invalid();
    return [item.text.trim(), ...chosen.filter(marker => !markers.includes(marker))].join(" ");
  }
  const draft = validateSummaryDraft({ title: "Generated summary", summary: render(result.summary),
    mainPoints: result.mainPoints.map(render), sources });
  return { summary: draft.summary, mainPoints: draft.mainPoints };
}

export async function saveSummary(draft: SummaryDraft, database: StudyDatabase = studyDatabase): Promise<LocalStudyFile> {
  const valid = validateSummaryDraft(draft);
  const data = new Blob([formatSummary(valid)], { type: "text/plain" });
  const item: LocalStudyFile = {
    id: crypto.randomUUID(), title: valid.title,
    fileName: `StudyApp_Summary_${new Date().toISOString().slice(0, 10)}_${crypto.randomUUID().slice(0, 8)}.txt`,
    size: data.size, createdAt: new Date().toISOString(), data,
    mimeType: "text/plain", fileKind: "text", fileSource: "source-material", materialType: "summary", generatedSummary: true,
  };
  await database.studyFiles.add(item);
  return item;
}
