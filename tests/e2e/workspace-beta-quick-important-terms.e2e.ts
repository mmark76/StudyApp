import { openTools } from "./workspace-dashboard";
import { expect, test } from "@playwright/test";
import { mockStudyOutputFolders } from "./study-output-fixture";

test.use({
  channel: process.env.STUDYAPP_TEST_CHROME === "1" ? "chrome" : undefined,
  serviceWorkers: "block",
});

const quote = "A triangle has three sides. A square has four equal sides. A hexagon has six sides.";
const file = { name: "geometry.txt", mimeType: "text/plain", buffer: Buffer.from(quote) };
const pairs = [{ term: "Triangle", definition: "A polygon with three sides." },
  { term: "Square", definition: "A shape with four equal sides." },
  { term: "Hexagon", definition: "A polygon with six sides." }];
const entries = pairs.map(({ term, definition }) => `${term} — ${definition}`);
const draft = pairs.map((pair) => ({ ...pair, source: 1, quote }));

test("quick Important Terms reuses a selected file and sends ChatGPT excerpts only on confirmation before saving to Core Knowledge", async ({ page }) => {
  const calls: unknown[] = [];
  let localCalls = 0;
  await page.route("**/api/local-model/ollama/ask", async (route) => {
    localCalls++;
    await route.abort();
  });
  await page.route("**/api/local-model/ollama/models", (route) =>
    route.fulfill({ json: { models: ["offline-model"], webReady: false } }));
  await page.route("**/api/chatgpt-plan/models", (route) =>
    route.fulfill({ json: { models: [{ slug: "model-a", displayName: "Model A" }] } }));
  await page.route("**/api/chatgpt-plan/connection", (route) => route.fulfill({
    json: { connected: true, connectionState: "connected", planUsageAuthorized: true,
      scope: "current-windows-user", preparationRequired: false, connectionId: "quick-terms-test" },
  }));
  await page.route("**/api/chatgpt-plan/create-important-terms", (route) => {
    calls.push(route.request().postDataJSON());
    return route.fulfill({ json: { answer: JSON.stringify(draft) } });
  });

  await page.goto("/#/workspace-beta");
  await page.locator(".studyapp-left-tools input[type=file]").setInputFiles(file);
  await page.getByLabel("AI provider").selectOption("chatgpt");
  await expect(page.getByLabel("Model", { exact: true })).toHaveValue("model-a");
  await expect(page.getByRole("region", { name: "Answers in Workspace" })).toBeVisible();
  await openTools(page);
  await page.getByRole("button", { name: "Important Terms", exact: true }).click();
  const toolDialog = page.getByRole("dialog", { name: "Important Terms", exact: true });
  await toolDialog.getByRole("button", { name: "With AI", exact: true }).click();
  await expect(toolDialog.getByRole("group", { name: "Tool mode" })).toHaveCount(0);
  const importantTerms = toolDialog.getByRole("region", { name: "AI important terms", exact: true });
  await expect(importantTerms.getByText("Important terms source: geometry.txt")).toBeVisible();
  const create = importantTerms.getByRole("button", { name: "Create important terms with AI" });
  await expect(create.locator(".studyapp-feature-beta")).toHaveText("BETA");
  page.once("dialog", async (dialog) => {
    expect(dialog.message()).toContain("Send 1 readable excerpt");
    expect(dialog.message()).toContain("geometry.txt");
    await dialog.dismiss();
  });
  await create.click();
  await expect(importantTerms.getByText("Cancelled. No source text was sent.")).toBeVisible();
  expect(calls).toEqual([]);

  page.once("dialog", (dialog) => dialog.accept());
  await create.click();
  await expect(importantTerms.getByText(pairs[0].term, { exact: true })).toBeVisible();
  expect(calls).toEqual([{ confirmExternalRequest: true, language: "en", model: "model-a",
    passages: [{ title: "geometry.txt", page: 1, format: "txt", text: quote }] }]);
  expect(localCalls).toBe(0);
  const stored = () => page.evaluate(() => new Promise<unknown[]>((resolve, reject) => {
    const open = indexedDB.open("generic-study-app");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const request = db.transaction("settings", "readonly").objectStore("settings").get("imported-study-units");
      request.onsuccess = () => { resolve(request.result?.value ?? []); db.close(); };
      request.onerror = () => { reject(request.error); db.close(); };
    };
  }));
  expect(await stored()).toEqual([]);
  await importantTerms.getByRole("button", { name: "Save important terms", exact: true }).click();
  await expect(importantTerms.getByText(/Saved in a new practice chapter/)).toBeVisible();
  expect(await stored()).toEqual([expect.objectContaining({ title: "Important terms: geometry.txt", keyTerms: entries })]);
  await importantTerms.getByRole("button", { name: "Open Important Terms", exact: true }).click();
  const player = toolDialog.frameLocator("iframe");
  await player.getByRole("button", { name: /Open chapter .* — Important terms: geometry\.txt/ }).click();
  const chapter = player.getByRole("dialog");
  for (const entry of entries) await expect(chapter.getByText(entry)).toBeVisible();
});

test("quick Ollama Important Terms uses only the selected local endpoint", async ({ page }) => {
  let externalCalls = 0;
  await page.route("**/api/chatgpt-plan/create-important-terms", (route) => {
    externalCalls += 1;
    return route.abort();
  });
  await page.route("**/api/local-model/ollama/models", (route) =>
    route.fulfill({ json: { models: ["offline-model"], webReady: false } }));
  await page.route("**/api/local-model/ollama/ask", (route) => {
    expect(route.request().postDataJSON()).toEqual({ model: "offline-model",
      message: expect.stringContaining("JSON array"), agent: false,
      passages: [{ title: "geometry.txt", page: 1, format: "txt", text: quote }] });
    return route.fulfill({ json: { answer: JSON.stringify(draft) } });
  });
  await page.goto("/#/workspace-beta");
  await page.getByLabel("AI provider").selectOption("ollama");
  await page.getByLabel("Model", { exact: true }).selectOption("offline-model");
  await page.locator(".studyapp-left-tools input[type=file]").setInputFiles(file);
  await openTools(page);
  await page.getByRole("button", { name: "Important Terms", exact: true }).click();
  const toolDialog = page.getByRole("dialog", { name: "Important Terms", exact: true });
  await toolDialog.getByRole("button", { name: "With AI", exact: true }).click();
  await expect(toolDialog.getByRole("group", { name: "Tool mode" })).toHaveCount(0);
  const importantTerms = toolDialog.getByRole("region", { name: "AI important terms", exact: true });
  await importantTerms.getByRole("button", { name: "Create important terms with AI" }).click();
  await expect(importantTerms.getByText(pairs[0].term, { exact: true })).toBeVisible();
  expect(externalCalls).toBe(0);
});

// The production companion disk API is mocked in browser-only tests.
test.beforeEach(({ page }) => mockStudyOutputFolders(page));
