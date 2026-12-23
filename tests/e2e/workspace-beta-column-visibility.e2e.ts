import { webTest as test } from "./workspace-dashboard";
import { openTools } from "./workspace-dashboard";
import { expect } from "@playwright/test";

test("the Sources and Timeline collapse without losing the Talk Bar draft", async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto("/#/workspace-beta");
  await openTools(page);
  await page.getByRole("button", { name: "Learning Goals", exact: true }).click();
  await page.getByRole("button", { name: "Manual", exact: true }).click();

  const activeFrame = page.locator('iframe[name="studyapp-workspace-workspace"]');
  await expect(activeFrame).toHaveAttribute("src", "/#/core-knowledge?view=goals");
  const sourcesPanel = page.locator(".workspace-beta-phase-sources");
  await page.getByRole("button", { name: "Close tool" }).click();
  const talk = page.getByRole("textbox", { name: "Talk Bar" });
  await talk.fill("Unsent draft stays here");
  const sourceControls = sourcesPanel.locator(".studyapp-left-tools");
  const hideSources = page.getByRole("button", { name: "Hide sources panel", exact: true });
  const hideSourcesIcon = hideSources.locator(".workspace-beta-column-symbol");
  await expect(hideSources).toHaveText("");
  await expect(hideSourcesIcon).toBeVisible();
  await expect(page.locator(".workspace-beta-phase-workspace > .workspace-beta-panel-header .workspace-beta-column-toggle")).toHaveCount(0);
  const toolsPanel = page.locator(".workspace-beta-phase-tools");
  await toolsPanel.locator("summary").click();
  const toolsBody = toolsPanel.getByText("Timeline / Priorities");
  const hideTools = page.getByRole("button", { name: "Hide Timeline panel", exact: true });
  const hideToolsIcon = hideTools.locator(".workspace-beta-column-symbol");
  await expect(hideTools).toHaveText("");
  await expect(hideToolsIcon).toBeVisible();

  await hideSources.click();
  await expect(sourcesPanel).toHaveClass(/is-collapsed/u);
  await expect(sourcesPanel.locator(".workspace-beta-side-toggle")).toHaveAttribute("aria-expanded", "false");
  await expect(activeFrame).toHaveCount(0);
  await expect(sourceControls).toBeHidden();
  const showSources = page.getByRole("button", { name: "Show sources panel", exact: true });
  await expect(showSources.locator(".workspace-beta-column-symbol")).toBeVisible();
  await showSources.click();
  await expect(sourceControls).toBeVisible();
  await expect(sourcesPanel.locator(".workspace-beta-side-toggle")).toHaveAttribute("aria-expanded", "true");

  await hideTools.click();
  await expect(toolsPanel).toHaveClass(/is-collapsed/u);
  await expect(toolsPanel.locator(".workspace-beta-side-toggle")).toHaveAttribute("aria-expanded", "false");
  await expect(toolsBody).toBeAttached();
  await expect(toolsBody).toBeHidden();
  await expect(activeFrame).toHaveCount(0);
  await expect(talk).toHaveValue("Unsent draft stays here");
  const showTools = page.getByRole("button", { name: "Show Timeline panel", exact: true });
  await expect(showTools.locator(".workspace-beta-column-symbol")).toBeVisible();
  await showTools.click();
  await expect(toolsBody).toBeVisible();
  await expect(toolsPanel.locator(".workspace-beta-side-toggle")).toHaveAttribute("aria-expanded", "true");
  await openTools(page);
  await page.getByRole("button", { name: "Learning Goals", exact: true }).click();
  await page.getByRole("button", { name: "Manual", exact: true }).click();
  await expect(activeFrame).toHaveAttribute("src", "/#/core-knowledge?view=goals");
  await page.getByRole("button", { name: "Close tool" }).click();

  await expect(page.getByRole("form", { name: "Talk Bar" })).toHaveCount(1);
});
