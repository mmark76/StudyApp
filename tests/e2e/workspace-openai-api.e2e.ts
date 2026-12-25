import { expect, test } from "@playwright/test";
import { mockStudyOutputFolders } from "./study-output-fixture";
import { openConnections } from "./workspace-dashboard";

test("Windows Local OpenAI API explicitly loads models and sends only the approved question", async ({ page }) => {
  const calls: { action: string; body: Record<string, unknown> }[] = [];
  let configured = false;
  let failModels = false;
  await page.route("**/api/chatgpt-plan/connection", route => route.fulfill({ json: { connected: false, connectionState: "disconnected", planUsageAuthorized: false, scope: "current-windows-user" } }));
  await page.route("**/api/openai-api/*", (route) => {
    const action = new URL(route.request().url()).pathname.split("/").at(-1) ?? "";
    const body = route.request().postDataJSON();
    calls.push({ action, body });
    if (action === "save") configured = true;
    if (action === "remove") configured = false;
    if (action === "models" && failModels) return route.fulfill({ status: 400, json: { error: "Synthetic key check failure" } });
    if (action === "models") return route.fulfill({ json: { models: [{ slug: "gpt-4.1-mini", displayName: "gpt-4.1-mini" }] } });
    if (action === "ask") return route.fulfill({ json: { answer: "Synthetic answer" } });
    if (action === "create-flashcards") return route.fulfill({ json: { answer: JSON.stringify([{ question: "Synthetic card?", answer: "Synthetic answer", source: 1, quote: "A distinct synthetic concept." }, { question: "Second synthetic card?", answer: "Second answer", source: 2, quote: "Another separate concept from the course." }]) } });
    return route.fulfill({ json: { configured } });
  });
  await page.goto("/#/workspace-beta");
  const options = await openConnections(page);
  const api = options.getByRole("button", { name: /^OpenAI API ·/ });
  await expect(api).toHaveAttribute("aria-expanded", "false");
  await expect(api.locator(".studyapp-header-dot")).toHaveAttribute("data-tone", "neutral");
  await api.click();
  await expect(api).toHaveAttribute("aria-expanded", "true");
  const key = options.getByLabel("OpenAI API key", { exact: true });
  await key.fill("sk-test-synthetic");
  await options.getByRole("button", { name: "Save API key" }).click();
  await expect(key).toHaveValue("");
  await expect(options.getByText("Key saved on this computer.")).toBeVisible();
  await expect(api).toHaveAccessibleName("OpenAI API · Key configured");
  expect(calls.filter(({ action }) => action === "models")).toEqual([]);
  page.once("dialog", (dialog) => dialog.accept());
  await options.getByRole("button", { name: "Check key and load models" }).click();
  await expect(options.getByText(/Models loaded/)).toBeVisible();
  await expect(api).toHaveAccessibleName("OpenAI API · Verified");
  await expect(api.locator(".studyapp-header-dot")).toHaveAttribute("data-tone", "on");
  failModels = true;
  page.once("dialog", dialog => dialog.accept());
  await options.getByRole("button", { name: "Check key and load models" }).click();
  await expect(options.getByRole("region", { name: "OpenAI API" }).getByRole("alert")).toBeVisible();
  await expect(api).toHaveAccessibleName("OpenAI API · Key configured");
  await expect(api.locator(".studyapp-header-dot")).toHaveAttribute("data-tone", "neutral");
  page.once("dialog", dialog => dialog.accept());
  await options.getByRole("button", { name: "Remove API key" }).click();
  await expect(api).toHaveAccessibleName("OpenAI API · Key required");
  await key.fill("sk-test-synthetic");
  await options.getByRole("button", { name: "Save API key" }).click();
  await expect(api).toHaveAccessibleName("OpenAI API · Key configured");
  failModels = false;
  page.once("dialog", dialog => dialog.accept());
  await options.getByRole("button", { name: "Check key and load models" }).click();
  await expect(api).toHaveAccessibleName("OpenAI API · Verified");
  await page.keyboard.press("Escape");
  await page.getByLabel("AI provider").selectOption("openai-api");
  await page.getByLabel("Model", { exact: true }).selectOption("gpt-4.1-mini");
  const input = page.getByRole("textbox", { name: "Talk Bar" });
  await input.fill("Only this synthetic question");
  page.once("dialog", (dialog) => dialog.dismiss());
  await input.press("Enter");
  expect(calls.filter(({ action }) => action === "ask")).toEqual([]);
  page.once("dialog", (dialog) => dialog.accept());
  await input.press("Enter");
  await expect(page.getByText("Synthetic answer")).toBeVisible();
  expect(calls.filter(({ action }) => action === "ask")).toEqual([
    { action: "ask", body: { question: "Only this synthetic question", model: "gpt-4.1-mini", confirmExternalRequest: true } },
  ]);
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain("sk-test-synthetic");
  // Cross-feature regression: API cards keep their bounded, explicitly
  // consented generation path even when local Ollama uses full batches.
  await expect(page.getByRole("checkbox", { name: "Search web" })).toHaveCount(0);
  let localCalls = 0, cloudCalls = 0;
  await page.route("**/api/local-model/ollama/ask", route => { localCalls++; return route.abort(); });
  await page.route("**/api/local-model/ollama/stream", route => { localCalls++; return route.abort(); });
  await page.route("**/api/chatgpt-plan/create-flashcards", route => { cloudCalls++; return route.abort(); });
  await page.locator(".studyapp-left-tools input[type=file]").setInputFiles([{
    name: "synthetic.txt", mimeType: "text/plain", buffer: Buffer.from("A distinct synthetic concept."),
  }, { name: "second.txt", mimeType: "text/plain", buffer: Buffer.from("Another separate concept from the course.") }]);
  await page.locator(".studyapp-right-tools").getByRole("button", { name: "Flashcards", exact: true }).click();
  const flashcards = page.getByRole("dialog", { name: "Flashcards", exact: true });
  await flashcards.getByRole("button", { name: "With AI", exact: true }).click();
  page.once("dialog", (dialog) => dialog.dismiss());
  await flashcards.getByRole("button", { name: "Create flashcards with AI" }).click();
  await expect(flashcards.getByText("Cancelled. No source text was sent.")).toBeVisible();
  expect(calls.filter(({ action }) => action === "create-flashcards")).toEqual([]);
  page.once("dialog", (dialog) => dialog.accept());
  await flashcards.getByRole("button", { name: "Create flashcards with AI" }).click();
  await expect(flashcards.getByRole("heading", { name: "Review draft cards" })).toBeVisible();
  expect(calls.filter(({ action }) => action === "create-flashcards")).toEqual([{
    action: "create-flashcards", body: { confirmExternalRequest: true, model: "gpt-4.1-mini", language: "en",
      passages: [{ title: "synthetic.txt", page: 1, text: "A distinct synthetic concept.", format: "txt" }, { title: "second.txt", page: 1, text: "Another separate concept from the course.", format: "txt" }] },
  }]);
  expect(localCalls).toBe(0);
  expect(cloudCalls).toBe(0);
});

