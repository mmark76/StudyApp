import { streamFixture } from "./localTalkStreamFixture";
import { openLocalChat, openLocalChatMenu, openTools, openWebSearchMenu } from "./workspace-dashboard";
import { expect, test } from "@playwright/test";
import { mockStudyOutputFolders } from "./study-output-fixture";

test.use({
  channel: process.env.STUDYAPP_TEST_CHROME === "1" ? "chrome" : undefined,
  serviceWorkers: "block",
});

test.beforeEach(async ({ page }) => {
  await page.route("**/api/chatgpt-plan/models", async (route) => {
    await route.fulfill({ json: { models: [{ slug: "model-a", displayName: "Model A" }] } });
  });
});

async function openLocalMode(page: import("@playwright/test").Page) {
  await openLocalChatMenu(page);
  return page.getByRole("region", { name: "ChatGPT", exact: true });
}

test("Local AI Studio connects and disconnects without leaving the workspace", async ({ page }) => {
  let connected = false;
  await page.route("**/api/chatgpt-plan/connection", async (route) => {
    const request = route.request();
    if (request.method() === "POST") connected = true;
    if (request.method() === "DELETE") connected = false;
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        connected,
        connectionState: connected ? "connected" : "disconnected",
        planUsageAuthorized: connected,
        scope: "current-windows-user",
        preparationRequired: false,
      }),
    });
  });

  await page.goto("/#/workspace-beta");
  const studio = await openLocalMode(page);
  await expect(studio.getByRole("button", { name: "Connect", exact: true })).toBeVisible();

  await studio.getByRole("button", { name: "Connect", exact: true }).click();
  const disconnect = studio.getByRole("button", { name: "Disconnect", exact: true });
  await expect(disconnect).toBeVisible();
  const statusBox = await studio.getByText("ChatGPT connected", { exact: true }).boundingBox();
  const buttonBox = await disconnect.boundingBox();
  expect(statusBox).not.toBeNull();
  expect(buttonBox).not.toBeNull();
  expect(buttonBox!.x - (statusBox!.x + statusBox!.width)).toBeLessThan(16);
  await openLocalChat(page);
  await expect(page.getByRole("textbox", { name: "Talk Bar" })).toBeVisible();
  await expect(page.locator("iframe[name=studyapp-workspace-workspace]")).toHaveCount(0);
  await openLocalChatMenu(page);

  await studio.getByRole("button", { name: "Disconnect", exact: true }).click();
  await expect(page.getByLabel("AI provider")).toHaveValue("");
  await expect(page.getByLabel("AI provider").locator('option[value="chatgpt"]')).toBeDisabled();
});

test("Disconnect reports an unconfirmed remote revocation", async ({ page }) => {
  let connected = true;
  await page.route("**/api/chatgpt-plan/connection", async (route) => {
    if (route.request().method() === "DELETE") connected = false;
    await route.fulfill({ json: {
      connected, connectionState: connected ? "connected" : "disconnected",
      planUsageAuthorized: connected, scope: "current-windows-user", revocationUnconfirmed: !connected,
    } });
  });
  await page.goto("/#/workspace-beta");
  const studio = await openLocalMode(page);
  await studio.getByRole("button", { name: "Disconnect", exact: true }).click();
  await expect(studio.getByRole("alert")).toContainText("could not be revoked");
});

test("Connected chat keeps RAG unavailable and never sends passages", async ({ page }) => {
  let sentSources = 0;
  await page.route("**/api/chatgpt-plan/connection", async (route) => {
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({ connected: true, connectionState: "connected", planUsageAuthorized: true, scope: "current-windows-user" }),
    });
  });
  await page.route("**/api/chatgpt-plan/ask-with-sources", async (route) => {
    sentSources += 1;
    await route.fulfill({ status: 503, json: { error: "RAG unavailable" } });
  });

  await page.goto("/#/workspace-beta");
  const studio = page.getByRole("region", { name: "Workspace", exact: true });
  await openLocalChat(page);
  await expect(studio.getByRole("button", { name: "Import from this device", exact: true })).toHaveCount(0);
  await expect(page.locator(".studyapp-left-tools").getByRole("button", { name: "Import from this device", exact: true })).toBeVisible();
  await expect(studio.getByRole("button", { name: "Attach study files" })).toHaveCount(0);
  expect(sentSources).toBe(0);
  await expect(studio.locator(".workspace-local-chat-review")).toHaveCount(0);
});

