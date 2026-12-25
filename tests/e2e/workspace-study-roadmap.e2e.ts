import { openTools } from "./workspace-dashboard";
import { expect, test, type Page } from "@playwright/test";
import { mockStudyOutputFolders } from "./study-output-fixture";

test.use({ channel: process.env.STUDYAPP_TEST_CHROME === "1" ? "chrome" : undefined, serviceWorkers: "block" });

const quote = "Working memory temporarily holds information while you reason.";
const file = { name: "memory.txt", mimeType: "text/plain", buffer: Buffer.from(quote) };
const step = { title: "Working memory overview", objective: "Explain temporary information storage.", action: "Write down one example of a reasoning task.", source: 1, quote };
const result = { contents: [], chapters: [], sections: [], concepts: [step], references: [], diagrams: [],
  keywords: [{ text: "memory", quote, source: 1 }], keyPhrases: [{ text: "Working memory", quote, source: 1 }] };

async function openRoadmaps(page: Page) {
  await openTools(page);
  await page.getByRole("button", { name: "Study Roadmaps", exact: true }).click();
  return page.getByRole("dialog", { name: "Study Roadmaps", exact: true }).getByRole("region", { name: "Study Roadmaps", exact: true });
}

test("Local Roadmap uses the same fixed sections manually and with a consented, source-limited AI draft", async ({ page }) => {
  const calls: unknown[] = [];
  await page.route("**/api/local-model/ollama/models", (route) =>
    route.fulfill({ json: { models: ["offline-model"], webReady: false } }));
  await page.route("**/api/chatgpt-plan/models", (route) =>
    route.fulfill({ json: { models: [{ slug: "model-a", displayName: "Model A" }] } }));
  await page.route("**/api/chatgpt-plan/connection", (route) => route.fulfill({
    json: { connected: true, connectionState: "connected", planUsageAuthorized: true,
      scope: "current-windows-user", preparationRequired: false, connectionId: "roadmap-test" },
  }));
  await page.route("**/api/chatgpt-plan/create-study-roadmap", (route) => {
    calls.push(route.request().postDataJSON());
    return route.fulfill({ json: { answer: JSON.stringify(result) } });
  });

  await page.goto("/#/workspace-beta");
  let roadmap = await openRoadmaps(page);
  await roadmap.getByRole("button", { name: "Create manually" }).click();
  await expect(roadmap.getByRole("button", { name: "Create manually" })).toHaveCount(0);
  await expect(roadmap.getByRole("button", { name: "Create a Study Roadmap" })).toHaveCount(0);
  await roadmap.getByLabel("Roadmap title").fill("My manual roadmap");
  await roadmap.getByLabel("Contents", { exact: true }).fill("Read and revisit my class notes.");
  await roadmap.getByLabel("Keywords", { exact: true }).fill("memory");
  await roadmap.getByLabel("Key phrases", { exact: true }).fill("working memory");
  await roadmap.getByRole("button", { name: "Save roadmap", exact: true }).click();
  await expect(roadmap.getByText("Roadmap saved.", { exact: true })).toBeVisible();
  expect(calls).toEqual([]);

  await page.keyboard.press("Escape");
  await page.locator(".studyapp-left-tools input[type=file]").setInputFiles(file);
  await page.getByLabel("AI provider", { exact: true }).selectOption("chatgpt");
  await expect(page.getByLabel("Model", { exact: true })).toHaveValue("model-a");
  // Changing the ordinary Talk Bar provider restores the main Workspace view.
  roadmap = await openRoadmaps(page);
  await expect(roadmap.getByText("Roadmap source: memory.txt")).toBeVisible();
  const generate = roadmap.getByRole("button", { name: "Create a Study Roadmap" });
  await expect(generate.locator(".studyapp-feature-beta")).toHaveText("BETA");
  page.once("dialog", async (dialog) => {
    expect(dialog.message()).toContain("Send 1 readable excerpt");
    expect(dialog.message()).toContain("memory.txt");
    await dialog.dismiss();
  });
  await generate.click();
  await expect(roadmap.getByText("Cancelled. No source text was sent.")).toBeVisible();
  expect(calls).toEqual([]);

  page.once("dialog", (dialog) => dialog.accept());
  await expect(generate).toHaveCount(0);
  await expect(roadmap.getByRole("button", { name: "Create manually" })).toHaveCount(0);
  await roadmap.getByRole("button", { name: "Retry roadmap" }).click();
  const draft = roadmap.getByRole("region", { name: "Review roadmap draft" });
  await expect(draft.getByRole("heading", { name: "Key Concepts" })).toBeVisible();
  await expect(generate).toHaveCount(0);
  await expect(roadmap.getByRole("button", { name: "Create manually" })).toHaveCount(0);
  await expect(roadmap.getByRole("button", { name: "Retry roadmap" })).toHaveCount(0);
  expect(await draft.getByRole("heading", { level: 4 }).allTextContents()).toEqual([
    "Review roadmap draft: memory.txt", "Contents", "Chapters", "Sections / Paragraphs",
    "Key Concepts", "Bibliography / References", "Images / Diagrams",
  ]);
  await expect(draft.getByRole("region", { name: "Images / Diagrams" }).getByText("Not found in reviewed excerpts.")).toBeVisible();
  await expect(draft.getByRole("heading", { name: "Keywords" })).toBeVisible();
  await expect(draft.getByRole("heading", { name: "Key phrases" })).toBeVisible();
  await expect(draft.getByText(step.action, { exact: false })).toBeVisible();
  expect(calls).toEqual([{ confirmExternalRequest: true, passages: [{ title: "memory.txt", page: 1,
    format: "txt", text: quote }], language: "en", model: "model-a" }]);
  await expect(roadmap.locator("summary").filter({ hasText: "memory.txt" })).toHaveCount(0);
  await draft.getByRole("button", { name: "Save roadmap", exact: true }).click();
  await expect(roadmap.getByText("Roadmap saved.", { exact: true })).toBeVisible();

  await page.reload();
  const reopened = await openRoadmaps(page);
  await reopened.locator("summary").filter({ hasText: "My manual roadmap" }).click();
  await expect(reopened.getByText("Read and revisit my class notes.")).toBeVisible();
  await reopened.locator("summary").filter({ hasText: "memory.txt" }).click();
  await expect(reopened.getByText(step.action, { exact: false })).toBeVisible();
  expect(calls).toHaveLength(1);
});

