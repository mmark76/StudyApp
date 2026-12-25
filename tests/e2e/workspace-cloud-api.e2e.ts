import { expect, test } from "@playwright/test";
import { mockStudyOutputFolders } from "./study-output-fixture";
import { openConnections } from "./workspace-dashboard";

for (const [provider, label, modelId, catalogOnly] of [
  ["claude-api", "Claude API", "claude-sonnet-5", false], ["gemini-api", "Gemini API", "gemini-3-flash-preview", false],
  ["grok-api", "Grok API", "grok-4.7", false], ["deepseek-api", "DeepSeek API", "deepseek-v4-pro", false],
  ["qwen-api", "Qwen API", "qwen4-max", true], ["kimi-api", "Kimi API", "kimi-k3.1-pro", true],
  ["mistral-api", "Mistral API", "mistral-large-latest", false],
  ["minimax-api", "MiniMax API", "MiniMax-M4", true], ["glm-api", "GLM API", "glm-5.4", true],
  ["runpod-api", "RunPod API", "runpod-synthetic-selection", false],
] as const) test(`Windows Local ${label} explicit models and question`, async ({ page }) => {
  const calls: { action: string; body: Record<string, unknown> }[] = [];
  let configured = false;
  let failModels = false;
  const runpod = provider === "runpod-api";
  const modelsButton = runpod ? "Check endpoint and load models" : catalogOnly ? "Load supported models" : "Check key and load models";
  const configuredStatus = runpod ? "Endpoint configured" : "Key configured";
  const loadedStatus = runpod ? "Models loaded" : catalogOnly ? "Key configured" : "Verified";
  const saveButton = runpod ? "Save endpoint & key" : "Save API key";
  const removeButton = runpod ? "Remove endpoint & key" : "Remove API key";
  await page.route("**/api/chatgpt-plan/connection", route => route.fulfill({ json: { connected: false, connectionState: "disconnected", planUsageAuthorized: false, scope: "current-windows-user" } }));
  await page.route(`**/api/${provider}/*`, (route) => {
    const action = new URL(route.request().url()).pathname.split("/").at(-1) ?? "";
    const body = route.request().postDataJSON();
    calls.push({ action, body });
    if (action === "save") configured = true;
    if (action === "remove") configured = false;
    if (action === "models" && failModels) return route.fulfill({ status: 400, json: { error: "Synthetic key check failure" } });
    if (action === "models") return route.fulfill({ json: { models: [{ slug: modelId, displayName: runpod ? "Qwen/Qwen3-8B" : modelId }], verified: !catalogOnly } });
    if (action === "ask") return route.fulfill({ json: { answer: "Synthetic answer" } });
    if (action === "create-flashcards") return route.fulfill({ json: { answer: JSON.stringify([{ question: "Synthetic card?", answer: "Synthetic answer", source: 1, quote: "A distinct synthetic concept." }, { question: "Second synthetic card?", answer: "Second answer", source: 2, quote: "Another separate concept from the course." }]) } });
    return route.fulfill({ json: { configured } });
  });
  await page.goto("/#/workspace-beta");
  const options = await openConnections(page);
  const api = options.getByRole("button", { name: new RegExp(`^${label} ·`) });
  await expect(api).toHaveAttribute("aria-expanded", "false");
  await expect(api.locator(".studyapp-header-dot")).toHaveAttribute("data-tone", "neutral");
  await api.click();
  await expect(api).toHaveAttribute("aria-expanded", "true");
  const key = options.getByLabel(`${label} key`, { exact: true });
  await key.fill("sk-test-synthetic");
  const endpoint = options.getByLabel("Existing Serverless endpoint ID", { exact: true });
  if (runpod) {
    await endpoint.fill("abc123456789xy");
    page.once("dialog", dialog => dialog.dismiss());
    await options.getByRole("button", { name: saveButton }).click();
    expect(calls.filter(({ action }) => action === "save")).toEqual([]);
    page.once("dialog", dialog => dialog.accept());
  }
  await options.getByRole("button", { name: saveButton }).click();
  await expect(key).toHaveValue("");
  await expect(options.getByText(runpod ? "Endpoint ID and key saved locally." : "Key saved on this computer.")).toBeVisible();
  if (runpod) {
    await expect(endpoint).toHaveValue("");
    expect(calls.filter(({ action }) => action === "save")).toEqual([{ action: "save", body: { endpointId: "abc123456789xy", key: "sk-test-synthetic", confirmOwnEndpoint: true } }]);
    page.once("dialog", dialog => dialog.dismiss());
    await options.getByRole("button", { name: modelsButton }).click();
    expect(calls.filter(({ action }) => action === "models")).toEqual([]);
  }
  await expect(api).toHaveAccessibleName(`${label} · ${configuredStatus}`);
  expect(calls.filter(({ action }) => action === "models")).toEqual([]);
  page.once("dialog", async (dialog) => {
    if (runpod) expect(dialog.message()).toContain("incur charges");
    await dialog.accept();
  });
  await options.getByRole("button", { name: modelsButton }).click();
  await expect(options.getByText(runpod ? /Inference has not been tested/ : /models loaded/i)).toBeVisible();
  if (catalogOnly) await expect(options.getByText(/Key not verified/)).toBeVisible();
  await expect(api).toHaveAccessibleName(`${label} · ${loadedStatus}`);
  await expect(api.locator(".studyapp-header-dot")).toHaveAttribute("data-tone", catalogOnly ? "neutral" : "on");
  failModels = true;
  page.once("dialog", dialog => dialog.accept());
  await options.getByRole("button", { name: modelsButton }).click();
  await expect(options.getByRole("region", { name: label }).getByRole("alert")).toBeVisible();
  await expect(api).toHaveAccessibleName(`${label} · ${configuredStatus}`);
  await expect(api.locator(".studyapp-header-dot")).toHaveAttribute("data-tone", "neutral");
  page.once("dialog", dialog => dialog.accept());
  await options.getByRole("button", { name: removeButton }).click();
  await expect(api).toHaveAccessibleName(`${label} · ${runpod ? "Endpoint & key required" : "Key required"}`);
  await key.fill("sk-test-synthetic");
  if (runpod) {
    await endpoint.fill("xyz987654321ab");
    page.once("dialog", dialog => dialog.accept());
  }
  await options.getByRole("button", { name: saveButton }).click();
  await expect(api).toHaveAccessibleName(`${label} · ${configuredStatus}`);
  failModels = false;
  page.once("dialog", dialog => dialog.accept());
  await options.getByRole("button", { name: modelsButton }).click();
  await expect(api).toHaveAccessibleName(`${label} · ${loadedStatus}`);
  await page.keyboard.press("Escape");
  await page.getByLabel("AI provider").selectOption(provider);
  await page.getByLabel("Model", { exact: true }).selectOption(modelId);
  const input = page.getByRole("textbox", { name: "Talk Bar" });
  await input.fill("Only this synthetic question");
  page.once("dialog", (dialog) => dialog.dismiss());
  await input.press("Enter");
  expect(calls.filter(({ action }) => action === "ask")).toEqual([]);
  page.once("dialog", (dialog) => dialog.accept());
  await input.press("Enter");
  await expect(page.getByText("Synthetic answer")).toBeVisible();
  expect(calls.filter(({ action }) => action === "ask")).toEqual([
    { action: "ask", body: { question: "Only this synthetic question", model: modelId, confirmExternalRequest: true } },
  ]);
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain("sk-test-synthetic");
  if (runpod) expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain("xyz987654321ab");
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
    action: "create-flashcards", body: { confirmExternalRequest: true, model: modelId, language: "en",
      passages: [{ title: "synthetic.txt", page: 1, text: "A distinct synthetic concept.", format: "txt" }, { title: "second.txt", page: 1, text: "Another separate concept from the course.", format: "txt" }] },
  }]);
  expect(localCalls).toBe(0);
  expect(cloudCalls).toBe(0);
});

