import { test, expect } from "@playwright/test";
import { PDFDocument } from "pdf-lib";
import { openTools } from "./workspace-dashboard";
import { mockStudyOutputFolders } from "./study-output-fixture";

test.use({ serviceWorkers: "block" });
test.beforeEach(({ page }) => mockStudyOutputFolders(page));
type Passage = { title: string; page: number; text: string };
const quote = (n: number) => `Synthetic source page ${n} describes a distinct learning concept.`;
const cases = [
  { title: "Learning Goals", endpoint: "create-learning-goals", create: "Create learning goals with AI", save: "Save learning goals", row: (p: Passage, source: number) => ({ objective: `Explain the material on page ${p.page}.`, source, quote: p.text }), size: 3, last: "Explain the material on page 8." },
  { title: "Key Points", endpoint: "create-key-points", create: "Create key points with AI", save: "Save key points", row: (p: Passage, source: number) => ({ point: `The concept on source page ${p.page} is distinct.`, source, quote: p.text }), size: 3, last: "The concept on source page 8 is distinct." },
  { title: "Important Terms", endpoint: "create-important-terms", create: "Create important terms with AI", save: "Save important terms", row: (p: Passage, source: number) => ({ term: `Concept ${p.page}`, definition: `The distinct learning concept on page ${p.page}.`, source, quote: p.text }), size: 3, last: "Concept 8" },
  { title: "Quiz", endpoint: "create-quiz", create: "Create quiz with AI", save: "Save quiz", row: (p: Passage, source: number) => ({ question: `Question about page ${p.page}?`, options: ["Correct", "Incorrect A", "Incorrect B", "Incorrect C"], correctIndex: 0, explanation: "The source supports this answer.", source, quote: p.text }), size: 3, last: "Question about page 8?" },
  { title: "Flashcards", endpoint: "create-flashcards", create: "Create flashcards with AI", save: "Save cards", row: (p: Passage, source: number) => ({ question: `Card for page ${p.page}?`, answer: `Concept from page ${p.page}.`, source, quote: p.text }), size: 5, last: "Card for page 8?" },
  { title: "Study Roadmaps", endpoint: "create-study-roadmap", create: "Create a Study Roadmap", save: "Save roadmap", row: (p: Passage, source: number) => ({ title: `Concept from page ${p.page}`, objective: "Explain the learning concept.", action: "Write down an example from the page.", source, quote: p.text }), size: 3, last: "Concept from page 8" },
] as const;