test("Connected chat sends a text-only question with the same Send button", async ({ page }) => {
  let requestCount = 0;
  await page.route("**/api/chatgpt-plan/connection", async (route) => {
    await route.fulfill({ json: { connected: true, connectionState: "connected", planUsageAuthorized: true, scope: "current-windows-user" } });
  });
  await page.route("**/api/chatgpt-plan/ask", async (route) => {
    requestCount += 1;
    expect(route.request().postDataJSON()).toEqual({ confirmExternalRequest: true, question: "Explain selective attention", model: "model-a" });
    await route.fulfill({ json: { answer: "Attention is selective." } });
  });

  await page.goto("/#/workspace-beta");
  const studio = page.locator(".workspace-beta-phase-workspace");
  await openLocalChat(page);
  await studio.getByRole("textbox", { name: "Talk Bar" }).fill("Explain selective attention");
  await studio.getByRole("button", { name: "Send to ChatGPT", exact: true }).click();
  await expect(studio.getByText("Attention is selective.")).toBeVisible();
  expect(requestCount).toBe(1);
  await expect(studio.locator(".workspace-local-chat-review")).toHaveCount(0);
});

test("Connected chat selects a discovered model and refreshes after an account change", async ({ page }) => {
  let connectionId = "account-one";
  let catalog = [
    { slug: "model-a", displayName: "Model A" },
    { slug: "model-b", displayName: "Model B" },
  ];
  let sentModel = "";
  await page.route("**/api/chatgpt-plan/connection", async (route) => {
    await route.fulfill({ json: { connected: true, connectionState: "connected", planUsageAuthorized: true, scope: "current-windows-user", connectionId } });
  });
  await page.route("**/api/chatgpt-plan/models", async (route) => {
    await route.fulfill({ json: { models: catalog } });
  });
  await page.route("**/api/chatgpt-plan/ask", async (route) => {
    sentModel = route.request().postDataJSON().model;
    await route.fulfill({ json: { answer: "Answer" } });
  });

  await page.goto("/#/workspace-beta");
  const studio = page.locator(".workspace-beta-phase-workspace");
  await openLocalChat(page);
  const selector = studio.getByRole("combobox", { name: "Model" });
  await expect(selector).toBeEnabled();
  await expect(selector.locator('option:not([value=""])')).toHaveText(["Model A", "Model B"]);
  await selector.selectOption("model-b");
  await studio.getByRole("textbox", { name: "Talk Bar" }).fill("Question");
  await studio.getByRole("button", { name: "Send to ChatGPT", exact: true }).click();
  await expect(studio.getByText("Answer", { exact: true })).toBeVisible();
  expect(sentModel).toBe("model-b");

  catalog = [{ slug: "model-c", displayName: "Model C" }];
  connectionId = "account-two";
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(selector).toHaveValue("model-c");
  await expect(selector.locator('option:not([value=""])')).toHaveText(["Model C"]);
});

