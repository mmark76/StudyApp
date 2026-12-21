import { webTest as test } from "./workspace-dashboard";
import { openAiOptions } from "./workspace-dashboard";
import { expect } from "@playwright/test";

test("AI options open from Sources while Workspace remains the conversation", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/#/workspace-beta");
  const studio = page.locator(".workspace-beta-phase-workspace");
  await expect(studio.getByRole("heading", { name: "Workspace" })).toBeVisible();
  await expect(studio.getByRole("region", { name: "Answers in Workspace" })).toBeVisible();
  const trigger = page.locator(".workspace-beta-phase-sources").getByRole("button", { name: "AI options", exact: true });
  await expect(trigger).toBeVisible();
  await openAiOptions(page);
  const dialog = page.getByRole("dialog", { name: "AI options", exact: true });
  await expect(dialog.getByRole("button", { name: "Compare AI options" })).toBeVisible();
  const assistantCard = dialog.getByRole("link", { name: /StudyApp AI Assistant/u });
  await expect(assistantCard).toHaveAttribute(
    "href",
    "https://chatgpt.com/g/g-6a6b687029608191af7b26717f0a2072-studyapp-ai-assistant",
  );
  await expect(assistantCard).toContainText("Open the dedicated assistant in ChatGPT.");
  await dialog.getByRole("button", { name: "Close tool" }).click();
  await expect(trigger).toBeFocused();
  await expect(studio.getByRole("region", { name: "Answers in Workspace" })).toBeVisible();
});
