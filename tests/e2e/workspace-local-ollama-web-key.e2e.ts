import { streamFixture, localTalkPayload } from "./localTalkStreamFixture";
import { expect, test } from "@playwright/test";
import { PDFDocument } from "pdf-lib";
import { openWebSearchMenu, webTest } from "./workspace-dashboard";

const fakeKey = "synthetic-web-key-for-test-only";

test("Save the masked Ollama key once, use both local providers, reload and remove locally", async ({ page }) => {
  let stored = false, saves = 0, removes = 0, asks = 0, onlineRequests = 0;
  const status = () => ({ configured: stored, stored, environment: false, canStore: true });
  await page.route("https://ollama.com/**", route => { onlineRequests += 1; return route.abort(); });
  await page.route("**/api/local-model/ollama/models", route => route.fulfill({ json: { models: ["fixture"], webReady: stored } }));
  await page.route("**/api/local-model/lm-studio/models", route => route.fulfill({ json: { models: ["lm-fixture"], webReady: stored } }));
  await page.route("**/api/local-model/ollama/web-key/status", route => {
    expect(route.request().method()).toBe("POST");
    expect(route.request().postDataJSON()).toEqual({});
    return route.fulfill({ json: status() });
  });
  await page.route("**/api/local-model/ollama/web-key/save", route => {
    saves += 1;
    expect(route.request().postDataJSON()).toEqual({ key: fakeKey });
    stored = true;
    return route.fulfill({ json: status() });
  });
  await page.route("**/api/local-model/ollama/web-key/remove", route => {
    removes += 1;
    expect(route.request().postDataJSON()).toEqual({});
    stored = false;
    return route.fulfill({ json: status() });
  });
  await page.route("**/api/local-model/ollama/stream", route => {
    asks += 1;
    const body = localTalkPayload(route.request().postDataJSON());
    expect(body.message).toBe("public web query");
    expect(body.webQuery).toBe("public web query");
    expect(body.conversationHistory).toBeUndefined();
    expect(body.confirmWeb).toBe(true);
    expect(JSON.stringify(body)).not.toContain(fakeKey);
    return route.fulfill(streamFixture("Web answer"));
  });

  await page.route("**/api/local-model/lm-studio/stream", route => {
    asks += 1;
    const body = localTalkPayload(route.request().postDataJSON());
    expect(body.model).toBe("lm-fixture");
    expect(body.message).toBe("public LM query");
    expect(body.webQuery).toBe("public LM query");
    expect(body.confirmWeb).toBe(true);
    expect(body.conversationHistory).toBeUndefined();
    expect(JSON.stringify(body)).not.toContain(fakeKey);
    return route.fulfill(streamFixture("LM web answer"));
  });

  await page.goto("/#/workspace-beta");
  await page.getByLabel("AI provider").selectOption("ollama");
  const composerControls = page.locator(".workspace-beta-talk-bar");
  const web = composerControls.getByRole("checkbox", { name: "Search web" });
  const tools = page.getByRole("region", { name: "Web search", exact: true });
  await expect(web).toBeDisabled();
  await expect(composerControls.getByText("Search web requires an Ollama API key.", { exact: false })).toBeHidden();
  await expect(web).toHaveAccessibleDescription(/Configure it in Connections/);
  await expect(composerControls.getByText("Key required", { exact: true })).toBeVisible();
  await page.getByLabel("Model", { exact: true }).selectOption("fixture");
  await openWebSearchMenu(page);
  await tools.getByRole("button", { name: "API Keys" }).click();
  await expect(tools.getByText("One Ollama web-search key works with both Ollama and LM Studio.", { exact: true })).toBeVisible();
  const key = tools.getByLabel("Ollama web-search API key", { exact: true });
  await expect(key).toHaveAttribute("type", "password");
  await key.fill(fakeKey);
  await tools.getByRole("button", { name: "Save key", exact: true }).click();
  await expect(tools.getByText("Key saved locally.", { exact: false })).toBeVisible();
  await expect(key).toHaveCount(0);
  await expect(tools.getByRole("button", { name: "API Keys" })).toHaveAttribute("aria-expanded", "false");
  await expect(tools.getByRole("button", { name: "API Keys" })).toBeFocused();
  await expect(page.getByText(fakeKey, { exact: true })).toHaveCount(0);
  await expect(web).toBeEnabled();
  await expect(web).not.toBeChecked();
  await expect(page.getByLabel("Model", { exact: true })).toHaveValue("fixture");
  expect(saves).toBe(1);
  expect(asks).toBe(0);
  expect(onlineRequests).toBe(0);
  expect(await page.evaluate(secret => JSON.stringify([localStorage, sessionStorage]).includes(secret), fakeKey)).toBe(false);

  await page.reload();
  await page.getByLabel("AI provider").selectOption("ollama");
  await expect(web).toBeEnabled();
  await openWebSearchMenu(page);
  await expect(tools.getByText("Saved key active.", { exact: true })).toBeVisible();
  await expect(web).not.toBeChecked();
  await tools.getByRole("button", { name: "API Keys" }).click();
  await expect(key).toHaveValue("");
  expect(saves).toBe(1);
  await tools.getByRole("button", { name: "Close key settings" }).click();

  await page.getByLabel("Model", { exact: true }).selectOption("fixture");
  await web.check();
  const composer = page.getByRole("textbox", { name: "Talk Bar" });
  const send = page.getByRole("button", { name: "Send to Ollama" });
  await expect(send).toBeDisabled();
  await expect(composerControls.getByRole("searchbox")).toHaveCount(0);
  await expect(composerControls.getByRole("textbox")).toHaveCount(1);
  await composer.fill("public web query");
  page.once("dialog", async dialog => { expect(dialog.message()).toContain("public web query"); await dialog.dismiss(); });
  await send.click();
  await expect(composer).toHaveValue("public web query");
  expect(asks).toBe(0);
  page.once("dialog", async dialog => { expect(dialog.message()).toContain("public web query"); await dialog.accept(); });
  await send.click();
  await expect(page.getByText("Web answer", { exact: true })).toBeVisible();
  expect(asks).toBe(1);
  expect(onlineRequests).toBe(0); // Browser never talks to Ollama's web service directly.

  await page.getByLabel("AI provider").selectOption("lm-studio");
  await page.getByLabel("Model", { exact: true }).selectOption("lm-fixture");
  await expect(web).toBeEnabled();
  await expect(web).not.toBeChecked();
  await web.check();
  await composer.fill("public LM query");
  const lmSend = page.getByRole("button", { name: "Send to LM Studio" });
  await expect(lmSend).toBeEnabled();
  page.once("dialog", async dialog => { expect(dialog.message()).toContain("public LM query"); await dialog.accept(); });
  await composer.press("Enter");
  await expect(page.getByText("LM web answer", { exact: true })).toBeVisible();
  expect(asks).toBe(2);
  expect(saves).toBe(1);
  expect(onlineRequests).toBe(0);
  await openWebSearchMenu(page);
  await tools.getByRole("button", { name: "API Keys" }).click();
  page.once("dialog", dialog => dialog.accept());
  await tools.getByRole("button", { name: "Remove saved key" }).click();
  await expect(tools.getByText("Saved key removed.", { exact: true })).toBeVisible();
  await expect(web).toBeDisabled();
  await expect(web).not.toBeChecked();
  expect(removes).toBe(1);
  await expect(composerControls.getByText("Search web requires an Ollama API key.", { exact: false })).toBeHidden();
  await expect(web).toHaveAccessibleDescription(/Configure it in Connections/);
  await expect(composerControls.getByText("Key required", { exact: true })).toBeVisible();
  await page.getByLabel("AI provider").selectOption("ollama");
  await expect(web).toBeDisabled();
  await page.reload();
  await page.getByLabel("AI provider").selectOption("ollama");
  await expect(web).toBeDisabled();
});

