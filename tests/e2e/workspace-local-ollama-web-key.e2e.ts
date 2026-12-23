import { expect, test } from "@playwright/test";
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
  await page.route("**/api/local-model/ollama/ask", route => {
    asks += 1;
    const body = route.request().postDataJSON();
    expect(body.webQuery).toBe("public web query");
    expect(body.confirmWeb).toBe(true);
    expect(JSON.stringify(body)).not.toContain(fakeKey);
    return route.fulfill({ json: { answer: "Web answer", sources: [] } });
  });

  await page.route("**/api/local-model/lm-studio/study", route => {
    asks += 1;
    const body = route.request().postDataJSON();
    expect(body.model).toBe("lm-fixture");
    expect(body.message).toBe("Private LM question");
    expect(body.webQuery).toBe("public LM query");
    expect(body.confirmWeb).toBe(true);
    expect(body.conversationHistory).toBeUndefined();
    expect(JSON.stringify(body)).not.toContain(fakeKey);
    return route.fulfill({ json: { answer: "LM web answer", sources: [] } });
  });

  await page.goto("/#/workspace-beta");
  const composerControls = page.locator(".workspace-beta-talk-bar");
  const web = composerControls.getByRole("checkbox", { name: "Search web" });
  const tools = page.getByRole("region", { name: "Web search", exact: true });
  await expect(web).toBeDisabled();
  await expect(composerControls.getByText("Search web requires an Ollama API key.", { exact: false })).toBeVisible();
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
  await composer.fill("Private local question");
  const send = page.getByRole("button", { name: "Send to Ollama" });
  await expect(send).toBeDisabled();
  await composerControls.getByLabel("Web search", { exact: true }).fill("public web query");
  await send.click();
  await expect(page.getByText("Web answer", { exact: true })).toBeVisible();
  expect(asks).toBe(1);
  expect(onlineRequests).toBe(0); // Browser never talks to Ollama's web service directly.

  await page.getByLabel("AI provider").selectOption("lm-studio");
  await page.getByLabel("Model", { exact: true }).selectOption("lm-fixture");
  await expect(web).toBeEnabled();
  await expect(web).not.toBeChecked();
  await web.check();
  await composer.fill("Private LM question");
  const lmSend = page.getByRole("button", { name: "Send to LM Studio" });
  await expect(lmSend).toBeDisabled();
  await composerControls.getByLabel("Web search", { exact: true }).fill("public LM query");
  await lmSend.click();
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
  await expect(composerControls.getByText("Search web requires an Ollama API key.", { exact: false })).toBeVisible();
  await page.getByLabel("AI provider").selectOption("ollama");
  await expect(web).toBeDisabled();
  await page.reload();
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

webTest("browser/PWA never shows or contacts the Windows key vault", async ({ page }) => {
  let calls = 0;
  await page.route("**/api/local-model/ollama/web-key/**", route => { calls += 1; return route.abort(); });
  await page.goto("/#/workspace-beta");
  await expect(page.getByRole("button", { name: "API Keys" })).toHaveCount(0);
  expect(calls).toBe(0);
});
