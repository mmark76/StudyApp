import { webTest as test } from "./workspace-dashboard";
import { openAiOptions, openTools } from "./workspace-dashboard";
import { expect } from "@playwright/test";

test("Workspace options use text labels with supporting descriptions", async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto("/#/workspace-beta");
  await page.getByText("Saved materials", { exact: true }).click();
  await expect(page.getByRole("button", { name: "Open Library" })).toBeVisible();
  await openAiOptions(page);
  const aiRows = page.locator(".workspace-beta-ai-option");
  await expect(aiRows).toHaveCount(12);
  const hierarchy = await aiRows.first().evaluate((element) => ({
    title: parseFloat(getComputedStyle(element.querySelector("strong")!).fontSize),
    description: parseFloat(getComputedStyle(element.querySelector("p")!).fontSize),
  }));
  expect(hierarchy.title).toBeGreaterThan(hierarchy.description);
  await page.getByRole("button", { name: "Close tool" }).click();
  await openTools(page);
  const goals = page.getByRole("button", { name: "Learning Goals", exact: true });
  await expect(goals).toHaveAttribute("title", /View goals/);
  await expect(goals.locator("span")).toHaveCSS("text-decoration-line", "underline");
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

  const control = grid.getByRole("button", { name: "AI options", exact: true });
  await expect(control).toBeVisible();
  await expect(control).toHaveCSS("border-bottom-width", "0px");

  await page.setViewportSize({ width: 390, height: 844 });
  for (const divider of await dividers.all()) await expect(divider).toBeHidden();
  for (const column of await columns.all()) await expect(column).toHaveCSS("width", "390px");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});

test("keyboard dismissal restores AI options trigger and keeps the conversation draft", async ({ page }) => {
  await page.goto("/#/workspace-beta");
  const talk = page.getByRole("textbox", { name: "Talk Bar" });
  await talk.fill("Keep my draft");
  const trigger = page.getByRole("button", { name: "AI options", exact: true });
  await trigger.press("Enter");
  const modal = page.getByRole("dialog", { name: "AI options", exact: true });
  await expect(modal).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(modal).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await expect(talk).toHaveValue("Keep my draft");
  await trigger.press("Space");
  await expect(modal).toBeVisible();
});