test("Unavailable model keeps the draft and reloads the account catalog", async ({ page }) => {
  let catalog = [{ slug: "model-a", displayName: "Model A" }];
  await page.route("**/api/chatgpt-plan/connection", async (route) => {
    await route.fulfill({ json: { connected: true, connectionState: "connected", planUsageAuthorized: true, scope: "current-windows-user" } });
  });
  await page.route("**/api/chatgpt-plan/models", async (route) => {
    await route.fulfill({ json: { models: catalog } });
  });
  await page.route("**/api/chatgpt-plan/ask", async (route) => {
    catalog = [{ slug: "model-b", displayName: "Model B" }];
    await route.fulfill({ status: 400, json: { error: "Model unavailable", code: "model_unavailable" } });
  });

  await page.goto("/#/workspace-beta");
  const studio = page.locator(".workspace-beta-phase-workspace");
  await openLocalChat(page);
  const question = studio.getByRole("textbox", { name: "Talk Bar" });
  await expect(studio.getByRole("combobox", { name: "Model" })).toHaveValue("model-a");
  await question.fill("Keep this question");
  await studio.getByRole("button", { name: "Send to ChatGPT", exact: true }).click();
  await expect(studio.getByText("Selected model is no longer available. Choose a model and try again.")).toBeVisible();
  await expect(question).toHaveValue("Keep this question");
  await expect(studio.getByRole("combobox", { name: "Model" })).toHaveValue("model-b");
});

const disconnectedStatus = {
  connected: false,
  connectionState: "disconnected",
  planUsageAuthorized: false,
  scope: "current-windows-user",
  approvalState: "idle",
};

test("after optional setup and restart, Connect appears without a second Prepare", async ({ page }) => {
  let prepared = false;
  let setupRequests = 0;
  let approvalRequests = 0;
  await page.route("**/api/chatgpt-plan/connection", (route) => {
    if (route.request().method() === "POST") approvalRequests++;
    return route.fulfill({ json: { ...disconnectedStatus, preparationRequired: !prepared,
      approvalState: approvalRequests ? "pending" : "idle" } });
  });
  await page.route("**/api/chatgpt-plan/setup", async (route) => {
    setupRequests++;
    await route.fulfill({ json: { state: "SETUP_STARTED" } });
  });

  await page.goto("/#/workspace-beta");
  let studio = await openLocalMode(page);
  await expect(studio.getByRole("button", { name: "Connect", exact: true })).toHaveCount(0);
  await studio.getByRole("button", { name: "Prepare connection", exact: true }).click();
  await expect(studio.getByText(/restart StudyApp Local from the same folder and select Connect/)).toBeVisible();

  // The restarted companion reports that the optional verifier is installed.
  prepared = true;
  await page.reload();
  studio = await openLocalMode(page);
  const connect = studio.getByRole("button", { name: "Connect", exact: true });
  await expect(connect).toBeEnabled();
  await expect(studio.getByRole("button", { name: "Prepare connection", exact: true })).toHaveCount(0);
  expect(setupRequests).toBeGreaterThan(0);
  expect(approvalRequests).toBe(0);
  await connect.click();
  await expect(studio.getByRole("status")).toContainText("Finish approval in your browser");
});

for (const [outcome, message] of [
  ["cancelled", "ChatGPT approval was cancelled."],
  ["expired", "ChatGPT approval expired."],
  ["failed", "ChatGPT approval failed."],
] as const) {
  test(`approval pending changes to ${outcome} and allows retry`, async ({ page }) => {
    let approvalState: string = "idle";
    await page.route("**/api/chatgpt-plan/connection", async (route) => {
      if (route.request().method() === "POST") approvalState = "pending";
      await route.fulfill({ json: { ...disconnectedStatus, preparationRequired: false, approvalState } });
    });
    await page.goto("/#/workspace-beta");
    const studio = await openLocalMode(page);
    const connect = studio.getByRole("button", { name: "Connect", exact: true });
    await connect.click();
    await expect(studio.getByRole("status")).toContainText("Finish approval in your browser");
    await expect(connect).toHaveCount(0);
    approvalState = outcome;
    await expect(studio.getByRole("status")).toContainText(message);
    await expect(connect).toBeEnabled();
  });
}