test("A failed key replacement keeps settings open and a successful retry collapses them", async ({ page }) => {
  let saves = 0;
  let stored = true;
  const status = () => ({ configured: stored, stored, environment: false, canStore: true });
  const replacement = "synthetic-replacement-key";
  await page.route("**/api/local-model/ollama/models", route => route.fulfill({ json: { models: ["fixture"], webReady: stored } }));
  await page.route("**/api/local-model/ollama/web-key/status", route => route.fulfill({ json: status() }));
  await page.route("**/api/local-model/ollama/web-key/save", route => {
    saves += 1;
    expect(route.request().postDataJSON()).toEqual({ key: replacement });
    if (saves === 1) return route.fulfill({ status: 500, json: { error: "fixture failure" } });
    return route.fulfill({ json: status() });
  });
  await page.goto("/#/workspace-beta");
  await page.getByLabel("AI provider").selectOption("ollama");
  const composerControls = page.locator(".workspace-beta-talk-bar");
  const web = composerControls.getByRole("checkbox", { name: "Search web" });
  const tools = page.getByRole("region", { name: "Web search", exact: true });
  await expect(web).toBeEnabled();
  await page.getByLabel("Model", { exact: true }).selectOption("fixture");
  await openWebSearchMenu(page);
  await tools.getByRole("button", { name: "API Keys" }).click();
  const key = tools.getByLabel("Ollama web-search API key", { exact: true });
  await key.fill(replacement);
  await tools.getByRole("button", { name: "Save key", exact: true }).click();
  await expect(tools.getByText("Could not save or remove the local key. Try again.", { exact: true })).toBeVisible();
  await expect(key).toHaveValue("");
  await expect(tools.getByRole("button", { name: "Close key settings" })).toHaveAttribute("aria-expanded", "true");
  await key.fill(replacement);
  await tools.getByRole("button", { name: "Save key", exact: true }).click();
  await expect(tools.getByText("Key saved locally.", { exact: false })).toBeVisible();
  await expect(key).toHaveCount(0);
  await expect(tools.getByRole("button", { name: "API Keys" })).toHaveAttribute("aria-expanded", "false");
  await expect(web).toBeEnabled();
  await expect(page.getByLabel("Model", { exact: true })).toHaveValue("fixture");
  expect(saves).toBe(2);
  expect(await page.evaluate(secret => JSON.stringify([localStorage, sessionStorage]).includes(secret), replacement)).toBe(false);
  await tools.getByRole("button", { name: "API Keys" }).click();
  await expect(key).toHaveValue("");
  await expect(tools.getByRole("button", { name: "Remove saved key" })).toBeVisible();
  await key.fill("unsaved-test-value");
  await page.keyboard.press("Escape");
  await expect(key).toHaveCount(0);
  await openWebSearchMenu(page);
  await tools.getByRole("button", { name: "API Keys" }).click();
  await expect(key).toHaveValue("");
  expect(saves).toBe(2);
});


