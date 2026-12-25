import { openTools } from "./workspace-dashboard";
import { expect, test } from "@playwright/test";
import { mockStudyOutputFolders } from "./study-output-fixture";

test.use({
  channel: process.env.STUDYAPP_TEST_CHROME === "1" ? "chrome" : undefined,
  serviceWorkers: "block",
});

const quote = "Mitochondria produce most ATP in many eukaryotic cells.";
const file = { name: "biology.txt", mimeType: "text/plain", buffer: Buffer.from(quote) };
const question = { question: "Which organelles produce most ATP?", options: ["Mitochondria", "Nucleoli", "Centrioles", "Lysosomes"],
  correctIndex: 0, explanation: "Mitochondria produce most ATP from cellular respiration.", source: 1, quote };

test("quick Quiz reuses a selected file and sends ChatGPT excerpts only on confirmation before save and play", async ({ page }) => {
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
      scope: "current-windows-user", preparationRequired: false, connectionId: "quick-quiz-test" },
  }));
  await page.route("**/api/chatgpt-plan/create-quiz", (route) => {
    calls.push(route.request().postDataJSON());
    return route.fulfill({ json: { answer: JSON.stringify([question]) } });
  });

  await page.goto("/#/workspace-beta");
  await page.locator(".studyapp-left-tools input[type=file]").setInputFiles(file);
  await page.getByLabel("AI provider").selectOption("chatgpt");
  await expect(page.getByLabel("Model", { exact: true })).toHaveValue("model-a");
  await openTools(page);
  await page.getByRole("button", { name: "Quiz", exact: true }).click();
  const toolDialog = page.getByRole("dialog", { name: "Quiz", exact: true });
  await toolDialog.getByRole("button", { name: "With AI", exact: true }).click();
  await expect(toolDialog.getByRole("group", { name: "Tool mode" })).toHaveCount(0);
  const quiz = toolDialog.getByRole("region", { name: "AI quiz", exact: true });
  await expect(quiz.getByText("Quiz source: biology.txt")).toBeVisible();
  const create = quiz.getByRole("button", { name: "Create quiz with AI" });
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
  await expect(quiz.getByText(question.question)).toBeVisible();
  expect(calls).toEqual([{ confirmExternalRequest: true, language: "en", model: "model-a",
    passages: [{ title: "biology.txt", page: 1, format: "txt", text: quote }] }]);
  expect(localCalls).toBe(0);
  const stored = () => page.evaluate(() => new Promise<unknown[]>((resolve, reject) => {
    const open = indexedDB.open("generic-study-app");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const request = db.transaction("settings", "readonly").objectStore("settings").get("generated-ai-quizzes");
      request.onsuccess = () => { resolve(request.result?.value ?? []); db.close(); };
      request.onerror = () => { reject(request.error); db.close(); };
    };
  }));
  expect(await stored()).toEqual([]);
  await quiz.getByRole("button", { name: "Save quiz", exact: true }).click();
  await expect(quiz.getByText(/Saved in Quiz/)).toBeVisible();
  expect(await stored()).toEqual([expect.objectContaining({ title: "AI quiz: biology.txt" })]);
  await quiz.getByRole("button", { name: "Open Quiz", exact: true }).click();
  const player = toolDialog.frameLocator("iframe");
  const select = player.getByLabel("Choose quiz");
  await expect(select).toHaveValue("");
  await select.selectOption({ label: "AI quiz: biology.txt" });
  await player.getByRole("button", { name: "Mitochondria", exact: true }).click();
  await expect(player.getByText(question.explanation)).toBeVisible();
  await player.getByRole("button", { name: "Finish quiz", exact: true }).click();
  const persistedSessions = () => page.evaluate(() => new Promise<unknown[]>((resolve, reject) => {
    const open = indexedDB.open("generic-study-app");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const request = db.transaction("studySessions", "readonly").objectStore("studySessions").getAll();
      request.onsuccess = () => { resolve(request.result); db.close(); };
      request.onerror = () => { reject(request.error); db.close(); };
    };
  }));
  // The E2E router injects one failed quiz completion transaction.
  // Prove it rolls back both records, then retry the same operation.
  const retryResult = player.getByRole("button", { name: "Retry saving result" });
  await expect(retryResult).toBeVisible();
  expect(await persistedSessions()).toEqual([]);
  await retryResult.click();
  try {
    await expect.poll(persistedSessions).toEqual([
      expect.objectContaining({ mode: "quiz", reviewedCards: 1, correctAnswers: 1 }),
    ]);
    await expect(player.getByRole("heading", { name: /Result:/ })).toContainText(/1\s*\/\s*1/);
  } catch (error) {
    console.error("Quiz iframe after finishing:", await player.locator("body").innerText());
    throw error;
  }
});

test("quick Ollama Quiz uses only the selected local endpoint", async ({ page }) => {
  let externalCalls = 0;
  await page.route("**/api/chatgpt-plan/create-quiz", (route) => {
    externalCalls += 1;
    return route.abort();
  });
  await page.route("**/api/local-model/ollama/models", (route) =>
    route.fulfill({ json: { models: ["offline-model"], webReady: false } }));
  await page.route("**/api/local-model/ollama/ask", (route) => {
    expect(route.request().postDataJSON()).toEqual({ model: "offline-model",
      message: expect.stringContaining("JSON array"), agent: false,
      passages: [{ title: "biology.txt", page: 1, format: "txt", text: quote }] });
    return route.fulfill({ json: { answer: JSON.stringify([question]) } });
  });
  await page.goto("/#/workspace-beta");
  await page.getByLabel("AI provider").selectOption("ollama");
  await page.getByLabel("Model", { exact: true }).selectOption("offline-model");
  await page.locator(".studyapp-left-tools input[type=file]").setInputFiles(file);
  await openTools(page);
  await page.getByRole("button", { name: "Quiz", exact: true }).click();
  const toolDialog = page.getByRole("dialog", { name: "Quiz", exact: true });
  await toolDialog.getByRole("button", { name: "With AI", exact: true }).click();
  await expect(toolDialog.getByRole("group", { name: "Tool mode" })).toHaveCount(0);
  const quiz = toolDialog.getByRole("region", { name: "AI quiz", exact: true });
  await quiz.getByRole("button", { name: "Create quiz with AI" }).click();
  await expect(quiz.getByText(question.question)).toBeVisible();
  expect(externalCalls).toBe(0);
});

// The production companion disk API is mocked in browser-only tests.
test.beforeEach(({ page }) => mockStudyOutputFolders(page));
