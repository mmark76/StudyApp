import { expect, test, type Page } from "@playwright/test";
import { mockStudyOutputFolders } from "./study-output-fixture";
import { PDFDocument } from "pdf-lib";

type Passage = { title: string; page: number; text: string };
const quote = (page: number) => `Synthetic source page ${page} covers a distinct concept.`;
async function openFlashcards(page: Page, count = 11) {
  await page.route("**/api/local-model/ollama/models", route => route.fulfill({ json: { models: ["fixture"], webReady: false } }));
  await page.goto("/#/workspace-beta");
  await page.getByLabel("AI provider").selectOption("ollama");
  await page.getByLabel("Model", { exact: true }).selectOption("fixture");
  const pdf = await PDFDocument.create();
  for (let i = 1; i <= count; i++) pdf.addPage().drawText(quote(i));
  await page.locator(".studyapp-left-tools input[type=file]").setInputFiles({
    name: "multi-page.pdf", mimeType: "application/pdf", buffer: Buffer.from(await pdf.save()),
  });
  await page.locator(".studyapp-right-tools").getByRole("button", { name: "Flashcards", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Flashcards", exact: true });
  await dialog.getByRole("button", { name: "With AI", exact: true }).click();
  return dialog;
}

const card = (passage: Passage, index: number) => ({
  question: `Question for page ${passage.page}`, answer: `Answer for page ${passage.page}`,
  source: index + 1, quote: passage.text,
});
function readCards(page: Page) {
  return page.evaluate(() => new Promise<unknown[]>((resolve, reject) => {
    const open = indexedDB.open("generic-study-app");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const get = db.transaction("settings", "readonly").objectStore("settings").get("imported-flashcards");
      get.onsuccess = () => { resolve(get.result?.value ?? []); db.close(); };
      get.onerror = () => { reject(get.error); db.close(); };
    };
  }));
}

test("Ollama full-document Flashcards cancel stops further batches and retry covers every page before explicit atomic save", async ({ page }) => {
  let cloud = 0, web = 0, calls: number[][] = [], hold = true;
  const prepared: unknown[] = [], written: Record<string, unknown>[] = [];
  let capabilityChecks = 0;
  await page.route("**/api/study-output/*", route => {
    const body = route.request().postDataJSON();
    if (route.request().url().endsWith("/capability")) {
      capabilityChecks++;
      expect(body).toEqual({});
      return route.fulfill({ json: { supported: true } });
    }
    if (route.request().url().endsWith("/prepare")) {
      prepared.push(body);
      return route.fulfill({ json: { prepared: true } });
    }
    written.push(body);
    // Simulate a disk error after the original browser database succeeds.
    return written.length === 1 ? route.fulfill({ status: 400, json: { error: "Disk unavailable" } })
      : route.fulfill({ json: { saved: true } });
  });
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route("https://ollama.com/**", route => { web++; return route.abort(); });
  await page.route("**/api/chatgpt-plan/create-flashcards", route => { cloud++; return route.abort(); });
  await page.route("**/api/local-model/ollama/ask", async route => {
    const body = route.request().postDataJSON();
    const passages = body.passages as Passage[];
    expect(body).toEqual({ model: "fixture", message: expect.stringContaining("JSON array"), agent: false, pdfOverview: "sampled", passages });
    expect(passages.length).toBeLessThanOrEqual(5);
    expect(passages.map(p => p.text)).toEqual(passages.map(p => quote(p.page)));
    calls.push(passages.map(p => p.page));
    if (hold && calls.length === 2) await gate;
    const cards = passages.map(card);
    if (passages[0].page === 6) cards.push({ ...cards[0], question: "Question for page 1" });
    await route.fulfill({ json: { answer: JSON.stringify(cards), sources: [] } }).catch(() => undefined);
  });
  const dialog = await openFlashcards(page);
  expect(capabilityChecks).toBe(0);
  expect(prepared).toEqual([]);
  expect(written).toEqual([]);
  await expect(dialog.getByRole("button", { name: "Create flashcards with AI" }).locator(".studyapp-feature-beta")).toHaveText("BETA");
  await dialog.getByRole("button", { name: "Create flashcards with AI" }).click();
  try {
    await expect(dialog.getByRole("status")).toContainText("1/3 completed (2 remaining)");
    await expect.poll(() => calls.length).toBe(2);
    await expect(dialog.getByRole("button", { name: "Save cards" })).toHaveCount(0);
    await dialog.getByRole("button", { name: "Cancel flashcards" }).click();
    await expect(dialog.getByRole("status")).toContainText("No further local batches will run");
  } finally { hold = false; release(); }
  expect(await readCards(page)).toEqual([]);
  expect(capabilityChecks).toBe(1);
  expect(prepared).toEqual([{ tool: "flashcards" }]);
  expect(written).toEqual([]);
  expect(calls).toEqual([[1,2,3,4,5], [6,7,8,9,10]]);

  await dialog.getByRole("button", { name: "Retry flashcards" }).click();
  await expect(dialog.getByRole("heading", { name: "Review draft cards" })).toBeVisible();
  expect(calls).toEqual([[1,2,3,4,5], [6,7,8,9,10], [1,2,3,4,5], [6,7,8,9,10], [11]]);
  await expect(dialog.getByText("Processed all 11 readable pages or sections", { exact: false })).toBeVisible();
  await expect(dialog.getByText("1 duplicate questions omitted", { exact: false })).toBeVisible();
  await expect(dialog.getByText("Excerpt 11 · Page 11: " + quote(11), { exact: true })).toBeVisible();
  await expect(dialog.getByText("Question for page 1", { exact: true })).toHaveCount(1);
  expect(await readCards(page)).toEqual([]);
  expect(capabilityChecks).toBe(1);
  expect(prepared).toEqual([{ tool: "flashcards" }, { tool: "flashcards" }]);
  expect(written).toEqual([]);
  await dialog.getByRole("button", { name: "Save cards" }).click();
  await expect(dialog.getByText("Cards saved in a new practice chapter.")).toBeVisible();
  expect(await readCards(page)).toHaveLength(11);
  expect(written).toHaveLength(1);
  expect(written[0]).toMatchObject({ tool: "flashcards", title: "multi-page.pdf", content: { cards: Array.from({ length: 11 }, (_, i) => ({ question: `Question for page ${i+1}`, answer: `Answer for page ${i+1}`, tags: [] })) } });
  expect(written[0].id).toMatch(/^[0-9]{8}T[0-9]{9}Z-[a-f0-9]{32}$/);
  expect(JSON.stringify(written[0])).not.toContain("Synthetic source page");
  await dialog.getByRole("button", { name: "Retry file copy" }).click();
  await expect(dialog.getByRole("button", { name: "Retry file copy" })).toHaveCount(0);
  expect(written).toEqual([written[0], written[0]]);
  expect(await readCards(page)).toHaveLength(11);
  expect(cloud).toBe(0);
  expect(web).toBe(0);
});

test("An invalid later batch publishes no partial draft and a retry is possible", async ({ page }) => {
  let fail = true, count = 0;
  await page.route("**/api/local-model/ollama/ask", route => {
    const passages = route.request().postDataJSON().passages as Passage[];
    count++;
    const draft = passages.map(card);
    if (fail && passages[0].page === 6) draft[0].quote = "A fabricated unsupported quotation.";
    return route.fulfill({ json: { answer: JSON.stringify(draft), sources: [] } });
  });
  const dialog = await openFlashcards(page, 6);
  await dialog.getByRole("button", { name: "Create flashcards with AI" }).click();
  await expect(dialog.getByRole("alert")).toContainText("No cards were saved.");
  await expect(dialog.getByRole("button", { name: "Save cards" })).toHaveCount(0);
  expect(await readCards(page)).toEqual([]);
  expect(count).toBe(3);
  await expect(dialog.getByRole("alert")).toContainText("Batch 2/2 failed (1 completed)");
  await expect(dialog.getByRole("alert")).toContainText("Evidence quotes did not match");
  await expect(dialog.getByRole("alert")).not.toContainText("fabricated");
  fail = false;
  await dialog.getByRole("button", { name: "Retry flashcards" }).click();
  await expect(dialog.getByRole("heading", { name: "Review draft cards" })).toBeVisible();
  expect(count).toBe(5);
  expect(await readCards(page)).toEqual([]);
});

test("21-batch Ollama Flashcards recover from malformed output and explicitly count an empty batch", async ({ page }) => {
  test.setTimeout(60_000);
  const calls: number[] = [];
  let corrected = false;
  await page.route("**/api/local-model/ollama/ask", route => {
    const body = route.request().postDataJSON();
    const passages = body.passages as Passage[];
    const first = passages[0].page;
    calls.push(first);
    if (first === 1) return route.fulfill({ json: { answer: "[]", sources: [] } });
    if (first === 96 && !corrected) {
      corrected = true;
      return route.fulfill({ json: { answer: "private invalid model text", sources: [] } });
    }
    if (first === 96) expect(body.message).toContain("previous response did not pass validation");
    return route.fulfill({ json: { answer: JSON.stringify([card(passages[0], 0)]), sources: [] } });
  });
  const dialog = await openFlashcards(page, 105);
  await dialog.getByRole("button", { name: "Create flashcards with AI" }).click();
  await expect(dialog.getByRole("heading", { name: "Review draft cards" })).toBeVisible({ timeout: 30_000 });
  await expect(dialog.getByText("105 excerpts in 21 batches", { exact: false })).toBeVisible();
  await expect(dialog.getByText("1 batches returned no cards", { exact: false })).toBeVisible();
  expect(calls).toEqual([...Array.from({ length: 20 }, (_, i) => 1 + i * 5), 96, 101]);
  expect(await readCards(page)).toEqual([]);
});

test("persistent local timeout identifies exact failed batch and does not retry or publish partial cards", async ({ page }) => {
  let calls = 0;
  await page.route("**/api/local-model/ollama/ask", route => {
    const passages = route.request().postDataJSON().passages as Passage[];
    calls++;
    if (calls === 2) return route.fulfill({ status: 500, json: { error: "Ollama (fixture) did not finish in 15 minutes. Try a faster local model or a shorter question." } });
    return route.fulfill({ json: { answer: JSON.stringify([card(passages[0], 0)]), sources: [] } });
  });
  const dialog = await openFlashcards(page, 11);
  await dialog.getByRole("button", { name: "Create flashcards with AI" }).click();
  await expect(dialog.getByRole("alert")).toContainText("Batch 2/3 failed (1 completed)");
  await expect(dialog.getByRole("alert")).toContainText("within 15 minutes");
  await expect(dialog.getByRole("button", { name: "Save cards" })).toHaveCount(0);
  expect(calls).toBe(2);
  expect(await readCards(page)).toEqual([]);
});

test("a portable desktop explicitly skips Windows file operations and retains the reviewed StudyApp save", async ({ page }) => {
  const calls: string[] = [];
  await page.route("**/api/study-output/*", route => {
    const action = new URL(route.request().url()).pathname.split("/").at(-1) ?? "";
    calls.push(action);
    if (action === "capability") {
      expect(route.request().postDataJSON()).toEqual({});
      return route.fulfill({ json: { supported: false } });
    }
    return route.abort();
  });
  await page.route("**/api/local-model/ollama/ask", route => {
    const passages = route.request().postDataJSON().passages as Passage[];
    return route.fulfill({ json: { answer: JSON.stringify(passages.map(card)), sources: [] } });
  });
  const dialog = await openFlashcards(page, 1);
  expect(calls).toEqual([]);
  await dialog.getByRole("button", { name: "Create flashcards with AI" }).click();
  await expect(dialog.getByRole("heading", { name: "Review draft cards" })).toBeVisible();
  expect(await readCards(page)).toEqual([]);
  expect(calls).toEqual(["capability"]);
  await dialog.getByRole("button", { name: "Save cards" }).click();
  await expect(dialog.getByText("Cards saved in a new practice chapter.")).toBeVisible();
  await expect(dialog.getByText("Saved in StudyApp. File copies to Documents are available on Windows only for now.")).toBeVisible();
  expect(calls).toEqual(["capability"]);
  expect(await readCards(page)).toHaveLength(1);
});

// The production companion disk API is mocked in browser-only tests.
test.beforeEach(({ page }) => mockStudyOutputFolders(page));
