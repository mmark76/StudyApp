import { webTest as test } from "./workspace-dashboard";
import { openSources, openSourcesMenu, openTools } from "./workspace-dashboard";
import { expect } from "@playwright/test";

test("Sources actions open their existing workflows in the centered modal", async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto("/#/workspace-beta");

  await openSources(page);
  const sourcesFrame = page.frameLocator('iframe[name="studyapp-workspace-sources"]');
  const sourceHost = page.locator('iframe[name="studyapp-workspace-sources"]');
  const cases = [
    { action: "Create / Open your Library", route: "/#/library", title: "Library" },
    { action: "Manual Structuring - import structured files", route: "/#/study/theory", title: "Manual Import" },
    { action: "Split PDF Tool", route: "/#/tools", title: "Split PDF Tool" },
  ];

  for (const item of cases) {
    await sourcesFrame.getByRole("link", { name: item.action, exact: true }).click();
    const modal = page.getByRole("dialog", { name: item.title, exact: true });
    await expect(modal).toBeVisible();
    await expect(modal.locator('iframe[name="studyapp-workspace-info-modal"]')).toHaveAttribute("src", item.route);
    await expect(sourceHost).toHaveAttribute("src", "/#/sources");
    await modal.getByRole("button", { name: "Close", exact: true }).click();
    await expect(modal).toHaveCount(0);
  }
});

test("Workspace tools still open in the upper central Workspace", async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto("/#/workspace-beta");

  await openTools(page);
  await page.getByRole("button", { name: "Key Points", exact: true }).click();
  await expect(page.locator('iframe[name="studyapp-workspace-workspace"]')).toHaveAttribute(
    "src",
    "/#/core-knowledge?view=key-points",
  );
  await expect(page.locator(".workspace-beta-info-modal")).toHaveCount(0);
  await expect(page.locator(".workspace-beta-central-content")).toBeVisible();
  await expect(page.locator(".workspace-beta-persistent-agent")).toHaveCount(0);
  await expect(page.locator(".workspace-beta-persistent-agent")).toBeVisible();
});


test("dashboard shortcuts reuse Library, Structured Study and Split PDF routes", async ({ page }) => {
  await page.goto("/#/workspace-beta");
  await openSourcesMenu(page);
  const modal = page.locator(".workspace-beta-info-modal");
  for (const [name, path] of [["Library", "/#/library"], ["Structured Study", "/#/study/theory"]]) {
    const action = page.getByRole("button", { name, exact: true });
    await action.click();
    await expect(modal.locator("iframe")).toHaveAttribute("src", path);
    await modal.getByRole("button", { name: "Close", exact: true }).click();
    await expect(action).toBeFocused();
  }
  await openTools(page);
  const splitPdf = page.getByRole("button", { name: "Split PDF Tool", exact: true });
  await splitPdf.click();
  await expect(splitPdf).toBeHidden();
  await expect(modal.locator("iframe")).toHaveAttribute("src", "/#/tools");
  await modal.getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.locator(".workspace-beta-tools-menu > summary")).toBeFocused();
});
