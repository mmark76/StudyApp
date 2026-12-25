import { openLocalChat } from "./workspace-dashboard";
import { expect, test } from "@playwright/test";

test("Local direct chat keeps RAG unavailable and the composer reachable at 100% zoom", async ({ page }) => {
  await page.route("**/api/chatgpt-plan/connection", async (route) => {
    await route.fulfill({ json: {
      connected: true,
      connectionState: "connected",
      planUsageAuthorized: true,
      scope: "current-windows-user",
    } });
  });
  await page.route("**/api/chatgpt-plan/models", async (route) => {
    await route.fulfill({ json: { models: [{ slug: "model-a", displayName: "Model A" }] } });
  });

  for (const viewport of [{ width: 1280, height: 720, theme: "light" }, { width: 1440, height: 900, theme: "dark" }] as const) {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await page.goto("/#/workspace-beta");
    await page.evaluate((theme) => document.documentElement.setAttribute("data-workspace-theme", theme), viewport.theme);
    expect(await page.evaluate(() => window.visualViewport?.scale ?? 1)).toBe(1);

    await openLocalChat(page);
    const studio = page.getByRole("region", { name: "Workspace", exact: true });
    await expect(studio.getByRole("textbox", { name: "Talk Bar" })).toBeInViewport();
    await expect(studio.getByRole("button", { name: "Import from this device", exact: true })).toHaveCount(0);
    await expect(page.locator(".studyapp-left-tools").getByRole("button", { name: "Import from this device", exact: true })).toBeVisible();
    await expect(studio.locator(".workspace-local-chat-review")).toHaveCount(0);
  }
});