test("unavailable companion and unreadable connection offer different recovery", async ({ page }) => {
  let available = false;
  let unreadable = true;
  await page.route("**/api/chatgpt-plan/connection", async (route) => {
    if (!available) return route.abort("connectionrefused");
    if (route.request().method() === "DELETE") unreadable = false;
    await route.fulfill({ json: {
      ...disconnectedStatus,
      connectionState: unreadable ? "unreadable" : "disconnected",
      preparationRequired: true,
    } });
  });

  await page.goto("/#/workspace-beta");
  let studio = await openLocalMode(page);
  await expect(studio.getByRole("status")).toContainText("StudyApp Local isn’t responding.");
  await expect(studio.getByRole("button", { name: "Connect", exact: true })).toHaveCount(0);
  available = true;
  await studio.getByRole("button", { name: "Check again", exact: true }).click();
  await expect(studio.getByRole("status")).toContainText("The saved ChatGPT connection can’t be read.");
  await studio.getByRole("button", { name: "Remove saved connection", exact: true }).click();
  studio = await openLocalMode(page);
  await expect(studio.getByRole("status")).toContainText("ChatGPT disconnected");
  await expect(studio.getByRole("button", { name: "Prepare connection", exact: true })).toBeEnabled();
});

test("the Local connection page provides Greek guidance after expiry", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("studyapp.language.v1", "el"));
  await page.route("**/api/chatgpt-plan/connection", (route) => route.fulfill({
    json: { ...disconnectedStatus, preparationRequired: false, approvalState: "expired" },
  }));
  await page.goto("/#/local-chatgpt-plan");
  const card = page.locator(".local-chatgpt-plan-card");
  await expect(card.getByRole("status")).toContainText("Η έγκριση ChatGPT έληξε.");
  await expect(card.getByRole("button", { name: "Σύνδεση", exact: true })).toBeEnabled();
});


test("Local web search shows setup guidance only when unavailable", async ({ page }) => {
  let webReady = false;
  await page.route("**/api/local-model/ollama/models", route => route.fulfill({ json: { models: ["fixture"], webReady } }));
  await page.goto("/#/workspace-beta");
  await page.getByLabel("AI provider").selectOption("ollama");
  const tools = await openWebSearchMenu(page);
  const checkbox = page.locator(".workspace-beta-talk-bar").getByRole("checkbox", { name: "Search web" });
  const setup = tools.getByRole("link", { name: "Set up Ollama Web Search" });
  await expect(checkbox).toBeDisabled();
  await expect(setup).toHaveAttribute("href", "https://ollama.com/settings/keys");
  await expect(tools.getByRole("button", { name: "API Keys" })).toBeVisible();
  webReady = true;
  await page.getByRole("button", { name: "Refresh models" }).click();
  await expect(checkbox).toBeEnabled();
  await openWebSearchMenu(page);
  await expect(setup).toHaveCount(0);
});

