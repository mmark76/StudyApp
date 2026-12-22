import type { TalkContextTurn } from "../../infrastructure/local-companion/localCompanionClient";

export const MAX_CONTEXT_TURNS = 4;
export const MAX_CONTEXT_CHARACTERS = 6_000;

/** Only complete recent ordinary turns, in order. Never silently clip content. */
export function recentTalkContext(turns: readonly (TalkContextTurn & { contextEligible: boolean })[]): TalkContextTurn[] {
  const selected: TalkContextTurn[] = [];
  let remaining = MAX_CONTEXT_CHARACTERS;
  for (let index = turns.length - 1; index >= 0 && selected.length < MAX_CONTEXT_TURNS; index--) {
    const { question, answer, contextEligible } = turns[index];
    const characters = question.length + answer.length;
    if (!contextEligible || !question.trim() || !answer.trim() || characters > remaining) break;
    selected.unshift({ question, answer });
    remaining -= characters;
  }
  return selected;
}
