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
  await expect(workspace.locator("input[type=file], .workspace-beta-quick-tools, iframe")).toHaveCount(0);
  await expect(page.locator(".studyapp-left-tools input[type=file]")).toHaveCount(1);

  await input.fill("Keep this conversation");
  await workspace.getByRole("button", { name: "Send to ChatGPT", exact: true }).click();
  await expect(chat.getByText("This answer stays in the conversation.")).toBeVisible();

  await input.fill("Draft kept across navigation");

  await openTools(page);
  await page.getByRole("button", { name: "Learning Goals", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Learning Goals", exact: true });
  await dialog.getByRole("button", { name: "Manual", exact: true }).click();
  await expect(dialog.locator('iframe[name="studyapp-workspace-workspace"]')).toBeVisible();
  await expect(chat).toBeVisible();
  await expect(input).toHaveValue("Draft kept across navigation");
  await dialog.getByRole("button", { name: "Close tool" }).click();
  await openTools(page);
  await page.getByRole("button", { name: "Learning Goals", exact: true }).click();
  await dialog.getByRole("button", { name: "With AI", exact: true }).click();
  await expect(dialog.locator("input[type=file]")).toHaveCount(0);
  await dialog.getByRole("button", { name: "Close tool" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(chat.getByText("This answer stays in the conversation.")).toBeVisible();
  await expect(input).toHaveValue("Draft kept across navigation");
  await expect(page.locator(".studyapp-right-tools").getByRole("button", { name: "Learning Goals", exact: true })).toBeFocused();
  await page.setViewportSize({ width: 700, height: 600 });
  await expect(chat.getByText("This answer stays in the conversation.")).toBeVisible();
  expect(chatRequests).toBe(1);
  expect(connectionChanges).toBe(0);
});
