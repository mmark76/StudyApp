import { openTools } from "./workspace-dashboard";
import { expect, test } from "@playwright/test";
import { mockStudyOutputFolders } from "./study-output-fixture";

test.use({
  channel: process.env.STUDYAPP_TEST_CHROME === "1" ? "chrome" : undefined,
  serviceWorkers: "block",
});

const quote = "Mitochondria produce most ATP in many eukaryotic cells.";
const file = { name: "biology.txt", mimeType: "text/plain", buffer: Buffer.from(quote) };
const objectives = ["Explain the role of mitochondria in ATP production.", "Identify the organelles that produce most ATP in eukaryotic cells.",
  "Describe ATP production in many eukaryotic cells."];
const goals = objectives.map((objective) => ({ objective, source: 1, quote }));

test("quick Learning Goals reuses a selected file and sends ChatGPT excerpts only on confirmation before saving to Core Knowledge", async ({ page }) => {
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
      scope: "current-windows-user", preparationRequired: false, connectionId: "quick-goals-test" },
  }));
  await page.route("**/api/chatgpt-plan/create-learning-goals", (route) => {
    calls.push(route.request().postDataJSON());
    return route.fulfill({ json: { answer: JSON.stringify(goals) } });
  });

  await page.goto("/#/workspace-beta");
  await page.locator(".studyapp-left-tools input[type=file]").setInputFiles(file);
  await page.getByLabel("AI provider").selectOption("chatgpt");
  await expect(page.getByLabel("Model", { exact: true })).toHaveValue("model-a");
  await openTools(page);
  await page.getByRole("button", { name: "Learning Goals", exact: true }).click();
  const toolDialog = page.getByRole("dialog", { name: "Learning Goals", exact: true });
  await toolDialog.getByRole("button", { name: "With AI", exact: true }).click();
  await expect(toolDialog.getByRole("group", { name: "Tool mode" })).toHaveCount(0);
  const quiz = toolDialog.getByRole("region", { name: "AI learning goals", exact: true });
  await expect(quiz.getByText("Learning goals source: biology.txt")).toBeVisible();
  const create = quiz.getByRole("button", { name: "Create learning goals with AI" });
  await expect(create.locator(".studyapp-feature-beta")).toHaveText("BETA");
  page.once("dialog", async (dialog) => {
    expect(dialog.message()).toContain("Send 1 readable excerpts");
    expect(dialog.message()).toContain("biology.txt");
    await dialog.dismiss();
  });
  await create.click();
  await expect(quiz.getByText("Cancelled. No source text was sent.")).toBeVisible();
  expect(calls).toEqual([]);

  page.once("dialog", (dialog) => dialog.accept());
  await create.click();
  await expect(quiz.getByText(objectives[0])).toBeVisible();
  expect(calls).toEqual([{ confirmExternalRequest: true, language: "en", model: "model-a",
    passages: [{ title: "biology.txt", page: 1, format: "txt", text: quote }] }]);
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
  await quiz.getByRole("button", { name: "Save learning goals", exact: true }).click();
  await expect(quiz.getByText(/Saved in a new practice chapter/)).toBeVisible();
  expect(await stored()).toEqual([expect.objectContaining({ title: "Learning goals: biology.txt", objectives })]);
  await quiz.getByRole("button", { name: "Open Learning Goals", exact: true }).click();
  const player = toolDialog.frameLocator("iframe");
  await player.getByRole("button", { name: /Open chapter .* — Learning goals: biology\.txt/ }).click();
  const chapter = player.getByRole("dialog");
  for (const objective of objectives) await expect(chapter.getByText(objective)).toBeVisible();
  await expect(quiz).toBeHidden();
  await expect(toolDialog.getByRole("group", { name: "Tool mode" })).toHaveCount(0);
  await toolDialog.getByRole("button", { name: "Close tool" }).click();
  await openTools(page);
  await page.getByRole("button", { name: "Learning Goals", exact: true }).click();
  await expect(toolDialog.getByRole("group", { name: "Tool mode" })).toBeVisible();
  await toolDialog.getByRole("button", { name: "With AI", exact: true }).click();
  await expect(toolDialog.getByRole("group", { name: "Tool mode" })).toHaveCount(0);
  await expect(quiz.getByText(/biology\.txt/)).toBeVisible();
  expect(await stored()).toEqual([expect.objectContaining({ title: "Learning goals: biology.txt", objectives })]);
  expect(calls).toHaveLength(1);
});

test("quick Ollama Learning Goals uses only the selected local endpoint", async ({ page }) => {
  let externalCalls = 0;
  await page.route("**/api/chatgpt-plan/create-learning-goals", (route) => {
    externalCalls += 1;
    return route.abort();
  });
  await page.route("**/api/local-model/ollama/models", (route) =>
    route.fulfill({ json: { models: ["offline-model"], webReady: false } }));
  await page.route("**/api/local-model/ollama/ask", (route) => {
    expect(route.request().postDataJSON()).toEqual({ model: "offline-model",
      message: expect.stringContaining("JSON array"), agent: false,
      passages: [{ title: "biology.txt", page: 1, format: "txt", text: quote }] });
    return route.fulfill({ json: { answer: JSON.stringify(goals) } });
  });
  await page.goto("/#/workspace-beta");
  await page.getByLabel("AI provider").selectOption("ollama");
  await page.getByLabel("Model", { exact: true }).selectOption("offline-model");
  await page.locator(".studyapp-left-tools input[type=file]").setInputFiles(file);
  await openTools(page);
  await page.getByRole("button", { name: "Learning Goals", exact: true }).click();
  const toolDialog = page.getByRole("dialog", { name: "Learning Goals", exact: true });
  await toolDialog.getByRole("button", { name: "With AI", exact: true }).click();
  await expect(toolDialog.getByRole("group", { name: "Tool mode" })).toHaveCount(0);
  const quiz = toolDialog.getByRole("region", { name: "AI learning goals", exact: true });
  await quiz.getByRole("button", { name: "Create learning goals with AI" }).click();
  await expect(quiz.getByText(objectives[0])).toBeVisible();
  expect(externalCalls).toBe(0);
});

// The production companion disk API is mocked in browser-only tests.
test.beforeEach(({ page }) => mockStudyOutputFolders(page));
