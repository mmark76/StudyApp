import { openLocalChat, openTools } from "./workspace-dashboard";
import { expect, test } from "@playwright/test";

test("connected Local conversation survives switching Workspace views", async ({ page }) => {
  let connectionChanges = 0;
  let chatRequests = 0;
  await page.route("**/api/chatgpt-plan/connection", async (route) => {
    if (route.request().method() !== "GET") connectionChanges += 1;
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
  await page.route("**/api/chatgpt-plan/ask", async (route) => {
    chatRequests += 1;
    await route.fulfill({ json: { answer: "This answer stays in the conversation." } });
  });

  await page.goto("/#/workspace-beta");
  const workspace = page.locator(".workspace-beta-phase-workspace");
  const chat = workspace.getByRole("region", { name: "Answers in Workspace" });
  const input = workspace.getByRole("textbox", { name: "Talk Bar" });
  await openLocalChat(page);
  await expect(chat).toBeVisible();
  const quickTools = workspace.getByRole("region", { name: "Quick study tools" });
  await expect(quickTools).toBeVisible();
  expect(await quickTools.locator(":scope > section").count()).toBeGreaterThanOrEqual(4);
  await expect.poll(() => quickTools.evaluate((region) => region.scrollHeight - region.clientHeight)).toBeGreaterThan(0);
  await quickTools.focus();
  await page.keyboard.press("End");
  await expect.poll(() => quickTools.evaluate((region) => region.scrollTop)).toBeGreaterThan(0);
  await expect(chat).toBeVisible();

  await input.fill("Keep this conversation");
  await workspace.getByRole("button", { name: "Send to ChatGPT", exact: true }).click();
  await expect(chat.getByText("This answer stays in the conversation.")).toBeVisible();

  await input.fill("Draft kept across navigation");

  await openTools(page);
  await page.getByRole("button", { name: "Learning Goals", exact: true }).click();
  const activeTool = page.locator('iframe[name="studyapp-workspace-workspace"]');
  await expect(activeTool).toBeVisible();
  await expect(quickTools).toBeHidden();
  await expect(chat).toHaveCount(0);
  await expect(input).toHaveValue("Draft kept across navigation");
  await workspace.getByRole("button", { name: "Back to Workspace", exact: true }).click();
  await expect(chat.getByText("This answer stays in the conversation.")).toBeVisible();
  await expect(input).toHaveValue("Draft kept across navigation");
  await expect(input).toBeFocused();
  await page.setViewportSize({ width: 700, height: 600 });
  await expect(chat.getByText("This answer stays in the conversation.")).toBeVisible();
  await expect(quickTools).toBeVisible();
  expect(chatRequests).toBe(1);
  expect(connectionChanges).toBe(0);
});