test("One Talk Bar guards web search readiness, composition and duplicate submissions", async ({ page }) => {
  let requests: unknown[] = [];
  let onlineRequests = 0;
  let chatRequests = 0;
  let allowResponse!: () => void;
  const responseGate = new Promise<void>(resolve => { allowResponse = resolve; });
  await page.route("https://ollama.com/**", route => { onlineRequests++; return route.abort(); });
  await page.route("**/api/chatgpt-plan/ask", route => { chatRequests++; return route.abort(); });
  await page.route("**/api/local-model/ollama/models", route => route.fulfill({ json: { models: ["fixture"], webReady: true } }));
  await page.route("**/api/local-model/ollama/stream", async route => {
    requests.push(localTalkPayload(route.request().postDataJSON()));
    await responseGate;
    await route.fulfill(streamFixture("Confirmed query answer"));
  });
  await page.goto("/#/workspace-beta");
  await page.getByLabel("AI provider").selectOption("ollama");
  const controls = page.locator(".workspace-beta-talk-bar");
  const composer = controls.getByRole("textbox", { name: "Talk Bar" });
  const send = controls.getByRole("button", { name: "Send to Ollama" });
  const web = controls.getByRole("checkbox", { name: "Search web" });
  await expect(web).toBeEnabled();
  await web.check();
  const information = controls.locator("summary[aria-label='Web search information']");
  const note = controls.getByText("Your Talk Bar message (up to 300 characters)", { exact: false });
  await expect(information).toBeVisible();
  await expect(note).toBeHidden();
  const initialHeight = (await controls.boundingBox())!.height;
  await information.press("Enter");
  await expect(note).toBeVisible();
  await expect(note).toBeInViewport();
  expect((await controls.boundingBox())!.height).toBeCloseTo(initialHeight, 0);
  await information.press("Escape");
  await expect(note).toBeHidden();
  await expect(information).toBeFocused();
  await expect(controls.getByRole("textbox")).toHaveCount(1);
  await expect(controls.getByRole("searchbox")).toHaveCount(0);
  await expect(send).toBeDisabled();
  await composer.fill("public query");
  await expect(send).toBeDisabled();
  await expect(controls.getByText("Choose a local model before searching.")).toBeVisible();
  await composer.press("Enter");
  expect(requests).toEqual([]);

  await controls.getByLabel("Model", { exact: true }).selectOption("fixture");
  await composer.fill(" ");
  await expect(send).toBeDisabled();
  await composer.fill("x".repeat(301));
  await expect(send).toBeDisabled();
  await expect(controls.getByText("Shorten your search query to 300 characters.")).toBeVisible();
  await composer.fill("public query");
  await composer.dispatchEvent("keydown", { key: "Enter", code: "Enter", isComposing: true });
  await expect(composer).toHaveValue("public query");
  expect(requests).toEqual([]);

  page.once("dialog", async dialog => {
    expect(dialog.message()).toContain("public query");
    expect(dialog.message()).toContain("Selected files and conversation history are not sent");
    await dialog.accept();
  });
  await composer.press("Enter");
  try {
    await expect.poll(() => requests.length).toBe(1);
    await expect(send).toBeDisabled();
    await expect(web).toBeDisabled();
    await composer.fill("new unsent draft");
    await composer.press("Enter");
    expect(requests).toEqual([{ model: "fixture", message: "public query", agent: false, passages: [], webQuery: "public query", confirmWeb: true }]);
  } finally { allowResponse(); }
  await expect(page.getByText("Confirmed query answer", { exact: true })).toBeVisible();
  await expect(composer).toHaveValue("new unsent draft");
  await expect(web).not.toBeChecked();
  expect(chatRequests).toBe(0);
  expect(onlineRequests).toBe(0);
});


