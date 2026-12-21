import { webTest as test } from "./workspace-dashboard";
import { openAiOptions } from "./workspace-dashboard";
import { expect } from "@playwright/test";

test("AI connection choices expose only the approved available modes", async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto("/#/workspace-beta");
  await openAiOptions(page);

  const options = page.locator(".workspace-beta-ai-options");
  const cards = options.locator(".workspace-beta-ai-option");
  await expect(cards).toHaveCount(3);
  const cardHeights = await cards.evaluateAll((elements) => elements.map((element) => element.getBoundingClientRect().height));
  expect(Math.min(...cardHeights)).toBeGreaterThanOrEqual(44);
  expect(Math.max(...cardHeights)).toBeLessThan(110);
  await expect(page.getByLabel("AI provider")).toHaveCount(0);

  await openAiOptions(page);
  await options.getByRole("button", { name: /Sign in with ChatGPT/u }).click();
  await expect(page.getByText("Available only in StudyApp Local for Windows", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Connect", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Back to AI options", exact: true })).toBeVisible();
});
