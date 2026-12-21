import { openAppMenu, openSources, openSourcesMenu } from "./workspace-dashboard";
import { expect } from "@playwright/test";
import { webTest as test } from "./workspace-dashboard";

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
  await expect(header.getByRole("link", { name: "Installation & Update Guide" })).toBeVisible();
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

test("Web renders commands without requesting a Local AI model", async ({ page }) => {
  const calls: string[] = [];
  await page.route("**/api/local-model/**", async (route) => {
    calls.push(route.request().url());
    await route.abort();
  });
  await page.goto("/#/workspace-beta");
  await expect(page.getByRole("textbox", { name: "Talk Bar" })).toHaveAttribute("placeholder", "Type a StudyApp command");
  await expect(page.getByLabel("AI provider")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Run command" })).toBeVisible();
  expect(calls).toEqual([]);
});
