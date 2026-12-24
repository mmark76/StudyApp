import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { AI_OPTION_COLUMNS, AI_COMPARISON_GROUPS, AI_OPTION_COMPARISON_ROWS, AssistantComparisonPage } from "../src/features/assistant/AssistantComparisonPage";

describe("AI options comparison page", () => {
  it("groups fifteen actual options without redundant columns and ends with user cost", () => {
    expect(AI_OPTION_COLUMNS).toEqual(["Custom GPT / Plugin", "Sign in with ChatGPT", "OpenAI API", "Claude API", "Gemini API", "Grok API", "DeepSeek API", "Qwen API", "Kimi API", "Mistral API", "MiniMax API", "GLM API", "RunPod API", "Ollama", "LM Studio"]);
    expect(AI_COMPARISON_GROUPS).toHaveLength(5);
    expect(AI_OPTION_COMPARISON_ROWS.at(-1)?.label).toEqual({ en: "Cost for the user", el: "Κόστος για τον χρήστη" });
    for (const row of AI_OPTION_COMPARISON_ROWS) {
      expect(row.cells).toHaveLength(5);
      expect(row.label.en.length).toBeGreaterThan(0);
      expect(row.label.el.length).toBeGreaterThan(0);
      for (const cell of row.cells) {
        expect(cell.en.length).toBeGreaterThan(0);
        expect(cell.el.length).toBeGreaterThan(0);
      }
    }
  });

  it("describes actual provider capabilities and privacy rather than planned integration", () => {
    const markup = renderToStaticMarkup(<MemoryRouter><AssistantComparisonPage /></MemoryRouter>);
    expect(markup).toContain("Compare AI options");
    AI_OPTION_COLUMNS.forEach(column => expect(markup).toContain(column));
    expect(markup).toContain("3–13. Cloud API connections (11)");
    expect(markup).toMatch(/scope="colgroup" colspan="3">Cloud AI \(13\)<\/th>/i);
    expect(markup).toMatch(/scope="colgroup" colspan="2">Local AI \(2\)<\/th>/i);
    expect(markup).toContain("real-world use is not yet fully verified");
    expect(markup).toContain("Supported model catalog only");
    expect(markup).toContain("successful listing does not test inference");
    expect(markup).toContain("Authenticated text-model listing");
    expect(markup).toContain("StudyApp Local only · Windows");
    expect(markup).not.toContain("Coming soon");
    expect(markup).toContain("OpenAI API usage billed separately from ChatGPT Plus");
    expect(markup).toContain("Original PDF after explicit approval");
    expect(markup).toContain("not the original PDF");
    expect(markup).toContain("Dedicated Summary tool not supported");
    expect(markup).toContain("only the exact approved query is sent");
    expect(markup).toContain("No model API usage charges for local inference");
    expect(markup).toContain('href="/ai-assistant-guide"');
  });
});
