import { expect, test, type Page } from "@playwright/test";
import { mockStudyOutputFolders } from "./study-output-fixture";

test.use({ channel: process.env.STUDYAPP_TEST_CHROME === "1" ? "chrome" : undefined, serviceWorkers: "block" });

const card = { id: "ai-review-card", unitId: "ai-review-unit", number: 1,
  question: "Why does ice float?", answer: "Ice is less dense than liquid water.", tags: [] };
const explanation = "Ice takes up more space for the same mass, so its lower density lets it float.";

async function seed(page: Page) {
  await page.goto("/#/workspace-beta");
  await page.evaluate((item) => new Promise<void>((resolve, reject) => {
    const open = indexedDB.open("generic-study-app");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction(["settings", "cardProgress"], "readwrite");
      tx.onerror = () => reject(tx.error);
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.objectStore("settings").put({ key: "imported-study-units", value: [{ id: item.unitId, number: 1,
        title: "AI Review test", summary: [], objectives: [], keyTerms: [] }] });
      tx.objectStore("settings").put({ key: "imported-flashcards", value: [item] });
      tx.objectStore("cardProgress").put({ cardId: item.id, score: 1, repetitions: 1, intervalDays: 1,
        nextReviewAt: "2020-01-02T00:00:00.000Z", lastReviewedAt: "2020-01-01T00:00:00.000Z", lapses: 0 });
    };
  }), card);
}

async function persistedReview(page: Page) {
  return page.evaluate(() => new Promise((resolve, reject) => {
    const open = indexedDB.open("generic-study-app");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction(["settings", "cardProgress", "studySessions"], "readonly");
      const progress = tx.objectStore("cardProgress").getAll();
      const sessions = tx.objectStore("studySessions").getAll();
      const aid = tx.objectStore("settings").get("review-ai-explanations");
      const cards = tx.objectStore("settings").get("imported-flashcards");
      tx.oncomplete = () => { db.close(); resolve({ progress: progress.result, sessions: sessions.result,
        aid: aid.result?.value ?? [], cards: cards.result?.value ?? [] }); };
      tx.onerror = () => reject(tx.error);
    };
  })) as Promise<{ progress: unknown[]; sessions: unknown[]; aid: unknown[]; cards: unknown[] }>;
}

async function openReview(page: Page) {
  await page.getByRole("button", { name: "Review", exact: true }).click();
  return page.frameLocator("iframe[title='Review workspace']");
}

test("Local Review does not send declined card text or change rating state; a saved explanation reopens", async ({ page }) => {
  const calls: unknown[] = [];
  await page.route("**/api/chatgpt-plan/connection", (route) => route.fulfill({
    json: { connected: true, connectionState: "connected", planUsageAuthorized: true,
      scope: "current-windows-user", preparationRequired: false, connectionId: "review-ai-test" },
  }));
  await page.route("**/api/chatgpt-plan/models", (route) =>
    route.fulfill({ json: { models: [{ slug: "model-a", displayName: "Model A" }] } }));
  await page.route("**/api/chatgpt-plan/explain-review-card", (route) => {
    calls.push(route.request().postDataJSON());
    return route.fulfill({ json: { answer: explanation } });
  });
  await seed(page);
  const review = await openReview(page);
  const create = review.getByRole("button", { name: "Explain this card with AI" });
  await expect(create).toHaveCount(0);
  await expect(review.getByRole("heading", { name: card.question })).toBeVisible();
  await review.getByRole("button", { name: "Show answer" }).click();
  await expect(create).toBeDisabled();
  await expect(create.locator(".studyapp-feature-beta")).toHaveText("BETA");
  await review.getByLabel("AI provider for this review").selectOption("chatgpt");
  await expect(create).toBeEnabled();
  expect(calls).toEqual([]);
  const initial = await persistedReview(page);
  page.once("dialog", async (dialog) => {
    expect(dialog.message()).toContain("only this card’s question and answer");
    await dialog.dismiss();
  });
  await create.click();
  await expect(review.getByText("Cancelled. No card text was sent.")).toBeVisible();
  expect(calls).toEqual([]);
  page.once("dialog", (dialog) => dialog.accept());
  await create.click();
  await expect(review.getByText(explanation)).toBeVisible();
  const explanationSize = await review.getByText(explanation).evaluate(node => {
    const css = getComputedStyle(node);
    const root = getComputedStyle(document.documentElement);
    return { actual: parseFloat(css.fontSize), expected: parseFloat(root.fontSize) * parseFloat(css.getPropertyValue("--workspace-type-body")) };
  });
  expect(explanationSize.actual).toBeCloseTo(explanationSize.expected, 1);
  expect(calls).toEqual([{ confirmExternalRequest: true, language: "en", model: "model-a",
    card: { question: card.question, answer: card.answer } }]);
  expect(await persistedReview(page)).toEqual(initial);
  await review.getByRole("button", { name: "Save explanation" }).click();
  await expect(review.getByRole("heading", { name: "Saved explanation" })).toBeVisible();
  await expect(review.getByRole("button", { name: /Known/ })).toBeEnabled();
  expect(await persistedReview(page)).toEqual({ ...initial, aid: [
    { cardId: card.id, revision: expect.stringMatching(/^[a-f0-9]{64}$/), explanation },
  ] });
  await page.reload();
  const reopened = await openReview(page);
  await reopened.getByRole("button", { name: "Show answer" }).click();
  await expect(reopened.getByText(explanation)).toBeVisible();
  expect(calls).toHaveLength(1);
});

