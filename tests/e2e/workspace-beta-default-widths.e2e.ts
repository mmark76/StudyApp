import { openAgent, openAiOptions, openAppMenu, openSources, openSourcesMenu } from "./workspace-dashboard";
import { expect, test } from "@playwright/test";

test("Workspace BETA desktop matches the default Sources and Tools widths", async ({ page }) => {
  await page.setViewportSize({ width: 1917, height: 900 });
  await page.goto("/#/workspace-beta");
  const panels = page.locator(".workspace-beta-phase-one-grid > .workspace-beta-panel");
  await expect(panels).toHaveCount(3);
  const widths = await panels.evaluateAll((elements) => elements.map((element) => element.getBoundingClientRect().width));
  const available = widths.reduce((sum, width) => sum + width, 0);
  expect(widths[0]).toBeCloseTo(398, 0);
  expect(widths[1]).toBeCloseTo(available * 0.5025, 0);
  expect(widths[2]).toBeCloseTo(545, 0);

  const dividers = page.locator('[role="separator"][aria-orientation="vertical"]');
  await expect(dividers).toHaveCount(2);
  const firstDividerBox = await dividers.first().boundingBox();
  if (!firstDividerBox) throw new Error("First Workspace divider was not measurable");
  await page.mouse.move(firstDividerBox.x + firstDividerBox.width / 2, firstDividerBox.y + 80);
  await page.mouse.down();
  await page.mouse.move(firstDividerBox.x + firstDividerBox.width / 2 + 80, firstDividerBox.y + 80, { steps: 5 });
  await page.mouse.up();
  const resizedWidths = await panels.evaluateAll((elements) => elements.map((element) => element.getBoundingClientRect().width));
  expect(resizedWidths[0]).toBeGreaterThan(widths[0]);
  expect(resizedWidths[1]).toBeLessThan(widths[1]);
  expect(Math.abs(resizedWidths[2] - widths[2])).toBeLessThanOrEqual(2);
  await openSourcesMenu(page);
  await page.getByRole("button", { name: "Hide sources panel" }).click();
  await page.getByRole("button", { name: "Show sources panel" }).click();
  expect(await panels.evaluateAll((elements) => elements.map((element) => element.getBoundingClientRect().width))).toEqual(resizedWidths);


  await dividers.first().dblclick();
  const resetWidths = await panels.evaluateAll((elements) => elements.map((element) => element.getBoundingClientRect().width));
  expect(resetWidths).toEqual(widths);

  await dividers.nth(1).focus();
  await dividers.nth(1).press("ArrowLeft");
  const keyboardWidths = await panels.evaluateAll((elements) => elements.map((element) => element.getBoundingClientRect().width));
  expect(keyboardWidths[1]).toBeLessThan(resetWidths[1]);
  expect(keyboardWidths[2]).toBeGreaterThan(resetWidths[2]);
  await dividers.nth(1).press("Home");
  const keyboardResetWidths = await panels.evaluateAll((elements) => elements.map((element) => element.getBoundingClientRect().width));
  expect(keyboardResetWidths).toEqual(widths);

  for (let i = 0; i < 8; i += 1) await dividers.first().press("ArrowLeft");
  const minimumWidths = await panels.evaluateAll((elements) => elements.map((element) => element.getBoundingClientRect().width));
  expect(minimumWidths[0]).toBeCloseTo(180, 0);
  expect(minimumWidths[2]).toBeCloseTo(widths[2], 0);

  await page.reload();
  expect(await panels.evaluateAll((elements) => elements.map((element) => element.getBoundingClientRect().width))).toEqual(widths);

  await page.setViewportSize({ width: 1920, height: 900 });
  await openSources(page);
  const structuredStudy = page.frameLocator('iframe[name="studyapp-workspace-sources"]')
    .locator(".dashboard-action-card").filter({ hasText: "Structured Study" });
  await expect(structuredStudy).toBeVisible();
  const textWidth = await structuredStudy.evaluate((card) => ({
    card: card.getBoundingClientRect().width,
    description: card.querySelector("p:not(.eyebrow)")!.getBoundingClientRect().width,
  }));
  expect(textWidth.description).toBeGreaterThan(textWidth.card * 0.8);
});

