import { describe, expect, it } from "vitest";
import { recentTalkContext } from "../src/features/workspace-beta/talkConversationContext";

const turn = (question: string, answer = "answer", contextEligible = true) => ({ question, answer, contextEligible });

describe("ordinary Talk Bar context", () => {
  it("replays the latest four complete question-answer pairs in order without other fields", () => {
    const input = Array.from({ length: 6 }, (_, index) => turn(`Question ${index}`));
    expect(recentTalkContext(input)).toEqual(input.slice(2).map(({ question, answer }) => ({ question, answer })));
  });
  it("does not cross into a prior source-bearing, web or study-agent turn", () => {
    expect(recentTalkContext([turn("old"), turn("study", "source answer", false), turn("new")]))
      .toEqual([{ question: "new", answer: "answer" }]);
    expect(recentTalkContext([turn("old"), turn("study", "source answer", false)])).toEqual([]);
  });
  it("stops at the character limit without clipping a complete pair", () => {
    expect(recentTalkContext([turn("old", "x".repeat(4_000)), turn("new", "y".repeat(2_000))]))
      .toEqual([{ question: "new", answer: "y".repeat(2_000) }]);
    expect(recentTalkContext([turn("old"), turn("large", "x".repeat(6_000))])).toEqual([]);
  });
});