for (const width of [320, 390, 1440]) {
  test(`OpenAI API uses the shared Connections disclosure at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const unexpected: string[] = [];
    await page.route("**/api/openai-api/*", (route) => {
      const action = new URL(route.request().url()).pathname.split("/").at(-1);
      if (action !== "status") unexpected.push(action ?? "");
      return route.fulfill({ json: { configured: false } });
    });
    await page.route("**/api/chatgpt-plan/connection", route => route.fulfill({ json: {
      connected: false, connectionState: "disconnected", planUsageAuthorized: false, scope: "current-windows-user",
    } }));
    await page.goto("/#/workspace-beta");
    const panel = await openConnections(page);
    const api = panel.getByRole("button", { name: /^OpenAI API ·/ });
    const web = panel.getByRole("button", { name: /^Web search ·/ });
    await expect(api).toHaveAccessibleName("OpenAI API · Key required");
    const style = (element: Element) => {
      const s = getComputedStyle(element);
      return [s.fontFamily, s.fontSize, s.fontWeight, s.paddingBlock, s.paddingInline, s.minBlockSize, s.inlineSize, s.borderStyle];
    };
    expect(await api.evaluate(style)).toEqual(await web.evaluate(style));
    await expect(api.locator(".studyapp-header-chevron")).toBeVisible();
    await api.click();
    const settings = panel.getByRole("region", { name: "OpenAI API", exact: true });
    const key = settings.getByLabel("OpenAI API key");
    const save = settings.getByRole("button", { name: "Save API key" });
    await expect(settings).toBeVisible();
    await expect(settings.getByRole("button", { name: "Check key and load models" })).toBeDisabled();
    await expect(key).toBeVisible();
    await expect(save).toBeVisible();
    expect(await key.evaluate(e => getComputedStyle(e).fontFamily)).toBe(await save.evaluate(e => getComputedStyle(e).fontFamily));
    await expect(settings.getByRole("link", { name: "API pricing" })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width + 1);
    await web.click();
    await expect(settings).toBeHidden();
    await expect(api).toHaveAttribute("aria-expanded", "false");
    await api.click();
    await expect(web).toHaveAttribute("aria-expanded", "false");
    await page.keyboard.press("Escape");
    await expect(settings).toBeHidden();
    expect(unexpected).toEqual([]);
  });
}

// The production companion disk API is mocked in browser-only tests.
test.beforeEach(({ page }) => mockStudyOutputFolders(page));
