import { openAgent, openSources, openSourcesMenu, openTools } from "./workspace-dashboard";
import { expect, test } from "@playwright/test";

test("the Sources, Timeline and AI Agent panels collapse without losing active work", async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto("/#/workspace-beta");
  await openSources(page);
  await openTools(page);
  await page.getByRole("button", { name: "Learning Goals", exact: true }).click();

  const activeFrame = page.locator('iframe[name="studyapp-workspace-workspace"]');
  await expect(activeFrame).toHaveAttribute("src", "/#/core-knowledge?view=goals");
  const sourcesPanel = page.locator(".workspace-beta-phase-sources");
  const sourcesFrame = page.locator('iframe[name="studyapp-workspace-sources"]');
  await openSourcesMenu(page);
  const hideSources = page.getByRole("button", { name: "Hide sources panel", exact: true });
  const hideSourcesIcon = hideSources.locator(".workspace-beta-column-symbol");
  await expect(hideSources).toHaveText("");
  await expect(hideSourcesIcon).toBeVisible();
  await expect(page.locator(".workspace-beta-phase-workspace > .workspace-beta-panel-header .workspace-beta-column-toggle")).toHaveCount(0);
  const toolsPanel = page.locator(".workspace-beta-phase-tools");
  await toolsPanel.locator("summary").click();
  const toolsBody = toolsPanel.getByText("Timeline is not available yet.");
  const hideTools = page.getByRole("button", { name: "Hide Timeline panel", exact: true });
  const hideToolsIcon = hideTools.locator(".workspace-beta-column-symbol");
  await expect(hideTools).toHaveText("");
  await expect(hideToolsIcon).toBeVisible();

  await hideSources.click();
  await expect(sourcesPanel).toHaveClass(/is-collapsed/u);
  await expect(sourcesPanel.locator(".workspace-beta-side-toggle")).toHaveAttribute("aria-expanded", "false");
  await expect(sourcesFrame).toBeAttached();
  await expect(sourcesFrame).toBeHidden();
  await expect(activeFrame).toHaveAttribute("src", "/#/core-knowledge?view=goals");
  const showSources = page.getByRole("button", { name: "Show sources panel", exact: true });
  await expect(showSources.locator(".workspace-beta-column-symbol")).toBeVisible();
  await showSources.click();
  await expect(sourcesFrame).toBeVisible();
  await expect(sourcesPanel.locator(".workspace-beta-side-toggle")).toHaveAttribute("aria-expanded", "true");

  await hideTools.click();
  await expect(toolsPanel).toHaveClass(/is-collapsed/u);
  await expect(toolsPanel.locator(".workspace-beta-side-toggle")).toHaveAttribute("aria-expanded", "false");
  await expect(toolsBody).toBeAttached();
  await expect(toolsBody).toBeHidden();
  await expect(activeFrame).toHaveAttribute("src", "/#/core-knowledge?view=goals");
  const showTools = page.getByRole("button", { name: "Show Timeline panel", exact: true });
  await expect(showTools.locator(".workspace-beta-column-symbol")).toBeVisible();
  await showTools.click();
  await expect(toolsBody).toBeVisible();
  await expect(toolsPanel.locator(".workspace-beta-side-toggle")).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator(".workspace-beta-tools-grid button.is-selected")).toContainText("Learning Goals");

  await openAgent(page);
  const agentBar = page.locator(".workspace-beta-agent-bar");
  const hideAgent = page.getByRole("button", { name: "Hide AI Agent panel", exact: true });
  const hideIcon = hideAgent.locator(".workspace-beta-agent-toggle-symbol");
  await expect(agentBar).toContainText("AI Agent bar — Available only in Local version");
  await expect(agentBar).toContainText("Not available");
  await expect(hideAgent).toHaveText("");
  await expect(hideIcon).toBeVisible();
  const expandedAgentDividerPosition = await hideIcon.evaluate((element) =>
    getComputedStyle(element, "::before").top,
  );

  await hideAgent.click();
  await expect(page.locator(".workspace-beta-phase-one")).toHaveClass(/is-agent-collapsed/u);
  await expect(activeFrame).toHaveAttribute("src", "/#/core-knowledge?view=goals");
  await expect(agentBar.getByRole("status")).toBeHidden();
  const showAgent = page.getByRole("button", { name: "Show AI Agent panel", exact: true });
  const showIcon = showAgent.locator(".workspace-beta-agent-toggle-symbol");
  await expect(showIcon).toBeVisible();
  const collapsedAgentDividerPosition = await showIcon.evaluate((element) =>
    getComputedStyle(element, "::before").top,
  );
  expect(collapsedAgentDividerPosition).not.toBe(expandedAgentDividerPosition);

  await showAgent.click();
  await expect(agentBar.getByRole("status")).toBeVisible();
  await expect(activeFrame).toHaveAttribute("src", "/#/core-knowledge?view=goals");
  await expect(page.locator(".workspace-beta-tools-grid button.is-selected")).toContainText("Learning Goals");
});
