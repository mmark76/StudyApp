import { openAgent, openAiOptions, openTools, openWorkspaceMenu } from "./workspace-dashboard";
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
  const chat = workspace.locator(".workspace-local-chat");
  await openAiOptions(page);
  await page.getByRole("button", { name: /Sign in with ChatGPT/u }).click();
  await openAgent(page);
  await expect(chat).toBeVisible();
  await chat.getByRole("textbox", { name: "Message ChatGPT" }).fill("Keep this conversation");
  await chat.getByRole("button", { name: "Send", exact: true }).click();
  await expect(chat.getByText("This answer stays in the conversation.")).toBeVisible();

  await chat.getByRole("textbox", { name: "Message ChatGPT" }).fill("Draft kept across navigation");

  await openTools(page);
  await page.getByRole("button", { name: "Learning Goals", exact: true }).click();
  const activeTool = page.locator('iframe[name="studyapp-workspace-workspace"]');
  await expect(activeTool).toBeVisible();
  await openWorkspaceMenu(page);
  const toggle = page.getByRole("button", { name: "AI Agent bar", exact: true });
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await toggle.press("Space");
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(toggle).toBeFocused();
  await expect(chat).toBeHidden();
  await expect(activeTool).toBeVisible();
  await toggle.press("Enter");
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(chat.getByRole("textbox", { name: "Message ChatGPT" })).toHaveValue("Draft kept across navigation");
  await expect(chat.getByText("This answer stays in the conversation.")).toBeVisible();
  await toggle.press("Escape");
  await page.getByRole("button", { name: "Back to AI options", exact: true }).click();
  await expect(page.locator(".workspace-beta-ai-options")).toBeVisible();
  await openAiOptions(page);
  await page.getByRole("button", { name: /Sign in with ChatGPT/u }).click();

  await expect(chat).toBeVisible();
  await expect(chat.getByText("This answer stays in the conversation.")).toBeVisible();
  await expect(chat.getByText("RAG is still under construction and not available.")).toBeVisible();
  await expect(chat.locator('input[type="file"]')).toHaveCount(0);
  await expect(chat.getByRole("textbox", { name: "Message ChatGPT" })).toHaveValue("Draft kept across navigation");
  expect(chatRequests).toBe(1);
  expect(connectionChanges).toBe(0);
});
