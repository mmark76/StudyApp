import { expect, test } from "@playwright/test";
import { openAiOptions, openAppMenu } from "./workspace-dashboard";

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
  const server = page.getByRole("region", { name: "Local server" });
  const chat = page.getByRole("region", { name: "ChatGPT", exact: true });
  await expect(server.getByRole("status")).toHaveText("Status unconfirmed");
  await expect(chat).toContainText("Connection unconfirmed");
  await expect(chat.getByRole("button", { name: "Connect", exact: true })).toHaveCount(0);
  const chatHelp = chat.locator("summary");
  const guidance = chat.getByText("If needed, start the server with On.", { exact: false });
  await expect(guidance).toBeHidden();
  await chatHelp.press("Enter");
  await expect(guidance).toBeVisible();
  await chatHelp.press("Space");
  await expect(guidance).toBeHidden();
  await expect(page.locator("body")).not.toHaveAttribute("data-requested-launcher", /.+/u);
  await server.getByRole("link", { name: "On · Start server" }).click();
  await expect(page.locator("body")).toHaveAttribute("data-requested-launcher", "studyapp-local://start");
  await server.getByRole("link", { name: "Off · Stop server" }).click();
  await expect(page.locator("body")).toHaveAttribute("data-requested-launcher", "studyapp-local://stop-local");
  await expect(server.getByRole("status")).toHaveText("Status unconfirmed");
  await expect(chat).toContainText("Connection unconfirmed");
  await expect(page.locator(".workspace-beta-dashboard-menu")).not.toHaveAttribute("open", "");
  await openAiOptions(page);
  await expect(page.getByText("The AI Agent bar is available in Windows Local only.", { exact: false })).toBeVisible();
  await expect(page.getByRole("button", { name: "AI Agent bar", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: /Sign in with ChatGPT/u }).click();
  await expect(page.locator(".workspace-beta-agent-bar, .workspace-beta-agent-resizer")).toHaveCount(0);
  await expect(page.getByRole("form", { name: "Talk Bar" })).toBeVisible();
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
  const server = page.getByRole("region", { name: "Local server" });
  const chat = page.getByRole("region", { name: "ChatGPT", exact: true });
  await expect(server.getByRole("status")).toHaveText("On");
  await expect(server.getByRole("link", { name: "On · Start server" })).toHaveCount(0);
  await expect(server.getByRole("link", { name: "Off · Stop server" })).toHaveAttribute("href", "studyapp-local://stop-local");
  await expect(chat.getByRole("status")).toHaveText("ChatGPT disconnected");
  await expect(chat.getByRole("button", { name: "Connect", exact: true })).toHaveCount(0);
  expect(actions).toEqual([]);
  await chat.getByRole("button", { name: "Prepare connection" }).click();
  await chat.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(chat.getByRole("status")).toHaveText("ChatGPT connected");
  await expect(server.getByRole("button", { name: "Off · Stop server" })).toBeDisabled();
  await expect(server.getByRole("status")).toHaveText("On");
  await chat.getByRole("button", { name: "Disconnect", exact: true }).click();
  await expect(chat.getByRole("status")).toHaveText("ChatGPT disconnected");
  await expect(server.getByRole("status")).toHaveText("On");
  expect(actions).toEqual(["prepare", "connect", "disconnect"]);
  await expect(page.locator("main iframe, main .workspace-local-chat")).toHaveCount(0);
  unavailable = true;
  await expect(server.getByRole("status")).toHaveText("Status unconfirmed");
  await expect(chat.getByRole("status")).toContainText("StudyApp Local isn’t responding");
});

test("both controls stay visible on a narrow viewport in Greek", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.route("**/api/chatgpt-plan/connection", (route) => route.abort());
  await page.goto("/#/workspace-beta");
  await openAppMenu(page);
  await page.getByRole("button", { name: "GR", exact: true }).click();
  await page.keyboard.press("Escape");
  const server = page.getByRole("region", { name: "Τοπικός server" });
  const chat = page.getByRole("region", { name: "ChatGPT", exact: true });
  await expect(server).toBeInViewport();
  await expect(chat).toBeInViewport();
  await expect(server.getByRole("status")).toHaveText("Η κατάσταση δεν επιβεβαιώθηκε");
  await expect(chat.getByRole("button", { name: "Έλεγχος ξανά" })).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});
