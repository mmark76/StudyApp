import { openTools } from "./workspace-dashboard";
import { expect, test } from "@playwright/test";
import { mockStudyOutputFolders } from "./study-output-fixture";
import { PDFDocument, StandardFonts } from "pdf-lib";

test.use({
  channel: process.env.STUDYAPP_TEST_CHROME === "1" ? "chrome" : undefined,
  serviceWorkers: "block",
});

const sourceText = "Mitochondria produce most ATP in many eukaryotic cells.";
const answer = { summary: "Mitochondria produce most ATP [S1].", mainPoints: ["ATP production is a mitochondrial function [S1]."] };
const file = { name: "biology.txt", mimeType: "text/plain", buffer: Buffer.from(sourceText) };

test("quick summaries reuse the selected file and require specific ChatGPT consent before saving", async ({ page }) => {
  const calls: unknown[] = [];
  let ollamaCalls = 0;
  await page.route("**/api/local-model/ollama/summarize-parts", async (route) => {
    ollamaCalls += 1;
    await route.abort();
  });
  await page.route("**/api/local-model/ollama/models", (route) =>
    route.fulfill({ json: { models: ["offline-model"], webReady: false } }));
  await page.route("**/api/chatgpt-plan/models", (route) =>
    route.fulfill({ json: { models: [{ slug: "model-a", displayName: "Model A" }] } }));
  await page.route("**/api/chatgpt-plan/connection", (route) => route.fulfill({
    json: { connected: true, connectionState: "connected", planUsageAuthorized: true,
      scope: "current-windows-user", preparationRequired: false, connectionId: "quick-summary-test" },
  }));
  await page.route("**/api/chatgpt-plan/summarize-parts", (route) => {
    calls.push(route.request().postDataJSON());
    return route.fulfill({ json: { answer: JSON.stringify(answer) } });
  });

  await page.goto("/#/workspace-beta");
  const tools = page.locator(".studyapp-left-tools");
  await tools.locator("input[type=file]").setInputFiles(file);
  await page.getByLabel("AI provider").selectOption("chatgpt");
  await expect(page.getByLabel("Model", { exact: true })).toHaveValue("model-a");
  await openTools(page);
  await page.getByRole("button", { name: "Summary of Uploaded Material", exact: true }).click();
  const toolDialog = page.getByRole("dialog", { name: "Summary of Uploaded Material", exact: true });
  const summary = toolDialog.getByRole("region", { name: "AI summary", exact: true });
  await expect(summary).toBeHidden();
  expect(calls).toEqual([]);
  page.once("dialog", async (dialog) => {
    expect(dialog.message()).toContain("biology.txt");
    expect(dialog.message()).toContain("1 initial chunks");
    await dialog.dismiss();
  });
  await toolDialog.getByRole("button", { name: "With AI", exact: true }).click();
  await expect(summary.getByText("Summary source: biology.txt")).toBeVisible();
  await expect(summary.getByText("Cancelled. No source text was sent.")).toBeVisible();
  await expect(toolDialog.getByRole("group", { name: "Tool mode" })).toHaveCount(0);
  await expect(toolDialog.getByRole("button", { name: "Manual", exact: true })).toHaveCount(0);
  await expect(toolDialog.getByRole("button", { name: "With AI", exact: true })).toHaveCount(0);
  await expect(summary.getByRole("button", { name: "Create summary with AI" })).toHaveCount(0);
  expect(calls).toEqual([]);

  page.once("dialog", (dialog) => dialog.accept());
  await summary.getByRole("button", { name: "Retry summary", exact: true }).click();
  await expect(summary.getByText(answer.summary)).toBeVisible();
  expect(calls).toEqual([expect.objectContaining({ confirmExternalRequest: true, phase: "extract", model: "model-a",
    parts: [expect.objectContaining({ documentTitle: "biology.txt", text: sourceText, citation: "[S1]" })] })]);
  expect(ollamaCalls).toBe(0);
  await expect(toolDialog.getByRole("group", { name: "Tool mode" })).toHaveCount(0);
  await expect(summary.getByRole("button", { name: "Retry summary" })).toHaveCount(0);
  expect(calls).toHaveLength(1);
  const stored = () => page.evaluate(() => new Promise<unknown[]>((resolve, reject) => {
    const open = indexedDB.open("generic-study-app");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const request = db.transaction("studyFiles", "readonly").objectStore("studyFiles").getAll();
      request.onsuccess = () => { resolve(request.result); db.close(); };
      request.onerror = () => { reject(request.error); db.close(); };
    };
  }));
  expect(await stored()).toEqual([]);
  await summary.getByRole("button", { name: "Save summary", exact: true }).click();
  await expect(summary.getByText("Saved locally in Library → Summaries.")).toBeVisible();
  expect(await stored()).toEqual([expect.objectContaining({ title: "Summary: biology.txt", generatedSummary: true })]);
  await expect(summary.getByRole("button", { name: "Retry summary" })).toHaveCount(0);
  await toolDialog.getByRole("button", { name: "Close tool" }).click();
  await page.getByRole("button", { name: "Summary of Uploaded Material", exact: true }).click();
  await expect(toolDialog.getByRole("button", { name: "With AI", exact: true })).toBeVisible();
  await toolDialog.getByRole("button", { name: "Manual", exact: true }).click();
  await expect(toolDialog.locator("iframe")).toHaveAttribute("src", "/#/summary?workspace=beta");
});