test("Confirmed web search proceeds without unmatched readable PDF excerpts, while local-only stays grounded", async ({ page }) => {
  const quote = "Synthetic private study text about mitochondria.";
  const query = "alan turing";
  const embeddings: string[][] = [];
  const asks: unknown[] = [];
  let cloudCalls = 0;
  let externalBrowserCalls = 0;
  await page.route("https://ollama.com/**", route => { externalBrowserCalls++; return route.abort(); });
  await page.route("**/api/chatgpt-plan/ask", route => { cloudCalls++; return route.abort(); });
  await page.route("**/api/local-model/ollama/models", route => route.fulfill({ json: { models: ["fixture"], webReady: true } }));
  await page.route("**/api/local-model/ollama/embeddings", route => {
    const input = route.request().postDataJSON().input as string[];
    embeddings.push(input);
    return route.fulfill({ json: { model: "fixture-embedding", vectors: input.map(item => item === query ? [0, 1] : [1, 0]) } });
  });
  await page.route("**/api/local-model/ollama/stream", route => {
    const body = localTalkPayload(route.request().postDataJSON());
    asks.push(body);
    return route.fulfill(streamFixture(body.message === query ? "Web-only answer" : "File-grounded answer"));
  });
  await page.goto("/#/workspace-beta");
  await page.getByLabel("AI provider").selectOption("ollama");
  const bar = page.locator(".workspace-beta-talk-bar");
  const composer = bar.getByRole("textbox", { name: "Talk Bar" });
  const send = bar.getByRole("button", { name: "Send to Ollama" });
  const web = bar.getByRole("checkbox", { name: "Search web" });
  await bar.getByLabel("Model", { exact: true }).selectOption("fixture");
  await expect(web).toBeEnabled();

  const pdf = await PDFDocument.create();
  pdf.addPage().drawText(quote);
  await page.locator(".studyapp-left-tools input[type=file]").setInputFiles({
    name: "private-fixture.pdf", mimeType: "application/pdf", buffer: Buffer.from(await pdf.save()),
  });
  await composer.fill(query);
  await composer.press("Enter");
  await expect(bar.getByRole("alert")).toContainText("No relevant text in the selected files.");
  await expect(composer).toHaveValue(query);
  expect(asks).toEqual([]);
  expect(embeddings).toEqual([[quote], [query]]);

  await web.check();
  page.once("dialog", async dialog => {
    expect(dialog.message()).toContain(query);
    expect(dialog.message()).not.toContain(quote);
    await dialog.dismiss();
  });
  await send.click();
  await expect(composer).toHaveValue(query);
  expect(asks).toEqual([]);
  expect(embeddings).toEqual([[quote], [query]]);

  page.once("dialog", dialog => dialog.accept());
  await composer.press("Enter");
  const answers = page.getByRole("region", { name: "Answers in Workspace" });
  await expect(answers.getByText("Web-only answer", { exact: true })).toBeVisible();
  await expect(answers.getByRole("note")).toContainText("No relevant excerpts were found in the selected files. Web search continued without using their content.");
  await expect(page.locator(".studyapp-left-tools").getByText("private-fixture.pdf", { exact: true })).toBeVisible();
  expect(asks).toEqual([{ model: "fixture", message: query, agent: false, passages: [], webQuery: query, confirmWeb: true }]);
  expect(embeddings).toEqual([[quote], [query], [query]]);

  await expect(web).not.toBeChecked();
  const match = "mitochondria";
  await composer.fill(match);
  await web.check();
  page.once("dialog", dialog => dialog.accept());
  await send.click();
  await expect(answers.getByText("File-grounded answer", { exact: true })).toBeVisible();
  expect(asks[1]).toEqual({ model: "fixture", message: match, agent: false,
    passages: [{ title: "private-fixture.pdf", page: 1, text: quote }], webQuery: match, confirmWeb: true });
  await expect(answers.getByRole("note")).toHaveCount(1);
  expect(cloudCalls).toBe(0);
  expect(externalBrowserCalls).toBe(0);
});

