import { expect, test } from "@playwright/test";
import { openConnections, openLocalChatMenu, openAppMenu } from "./workspace-dashboard";

test("Web presents guidance instead of invoking the retired protocol and cannot infer an Off state", async ({ page, baseURL }) => {
  if (!baseURL) throw new Error("The Workspace test server is required");
  const webOrigin = "https://studyapp.test";
  const unexpectedRequests: string[] = [];
  await page.route("**/*", async (route) => {
    const target = new URL(route.request().url());
    if (target.pathname.startsWith("/api/") || target.port === "8767") {
      unexpectedRequests.push(target.pathname);
      await route.abort();
    } else if (target.origin === webOrigin) {
      await route.fulfill({ response: await page.request.get(new URL(target.pathname + target.search, baseURL).href) });
    } else {
      await route.abort();
    }
  });
  await page.goto(`${webOrigin}/#/workspace-beta`);
  await openConnections(page);
  const local = page.getByRole("button", { name: "Local Server · Unconfirmed" });
  await expect(local).toBeVisible();
  await expect(page.getByRole("button", { name: "Sign in with ChatGPT · Unavailable" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Ollama ·/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^LM Studio ·/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "OpenAI API · Windows Local only", exact: true })).toBeDisabled();
  await local.click();
  const server = page.getByRole("region", { name: "Local Server", exact: true });
  await expect(server.getByText("Run Start StudyApp Local.bat", { exact: false })).toBeVisible();
  await expect(server.getByText("run Stop StudyApp Local Server.bat", { exact: false })).toBeVisible();
  await expect(server.getByRole("link", { name: "Start server", exact: true })).toHaveCount(0);
  await expect(server.getByRole("link", { name: "Stop server", exact: true })).toHaveCount(0);
  await expect(page.locator('a[href^="studyapp-local:"]')).toHaveCount(0);
  const chat = await openLocalChatMenu(page);
  await expect(chat).toContainText("Open StudyApp Local to connect ChatGPT.");
  await expect(chat.getByRole("button", { name: "Connect", exact: true })).toHaveCount(0);
  await expect(page.getByLabel("AI provider")).toHaveCount(0);
  expect(unexpectedRequests).toEqual([]);
});

test("Local header uses the existing separate Prepare, Connect and Disconnect actions", async ({ page }) => {
  let prepared = false;
  let connected = false;
  let unavailable = false;
  const actions: string[] = [];
  await page.route("**/api/local-session", async (route) => {
    const body = route.request().postDataJSON();
    if (body?.state === "stop-server") actions.push("stop-server");
    await route.fulfill({ json: { ok: true } });
  });
  await page.route("**/api/chatgpt-plan/setup", async (route) => {
    actions.push("prepare");
    prepared = true;
    await route.fulfill({ json: { state: "READY" } });
  });
  await page.route("**/api/chatgpt-plan/connection", async (route) => {
    const method = route.request().method();
    if (method === "POST" || method === "DELETE") {
      actions.push(method === "POST" ? "connect" : "disconnect");
      connected = method === "POST";
    }
    if (unavailable) await route.abort();
    else await route.fulfill({ json: {
      connected,
      connectionState: connected ? "connected" : "disconnected",
      planUsageAuthorized: connected,
      preparationRequired: !prepared,
    } });
  });
  await page.goto("/#/workspace-beta");
  await openConnections(page);
  const local = page.getByRole("button", { name: "Local Server · On" });
  await local.click();
  const server = page.getByRole("region", { name: "Local Server", exact: true });
  await expect(server.getByRole("button", { name: "Stop server", exact: true })).toBeEnabled();
  await expect(server.getByRole("link", { name: "Start server", exact: true })).toHaveCount(0);
  const chat = await openLocalChatMenu(page);
  await expect(chat.getByRole("status")).toHaveText("ChatGPT disconnected");
  await expect(page.getByRole("button", { name: "Sign in with ChatGPT · Disconnected", exact: true })).toBeVisible();
  await expect(chat.getByRole("button", { name: "Connect", exact: true })).toHaveCount(0);
  expect(actions).toEqual([]);
  await chat.getByRole("button", { name: "Prepare connection" }).click();
  await chat.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(chat.getByRole("status")).toHaveText("ChatGPT connected");
  await expect(page.getByRole("button", { name: "Sign in with ChatGPT · Connected", exact: true })).toBeVisible();
  await local.click();
  await expect(server.getByRole("button", { name: "Stop server", exact: true })).toBeDisabled();
  await openLocalChatMenu(page);
  await chat.getByRole("button", { name: "Disconnect", exact: true }).click();
  await expect(chat.getByRole("status")).toHaveText("ChatGPT disconnected");
  await expect(page.getByRole("button", { name: "Sign in with ChatGPT · Disconnected", exact: true })).toBeVisible();
  expect(actions).toEqual(["prepare", "connect", "disconnect"]);
  unavailable = true;
  await expect(page.getByRole("button", { name: "Local Server · Unconfirmed" })).toBeVisible();
  await expect(chat.getByRole("status")).toContainText("StudyApp Local isn’t responding");

});

