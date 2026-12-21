import { webTest as test } from "./workspace-dashboard";
import { openAppMenu, openTools, openAiOptions } from "./workspace-dashboard";
import { expect } from "@playwright/test";

test("three column headers retain shared actions and structure", async ({ page }) => {
  await page.setViewportSize({ width: 1917, height: 900 });
  await page.goto("/#/workspace-beta");
  const panels = page.locator(".workspace-beta-phase-one-grid > .workspace-beta-panel");
  await expect(panels).toHaveCount(3);
  await expect(page.getByRole("button", { name: "Back to Sources & Materials home" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Compare AI options" })).toBeHidden();
  await expect(page.getByRole("button", { name: "Hide sources panel" })).toBeVisible();
  await expect(page.locator(".workspace-beta-phase-workspace > .workspace-beta-panel-header .workspace-beta-column-toggle")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Hide Timeline panel" })).toBeVisible();
  await expect(page.locator(".workspace-beta-agent-bar")).toHaveCount(0);
  const header = page.locator(".workspace-beta-header");
  await expect(header.locator(":scope > strong")).toHaveText("StudyApp");
  await expect(header.locator(".workspace-beta-dashboard-menu").getByRole("link")).toHaveCount(0);
  await openAppMenu(page);
  await expect(header.getByRole("link", { name: "User Guide" })).toBeVisible();
  await page.keyboard.press("Escape");

  const titles = panels.locator(":scope > .workspace-beta-panel-header :is(summary, .workspace-beta-static-title) > h2");
  const titleTops = await titles.evaluateAll((elements) => elements.map((element) => element.getBoundingClientRect().top));
  expect(Math.max(...titleTops) - Math.min(...titleTops)).toBeLessThanOrEqual(1);
  await expect(panels.last().getByText("Nothing pending")).toBeVisible();

  const sources = panels.first();
  await expect(sources.getByRole("button", { name: "Choose files" })).toBeVisible();
  await expect(sources.getByRole("button", { name: "Hide sources panel" })).toBeVisible();
  await openTools(page);
  await page.getByRole("button", { name: "Learning Goals", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Learning Goals" })).toBeVisible();
  await page.getByRole("button", { name: "Close tool" }).click();
  await openAiOptions(page);
  await page.getByRole("button", { name: "Compare AI options" }).click();
  await expect(page.locator(".workspace-beta-info-modal")).toBeVisible();
});