test("An unreadable PDF still reports its extraction error in web mode instead of searching", async ({ page }) => {
  let asks = 0;
  let embeddings = 0;
  await page.route("**/api/local-model/ollama/models", route => route.fulfill({ json: { models: ["fixture"], webReady: true } }));
  await page.route("**/api/local-model/ollama/stream", route => { asks++; return route.abort(); });
  await page.route("**/api/local-model/ollama/embeddings", route => { embeddings++; return route.abort(); });
  await page.goto("/#/workspace-beta");
  await page.getByLabel("AI provider").selectOption("ollama");
  const bar = page.locator(".workspace-beta-talk-bar");
  await bar.getByLabel("Model", { exact: true }).selectOption("fixture");
  const pdf = await PDFDocument.create();
  pdf.addPage();
  await page.locator(".studyapp-left-tools input[type=file]").setInputFiles({
    name: "unreadable-fixture.pdf", mimeType: "application/pdf", buffer: Buffer.from(await pdf.save()),
  });
  await bar.getByRole("checkbox", { name: "Search web" }).check();
  const composer = bar.getByRole("textbox", { name: "Talk Bar" });
  await composer.fill("Public question");
  page.once("dialog", dialog => dialog.accept());
  await composer.press("Enter");
  await expect(bar.getByRole("alert")).toContainText("no readable text");
  await expect(composer).toHaveValue("Public question");
  expect(asks).toBe(0);
  expect(embeddings).toBe(0);
});


