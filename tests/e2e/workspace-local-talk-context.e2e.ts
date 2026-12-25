import { streamFixture, localTalkPayload } from "./localTalkStreamFixture";
import { expect, test, type Page } from "@playwright/test";

test.use({ serviceWorkers: "block" });

async function selectProvider(page: Page, provider: "ollama" | "lm-studio" | "chatgpt") {
  await page.getByLabel("AI provider").selectOption(provider);
  const model = page.getByLabel("Model", { exact: true });
  await expect(model.locator("option:not([value=''])")).toHaveCount(1);
  await model.selectOption(provider === "chatgpt" ? "cloud-a" : provider + "-fixture");
}

async function submit(page: Page, text: string, provider: "Ollama" | "LM Studio" | "ChatGPT") {
  await page.getByRole("textbox", { name: "Talk Bar" }).fill(text);
  await page.getByRole("button", { name: "Send to " + provider, exact: true }).click();
}

async function setup(page: Page) {
  let connection = "connection-a";
  const cloud: Record<string, unknown>[] = [], ollama: Record<string, unknown>[] = [], lm: Record<string, unknown>[] = [];
  await page.route("**/api/chatgpt-plan/connection", (route) => route.fulfill({ json: {
    connected: true, connectionState: "connected", planUsageAuthorized: true,
    scope: "current-windows-user", connectionId: connection,
  } }));
  await page.route("**/api/chatgpt-plan/models", (route) => route.fulfill({ json: { models: [{ slug: "cloud-a", displayName: "Cloud fixture" }] } }));
  for (const provider of ["ollama", "lm-studio"]) {
    await page.route(`**/api/local-model/${provider}/models`, (route) =>
      route.fulfill({ json: { models: [provider + "-fixture"], webReady: false } }));
  }
  await page.route("**/api/chatgpt-plan/ask", (route) => {
    const body = route.request().postDataJSON(); cloud.push(body);
    return route.fulfill({ json: { answer: "Cloud answer " + body.question } });
  });
  for (const [provider, calls] of [["ollama", ollama], ["lm-studio", lm]] as const) {
    await page.route(`**/api/local-model/${provider}/stream`, async (route) => {
      const body = localTalkPayload(route.request().postDataJSON()); calls.push(body);
      if (body.message === "failed") return route.fulfill({ contentType: "application/x-ndjson", body: '{"type":"start"}\n{"type":"error","message":"Synthetic failure"}\n' });
      if (body.message === "cancelled") {
        await new Promise((resolve) => setTimeout(resolve, 300));
        return route.fulfill(streamFixture("Cancelled answer")).catch(() => undefined);
      }
      return route.fulfill(streamFixture("Local answer " + body.message));
    });
  }
  await page.goto("/#/workspace-beta");
  return { cloud, ollama, lm, changeConnection: (value: string) => { connection = value; } };
}

test("Ollama and LM Studio maintain only their own successful bounded turns", async ({ page }) => {
  const { ollama, lm } = await setup(page);
  await selectProvider(page, "ollama");
  for (const text of ["hi there", "just chatting", "not specific", "four", "five", "six"]) {
    await submit(page, text, "Ollama");
    await expect(page.getByText("Local answer " + text, { exact: true })).toBeVisible();
  }
  expect(ollama[0]).not.toHaveProperty("conversationHistory");
  expect(ollama[1].conversationHistory).toEqual([{ question: "hi there", answer: "Local answer hi there" }]);
  expect(ollama[5].conversationHistory).toEqual(["just chatting", "not specific", "four", "five"].map(question => ({ question, answer: "Local answer " + question })));
  await submit(page, "failed", "Ollama");
  await expect(page.getByRole("alert")).toContainText("Synthetic failure");
  await submit(page, "cancelled", "Ollama");
  await page.getByRole("button", { name: "Cancel request" }).click();
  await expect(page.getByRole("button", { name: "Cancel request" })).toHaveCount(0);
  await submit(page, "after", "Ollama");
  await expect(page.getByText("Local answer after", { exact: true })).toBeVisible();
  expect(ollama.at(-1)?.conversationHistory).toEqual(["not specific", "four", "five", "six"].map(question => ({ question, answer: "Local answer " + question })));
  await selectProvider(page, "lm-studio");
  await submit(page, "different provider", "LM Studio");
  await expect(page.getByText("Local answer different provider", { exact: true })).toBeVisible();
  expect(lm[0]).toEqual({ model: "lm-studio-fixture", message: "different provider", agent: false, passages: [] });
  await submit(page, "follow up", "LM Studio");
  await expect(page.getByText("Local answer follow up", { exact: true })).toBeVisible();
  expect(lm[1].conversationHistory).toEqual([{ question: "different provider", answer: "Local answer different provider" }]);
  await selectProvider(page, "ollama");
  await submit(page, "back", "Ollama");
  await expect(page.getByText("Local answer back", { exact: true })).toBeVisible();
  expect(JSON.stringify(ollama.at(-1)?.conversationHistory)).not.toContain("different provider");
});