test("Local Talk Bar keeps Search web below the composer, with one tools scrollbar and no agent requests", async ({ page }) => {
  const requests: { model: string; agent?: boolean; endpoint: string }[] = [];
  await page.route("**/api/local-model/ollama/models", route => route.fulfill({ json: { models: ["fixture"], webReady: false } }));
  await page.route("**/api/local-model/lm-studio/models", route => route.fulfill({ json: { models: ["lm-fixture"], webReady: false } }));
  for (const endpoint of ["**/api/local-model/ollama/stream", "**/api/local-model/lm-studio/stream"]) {
    await page.route(endpoint, route => {
      const body = route.request().postDataJSON();
      requests.push({ ...body, endpoint: new URL(route.request().url()).pathname });
      return route.fulfill(streamFixture("Reply to " + body.message));
    });
  }
  await page.setViewportSize({ width: 1917, height: 900 });
  await page.goto("/#/workspace-beta");
  await page.getByLabel("AI provider").selectOption("ollama");
  const tools = page.locator(".studyapp-left-tools");
  const talkBar = page.locator(".workspace-beta-talk-bar");
  const web = talkBar.getByRole("checkbox", { name: "Search web" });
  const study = page.getByRole("checkbox", { name: "Study mode" });
  await expect(web).toBeVisible();
  await expect(study).toHaveCount(0);
  await expect(tools.getByRole("checkbox", { name: "Search web" })).toHaveCount(0);
  const composerBox = (await talkBar.locator(".workspace-beta-talk-input").boundingBox())!;
  const webBox = (await web.boundingBox())!;
  expect(webBox.y).toBeGreaterThanOrEqual(composerBox.y + composerBox.height);
  const right = page.locator(".studyapp-right-tools");
  await expect(right.getByRole("button", { name: "Learning Goals", exact: true })).toBeVisible();
  await expect(right.locator(".workspace-beta-tools-menu")).toHaveCount(0);
  await expect(right.locator(".workspace-beta-tools-body")).toHaveCSS("overflow-y", "visible");
  await expect(right).toHaveCSS("overflow-y", "auto");
  await page.getByLabel("Model", { exact: true }).selectOption("fixture");
  await page.getByRole("textbox", { name: "Talk Bar" }).fill("An ordinary Ollama question");
  await page.getByRole("button", { name: "Send to Ollama" }).click();
  await expect(page.getByText("Reply to An ordinary Ollama question", { exact: true })).toBeVisible();
  await page.getByLabel("AI provider").selectOption("lm-studio");
  await page.getByLabel("Model", { exact: true }).selectOption("lm-fixture");
  await expect(web).toBeVisible();
  await expect(study).toHaveCount(0);
  await page.getByRole("textbox", { name: "Talk Bar" }).fill("An ordinary LM Studio question");
  await page.getByRole("button", { name: "Send to LM Studio" }).click();
  await expect(page.getByText("Reply to An ordinary LM Studio question", { exact: true })).toBeVisible();
  await tools.locator("input[type=file]").setInputFiles({ name: "fixture.txt", mimeType: "text/plain", buffer: Buffer.from("Synthetic source") });
  await page.getByRole("textbox", { name: "Talk Bar" }).fill("Which files did I select?");
  await page.getByRole("button", { name: "Send to LM Studio" }).click();
  await expect(page.getByText("Reply to Which files did I select?", { exact: true })).toBeVisible();
  expect(requests.map(({ model, agent, endpoint }) => ({ model, agent, endpoint }))).toEqual([
    { model: "fixture", agent: false, endpoint: "/api/local-model/ollama/stream" },
    { model: "lm-fixture", agent: false, endpoint: "/api/local-model/lm-studio/stream" },
    { model: "lm-fixture", agent: false, endpoint: "/api/local-model/lm-studio/stream" },
  ]);
});

