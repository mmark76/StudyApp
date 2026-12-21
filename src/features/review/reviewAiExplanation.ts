import type { Flashcard } from "../../shared/types/models";
import { studyDatabase, type StudyDatabase } from "../../infrastructure/database/studyDatabase";

export const REVIEW_EXPLANATIONS_KEY = "review-ai-explanations";
const MAX_NOTES = 1500;
export type CardText = Pick<Flashcard, "question" | "answer">;
type Note = { cardId: string; revision: string; explanation: string };

export function reviewCardText(card: CardText): CardText {
  if ([card.question, card.answer].some((value) => !value.trim() || Array.from(value).length > 1600)) {
    throw new Error("Card text out of bounds.");
  }
  return { question: card.question, answer: card.answer };
}

export function cleanExplanation(value: string) {
  const clean = value.replace(/\s+/gu, " ").trim();
  if (value.length > 2000 || clean.length < 15 || clean.length > 650 ||
      /[<>]|https?:\/\/|[\u0000-\u001f]/iu.test(clean)) throw new Error("Invalid explanation.");
  return clean;
}

// Bind a saved aid to this version of the card without storing a second copy of its text.
export async function reviewCardRevision(card: CardText) {
  const bytes = new TextEncoder().encode(JSON.stringify([card.question, card.answer]));
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function parseReviewExplanationNotes(value: unknown): Note[] {
  if (!Array.isArray(value) || value.length > MAX_NOTES) throw new Error("Invalid aids.");
  const seen = new Set<string>();
  return value.map((row: unknown) => {
    if (!row || typeof row !== "object" || !("cardId" in row) || !("revision" in row) ||
        !("explanation" in row) || typeof row.cardId !== "string" || !row.cardId ||
        row.cardId.length > 256 || typeof row.revision !== "string" ||
        !/^[a-f0-9]{64}$/u.test(row.revision) || typeof row.explanation !== "string" || Object.keys(row).length !== 3) {
      throw new Error("Invalid aid.");
    }
    const identity = JSON.stringify([row.cardId, row.revision]);
    if (seen.has(identity)) throw new Error("Duplicate aid.");
    seen.add(identity);
    return { cardId: row.cardId, revision: row.revision, explanation: cleanExplanation(row.explanation) };
  });
}

export async function getReviewExplanation(cardId: string, revision: string, db: StudyDatabase = studyDatabase) {
  const row = await db.settings.get(REVIEW_EXPLANATIONS_KEY);
  return parseReviewExplanationNotes(row?.value ?? []).find((note) => note.cardId === cardId && note.revision === revision)?.explanation;
}

export async function saveReviewExplanation(cardId: string, revision: string, value: string, db: StudyDatabase = studyDatabase) {
  const next = parseReviewExplanationNotes([{ cardId, revision, explanation: value }])[0];
  return db.transaction("rw", db.settings, async () => {
    const current = parseReviewExplanationNotes((await db.settings.get(REVIEW_EXPLANATIONS_KEY))?.value ?? []);
    if (current.some((note) => note.cardId === cardId && note.revision === revision)) return false;
    await db.settings.put({ key: REVIEW_EXPLANATIONS_KEY, value: parseReviewExplanationNotes([...current, next]) });
    return true;
  });
}
