import type { LocalPdfExcerpt } from "../../infrastructure/local-companion/localCompanionClient";

const normalize = (value: string) => value.replace(/\s+/gu, " ").trim();

/** A valid cited excerpt wins. If the model supplied the wrong existing id,
 * recover only when the exact, normalized quote appears in exactly one
 * supplied excerpt. Missing, ambiguous and out-of-range references fail.
 */
export function resolveCitedExcerpt(source: number, quote: string, passages: readonly LocalPdfExcerpt[]): number | null {
  if (!Number.isInteger(source) || source < 1 || source > passages.length || !quote.trim()) return null;
  const contains = (passage: LocalPdfExcerpt) => normalize(passage.text).includes(quote);
  if (contains(passages[source - 1])) return source;
  const matches = passages.flatMap((passage, index) => contains(passage) ? [index + 1] : []);
  return matches.length === 1 ? matches[0] : null;
}