test("quick Ollama summary processes all PDF pages and combines without ChatGPT or sampling", async ({ page }) => {
  let externalCalls = 0, sampledCalls = 0;
  const requests: { model: string; language: string; phase: string; final: boolean; parts: { text: string; sourceIds: number[]; location?: string }[] }[] = [];
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const texts = Array.from({ length: 8 }, (_, index) => `Synthetic topic ${index + 1}: ${sourceText}`);
  for (const text of texts) pdf.addPage().drawText(text, { x: 20, y: 700, size: 12, font });
  const pdfFile = { name: "biology.pdf", mimeType: "application/pdf", buffer: Buffer.from(await pdf.save()) };
  await page.route("**/api/chatgpt-plan/summarize-parts", (route) => {
    externalCalls += 1; return route.abort();
  });
  await page.route("**/api/local-model/ollama/ask", (route) => {
    sampledCalls += 1; return route.abort();
  });
  await page.route("**/api/local-model/ollama/models", (route) =>
    route.fulfill({ json: { models: ["offline-model"], webReady: false } }));
  await page.route("**/api/local-model/ollama/summarize-parts", (route) => {
    const request = route.request().postDataJSON();
    requests.push(request);
    expect(request.model).toBe("offline-model");
    expect(request.language).toBe("en");
    const ids = request.parts.flatMap((part: { sourceIds: number[] }) => part.sourceIds);
    return route.fulfill({ json: { answer: JSON.stringify({
      summary: `Details [S${ids[0]}] [S${ids.at(-1)}]`, mainPoints: [`Point [S${ids[0]}]`],
    }) } });
  });
  await page.goto("/#/workspace-beta");
  await page.getByLabel("AI provider").selectOption("ollama");
  await page.getByLabel("Model", { exact: true }).selectOption("offline-model");
  await page.locator(".studyapp-left-tools input[type=file]").setInputFiles(pdfFile);
  await openTools(page);
  await page.getByRole("button", { name: "Summary of Uploaded Material", exact: true }).click();
  const toolDialog = page.getByRole("dialog", { name: "Summary of Uploaded Material", exact: true });
  await toolDialog.getByRole("button", { name: "With AI", exact: true }).click();
  const summary = toolDialog.getByRole("region", { name: "AI summary", exact: true });
  await expect(summary.getByText("All 8 readable pages or sections (8 chunks) were processed locally.")).toBeVisible();
  expect(externalCalls).toBe(0);
  expect(sampledCalls).toBe(0);
  expect(requests.map(({ phase, final }) => ({ phase, final }))).toEqual([
    { phase: "extract", final: false }, { phase: "extract", final: false }, { phase: "combine", final: true },
  ]);
  expect(requests.slice(0, 2).flatMap(({ parts }) => parts.map(({ text }) => text))).toEqual(texts);
  expect(requests.slice(0, 2).flatMap(({ parts }) => parts.flatMap(({ sourceIds }) => sourceIds))).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  await expect(summary.getByText("Details [S1] [S8]", { exact: true })).toBeVisible();
  await summary.getByText("Source references", { exact: true }).click();
  await expect(summary.getByText("[S1] biology.pdf · page 1 · excerpt 1", { exact: true })).toBeVisible();
  await expect(summary.getByText("[S8] biology.pdf · page 8 · excerpt 8", { exact: true })).toBeVisible();
  await expect(summary.getByRole("button", { name: "Save summary", exact: true })).toBeVisible();
  await expect(summary.getByRole("button", { name: "Create summary with AI" })).toHaveCount(0);
  await expect(summary.getByRole("button", { name: "Retry summary" })).toHaveCount(0);
  await expect(toolDialog.getByRole("group", { name: "Tool mode" })).toHaveCount(0);
});