test("ChatGPT history requires per-connection consent, excludes selected files and other provider turns", async ({ page }) => {
  const { cloud, changeConnection } = await setup(page);
  await selectProvider(page, "ollama");
  await submit(page, "private local context", "Ollama");
  await expect(page.getByText("Local answer private local context", { exact: true })).toBeVisible();
  await selectProvider(page, "chatgpt");
  await page.locator(".studyapp-left-tools input[type=file]").setInputFiles({
    name: "private-selected.txt", mimeType: "text/plain", buffer: Buffer.from("private attached content"),
  });
  const optIn = page.getByRole("checkbox", { name: "Use recent conversation" });
  await expect(optIn).toBeChecked();
  await submit(page, "hello", "ChatGPT");
  await expect(page.getByText("Cloud answer hello", { exact: true })).toBeVisible();
  expect(cloud[0]).toEqual({ confirmExternalRequest: true, question: "hello", model: "cloud-a" });
  page.once("dialog", async (dialog) => {
    expect(dialog.message()).toContain("No attachments");
    await dialog.dismiss();
  });
  await submit(page, "declined", "ChatGPT");
  await expect(page.getByText("Cloud answer declined", { exact: true })).toBeVisible();
  expect(cloud[1]).toEqual({ confirmExternalRequest: true, question: "declined", model: "cloud-a" });
  await expect(optIn).not.toBeChecked();
  page.once("dialog", (dialog) => dialog.accept());
  await optIn.check();
  await expect(optIn).toBeChecked();
  await submit(page, "consented", "ChatGPT");
  await expect(page.getByText("Cloud answer consented", { exact: true })).toBeVisible();
  expect(cloud[2]).toEqual({ confirmExternalRequest: true, question: "consented", model: "cloud-a",
    confirmConversationHistory: true, connectionId: "connection-a",
    conversationHistory: [{ question: "hello", answer: "Cloud answer hello" }, { question: "declined", answer: "Cloud answer declined" }] });
  await optIn.uncheck();
  await submit(page, "revoked", "ChatGPT");
  await expect(page.getByText("Cloud answer revoked", { exact: true })).toBeVisible();
  expect(cloud[3]).not.toHaveProperty("conversationHistory");
  page.once("dialog", (dialog) => dialog.accept());
  await optIn.check();
  changeConnection("connection-b");
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(optIn).toBeChecked();
  await expect(page.getByText("Cloud answer hello", { exact: true })).toHaveCount(0);
  await submit(page, "new connection", "ChatGPT");
  await expect(page.getByText("Cloud answer new connection", { exact: true })).toBeVisible();
  expect(cloud[4]).toEqual({ confirmExternalRequest: true, question: "new connection", model: "cloud-a" });
  page.once("dialog", async (dialog) => {
    expect(dialog.message()).toContain("No attachments");
    await dialog.accept();
  });
  await submit(page, "new connection follow up", "ChatGPT");
  await expect(page.getByText("Cloud answer new connection follow up", { exact: true })).toBeVisible();
  expect(cloud[5]).toMatchObject({ confirmConversationHistory: true, connectionId: "connection-b",
    conversationHistory: [{ question: "new connection", answer: "Cloud answer new connection" }] });
  expect(JSON.stringify(cloud)).not.toMatch(/private local context|private-selected|private attached content/);
});

test("selected-source requests keep their existing local data path without replaying it into ordinary chat", async ({ page }) => {
  const { ollama } = await setup(page);
  await selectProvider(page, "ollama");
  await submit(page, "ordinary question", "Ollama");
  await expect(page.getByText("Local answer ordinary question", { exact: true })).toBeVisible();
  await page.locator(".studyapp-left-tools input[type=file]").setInputFiles({
    name: "source.txt", mimeType: "text/plain", buffer: Buffer.from("Synthetic study material"),
  });
  await submit(page, "Summarize", "Ollama");
  await expect(page.getByText("Local answer Summarize", { exact: true })).toBeVisible();
  expect(ollama[1]).toMatchObject({ passages: [{ title: "source.txt", page: 1, text: "Synthetic study material", format: "txt" }] });
  expect(ollama[1]).not.toHaveProperty("conversationHistory");
  await page.getByRole("button", { name: "Clear files", exact: true }).click();
  await submit(page, "ordinary after source", "Ollama");
  await expect(page.getByText("Local answer ordinary after source", { exact: true })).toBeVisible();
  expect(ollama[2]).not.toHaveProperty("conversationHistory");
  expect(JSON.stringify(ollama[2])).not.toContain("Synthetic study material");
});

test("Choose AI provider returns to neutral without disconnecting or losing provider-specific drafts and turns", async ({ page }) => {
  const { ollama, cloud, lm } = await setup(page);
  const provider = page.getByLabel("AI provider");
  const model = page.getByLabel("Model", { exact: true });
  const composer = page.getByRole("textbox", { name: "Talk Bar" });
  await expect(provider).toHaveValue("");
  await selectProvider(page, "ollama");
  await submit(page, "first message", "Ollama");
  await expect(page.getByText("Local answer first message", { exact: true })).toBeVisible();
  await composer.fill("unsent local draft");
  await expect(provider.locator("option[value='']")).toBeEnabled();
  await provider.selectOption("");
  await expect(provider).toHaveValue("");
  await expect(model).toHaveValue("");
  await expect(model).toBeDisabled();
  await expect(page.getByRole("button", { name: "Send message", exact: true })).toBeDisabled();
  await expect(composer).toHaveValue("");
  await expect(page.getByText("Local answer first message", { exact: true })).toHaveCount(0);
  expect(ollama).toHaveLength(1);
  expect(cloud).toHaveLength(0);
  expect(lm).toHaveLength(0);
  await selectProvider(page, "chatgpt");
  await expect(composer).toHaveValue("");
  await provider.selectOption("");
  await expect(provider).toHaveValue("");
  await selectProvider(page, "ollama");
  await expect(composer).toHaveValue("unsent local draft");
  await expect(page.getByText("Local answer first message", { exact: true })).toBeVisible();
  expect(ollama).toHaveLength(1);
  expect(cloud).toHaveLength(0);
  expect(lm).toHaveLength(0);
});