test("Connections chooses four independent BYOK search providers, with one consented Talk Bar and no fallback", async ({ page }) => {
  const keys = new Map<string, string>([["ollama", "synthetic-ollama-key"]]);
  const keyRequests: string[] = [], asks: Record<string, unknown>[] = [];
  let directCalls = 0, cloudCalls = 0;
  for (const host of ["ollama.com", "api.tavily.com", "api.exa.ai", "api.search.brave.com"]) {
    await page.route("https://" + host + "/**", route => { directCalls++; return route.abort(); });
  }
  await page.route("**/api/chatgpt-plan/ask", route => { cloudCalls++; return route.abort(); });
  await page.route("**/api/local-model/ollama/models", route => route.fulfill({ json: { models: ["fixture"], webReady: true } }));
  await page.route("**/api/local-model/lm-studio/models", route => route.fulfill({ json: { models: ["lm-fixture"], webReady: true } }));
  await page.route("**/api/local-model/*/web-key/*", route => {
    const [, , , provider, , action] = new URL(route.request().url()).pathname.split("/");
    const body = route.request().postDataJSON();
    keyRequests.push(provider + ":" + action);
    if (action === "save") { expect(body).toEqual({ key: "synthetic-" + provider + "-key" }); keys.set(provider, body.key); }
    else if (action === "remove") { expect(body).toEqual({}); keys.delete(provider); }
    else expect(body).toEqual({});
    return route.fulfill({ json: { configured: keys.has(provider), stored: keys.has(provider), environment: false, canStore: true } });
  });
  for (const endpoint of ["ollama/stream", "lm-studio/stream"]) await page.route("**/api/local-model/" + endpoint, route => {
    const body = localTalkPayload(route.request().postDataJSON());
    asks.push(body);
    return route.fulfill(streamFixture("Search reply " + body.webProvider, [
      { type: "web", title: "Synthetic result", url: "https://example.com/public", text: "Public excerpt" },
    ]));
  });
  await page.goto("/#/workspace-beta");
  await page.getByLabel("AI provider").selectOption("ollama");
  const controls = page.locator(".workspace-beta-talk-bar");
  const web = controls.getByRole("checkbox", { name: "Search web" });
  const composer = controls.getByRole("textbox", { name: "Talk Bar" });
  await controls.getByLabel("Model", { exact: true }).selectOption("fixture");
  await expect(web).toBeEnabled();

  for (const [provider, name] of [["tavily", "Tavily"], ["exa", "Exa"], ["brave", "Brave"]] as const) {
    const menu = await openWebSearchMenu(page);
    const selection = menu.getByLabel("Web search provider", { exact: true });
    await expect(selection.locator("option")).toHaveCount(4);
    await selection.selectOption(provider);
    await expect(web).toBeDisabled();
    await expect(controls.getByText("Search web requires " + (provider === "exa" ? "an " : "a ") + name + " API key.", { exact: false })).toBeHidden();
    await expect(web).toHaveAccessibleDescription(new RegExp(name + " API key"));
    await expect(menu.getByRole("link", { name: name + " pricing" })).toBeVisible();
    await menu.getByRole("button", { name: "API Keys" }).click();
    const key = menu.getByLabel(name + " web-search API key", { exact: true });
    await expect(key).toHaveAttribute("type", "password");
    await key.fill("synthetic-" + provider + "-key");
    await menu.getByRole("button", { name: "Save key" }).click();
    await expect(key).toHaveCount(0);
    await expect(web).toBeEnabled();
    await expect(web).not.toBeChecked();
    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();
    expect(asks).toHaveLength(provider === "tavily" ? 0 : provider === "exa" ? 1 : 2);
    if (provider === "brave") {
      await controls.getByLabel("AI provider").selectOption("lm-studio");
      await controls.getByLabel("Model", { exact: true }).selectOption("lm-fixture");
    } else await expect(controls.getByLabel("Model", { exact: true })).toHaveValue("fixture");
    await web.check();
    await composer.fill("public " + provider + " query");
    await expect(controls.getByRole("textbox")).toHaveCount(1);
    const before = asks.length;
    page.once("dialog", async dialog => {
      expect(dialog.message()).toContain(name);
      expect(dialog.message()).toContain("public " + provider + " query");
      await dialog.dismiss();
    });
    await composer.press("Enter");
    await expect(composer).toHaveValue("public " + provider + " query");
    expect(asks).toHaveLength(before);
    page.once("dialog", async dialog => {
      expect(dialog.message()).toContain(name);
      expect(dialog.message()).toContain("public " + provider + " query");
      await dialog.accept();
    });
    await controls.getByRole("button", { name: provider === "brave" ? "Send to LM Studio" : "Send to Ollama" }).click();
    await expect(page.getByText("Search reply " + provider, { exact: true })).toBeVisible();
    expect(asks.at(-1)).toEqual({ model: provider === "brave" ? "lm-fixture" : "fixture", message: "public " + provider + " query",
      passages: [], agent: false, webQuery: "public " + provider + " query", webProvider: provider, confirmWeb: true });
  }
  expect(directCalls).toBe(0);
  expect(cloudCalls).toBe(0);
  expect(keyRequests.filter(item => item.endsWith(":save"))).toEqual(["tavily:save", "exa:save", "brave:save"]);
  expect(await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]))).not.toContain("synthetic-");
  await page.reload();
  await page.getByLabel("AI provider").selectOption("ollama");
  const menu = await openWebSearchMenu(page);
  await expect(menu.getByLabel("Web search provider", { exact: true })).toHaveValue("brave");
  await expect(web).toBeEnabled();
  await expect(web).not.toBeChecked();
  await menu.getByRole("button", { name: "API Keys" }).click();
  await expect(menu.getByLabel("Brave web-search API key")).toHaveValue("");
  page.once("dialog", dialog => dialog.accept());
  await menu.getByRole("button", { name: "Remove saved key" }).click();
  await expect(web).toBeDisabled();
  await menu.getByLabel("Web search provider", { exact: true }).selectOption("tavily");
  await expect(web).toBeEnabled();
  expect(keys.has("tavily")).toBe(true);
  expect(keys.has("ollama")).toBe(true);
  expect(keys.has("brave")).toBe(false);
  expect(asks).toHaveLength(3);
  expect(directCalls).toBe(0);
});

