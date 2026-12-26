import { streamFixture, localTalkPayload } from "./localTalkStreamFixture";
import { expect, test } from "@playwright/test";
import { PDFDocument } from "pdf-lib";
import { openConnections } from "./workspace-dashboard";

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

test("the Local Talk Bar starts neutral and model controls follow explicit provider choice", async ({ page }) => {
  const provider = page.getByLabel("AI provider");
  await expect(provider).toHaveValue("");
  await expect(provider.locator("option")).toHaveCount(15);
  expect(await provider.locator("option").evaluateAll(options => options.map(option => (option as HTMLOptionElement).value))).toEqual([
    "", "ollama", "lm-studio", "chatgpt", "openai-api", "claude-api", "gemini-api", "grok-api", "deepseek-api",
    "qwen-api", "kimi-api", "mistral-api", "minimax-api", "glm-api", "runpod-api",
  ]);
  await expect(page.getByRole("textbox", { name: "Talk Bar" })).toHaveAttribute("placeholder", "Ask StudyApp AI…");
  await expect(page.getByLabel("Model", { exact: true })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Send message" })).toBeDisabled();
  await page.getByRole("textbox", { name: "Talk Bar" }).fill("hi");
  await provider.selectOption("ollama");
  await expect(page.getByRole("textbox", { name: "Talk Bar" })).toHaveValue("hi");
  for (const id of ["openai-api", "claude-api", "gemini-api", "grok-api", "deepseek-api", "qwen-api", "kimi-api", "mistral-api", "minimax-api", "glm-api", "runpod-api"]) await expect(provider.locator('option[value="' + id + '"]')).toBeDisabled();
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

  await page.route("**/api/local-model/ollama/stream", async (route) => {
    expect(localTalkPayload(route.request().postDataJSON())).toEqual({ model: "test-ollama", message: "hi", passages: [], agent: false });
    await route.fulfill(streamFixture("Hello from Ollama"));
  });
  await input.fill("hi");
  await page.getByRole("button", { name: "Send to Ollama" }).click();
  await expect(page.getByRole("region", { name: "Answers in Workspace" })).toContainText("Hello from Ollama");
  await expect(input).toHaveValue("");
  await expect(page.getByRole("button", { name: "Copy message" })).toHaveCount(2);
});

test("Tools returns to Workspace, while Priorities expands in its own panel", async ({ page }) => {
  const tools = page.locator(".studyapp-right-tools").getByRole("button", { name: "Learning Goals", exact: true });
  const origin = await tools.boundingBox();
  await page.getByText("Priorities & Calendar", { exact: true }).click();
  await expect(page.getByRole("button", { name: "Add priority", exact: true })).toBeVisible();
  expect((await tools.boundingBox())?.y).toBe(origin?.y);
  await tools.click();
  const workspace = page.getByRole("region", { name: "Workspace", exact: true });
  await expect(workspace.getByRole("button", { name: "Back to AI options" })).toHaveCount(0);
  await page.getByRole("dialog", { name: "Learning Goals", exact: true }).getByRole("button", { name: "Close tool" }).click();
  await expect(workspace.getByRole("region", { name: "Answers in Workspace" })).toBeVisible();
  await expect(tools).toBeFocused();
});

test("local PDF search presents matching excerpts with compact theme-aware fields", async ({ page }) => {
  await page.route("**/api/local-pdf-search/embeddings", (route) => route.fulfill({ json: {
    vectors: (route.request().postDataJSON().input as string[]).map(() => [1, 0]),
  } }));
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
  await search.getByLabel("Search mode").selectOption("semantic");
  await search.getByRole("button", { name: "Search PDFs", exact: true }).click();
  await expect(search.getByText("A synthetic PDF excerpt.", { exact: true })).toBeVisible();
});

test("the Windows download and external StudyApp plugin are independently accessible", async ({ page }) => {
  await expect(page.getByRole("link", { name: "Download for Windows", exact: true })).toHaveAttribute("href", "https://github.com/mmark76/StudyApp-Releases/releases");
  await openConnections(page);
  await page.getByRole("button", { name: "Sign in with ChatGPT · Disconnected" }).click();
  await expect(page.getByRole("link", { name: "StudyApp plugin in ChatGPT" })).toHaveAttribute("href",
    "https://chatgpt.com/plugins/plugin_a02e3160cf748191933b2334c30ed1d9?search=studyapp");
});

test("Local Talk Bar reads PDF, Word, PowerPoint, TXT and Markdown as text sources", async ({ page }) => {
  const { default: JSZip } = await import("jszip");
  const word = new JSZip();
  word.file("word/document.xml", '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:r><w:t>Word source</w:t></w:r></w:p></w:document>');
  const slides = new JSZip();
  slides.file("ppt/presentation.xml", '<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><p:sldIdLst><p:sldId r:id="rId5"/></p:sldIdLst></p:presentation>');
  slides.file("ppt/_rels/presentation.xml.rels", '<Relationships><Relationship Id="rId5" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide2.xml"/></Relationships>');
  slides.file("ppt/slides/slide2.xml", '<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:p><a:r><a:t>PowerPoint source</a:t></a:r></a:p></p:sld>');
  const pdf = await PDFDocument.create();
  pdf.addPage().drawText("PDF source");
  const files = [
    { name: "source.pdf", mimeType: "application/pdf", buffer: Buffer.from(await pdf.save()) },
    { name: "source.docx", mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", buffer: await word.generateAsync({ type: "nodebuffer" }) },
    { name: "source.pptx", mimeType: "application/vnd.openxmlformats-officedocument.presentationml.presentation", buffer: await slides.generateAsync({ type: "nodebuffer" }) },
    { name: "source.txt", mimeType: "text/plain", buffer: Buffer.from("Plain text source") },
    { name: "source.md", mimeType: "text/markdown", buffer: Buffer.from("# Markdown source") },
  ];
  await page.getByLabel("AI provider").selectOption("ollama");
  await page.getByLabel("Model", { exact: true }).selectOption("test-ollama");
  const tools = page.locator(".studyapp-left-tools");
  await expect(tools.getByRole("button", { name: "Import from this device" })).toBeVisible();
  await tools.locator('input[type="file"]').setInputFiles(files);
  await page.route("**/api/local-model/ollama/stream", async (route) => {
    const body = route.request().postDataJSON();
    expect(body.pdfOverview).toBe("complete");
    expect(body.passages).toEqual([
      { title: "source.pdf", page: 1, text: "PDF source" },
      { title: "source.docx", page: 1, text: "Word source", format: "docx" },
      { title: "source.pptx", page: 1, text: "PowerPoint source", format: "pptx" },
      { title: "source.txt", page: 1, text: "Plain text source", format: "txt" },
      { title: "source.md", page: 1, text: "# Markdown source", format: "markdown" },
    ]);
    await route.fulfill(streamFixture("Mixed source summary", body.passages.map((passage: { title: string; page: number; text: string; format?: string }) => passage.format
      ? { title: passage.title, text: passage.text, type: "document", part: passage.page, format: passage.format }
      : { ...passage, type: "pdf" })));
  });
  await page.getByRole("textbox", { name: "Talk Bar" }).fill("Summarize");
  await page.getByRole("button", { name: "Send to Ollama" }).click();
  await expect(page.getByText("Mixed source summary")).toBeVisible();
  await expect(page.getByText("source.pdf · Page 1")).toBeVisible();
  await expect(page.getByText("source.pptx · Slide 1")).toBeVisible();
  await expect(page.getByText("source.docx · Part 1")).toBeVisible();
  await expect(page.getByText("source.md · Part 1")).toBeVisible();
});

test("Local Talk Bar rejects unsupported attachments", async ({ page }) => {
  const tools = page.locator(".studyapp-left-tools");
  await tools.locator('input[type="file"]').setInputFiles({ name: "bad.exe", mimeType: "application/octet-stream", buffer: Buffer.from("Not a study file") });
  await expect(tools.getByRole("alert")).toContainText("Choose readable");
});

test("Local Talk Bar retrieves a relevant text excerpt via embeddings", async ({ page }) => {
  await page.getByLabel("AI provider").selectOption("ollama");
  await page.getByLabel("Model", { exact: true }).selectOption("test-ollama");
  await page.locator('.studyapp-left-tools input[type="file"]').setInputFiles({
    name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("The synthetic concept is retrieval."),
  });
  const inputs: string[][] = [];
  await page.route("**/api/local-model/ollama/embeddings", async (route) => {
    const input = route.request().postDataJSON().input as string[];
    inputs.push(input);
    await route.fulfill({ json: { model: "test-embedding", vectors: input.map(() => [1, 0]) } });
  });
  await page.route("**/api/local-model/ollama/stream", async (route) => {
    expect(route.request().postDataJSON().passages).toEqual([
      { title: "notes.txt", page: 1, text: "The synthetic concept is retrieval.", format: "txt" },
    ]);
    await route.fulfill(streamFixture("Retrieved concept"));
  });
  await page.getByRole("textbox", { name: "Talk Bar" }).fill("What is the concept?");
  await page.getByRole("button", { name: "Send to Ollama" }).click();
  await expect(page.getByText("Retrieved concept")).toBeVisible();
  expect(inputs).toEqual([["The synthetic concept is retrieval."], ["What is the concept?"]]);
});

test("default PDF text search runs real extraction and ranking with no AI calls", async ({ page }) => {
  let embeddings = 0;
  await page.route("**/api/**/embeddings", (route) => { embeddings++; return route.abort(); });
  await page.getByRole("button", { name: "Search selected PDFs", exact: true }).click();
  const search = page.getByRole("region", { name: "Search selected PDFs", exact: true });
  await expect(search.getByLabel("Search mode")).toHaveValue("text");
  const pdf = await PDFDocument.create();
  pdf.addPage().drawText("Chlorophyll absorbs sunlight.");
  pdf.addPage().drawText("The moon orbits Earth.");
  await search.getByLabel("Choose PDFs").setInputFiles({ name: "synthetic.pdf", mimeType: "application/pdf", buffer: Buffer.from(await pdf.save()) });
  await search.getByLabel("Search query").fill("chlorophyll");
  await search.getByRole("button", { name: "Search PDFs", exact: true }).click();
  await expect(search.getByText("Chlorophyll absorbs sunlight.", { exact: true })).toBeVisible();
  await expect(search.getByText("The moon orbits Earth.", { exact: true })).toHaveCount(0);
  expect(embeddings).toBe(0);
});

test("Talk Bar document overview sends all pages across bounded local calls", async ({ page }) => {
  const calls: number[][] = [];
  await page.getByLabel("AI provider").selectOption("ollama");
  await page.getByLabel("Model", { exact: true }).selectOption("test-ollama");
  const pdf = await PDFDocument.create();
  for (let i = 1; i <= 8; i++) pdf.addPage().drawText(`Concept source page ${i}.`, { x: 30, y: 700, size: 12 });
  await page.locator('.studyapp-left-tools input[type="file"]').setInputFiles({ name: "all-pages.pdf", mimeType: "application/pdf", buffer: Buffer.from(await pdf.save()) });
  await page.route("**/api/local-model/ollama/stream", async route => {
    const body = route.request().postDataJSON();
    const passages = body.passages as { title: string; page: number; text: string }[];
    calls.push(passages.map(p => p.page));
    expect(passages.length).toBeLessThanOrEqual(5);
    await route.fulfill(streamFixture(`Completed source pages ${passages.map(p => p.page).join(", ")} [S1]`, passages.map(p => ({ ...p, type: "pdf" }))));
  });
  await page.getByRole("textbox", { name: "Talk Bar" }).fill("Summarize");
  await page.getByRole("button", { name: "Send to Ollama" }).click();
  await expect(page.getByText("all-pages.pdf · Page 8", { exact: true })).toBeVisible();
  expect(calls).toEqual([[1, 2, 3, 4, 5], [6, 7, 8]]);
  await expect(page.getByText(/Completed source pages 6, 7, 8 \[S6\]/)).toBeVisible();
});

test("PDF text search displays all matching pages, not only the first three", async ({ page }) => {
  const pdf = await PDFDocument.create();
  for (let i = 1; i <= 8; i++) pdf.addPage().drawText(`Chlorophyll concept ${i}.`, { x: 30, y: 700, size: 12 });
  await page.getByRole("button", { name: "Search selected PDFs", exact: true }).click();
  const search = page.getByRole("region", { name: "Search selected PDFs", exact: true });
  await search.getByLabel("Choose PDFs").setInputFiles({ name: "all-matches.pdf", mimeType: "application/pdf", buffer: Buffer.from(await pdf.save()) });
  await search.getByLabel("Search query").fill("chlorophyll");
  await search.getByRole("button", { name: "Search PDFs", exact: true }).click();
  await expect(search.getByText("8 matching passages")).toBeVisible();
  await expect(search.getByRole("list", { name: "Search results" }).getByRole("listitem")).toHaveCount(8);
});