test("quick ChatGPT summary identifies a rejected provider request without saving a draft", async ({ page }) => {
  await page.route("**/api/local-model/ollama/models", (route) =>
    route.fulfill({ json: { models: ["offline-model"], webReady: false } }));
  await page.route("**/api/chatgpt-plan/models", (route) =>
    route.fulfill({ json: { models: [{ slug: "model-a", displayName: "Model A" }] } }));
  await page.route("**/api/chatgpt-plan/connection", (route) => route.fulfill({
    json: { connected: true, connectionState: "connected", planUsageAuthorized: true,
      scope: "current-windows-user", preparationRequired: false, connectionId: "quick-summary-test" },
  }));
  await page.route("**/api/chatgpt-plan/summarize-parts", (route) =>
    route.fulfill({ status: 400, json: { code: "provider_request_invalid", error: "private diagnostic" } }));
  await page.goto("/#/workspace-beta");
  await page.locator(".studyapp-left-tools input[type=file]").setInputFiles(file);
  await page.getByLabel("AI provider").selectOption("chatgpt");
  await expect(page.getByLabel("Model", { exact: true })).toHaveValue("model-a");
  await openTools(page);
  await page.getByRole("button", { name: "Summary of Uploaded Material", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Summary of Uploaded Material", exact: true });
  page.once("dialog", (confirmation) => confirmation.accept());
  await dialog.getByRole("button", { name: "With AI", exact: true }).click();
  await expect(dialog.getByRole("alert")).toContainText("ChatGPT did not accept the request format");
  await expect(dialog.getByRole("alert")).not.toContainText("private diagnostic");
  await expect(dialog.getByRole("button", { name: "Save summary", exact: true })).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: "Retry summary", exact: true })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Manual", exact: true })).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: "With AI", exact: true })).toHaveCount(0);
});

