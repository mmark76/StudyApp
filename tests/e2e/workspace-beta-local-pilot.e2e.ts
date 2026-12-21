import { expect, test } from "@playwright/test";
import { PDFDocument } from "pdf-lib";

test.beforeEach(async ({ page }) => {
  await page.route("https://api.github.com/**", (route) => route.abort());
  await page.route("**/api/local-session", (route) => route.fulfill({ json: { ok: true } }));
  await page.route("**/api/chatgpt-plan/connection", (route) => route.fulfill({ json: {
    connected: false, planUsageAuthorized: false, connectionState: "disconnected", scope: "current-windows-user",
  } }));
  await page.route("**/api/local-model/ollama/models", (route) => route.fulfill({ json: {
    models: ["test-ollama"], webReady: false,
  } }));
  await page.goto("/#/workspace-beta");
});

test("the Local Talk Bar opens with Ollama and model controls centered below it", async ({ page }) => {
  const provider = page.getByLabel("AI provider");
  await expect(provider).toHaveValue("ollama");
  await expect(provider.locator("option")).toHaveCount(3);
  const input = page.getByRole("textbox", { name: "Talk Bar" });
  const model = page.getByLabel("Model", { exact: true });
  await model.selectOption("test-ollama");
  const bar = await page.locator(".workspace-beta-talk-input").boundingBox();
  const controls = await page.locator(".studyapp-talk-models").boundingBox();
  expect(bar).not.toBeNull();
  expect(controls).not.toBeNull();
  expect(controls!.y).toBeGreaterThanOrEqual(bar!.y + bar!.height);
  expect(Math.abs(controls!.x + controls!.width / 2 - (bar!.x + bar!.width / 2))).toBeLessThan(3);
  expect((await model.boundingBox())!.height).toBeCloseTo((await page.getByRole("button", { name: "Refresh models" }).boundingBox())!.height, 0);

  await page.route("**/api/local-model/ollama/ask", async (route) => {
    expect(route.request().postDataJSON()).toEqual({ model: "test-ollama", message: "hi", passages: [], agent: false });
    await route.fulfill({ json: { answer: "Hello from Ollama", sources: [] } });
  });
  await input.fill("hi");
  await page.getByRole("button", { name: "Send to Ollama" }).click();
  await expect(page.getByRole("region", { name: "Answers in Workspace" })).toContainText("Hello from Ollama");
  await expect(input).toHaveValue("");
  await expect(page.getByRole("button", { name: "Copy message" })).toHaveCount(2);
});

test("Tools returns to Workspace, while Priorities expands in its own panel", async ({ page }) => {
  const tools = page.locator("summary[aria-label='Tools']");
  const origin = await tools.boundingBox();
  await page.getByText("Priorities - must do next", { exact: true }).click();
  await expect(page.getByRole("button", { name: "Add priority", exact: true })).toBeVisible();
  expect((await tools.boundingBox())?.y).toBe(origin?.y);
  await tools.click();
  await page.getByRole("button", { name: "Learning Goals", exact: true }).click();
  const workspace = page.getByRole("region", { name: "Workspace", exact: true });
  await expect(workspace.getByRole("button", { name: "Back to AI options" })).toHaveCount(0);
  await workspace.getByRole("button", { name: "Back to Workspace" }).click();
  await expect(workspace.getByRole("region", { name: "Answers in Workspace" })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Talk Bar" })).toBeFocused();
});

test("local PDF search presents matching excerpts with compact theme-aware fields", async ({ page }) => {
  await page.route("**/api/local-pdf-search/embeddings", (route) => route.fulfill({ json: {
    vectors: (route.request().postDataJSON().input as string[]).map(() => [1, 0]),
  } }));
  await page.locator("summary[aria-label='Tools']").click();
  await page.getByRole("button", { name: "Search selected PDFs", exact: true }).click();
  const search = page.getByRole("region", { name: "Search selected PDFs", exact: true });
  await page.evaluate(() => { document.documentElement.dataset.workspaceTheme = "dark"; });
  const file = search.getByLabel("Choose PDFs");
  const query = search.getByLabel("Search query");
  expect(await file.evaluate((node) => getComputedStyle(node).backgroundColor)).toBe(await query.evaluate((node) => getComputedStyle(node).backgroundColor));
  const pdf = await PDFDocument.create();
  pdf.addPage().drawText("A synthetic PDF excerpt.");
  await file.setInputFiles({ name: "example.pdf", mimeType: "application/pdf", buffer: Buffer.from(await pdf.save()) });
  await query.fill("excerpt");
  await search.getByRole("button", { name: "Search PDFs", exact: true }).click();
  await expect(search.getByText("A synthetic PDF excerpt.", { exact: true })).toBeVisible();
});

test("the Windows download and external StudyApp plugin are independently accessible", async ({ page }) => {
  await expect(page.getByRole("link", { name: "Download for Windows", exact: true })).toHaveAttribute("href", "https://github.com/mmark76/StudyApp/releases");
  await page.getByRole("button", { name: "ChatGPT · Disconnected" }).click();
  await expect(page.getByRole("link", { name: "StudyApp plugin in ChatGPT" })).toHaveAttribute("href",
    "https://chatgpt.com/plugins/plugin_a02e3160cf748191933b2334c30ed1d9?search=studyapp");
});
