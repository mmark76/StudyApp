import { expect, test, type Page } from "@playwright/test";
import { mockStudyOutputFolders } from "./study-output-fixture";

test.use({ channel: process.env.STUDYAPP_TEST_CHROME === "1" ? "chrome" : undefined, serviceWorkers: "block" });

const totals = { days: 30, flashcards: { sessions: 1, reviewed: 5 }, quiz: { sessions: 1, reviewed: 4, correct: 2 },
  review: { sessions: 0, reviewed: 0 } };
const suggestions = "Review a short batch of cards tomorrow. Try a brief quiz at the end of the week.";

async function seed(page: Page) {
  await page.goto("/#/workspace-beta");
  await page.evaluate(() => new Promise<void>((resolve, reject) => {
    const open = indexedDB.open("generic-study-app");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction(["cardProgress", "studySessions"], "readwrite");
      tx.onerror = () => reject(tx.error);
      tx.oncomplete = () => { db.close(); resolve(); };
      const recent = new Date(Date.now() - 3_600_000).toISOString();
      const session = { id: "private-quiz-id", mode: "quiz", startedAt: recent, completedAt: recent,
        reviewedCards: 4, correctAnswers: 2 };
      tx.objectStore("studySessions").put(session);
      tx.objectStore("studySessions").put({ ...session, id: "private-flashcards-id", mode: "flashcards", reviewedCards: 5 });
      tx.objectStore("studySessions").put({ ...session, id: "private-incomplete-id", mode: "review", completedAt: undefined });
      tx.objectStore("studySessions").put({ ...session, id: "private-old-id", mode: "review", completedAt: "2020-01-02T00:00:00.000Z" });
      tx.objectStore("cardProgress").put({ cardId: "private-card-id", score: 1, repetitions: 2, intervalDays: 2,
        nextReviewAt: recent, lastReviewedAt: recent, lapses: 1 });
    };
  }));
}

async function persisted(page: Page) {
  return page.evaluate(() => new Promise((resolve, reject) => {
    const open = indexedDB.open("generic-study-app");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction(["settings", "cardProgress", "studySessions"], "readonly");
      const progress = tx.objectStore("cardProgress").getAll();
      const sessions = tx.objectStore("studySessions").getAll();
      const note = tx.objectStore("settings").get("progress-ai-suggestions");
      tx.oncomplete = () => { db.close(); resolve({ progress: progress.result, sessions: sessions.result, notes: note.result?.value ?? [] }); };
      tx.onerror = () => reject(tx.error);
    };
  })) as Promise<{ progress: unknown[]; sessions: unknown[]; notes: unknown[] }>;
}

async function openProgress(page: Page) {
  await page.getByRole("button", { name: "Progress", exact: true }).click();
  return page.frameLocator("iframe[title='Progress workspace']").getByRole("region", { name: "AI study suggestions" });
}

test("Local Progress sends only the displayed totals after confirmation and saves a separate note", async ({ page }) => {
  const calls: unknown[] = [];
  await page.route("**/api/chatgpt-plan/connection", route => route.fulfill({ json: { connected: false, connectionState: "disconnected", planUsageAuthorized: false, scope: "current-windows-user" } }));
  await page.route("**/api/chatgpt-plan/progress-suggestions", (route) => {
    calls.push(route.request().postDataJSON());
    return route.fulfill({ json: { answer: suggestions } });
  });
  await seed(page);
  const panel = await openProgress(page);
  const generate = panel.getByRole("button", { name: "Get AI study suggestions" });
  await expect(generate.locator(".studyapp-feature-beta")).toHaveText("BETA");
  await expect(panel.getByRole("row", { name: /Quiz 1 4 2/ })).toBeVisible();
  await expect(generate).toBeDisabled();
  await panel.getByLabel("AI provider for suggestions").selectOption("chatgpt");
  expect(calls).toEqual([]);
  const initial = await persisted(page);
  page.once("dialog", async (dialog) => {
    expect(dialog.message()).toContain("displayed totals for completed sessions in the last 30 days");
    await dialog.dismiss();
  });
  await generate.click();
  await expect(panel.getByText("Cancelled. No progress totals were sent.")).toBeVisible();
  expect(calls).toEqual([]);
  page.once("dialog", (dialog) => dialog.accept());
  await generate.click();
  await expect(panel.getByText(suggestions)).toBeVisible();
  const suggestionSize = await panel.getByText(suggestions).evaluate(node => {
    const css = getComputedStyle(node);
    const root = getComputedStyle(document.documentElement);
    return { actual: parseFloat(css.fontSize), expected: parseFloat(root.fontSize) * parseFloat(css.getPropertyValue("--workspace-type-support")) };
  });
  expect(suggestionSize.actual).toBeCloseTo(suggestionSize.expected, 1);
  expect(calls).toEqual([{ confirmExternalRequest: true, snapshot: totals, language: "en" }]);
  expect(await persisted(page)).toEqual(initial);
  await panel.getByRole("button", { name: "Save suggestions", exact: true }).click();
  await expect(panel.getByRole("heading", { name: "Saved study suggestions", exact: true })).toBeVisible();
  expect(await persisted(page)).toEqual({ ...initial, notes: [suggestions] });
  await page.goto("/#/progress");
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Clear progress", exact: true }).click();
  await expect(page.getByText("Study progress removed.")).toBeVisible();
  expect(await persisted(page)).toEqual({ progress: [], sessions: [], notes: [suggestions] });
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Remove note" }).click();
  await expect(page.getByText("Suggestion note removed.")).toBeVisible();
  expect(await persisted(page)).toEqual({ progress: [], sessions: [], notes: [] });
});

test("Progress Ollama uses only the local runner and no sources or tools", async ({ page }) => {
  let remote = 0;
  let local = 0;
  await page.route("**/api/chatgpt-plan/progress-suggestions", (route) => { remote++; return route.abort(); });
  await page.route("**/api/local-model/ollama/models", (route) =>
    route.fulfill({ json: { models: ["offline-model"], webReady: false } }));
  await page.route("**/api/local-model/ollama/ask", (route) => {
    local++;
    expect(route.request().postDataJSON()).toEqual({ model: "offline-model", agent: false, passages: [],
      message: expect.stringContaining(JSON.stringify(totals)) });
    return route.fulfill({ json: { answer: suggestions } });
  });
  await seed(page);
  const panel = await openProgress(page);
  await panel.getByLabel("AI provider for suggestions").selectOption("ollama");
  expect(local).toBe(0);
  expect(remote).toBe(0);
  await panel.getByRole("button", { name: "Get AI study suggestions" }).click();
  await expect(panel.getByText(suggestions)).toBeVisible();
  const suggestionSize = await panel.getByText(suggestions).evaluate(node => {
    const css = getComputedStyle(node);
    const root = getComputedStyle(document.documentElement);
    return { actual: parseFloat(css.fontSize), expected: parseFloat(root.fontSize) * parseFloat(css.getPropertyValue("--workspace-type-support")) };
  });
  expect(suggestionSize.actual).toBeCloseTo(suggestionSize.expected, 1);
  expect(local).toBe(1);
  expect(remote).toBe(0);
});

// The production companion disk API is mocked in browser-only tests.
test.beforeEach(({ page }) => mockStudyOutputFolders(page));