test("both controls stay visible on a narrow viewport in Greek", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.route("**/api/chatgpt-plan/connection", (route) => route.abort());
  await page.goto("/#/workspace-beta");
  await openAppMenu(page);
  await page.getByRole("button", { name: "GR", exact: true }).click();
  await page.keyboard.press("Escape");
  await openConnections(page);
  const server = page.getByRole("button", { name: "Τοπικός Server · Ανεπιβεβαίωτο" });
  const chat = page.getByRole("button", { name: "Σύνδεση με ChatGPT · Μη διαθέσιμο" });
  await expect(server).toBeInViewport();
  await expect(chat).toBeInViewport();
  await chat.click();
  await expect(page.getByRole("button", { name: "Έλεγχος ξανά" })).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});

test("Local runner status is independent, refreshes safely and does not change the selected model", async ({ page }) => {
  let ollama: string[] | null = ["qwen3:4b"];
  let lmStudio: string[] | null = null;
  let companion = true;
  const requests: { method: string; body: unknown; provider: string }[] = [];
  await page.route("**/api/chatgpt-plan/connection", (route) => companion
    ? route.fulfill({ json: { connected: false, connectionState: "disconnected", planUsageAuthorized: false } })
    : route.abort());
  await page.route("**/api/local-model/*/models", (route) => {
    const runner = route.request().url().includes("/ollama/") ? "ollama" : "lm-studio";
    requests.push({ method: route.request().method(), body: route.request().postDataJSON(), provider: runner });
    const models = runner === "ollama" ? ollama : lmStudio;
    return models === null ? route.fulfill({ status: 503, json: { error: "runner unavailable" } })
      : route.fulfill({ json: { models, webReady: false } });
  });
  const inferenceCalls: string[] = [];
  await page.route("**/api/local-model/*/ask", (route) => {
    inferenceCalls.push(route.request().url());
    return route.abort();
  });
  await page.goto("/#/workspace-beta");
  await openConnections(page);
  const server = page.getByRole("button", { name: "Local Server · On", exact: true });
  const ollamaAvailable = page.getByRole("button", { name: "Ollama · Available", exact: true });
  const lmUnavailable = page.getByRole("button", { name: "LM Studio · Unavailable", exact: true });
  await expect(server).toBeVisible();
  await expect(ollamaAvailable).toBeVisible();
  await expect(lmUnavailable).toBeVisible();
  await expect(ollamaAvailable.locator(".studyapp-header-dot")).toHaveAttribute("data-tone", "on");
  await expect(lmUnavailable.locator(".studyapp-header-dot")).toHaveAttribute("data-tone", "neutral");
  await page.getByLabel("AI provider").selectOption("ollama");
  await page.getByLabel("Model", { exact: true }).selectOption("qwen3:4b");
  await openConnections(page);
  await lmUnavailable.click();
  const details = page.getByRole("region", { name: "LM Studio", exact: true });
  await expect(details).toContainText("Start the local server in LM Studio.");
  lmStudio = [];
  await details.getByRole("button", { name: "Check connection" }).click();
  await expect(page.getByRole("button", { name: "LM Studio · No models", exact: true })).toBeVisible();
  await expect(details).toContainText("Load a conversation model in LM Studio.");
  lmStudio = ["local-llm"];
  ollama = null;
  await details.getByRole("button", { name: "Check connection" }).click();
  await expect(page.getByRole("button", { name: "LM Studio · Available", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Ollama · Unavailable", exact: true })).toBeVisible();
  await expect(page.getByLabel("AI provider")).toHaveValue("ollama");
  await expect(page.getByLabel("Model", { exact: true })).toHaveValue("qwen3:4b");
  await expect(details).toContainText("Disconnect LM Link");
  await page.keyboard.press("Escape");
  await expect(details).toBeHidden();
  await expect(page.locator(".studyapp-connections-trigger")).toBeFocused();
  await openConnections(page);
  // Losing the companion must clear both previously green provider indicators.
  companion = false;
  await expect(page.getByRole("button", { name: "Local Server · Unconfirmed", exact: true })).toBeVisible({ timeout: 8000 });
  await expect(page.getByRole("button", { name: "LM Studio · Unavailable", exact: true })).toBeVisible();
  expect(inferenceCalls).toEqual([]);
  expect(requests.some(r => r.provider === "ollama")).toBeTruthy();
  expect(requests.some(r => r.provider === "lm-studio")).toBeTruthy();
  expect(requests.every(r => r.method === "POST" && JSON.stringify(r.body) === "{}")).toBeTruthy();
});

test("optional native launcher exposes Start only on unconfirmed Local and configures only on explicit click", async ({ page }) => {
  let confirmed = true;
  let setups = 0;
  await page.route("**/api/chatgpt-plan/connection", route => confirmed
    ? route.fulfill({ json: { connected: false, connectionState: "disconnected", planUsageAuthorized: false } })
    : route.abort());
  await page.route("**/api/local-start/configure", route => {
    setups++;
    expect(route.request().method()).toBe("POST");
    expect(route.request().postDataJSON()).toEqual({ confirmed: true });
    return route.fulfill({ json: { requested: true } });
  });
  await page.goto("/#/workspace-beta");
  await openConnections(page);
  await page.getByRole("button", { name: "Local Server · On" }).click();
  const server = page.getByRole("region", { name: "Local Server", exact: true });
  await expect(server.getByRole("link", { name: "Start server", exact: true })).toHaveCount(0);
  expect(setups).toBe(0);
  await server.getByRole("button", { name: "Configure Start launcher" }).click();
  await expect(server.getByText("Confirm in the Windows setup window.")).toBeVisible();
  expect(setups).toBe(1);
  confirmed = false;
  await expect(page.getByRole("button", { name: "Local Server · Unconfirmed" })).toBeVisible();
  const quick = page.locator(".studyapp-header-quick-start");
  await expect(quick).toHaveAttribute("href", "studyapp-start://start");
  const launch = server.getByRole("link", { name: "Start server", exact: true });
  await expect(launch).toHaveAttribute("href", "studyapp-start://start");
  await expect(server.getByText(/Start StudyApp Local.bat/)).toBeVisible();
  await expect(server.getByRole("button", { name: "Configure Start launcher" })).toHaveCount(0);
  expect(setups).toBe(1);
});

test("selected unavailable local providers offer direct header recovery without starting anything implicitly", async ({ page }) => {
  let models: string[] | null = null;
  let external = true;
  const actions: string[] = [];
  await page.route("**/api/chatgpt-plan/connection", route => route.fulfill({ json: {
    connected: false, connectionState: "disconnected", planUsageAuthorized: false,
  } }));
  await page.route("**/api/local-model/*/models", route => models === null
    ? route.fulfill({ status: 503, json: { error: "runner unavailable" } })
    : route.fulfill({ json: { models, webReady: false } }));
  await page.route("**/api/local-model/ollama/runner/*", route => {
    const action = route.request().url().split("/").at(-1);
    if (action !== "status") actions.push(action ?? "");
    if (action === "start") models = ["qwen3:4b"];
    return route.fulfill({ json: models?.length ? { state: "ready", runId: "a".repeat(32) }
      : { state: external ? "external" : "off" } });
  });
  await page.goto("/#/workspace-beta");
  await page.getByLabel("AI provider").selectOption("ollama");
  const quick = page.locator(".studyapp-header-quick-start");
  await expect(quick).toHaveText("Start Ollama");
  expect(actions).toEqual([]);
  await quick.click();
  await expect(page.getByText("Port 11435 is in use by a server StudyApp does not control.")).toBeVisible();
  expect(actions).toEqual([]);
  await page.keyboard.press("Escape");
  external = false;
  await quick.click();
  await expect(page.getByText("StudyApp-owned Ollama is ready.")).toBeVisible();
  expect(actions).toEqual(["start"]);
  await page.keyboard.press("Escape");
  await expect(quick).toHaveCount(0);
  // No models is a separate state, and is not an invitation to start a server.
  models = [];
  await openConnections(page);
  await page.getByRole("button", { name: /^Ollama ·/ }).click();
  await page.getByRole("region", { name: "Ollama", exact: true }).getByRole("button", { name: "Check connection" }).click();
  await expect(page.getByRole("button", { name: "Ollama · No models" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(quick).toHaveCount(0);
  models = null;
  await page.getByLabel("AI provider").selectOption("lm-studio");
  await openConnections(page);
  await page.getByRole("button", { name: /^LM Studio ·/ }).click();
  await page.getByRole("region", { name: "LM Studio", exact: true }).getByRole("button", { name: "Check connection" }).click();
  await expect(page.getByRole("button", { name: "LM Studio · Unavailable" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(quick).toHaveText("LM Studio start help");
  await quick.click();
  await expect(page.getByRole("region", { name: "LM Studio", exact: true })).toContainText("start the server on port 1234");
  expect(actions).toEqual(["start"]);
});