test("Ollama Review stays local with tools disabled", async ({ page }) => {
  let remote = 0;
  let local = 0;
  await page.route("**/api/chatgpt-plan/explain-review-card", (route) => { remote++; return route.abort(); });
  await page.route("**/api/local-model/ollama/models", (route) =>
    route.fulfill({ json: { models: ["offline-model"], webReady: false } }));
  await page.route("**/api/local-model/ollama/ask", (route) => {
    local++;
    expect(route.request().postDataJSON()).toEqual({ model: "offline-model", agent: false, passages: [],
      message: expect.stringContaining(JSON.stringify({ question: card.question, answer: card.answer })) });
    return route.fulfill({ json: { answer: explanation } });
  });
  await seed(page);
  const review = await openReview(page);
  await review.getByRole("button", { name: "Show answer" }).click();
  await review.getByLabel("AI provider for this review").selectOption("ollama");
  await review.getByRole("button", { name: "Explain this card with AI" }).click();
  await expect(review.getByText(explanation)).toBeVisible();
  const explanationSize = await review.getByText(explanation).evaluate(node => {
    const css = getComputedStyle(node);
    const root = getComputedStyle(document.documentElement);
    return { actual: parseFloat(css.fontSize), expected: parseFloat(root.fontSize) * parseFloat(css.getPropertyValue("--workspace-type-body")) };
  });
  expect(explanationSize.actual).toBeCloseTo(explanationSize.expected, 1);
  expect(local).toBe(1);
  expect(remote).toBe(0);
});

// The production companion disk API is mocked in browser-only tests.
test.beforeEach(({ page }) => mockStudyOutputFolders(page));

test("the existing Review migrates a due legacy card to persisted local FSRS on rating", async ({ page }) => {
  const aiCalls: string[] = [];
  page.on("request", (request) => {
    if (/\/(?:ask|summarize-parts|explain-review-card)(?:\?|$)/.test(request.url())) aiCalls.push(request.url());
  });
  await seed(page);
  const review = await openReview(page);
  const before = await persistedReview(page);
  expect(before.progress[0]).not.toHaveProperty("fsrs");
  await review.getByRole("button", { name: "Show answer" }).click();
  await review.getByRole("button", { name: /Known/ }).click();
  // The E2E build injects one failed final-card transaction. A failed
  // write must not migrate the legacy memory or create a review session.
  await expect(review.getByText("Review progress could not be saved.")).toBeVisible();
  expect(await persistedReview(page)).toEqual(before);
  await review.getByRole("button", { name: "Retry saving" }).click();
  await expect(review.getByRole("heading", { name: "Review complete" })).toBeVisible();
  const after = await persistedReview(page);
  expect(after.progress).toHaveLength(1);
  expect(after.progress[0]).toMatchObject({
    cardId: card.id, score: 2, repetitions: 2, lapses: 0,
    fsrs: { version: 1, stability: expect.any(Number), difficulty: expect.any(Number), state: 2, learningSteps: 0 },
  });
  const result = after.progress[0] as {nextReviewAt: string; lastReviewedAt: string};
  expect(Date.parse(result.nextReviewAt)).toBeGreaterThan(Date.parse(result.lastReviewedAt));
  expect(after.sessions).toHaveLength(1);
  expect(aiCalls).toEqual([]);
  await page.reload();
  await expect(page.getByRole("button", { name: "Review", exact: true })).toBeVisible();
  expect(await persistedReview(page)).toEqual(after);
  const reopened = await openReview(page);
  await expect(reopened.getByRole("heading", { name: "There are no cards due for review" })).toBeVisible();
});
