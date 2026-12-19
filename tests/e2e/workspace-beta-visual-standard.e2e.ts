import { openAiOptions, openSources, openTools } from "./workspace-dashboard";
import { expect, test } from "@playwright/test";

test("Workspace options use text labels with supporting descriptions", async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto("/#/workspace-beta");
  await openAiOptions(page);
  await openSources(page);
  const sources = page.frameLocator('iframe[name="studyapp-workspace-sources"]');
  const sourceRows = sources.locator(".dashboard-action-card");
  const aiRows = page.locator(".workspace-beta-ai-option");
  await openTools(page);
  const toolRows = page.locator(".workspace-beta-tools-grid > button");
  await expect(sourceRows).toHaveCount(2);
  await expect(aiRows).toHaveCount(4);
  await expect(toolRows).toHaveCount(9);
  const titleHierarchy = await Promise.all([
    sourceRows.first().evaluate((element) => ({
      title: parseFloat(getComputedStyle(element.querySelector("h3")!).fontSize),
      description: parseFloat(getComputedStyle(element.querySelector("p:not(.eyebrow)")!).fontSize),
    })),
    aiRows.first().evaluate((element) => ({
      title: parseFloat(getComputedStyle(element.querySelector("strong")!).fontSize),
      description: parseFloat(getComputedStyle(element.querySelector("p")!).fontSize),
    })),
    toolRows.first().evaluate((element) => ({
      title: parseFloat(getComputedStyle(element.querySelector("span")!).fontSize),
      description: parseFloat(getComputedStyle(element.querySelector("small")!).fontSize),
    })),
  ]);
  for (const hierarchy of titleHierarchy) {
    expect(hierarchy.title).toBeGreaterThan(hierarchy.description);
  }
  for (const row of [aiRows.first(), aiRows.last(), toolRows.first(), toolRows.last()]) {
    await expect(row).toHaveCSS("border-bottom-style", "none");
    await expect(row).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  }
  await expect(aiRows.first().locator("strong")).toHaveCSS("text-decoration-line", "underline");
  await expect(aiRows.last().locator("strong")).toHaveCSS("text-decoration-line", "none");
  await expect(toolRows.first().locator("span")).toHaveCSS("text-decoration-line", "underline");
});

test("the Workspace shell keeps two thin splitters and borderless navigation", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/#/workspace-beta");
  const grid = page.locator(".workspace-beta-phase-one-grid");
  const headers = grid.locator(".workspace-beta-functional-panel-header");
  const columns = grid.locator(":scope > .workspace-beta-panel");
  await expect(grid.locator(".workspace-beta-column-menu[open]")).toHaveCount(0);
  for (const element of [...await headers.all(), ...await columns.all()]) {
    await expect(element).toHaveCSS("border-bottom-width", "0px");
    await expect(element).toHaveCSS("border-left-width", "0px");
  }
  const dividers = grid.locator(".workspace-beta-phase-divider");
  await expect(dividers).toHaveCount(2);
  const first = dividers.first();
  await expect(first).toHaveCSS("width", "10px");
  expect(await first.evaluate((el) => getComputedStyle(el, "::before").width)).toBe("1px");
  expect(await first.evaluate((el) => getComputedStyle(el, "::after").content)).toBe("none");
  await first.focus();
  await expect(first).toBeFocused();
  await expect(first).not.toHaveCSS("box-shadow", "none");
  const left = await columns.first().boundingBox();
  await first.press("ArrowRight");
  expect((await columns.first().boundingBox())!.width).toBeGreaterThan(left!.width);
  await first.press("Home");

  await grid.locator(".workspace-beta-phase-workspace .workspace-beta-column-menu > summary").click();
  for (const name of ["AI Assistant", "AI Agent bar", "Compare AI options"]) {
    const control = grid.getByRole("button", { name, exact: true });
    await expect(control).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    await expect(control).toHaveCSS("border-bottom-width", "0px");
    await expect(control).toHaveCSS("text-decoration-line", "underline");
    expect((await control.boundingBox())!.width).toBeLessThan((await columns.nth(1).boundingBox())!.width / 2);
  }

  await page.setViewportSize({ width: 390, height: 844 });
  for (const divider of await dividers.all()) await expect(divider).toBeHidden();
  for (const column of await columns.all()) await expect(column).toHaveCSS("width", "390px");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});

test("the same keyboard control closes and reopens AI options without replacing the active tool", async ({ page }) => {
  await page.goto("/#/workspace-beta");
  await openTools(page);
  await page.getByRole("button", { name: "Learning Goals", exact: true }).click();
  const toolsFrame = page.frameLocator('iframe[name="studyapp-workspace-workspace"]');
  await expect(toolsFrame.getByRole("heading", { name: "Learning Goals", exact: true })).toBeVisible();
  const activeFrame = page.locator('iframe[name="studyapp-workspace-workspace"]');
  const mountedFrame = await activeFrame.elementHandle();
  await page.getByRole("button", { name: "Back to AI options" }).click();
  const trigger = page.getByRole("button", { name: "AI Assistant", exact: true });
  await expect(trigger).toBeFocused();
  await expect(trigger).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator(".workspace-beta-ai-option")).toHaveCount(4);
  await trigger.press("Space");
  await expect(trigger).toHaveAttribute("aria-expanded", "false");
  await expect(trigger).toBeFocused();
  await expect(toolsFrame.getByRole("heading", { name: "Learning Goals", exact: true })).toBeVisible();
  expect(await mountedFrame!.evaluate((element) => element.isConnected)).toBe(true);
  await trigger.press("Enter");
  await expect(trigger).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator(".workspace-beta-ai-option")).toHaveCount(4);
  const compare = page.getByRole("button", { name: "Compare AI options" });
  await expect(compare).not.toHaveAttribute("aria-expanded", /.+/u);
  await compare.click();
  await expect(page.getByRole("dialog")).toBeVisible();
});
