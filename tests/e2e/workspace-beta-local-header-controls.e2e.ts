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
  const local = page.getByRole("button", { name: "Local AI · Unconfirmed" });
  await expect(local).toBeVisible();
  await expect(page.getByRole("button", { name: "ChatGPT · Unavailable" })).toBeVisible();
  await expect(page.getByRole("button", { name: "AI / API · Coming soon", exact: true })).toBeDisabled();
  await local.click();
  const server = page.getByRole("region", { name: "Local AI", exact: true });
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
  const local = page.getByRole("button", { name: "Local AI · On" });
  await local.click();
  const server = page.getByRole("region", { name: "Local AI", exact: true });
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
  await expect(page.getByRole("button", { name: "Local AI · Unconfirmed" })).toBeVisible();
  await expect(chat.getByRole("status")).toContainText("StudyApp Local isn’t responding");

});

test("both controls stay visible on a narrow viewport in Greek", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.route("**/api/chatgpt-plan/connection", (route) => route.abort());
  await page.goto("/#/workspace-beta");
  await openAppMenu(page);
  await page.getByRole("button", { name: "GR", exact: true }).click();
  await page.keyboard.press("Escape");
  const server = page.getByRole("button", { name: "Τοπικό AI · Ανεπιβεβαίωτο" });
  const chat = page.getByRole("button", { name: "Σύνδεση με ChatGPT · Μη διαθέσιμο" });
  await expect(server).toBeInViewport();
  await expect(chat).toBeInViewport();
  await chat.click();
  await expect(page.getByRole("button", { name: "Έλεγχος ξανά" })).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});