test("Local Ollama Roadmap generates only locally and can become an editable manual roadmap", async ({ page }) => {
  let remote = 0;
  let local = 0;
  await page.route("**/api/chatgpt-plan/create-study-roadmap", (route) => { remote++; return route.abort(); });
  await page.route("**/api/local-model/ollama/models", (route) =>
    route.fulfill({ json: { models: ["offline-model"], webReady: false } }));
  await page.route("**/api/local-model/ollama/ask", (route) => {
    local++;
    expect(route.request().postDataJSON()).toEqual({ model: "offline-model", agent: false,
      message: expect.stringContaining("keyPhrases"), passages: [{ title: "memory.txt", page: 1, format: "txt", text: quote }] });
    return route.fulfill({ json: { answer: JSON.stringify(result) } });
  });
  await page.goto("/#/workspace-beta");
  await page.getByLabel("AI provider").selectOption("ollama");
  await page.getByLabel("Model", { exact: true }).selectOption("offline-model");
  await page.locator(".studyapp-left-tools input[type=file]").setInputFiles(file);
  const roadmap = await openRoadmaps(page);
  await roadmap.getByRole("button", { name: "Create a Study Roadmap" }).click();
  await roadmap.getByRole("button", { name: "Edit as a manual roadmap" }).click();
  await expect(roadmap.getByLabel("Keywords", { exact: true })).toHaveValue("memory");
  await expect(roadmap.getByLabel("Key phrases", { exact: true })).toHaveValue("Working memory");
  await roadmap.getByLabel("Key phrases", { exact: true }).fill("short term storage");
  await roadmap.getByRole("button", { name: "Save roadmap", exact: true }).click();
  await roadmap.locator("summary").filter({ hasText: "memory.txt" }).click();
  await expect(roadmap.getByText("short term storage", { exact: true })).toBeVisible();
  expect(local).toBe(1);
  expect(remote).toBe(0);
});

// The production companion disk API is mocked in browser-only tests.
test.beforeEach(({ page }) => mockStudyOutputFolders(page));