for (const c of cases) test(`${c.title} sends every page in bounded ordered batches after one consent`, async ({ page }) => {
  const calls: number[][] = [];
  await page.route("**/api/local-model/ollama/models", route => route.fulfill({ json: { models: ["offline"], webReady: false } }));
  await page.route("**/api/chatgpt-plan/models", route => route.fulfill({ json: { models: [{ slug: "model-a", displayName: "Model A" }] } }));
  await page.route("**/api/chatgpt-plan/connection", route => route.fulfill({ json: { connected: true, connectionState: "connected", planUsageAuthorized: true, connectionId: "full-material", scope: "current-windows-user", preparationRequired: false } }));
  await page.route("**/api/chatgpt-plan/" + c.endpoint, route => {
    const body = route.request().postDataJSON();
    expect(body.confirmExternalRequest).toBe(true);
    const passages: Passage[] = body.passages;
    calls.push(passages.map(p => p.page));
    expect(passages.length).toBeLessThanOrEqual(c.size);
    for (const p of passages) expect(p.text).toBe(quote(p.page));
    const rows = passages.map((p, index) => c.row(p, index + 1));
    const answer = c.title === "Study Roadmaps"
      ? { contents: [], chapters: [], sections: [], concepts: rows.slice(-1), references: [], diagrams: [], keywords: [], keyPhrases: [] }
      : rows;
    return route.fulfill({ json: { answer: JSON.stringify(answer) } });
  });
  const pdf = await PDFDocument.create();
  for (let i = 1; i <= 8; i++) pdf.addPage().drawText(quote(i), { x: 30, y: 700, size: 12 });
  await page.goto("/#/workspace-beta");
  await page.locator(".studyapp-left-tools input[type=file]").setInputFiles({ name: "complete.pdf", mimeType: "application/pdf", buffer: Buffer.from(await pdf.save()) });
  await page.getByLabel("AI provider").selectOption("chatgpt");
  await expect(page.getByLabel("Model", { exact: true })).toHaveValue("model-a");
  await openTools(page);
  await page.getByRole("button", { name: c.title, exact: true }).click();
  const dialog = page.getByRole("dialog", { name: c.title, exact: true });
  if (c.title !== "Study Roadmaps") await dialog.getByRole("button", { name: "With AI", exact: true }).click();
  expect(calls).toHaveLength(0);
  page.once("dialog", async consent => {
    expect(consent.message()).toContain("all 8 pages");
    expect(consent.message()).toContain(`in ${Math.ceil(8 / c.size)} requests`);
    expect(calls).toHaveLength(0);
    await consent.accept();
  });
  await dialog.getByRole("button", { name: c.create }).click();
  await expect(dialog.getByText(c.last, { exact: true })).toBeVisible();
  expect(calls.flat()).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  expect(calls).toHaveLength(Math.ceil(8 / c.size));
  await expect(dialog.getByRole("button", { name: c.save, exact: true })).toBeVisible();
  await dialog.getByRole("button", { name: c.save, exact: true }).click();
  await expect(dialog.getByText(/Saved in|saved in|Roadmap saved/).first()).toBeVisible();
  const stored = await page.evaluate(async () => new Promise<Record<string, unknown>[]>((resolve, reject) => {
    const open = indexedDB.open("generic-study-app");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const request = db.transaction("settings", "readonly").objectStore("settings").getAll();
      request.onerror = () => { reject(request.error); db.close(); };
      request.onsuccess = () => { resolve(request.result); db.close(); };
    };
  }));
  expect(JSON.stringify(stored)).toContain(c.last);
  if (c.title === "Important Terms" || c.title === "Key Points" || c.title === "Learning Goals") {
    const units = stored.find(row => row.key === "imported-study-units")?.value as { objectives: string[]; summary: string[]; keyTerms: string[] }[];
    expect(units[units.length - 1].objectives.length + units[units.length - 1].summary.length + units[units.length - 1].keyTerms.length).toBe(8);
  }
  if (c.title === "Quiz") {
    const decks = stored.find(row => row.key === "generated-ai-quizzes")?.value as { questions: unknown[] }[];
    expect(decks[decks.length - 1].questions).toHaveLength(8);
  }
  if (c.title === "Flashcards") expect(stored.find(row => row.key === "imported-flashcards")?.value).toHaveLength(8);

});

test("late-batch invalid evidence never publishes a partial Important Terms draft", async ({ page }) => {
  let count = 0;
  await page.route("**/api/local-model/ollama/models", route => route.fulfill({ json: { models: ["offline"], webReady: false } }));
  await page.route("**/api/local-model/ollama/ask", route => {
    count++;
    const passages: Passage[] = route.request().postDataJSON().passages;
    const answer = { term: "Concept " + count, definition: "A distinct concept from the selected source.", source: 1,
      quote: count === 3 ? "Invented unsupported evidence quote." : passages[0].text };
    return route.fulfill({ json: { answer: JSON.stringify([answer]) } });
  });
  const pdf = await PDFDocument.create();
  for (let i = 1; i <= 8; i++) pdf.addPage().drawText(quote(i), {x: 30, y: 700, size: 12});
  await page.goto("/#/workspace-beta");
  await page.locator(".studyapp-left-tools input[type=file]").setInputFiles({ name: "complete.pdf", mimeType: "application/pdf", buffer: Buffer.from(await pdf.save()) });
  await page.getByLabel("AI provider").selectOption("ollama");
  await page.getByLabel("Model", { exact: true }).selectOption("offline");
  await openTools(page);
  await page.getByRole("button", { name: "Important Terms", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Important Terms", exact: true });
  await dialog.getByRole("button", { name: "With AI", exact: true }).click();
  await dialog.getByRole("button", { name: "Create important terms with AI" }).click();
  await expect(dialog.getByRole("alert")).toBeVisible();
  expect(count).toBe(3);
  await expect(dialog.getByRole("button", { name: "Save important terms" })).toHaveCount(0);
});