test("selected file creates reviewed ChatGPT flashcards only after transfer approval", async ({ page }) => {
  const quote = "Mitochondria produce most ATP in many eukaryotic cells.";
  let requests: unknown[] = [];
  let localCalls = 0;
  await page.route("**/api/local-model/ollama/ask", async (route) => {
    localCalls++;
    await route.abort();
  });
  await page.route("**/api/chatgpt-plan/connection", (route) => route.fulfill({
    json: { connected: true, connectionState: "connected", planUsageAuthorized: true,
      scope: "current-windows-user", preparationRequired: false, connectionId: "test-connection" },
  }));
  await page.route("**/api/chatgpt-plan/create-flashcards", (route) => {
    requests = [...requests, route.request().postDataJSON()];
    return route.fulfill({ json: { answer: JSON.stringify([
      { question: "Which organelles produce most ATP?", answer: "Mitochondria.", source: 1, quote },
    ]) } });
  });

  await page.goto("/#/workspace-beta");
  await page.getByLabel("AI provider").selectOption("chatgpt");
  await expect(page.getByLabel("Model", { exact: true })).toHaveValue("model-a");
  const tools = page.locator(".studyapp-left-tools");
  await tools.getByLabel("Select source file").setInputFiles({
    name: "biology.txt", mimeType: "text/plain", buffer: Buffer.from(quote),
  });
  await openTools(page);
  await page.locator(".studyapp-right-tools").getByRole("button", { name: "Flashcards", exact: true }).click();
  const flashcards = page.getByRole("dialog", { name: "Flashcards", exact: true });
  await flashcards.getByRole("button", { name: "With AI", exact: true }).click();
  const create = flashcards.getByRole("button", { name: "Create flashcards with AI" });
  await expect(create).toBeEnabled();

  page.once("dialog", async (dialog) => {
    expect(dialog.message()).toContain("biology.txt");
    await dialog.dismiss();
  });
  await create.click();
  await expect(flashcards.getByText("Cancelled. No source text was sent.")).toBeVisible();
  expect(requests).toEqual([]);
  await expect(flashcards.getByRole("button", { name: "Save cards" })).toHaveCount(0);

  page.once("dialog", (dialog) => dialog.accept());
  await create.click();
  await expect(flashcards.getByText("Which organelles produce most ATP?")).toBeVisible();
  expect(requests).toEqual([{ confirmExternalRequest: true, language: "en", model: "model-a",
    passages: [{ title: "biology.txt", page: 1, format: "txt", text: quote }] }]);
  expect(localCalls).toBe(0);
  const readCards = () => page.evaluate(() => new Promise<unknown[]>((resolve, reject) => {
    const open = indexedDB.open("generic-study-app");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const get = db.transaction("settings", "readonly").objectStore("settings").get("imported-flashcards");
      get.onsuccess = () => { resolve(get.result?.value ?? []); db.close(); };
      get.onerror = () => { reject(get.error); db.close(); };
    };
  }));
  expect(await readCards()).toEqual([]);
  await flashcards.getByRole("button", { name: "Save cards" }).click();
  await expect(flashcards.getByText("Cards saved in a new practice chapter.")).toBeVisible();
  expect(await readCards()).toEqual([expect.objectContaining({ answer: "Mitochondria." })]);
  await flashcards.getByRole("button", { name: "Open Flashcards", exact: true }).click();
  await expect(page.locator("iframe[title='Flashcards workspace']")).toHaveAttribute("src", "/#/flashcards");
});

test("selected Ollama creates flashcard draft without sending selected files to ChatGPT", async ({ page }) => {
  const quote = "Mitochondria produce most ATP in many eukaryotic cells.";
  let externalCalls = 0;
  let received: unknown;
  await page.route("**/api/chatgpt-plan/create-flashcards", (route) => {
    externalCalls++;
    return route.abort();
  });
  await page.route("**/api/local-model/ollama/models", (route) =>
    route.fulfill({ json: { models: ["local-model"], webReady: false } }));
  await page.route("**/api/local-model/ollama/ask", (route) => {
    received = route.request().postDataJSON();
    return route.fulfill({ json: { answer: JSON.stringify([
      { question: "Which organelles produce most ATP?", answer: "Mitochondria.", source: 1, quote },
    ]) } });
  });
  await page.goto("/#/workspace-beta");
  await page.getByLabel("AI provider").selectOption("ollama");
  await page.getByLabel("Model", { exact: true }).selectOption("local-model");
  const tools = page.locator(".studyapp-left-tools");
  await tools.getByLabel("Select source file").setInputFiles({
    name: "biology.txt", mimeType: "text/plain", buffer: Buffer.from(quote),
  });
  await openTools(page);
  await page.locator(".studyapp-right-tools").getByRole("button", { name: "Flashcards", exact: true }).click();
  const flashcards = page.getByRole("dialog", { name: "Flashcards", exact: true });
  await flashcards.getByRole("button", { name: "With AI", exact: true }).click();
  await flashcards.getByRole("button", { name: "Create flashcards with AI" }).click();
  await expect(flashcards.getByText("Which organelles produce most ATP?")).toBeVisible();
  expect(received).toEqual({ model: "local-model", message: expect.stringContaining("JSON array"),
    agent: false, pdfOverview: "sampled", passages: [{ title: "biology.txt", page: 1, format: "txt", text: quote }] });
  expect(externalCalls).toBe(0);
});

// The production companion disk API is mocked in browser-only tests.
test.beforeEach(({ page }) => mockStudyOutputFolders(page));
