import { openAppMenu, openSourcesMenu, openTools, openWorkspaceMenu } from "./workspace-dashboard";
import { expect, test } from "@playwright/test";

test("three column headers retain shared actions and structure", async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto("/#/workspace-beta");
  const panels = page.locator(".workspace-beta-phase-one-grid > .workspace-beta-panel");
  await expect(panels).toHaveCount(3);
  await expect(page.getByRole("button", { name: "Back to Sources & Materials home" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Compare AI options" })).toBeHidden();
  await expect(page.getByRole("button", { name: "Hide sources panel" })).toBeHidden();
  await expect(page.locator(".workspace-beta-phase-workspace > .workspace-beta-panel-header .workspace-beta-column-toggle")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Hide Timeline panel" })).toBeHidden();
  await expect(page.locator(".workspace-beta-agent-bar")).toHaveCount(0);
  const header = page.locator(".workspace-beta-header");
  await expect(header.locator(":scope > strong")).toHaveText("StudyApp");
  await expect(header.locator(".workspace-beta-dashboard-menu").getByRole("link")).toHaveCount(0);
  await openAppMenu(page);
  await expect(header.getByRole("link", { name: "Help / Instructions" })).toBeVisible();
  await page.keyboard.press("Escape");

  const headerBottoms = await page.locator(".workspace-beta-phase-one-grid > .workspace-beta-panel > .workspace-beta-panel-header")
    .evaluateAll((elements) => elements.map((element) => element.getBoundingClientRect().bottom));
  expect(Math.max(...headerBottoms) - Math.min(...headerBottoms)).toBeLessThanOrEqual(1);
  const headerHeights = await page.locator(".workspace-beta-phase-one-grid > .workspace-beta-panel > .workspace-beta-panel-header")
    .evaluateAll((elements) => elements.map((element) => element.getBoundingClientRect().height));
  expect(Math.max(...headerHeights)).toBeLessThanOrEqual(54);

  await openSourcesMenu(page);
  await expect(page.getByRole("button", { name: "Hide sources panel" })).toBeVisible();
  await page.locator(".workspace-beta-phase-sources summary").click();
  await openTools(page);
  await page.getByRole("button", { name: "Learning Goals", exact: true }).click();
  await expect(page.getByRole("button", { name: "Back to AI options", exact: true })).toBeVisible();
  await openWorkspaceMenu(page);
  await page.getByRole("button", { name: "Compare AI options" }).click();
  await expect(page.locator(".workspace-beta-info-modal")).toBeVisible();
});