for (const desktopPlatform of ["linux", "macos"] as const) {
  test(`Portable ${desktopPlatform} hides all eleven direct cloud APIs and makes no provider requests`, async ({ page }) => {
    const directCalls: string[] = [];
    await page.route("**/api/chatgpt-plan/connection", route => route.fulfill({ json: {
      connected: false, connectionState: "disconnected", planUsageAuthorized: false,
      scope: "current-desktop-user", desktopPlatform, chatGptSupported: false,
    } }));
    await page.route("**/api/*-api/*", route => {
      directCalls.push(route.request().url());
      return route.fulfill({ json: { configured: false } });
    });
    await page.route("**/api/local-model/ollama/models", route => route.fulfill({ json: { models: ["local-model"], webReady: false } }));
    await page.goto("/#/workspace-beta");
    await expect(page.getByRole("link", { name: "Downloads", exact: true })).toBeVisible();
    const provider = page.getByLabel("AI provider");
    await expect(provider.locator('option[value$="-api"]')).toHaveCount(0);
    await expect(provider.locator('option[value="chatgpt"]')).toBeDisabled();
    await expect(provider.locator('option[value="ollama"]')).toBeEnabled();
    await expect(provider.locator('option[value="lm-studio"]')).toBeEnabled();
    const panel = await openConnections(page);
    await expect(panel.locator('button[aria-controls$="-api"]')).toHaveCount(0);
    expect(directCalls).toEqual([]);
  });
}

// The production companion disk API is mocked in browser-only tests.
test.beforeEach(({ page }) => mockStudyOutputFolders(page));
