import { openTools } from "./workspace-dashboard";
import { expect, test } from "@playwright/test";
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
  await page.route("**/api/local-model/ollama/ask", async (route) => {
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

test("quick Ollama summary is labeled as sampled and never uses ChatGPT", async ({ page }) => {
  let externalCalls = 0;
  let localCalls = 0;
  const pdf = await PDFDocument.create();
  const pdfPage = pdf.addPage();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  pdfPage.drawText(sourceText, { x: 20, y: 700, size: 12, font });
  const pdfFile = { name: "biology.pdf", mimeType: "application/pdf", buffer: Buffer.from(await pdf.save()) };
  await page.route("**/api/chatgpt-plan/summarize-parts", (route) => {
    externalCalls += 1;
    return route.abort();
  });
  await page.route("**/api/local-model/ollama/models", (route) =>
    route.fulfill({ json: { models: ["offline-model"], webReady: false } }));
  await page.route("**/api/local-model/ollama/ask", (route) => {
    localCalls += 1;
    expect(route.request().postDataJSON()).toEqual({ model: "offline-model",
      message: expect.stringContaining("This is a sampled summary"), agent: false, pdfOverview: "sampled", task: "sampled-summary",
      passages: [{ title: "biology.pdf", page: 1, text: sourceText }] });
    return route.fulfill({ json: { answer: JSON.stringify(answer) } });
  });
  await page.goto("/#/workspace-beta");
  await page.getByLabel("Model", { exact: true }).selectOption("offline-model");
  await page.locator(".studyapp-left-tools input[type=file]").setInputFiles(pdfFile);
  await openTools(page);
  await page.getByRole("button", { name: "Summary of Uploaded Material", exact: true }).click();
  const toolDialog = page.getByRole("dialog", { name: "Summary of Uploaded Material", exact: true });
  await toolDialog.getByRole("button", { name: "With AI", exact: true }).click();
  const summary = toolDialog.getByRole("region", { name: "AI summary", exact: true });
  await expect(summary.getByText("Sampled summary: 1 of 1 readable excerpts, not a full-document summary.")).toBeVisible();
  expect(externalCalls).toBe(0);
  expect(localCalls).toBe(1);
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
  await page.route("**/api/local-model/ollama/ask", async (route) => {
    signalRequest();
    await held;
    await route.fulfill({ json: { answer: JSON.stringify(answer) } }).catch(() => undefined);
  });
  await page.goto("/#/workspace-beta");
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
