import { expect, test } from "@playwright/test";
import { openLocalChatMenu, openAppMenu } from "./workspace-dashboard";

test("Web presents both controls, launches only on click, and cannot infer an Off state", async ({ page, baseURL }) => {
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
  await page.addInitScript(() => {
    document.addEventListener("click", (event) => {
      if (!(event.target instanceof Element)) return;
      const link = event.target.closest<HTMLAnchorElement>("a[href^='studyapp-local:']");
      if (!link) return;
      event.preventDefault();
      document.body.dataset.requestedLauncher = link.getAttribute("href") ?? "";
    });
  });
  await page.goto(`${webOrigin}/#/workspace-beta`);
  const local = page.getByRole("button", { name: "Local Server · Unconfirmed" });
  await expect(local).toBeVisible();
  await expect(page.getByRole("button", { name: "ChatGPT · Unavailable" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Ollama ·/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^LM Studio ·/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "AI / API · Coming soon", exact: true })).toBeDisabled();
  await local.click();
  const server = page.getByRole("region", { name: "Local Server", exact: true });
  await expect(page.locator("body")).not.toHaveAttribute("data-requested-launcher", /.+/u);
  await server.getByRole("link", { name: "Start server", exact: true }).click();
  await expect(page.locator("body")).toHaveAttribute("data-requested-launcher", "studyapp-local://start");
  await server.getByRole("link", { name: "Stop server", exact: true }).click();
  await expect(page.locator("body")).toHaveAttribute("data-requested-launcher", "studyapp-local://stop-local");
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
  await expect(page.getByRole("button", { name: "ChatGPT · Connected", exact: true })).toBeVisible();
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
  const server = page.getByRole("button", { name: "Local Server · On", exact: true });
  const ollamaAvailable = page.getByRole("button", { name: "Ollama · Available", exact: true });
  const lmUnavailable = page.getByRole("button", { name: "LM Studio · Unavailable", exact: true });
  await expect(server).toBeVisible();
  await expect(ollamaAvailable).toBeVisible();
  await expect(lmUnavailable).toBeVisible();
  await expect(ollamaAvailable.locator(".studyapp-header-dot")).toHaveAttribute("data-tone", "on");
  await expect(lmUnavailable.locator(".studyapp-header-dot")).toHaveAttribute("data-tone", "neutral");
  await page.getByLabel("Model", { exact: true }).selectOption("qwen3:4b");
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
  await expect(page.getByRole("button", { name: "LM Studio · Available", exact: true })).toBeFocused();
  // Losing the companion must clear both previously green provider indicators.
  companion = false;
  await expect(page.getByRole("button", { name: "Local Server · Unconfirmed", exact: true })).toBeVisible({ timeout: 8000 });
  await expect(page.getByRole("button", { name: "LM Studio · Unavailable", exact: true })).toBeVisible();
  expect(inferenceCalls).toEqual([]);
  expect(requests.some(r => r.provider === "ollama")).toBeTruthy();
  expect(requests.some(r => r.provider === "lm-studio")).toBeTruthy();
  expect(requests.every(r => r.method === "POST" && JSON.stringify(r.body) === "{}")).toBeTruthy();
});