test("AI summary is a single choice while generation is running and cancellation offers retry", async ({ page }) => {
  let signalRequest!: () => void;
  let releaseRequest!: () => void;
  const started = new Promise<void>((resolve) => { signalRequest = resolve; });
  const held = new Promise<void>((resolve) => { releaseRequest = resolve; });
  await page.route("**/api/local-model/ollama/models", (route) =>
    route.fulfill({ json: { models: ["offline-model"], webReady: false } }));
  await page.route("**/api/local-model/ollama/summarize-parts", async (route) => {
    signalRequest();
    await held;
    await route.fulfill({ json: { answer: JSON.stringify(answer) } }).catch(() => undefined);
  });
  await page.goto("/#/workspace-beta");
  await page.getByLabel("AI provider").selectOption("ollama");
  await page.getByLabel("Model", { exact: true }).selectOption("offline-model");
  await page.locator(".studyapp-left-tools input[type=file]").setInputFiles(file);
  await openTools(page);
  await page.getByRole("button", { name: "Summary of Uploaded Material", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Summary of Uploaded Material", exact: true });
  await expect(dialog.getByRole("button", { name: "Manual", exact: true })).toBeVisible();
  await dialog.getByRole("button", { name: "With AI", exact: true }).click();
  await started;
  try {
    await expect(dialog.getByRole("status")).toContainText("Preparing a draft summary");
    await expect(dialog.getByRole("button", { name: "Manual", exact: true })).toHaveCount(0);
    await expect(dialog.getByRole("button", { name: "With AI", exact: true })).toHaveCount(0);
    await expect(dialog.getByRole("button", { name: "Create summary with AI" })).toHaveCount(0);
    await expect(dialog.getByRole("button", { name: "Retry summary" })).toHaveCount(0);
    await dialog.getByRole("button", { name: "Cancel summary", exact: true }).click();
    await expect(dialog.getByRole("status")).toContainText("Cancelled");
    await expect(dialog.getByRole("button", { name: "Retry summary" })).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Save summary" })).toHaveCount(0);
  } finally {
    releaseRequest();
  }
});

test("ChatGPT PDF summary sends only readable text; explicitly reports textless pages and never uploads the original", async ({ page }) => {
  const calls: { phase: string; parts: { text: string; citation: string }[] }[] = [];
  let originalCalls = 0, localCalls = 0, invalidCitation = false;
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  pdf.addPage().drawText("Synthetic first page", { x: 20, y: 700, size: 12, font });
  pdf.addPage(); // no extractable text
  pdf.addPage().drawText("Synthetic last page", { x: 20, y: 700, size: 12, font });
  await page.route("**/api/local-model/ollama/models", route => route.fulfill({ json: { models: ["offline-model"], webReady: false } }));
  await page.route("**/api/chatgpt-plan/models", route => route.fulfill({ json: { models: [{ slug: "model-a", displayName: "Model A" }] } }));
  await page.route("**/api/chatgpt-plan/connection", route => route.fulfill({
    json: { connected: true, connectionState: "connected", planUsageAuthorized: true,
      scope: "current-windows-user", preparationRequired: false, connectionId: "pdf-test" },
  }));
  await page.route("**/api/chatgpt-plan/summarize-pdf", route => { originalCalls++; return route.abort(); });
  await page.route("**/api/local-model/ollama/summarize-parts", route => { localCalls++; return route.abort(); });
  await page.route("**/api/chatgpt-plan/summarize-parts", route => {
    const body = route.request().postDataJSON();
    calls.push(body);
    expect(body.confirmExternalRequest).toBe(true);
    const citations = body.phase === "extract" ? body.parts[0].citation : "[S1, p. 1] [S1, p. 3]";
    return route.fulfill({ json: { answer: JSON.stringify({
      summary: "Theory " + (invalidCitation ? "[S1, p. 2]" : citations), mainPoints: ["Evidence " + citations],
    }) } });
  });
  await page.goto("/#/workspace-beta");
  await page.locator(".studyapp-left-tools input[type=file]").setInputFiles({ name: "synthetic.pdf", mimeType: "application/pdf", buffer: Buffer.from(await pdf.save()) });
  await page.getByLabel("AI provider").selectOption("chatgpt");
  await expect(page.getByLabel("Model", { exact: true })).toHaveValue("model-a");
  await openTools(page);
  await page.getByRole("button", { name: "Summary of Uploaded Material", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Summary of Uploaded Material", exact: true });
  await expect(dialog.getByText(/AI studies readable text only/)).toBeVisible();
  const summary = dialog.getByRole("region", { name: "AI summary", exact: true });
  page.once("dialog", async consent => {
    expect(consent.message()).toContain("1 PDF pages have no extractable text");
    expect(consent.message()).toContain("original files are not uploaded");
    await consent.dismiss();
  });
  await dialog.getByRole("button", { name: "With AI", exact: true }).click();
  await expect(summary.getByText("Cancelled. No source text was sent.")).toBeVisible();
  expect(calls).toHaveLength(0);
  page.once("dialog", consent => consent.accept());
  await summary.getByRole("button", { name: "Retry summary" }).click();
  await expect(summary.getByText("Theory [S1, p. 1] [S1, p. 3]", { exact: true })).toBeVisible();
  await expect(summary.getByText(/1 PDF pages had no extractable text and were not analyzed/)).toBeVisible();
  expect(calls.filter(c => c.phase === "extract").flatMap(c => c.parts.map(p => p.text))).toEqual(["Synthetic first page", "Synthetic last page"]);
  expect(originalCalls).toBe(0);
  expect(localCalls).toBe(0);
  await summary.getByRole("button", { name: "Discard summary" }).click();
  await dialog.getByRole("button", { name: "Close tool" }).click();
  await page.getByRole("button", { name: "Summary of Uploaded Material", exact: true }).click();
  invalidCitation = true;
  page.once("dialog", consent => consent.accept());
  await dialog.getByRole("button", { name: "With AI", exact: true }).click();
  await expect(summary.getByRole("alert")).toBeVisible();
  await expect(summary.getByRole("button", { name: "Save summary" })).toHaveCount(0);
  expect(originalCalls).toBe(0);
});

// The production companion disk API is mocked in browser-only tests.
test.beforeEach(({ page }) => mockStudyOutputFolders(page));