webTest("browser/PWA never shows or contacts the Windows key vault", async ({ page }) => {
  let calls = 0;
  await page.route("**/api/local-model/ollama/web-key/**", route => { calls += 1; return route.abort(); });
  await page.goto("/#/workspace-beta");
  await expect(page.getByRole("button", { name: "API Keys" })).toHaveCount(0);
  expect(calls).toBe(0);
});

test("Web search Connect and Disconnect are explicit, provider-scoped, green only after success, and never send study data", async ({ page }) => {
  let checks: string[] = [], hold = false, finish!: () => void;
  let gate = Promise.resolve();
  let result: object = { verified: true };
  await page.route("**/api/chatgpt-plan/connection", route => route.fulfill({ json: {
    connected: false, connectionState: "disconnected", planUsageAuthorized: false, scope: "current-windows-user",
  } }));
  await page.route("**/api/local-model/ollama/models", route => route.fulfill({ json: { models: ["fixture"], webReady: true } }));
  await page.route("**/api/local-model/*/web-key/*", async route => {
    const [, , , provider, , action] = new URL(route.request().url()).pathname.split("/");
    const body = route.request().postDataJSON();
    if (action === "check") {
      expect(body).toEqual({ confirmed: true });
      checks.push(provider);
      if (hold) await gate;
      await route.fulfill({ json: result }).catch(() => undefined);
    } else {
      expect(action === "save" ? body : {}).toEqual(action === "save" ? { key: fakeKey } : {});
      await route.fulfill({ json: { configured: action !== "remove", stored: action !== "remove", environment: false, canStore: true } });
    }
  });
  await page.goto("/#/workspace-beta");
  await page.getByLabel("AI provider").selectOption("ollama");
  const talk = page.getByRole("textbox", { name: "Talk Bar" });
  await talk.fill("private unrelated prompt");
  const menu = await openWebSearchMenu(page);
  const select = menu.getByLabel("Web search provider");
  const button = menu.getByRole("button", { name: "Connect", exact: true });
  const disconnect = menu.getByRole("button", { name: "Disconnect", exact: true });
  const web = page.getByRole("checkbox", { name: /Search web/ });
  const row = page.getByRole("button", { name: /^Web search · /u });
  const tone = row.locator(".studyapp-header-dot");
  await expect(button).toBeEnabled();
  expect(checks).toEqual([]);
  for (const provider of ["ollama", "tavily", "exa", "brave"]) {
    await select.selectOption(provider);
    await expect(button).toBeEnabled();
    await expect(tone).toHaveAttribute("data-tone", "neutral");
    page.once("dialog", dialog => { expect(dialog.message()).toContain("one search or credits"); return dialog.dismiss(); });
    await button.click();
    expect(checks).not.toContain(provider);
    page.once("dialog", dialog => { expect(dialog.message()).toContain("What is the capital of France?"); return dialog.accept(); });
    await button.click();
    await expect(row).toContainText("Connected");
    await expect(tone).toHaveAttribute("data-tone", "on");
    await expect(disconnect).toBeVisible();
  }
  expect(checks).toEqual(["ollama", "tavily", "exa", "brave"]);
  await web.check();
  await openWebSearchMenu(page);
  await disconnect.click();
  await expect(row).toContainText("Disconnected");
  await expect(tone).toHaveAttribute("data-tone", "neutral");
  await expect(web).not.toBeChecked();
  await expect(web).toBeDisabled();
  await expect(menu.getByRole("status")).toContainText("Your key is retained");
  expect(checks).toEqual(["ollama", "tavily", "exa", "brave"]);
  await expect(button).toBeEnabled();
  result = { verified: false, reason: "auth", httpStatus: 401, error: "private token" };
  page.once("dialog", dialog => dialog.accept());
  await button.click();
  await expect(menu.getByRole("alert")).toContainText("HTTP 401");
  await expect(menu.getByRole("alert")).not.toContainText("private token");
  await expect(tone).toHaveAttribute("data-tone", "neutral");
  result = { verified: true };
  hold = true;
  gate = new Promise(resolve => { finish = resolve; });
  try {
    page.once("dialog", dialog => dialog.accept());
    await button.click();
    await expect.poll(() => checks.length).toBe(6);
    await select.selectOption("tavily");
    await expect(tone).toHaveAttribute("data-tone", "neutral");
  } finally { hold = false; finish(); }
  await expect(row).toContainText("Key configured");
  await expect(tone).toHaveAttribute("data-tone", "neutral");
  await expect(talk).toHaveValue("private unrelated prompt");
  await expect(button).toBeEnabled();
  page.once("dialog", dialog => dialog.accept());
  await button.click();
  await expect(tone).toHaveAttribute("data-tone", "on");
  await expect(web).toBeEnabled();
  await expect(web).not.toBeChecked();
  await menu.getByRole("button", { name: "API Keys" }).click();
  await menu.getByLabel("Tavily web-search API key").fill(fakeKey);
  await menu.getByRole("button", { name: "Save key" }).click();
  await expect(tone).toHaveAttribute("data-tone", "neutral");
  // A deliberately disconnected provider stays disabled after visiting another provider.
  await select.selectOption("brave");
  await expect(row).toContainText("Disconnected");
  await expect(web).toBeDisabled();
  await expect(button).toBeEnabled();
  page.once("dialog", dialog => dialog.accept());
  await button.click();
  await expect(row).toContainText("Connected");
  await expect(disconnect).toBeVisible();
  await expect(web).toBeEnabled();
  await expect(web).not.toBeChecked();
  expect(await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]))).not.toContain(fakeKey);
});