test("Sources keeps its desktop minimum without taking space from Tools", async ({ page }) => {
  await page.setViewportSize({ width: 761, height: 850 });
  await page.goto("/#/workspace-beta");
  const panels = page.locator(".workspace-beta-phase-one-grid > .workspace-beta-panel");
  const readWidths = () => panels.evaluateAll((elements) => elements.map((element) => element.getBoundingClientRect().width));
  const widths = await readWidths();
  const available = widths.reduce((sum, width) => sum + width, 0);
  expect(widths[0]).toBeCloseTo(180, 0);
  expect(widths[1]).toBeGreaterThanOrEqual(260);
  expect(widths[2]).toBeCloseTo(available * 0.2875, 0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(762);
});

test("the narrow desktop Workspace header and menu contain wider text", async ({ page }) => {
  await page.setViewportSize({ width: 761, height: 850 });
  await page.goto("/#/workspace-beta");
  const header = page.locator(".workspace-beta-functional-shell .workspace-beta-header");
  await expect(header).toBeVisible();
  await page.addStyleTag({ content: ":root { --app-font-family: DejaVu Sans, sans-serif; --app-font-size: 20px; }" });

  await openAppMenu(page);
  await expect(header.getByRole("link", { name: "Installation Guide" })).toBeVisible();
  await expect(header.getByText("About", { exact: true })).toBeVisible();
  const dimensions = await header.evaluate((element) => ({
    pageWidth: document.documentElement.scrollWidth,
    headerWidth: element.scrollWidth,
    viewportWidth: document.documentElement.clientWidth,
    brandRight: element.querySelector(".workspace-beta-dashboard-brand")!.getBoundingClientRect().right,
    actionsRight: element.querySelector(".workspace-beta-info-popover")!.getBoundingClientRect().right,
  }));
  expect(dimensions.pageWidth).toBeLessThanOrEqual(dimensions.viewportWidth + 1);
  expect(dimensions.headerWidth).toBeLessThanOrEqual(dimensions.viewportWidth + 1);
  expect(dimensions.brandRight).toBeLessThanOrEqual(dimensions.viewportWidth);
  expect(dimensions.actionsRight).toBeLessThanOrEqual(dimensions.viewportWidth);
});

test("AI Agent panel starts at 10 percent, remains unavailable in Web/PWA, and has a movable horizontal divider", async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto("/#/workspace-beta");

  const upper = page.locator(".workspace-beta-central-content");
  await openAgent(page);
  const agent = page.locator(".workspace-beta-persistent-agent");
  const divider = page.getByRole("separator", { name: "Resize Workspace and AI Agent" });
  await expect(divider).toBeVisible();

  const initial = await Promise.all([upper, agent].map((locator) => locator.evaluate((element) => element.getBoundingClientRect().height)));
  const initialAgentRatio = initial[1] / (initial[0] + initial[1]);
  expect(initialAgentRatio).toBeGreaterThan(0.08);
  expect(initialAgentRatio).toBeLessThan(0.12);
  await expect(agent.locator(".workspace-beta-agent-bar")).toContainText("Not available");

  const dividerBox = await divider.boundingBox();
  if (!dividerBox) throw new Error("AI Agent divider was not measurable");
  await page.mouse.move(dividerBox.x + dividerBox.width / 2, dividerBox.y + dividerBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(dividerBox.x + dividerBox.width / 2, dividerBox.y - 60, { steps: 5 });
  await page.mouse.up();
  const resizedAgentHeight = await agent.evaluate((element) => element.getBoundingClientRect().height);
  expect(resizedAgentHeight).toBeGreaterThan(initial[1]);

  await divider.dblclick();
  const reset = await Promise.all([upper, agent].map((locator) => locator.evaluate((element) => element.getBoundingClientRect().height)));
  const resetAgentRatio = reset[1] / (reset[0] + reset[1]);
  expect(resetAgentRatio).toBeGreaterThan(0.08);
  expect(resetAgentRatio).toBeLessThan(0.12);
});

test("Local ChatGPT connection changes the default central split to 50-50 and disconnect restores 90-10", async ({ page }) => {
  let connected = false;
  await page.route("**/api/chatgpt-plan/connection", async (route) => {
    if (route.request().method() === "POST") connected = true;
    if (route.request().method() === "DELETE") connected = false;
    await route.fulfill({ json: {
      connected,
      connectionState: connected ? "connected" : "disconnected",
      planUsageAuthorized: connected,
      scope: "current-windows-user",
      preparationRequired: false,
    } });
  });
  await page.route("**/api/chatgpt-plan/models", async (route) => {
    await route.fulfill({ json: { models: [{ slug: "model-a", displayName: "Model A" }] } });
  });

  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto("/#/workspace-beta");
  const upper = page.locator(".workspace-beta-central-content");
  await openAgent(page);
  const agent = page.locator(".workspace-beta-persistent-agent");
  const divider = page.getByRole("separator", { name: "Resize Workspace and AI Agent" });
  const agentRatio = async () => {
    const heights = await Promise.all([upper, agent].map((panel) => panel.evaluate((element) => element.getBoundingClientRect().height)));
    return heights[1] / (heights[0] + heights[1]);
  };

  await expect(divider).toHaveAttribute("aria-valuenow", "90");
  await openAiOptions(page);
  await page.getByRole("button", { name: /Sign in with ChatGPT/u }).click();
  await page.locator(".workspace-local-connection-controls").getByRole("button", { name: "Connect", exact: true }).click();
  await expect(divider).toHaveAttribute("aria-valuenow", "50");
  await expect.poll(agentRatio).toBeGreaterThan(0.48);
  expect(await agentRatio()).toBeLessThan(0.52);

  const dividerBox = await divider.boundingBox();
  if (!dividerBox) throw new Error("Connected Local AI Agent divider was not measurable");
  await page.mouse.move(dividerBox.x + dividerBox.width / 2, dividerBox.y + dividerBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(dividerBox.x + dividerBox.width / 2, dividerBox.y + dividerBox.height / 2 - 60, { steps: 5 });
  await page.mouse.up();
  expect(await agentRatio()).toBeGreaterThan(0.54);

  await divider.dblclick();
  await expect(divider).toHaveAttribute("aria-valuenow", "50");
  await expect.poll(agentRatio).toBeLessThan(0.52);

  await page.locator(".workspace-local-connection-controls").getByRole("button", { name: "Disconnect", exact: true }).click();
  await expect(divider).toHaveAttribute("aria-valuenow", "90");
  await expect.poll(agentRatio).toBeLessThan(0.12);
  expect(await agentRatio()).toBeGreaterThan(0.08);
});
