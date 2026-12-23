import { webTest as test } from "./workspace-dashboard";
import { openTools } from "./workspace-dashboard";
import { expect } from "@playwright/test";

test("Sources actions open their existing workflows in the centered modal", async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto("/#/workspace-beta");

  const source = page.getByRole("button", { name: "Choose files", exact: true });
  await source.click();
  const dialog = page.getByRole("dialog", { name: "Sources and Material", exact: true });
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('input[type="file"]')).toBeAttached();
  await dialog.getByRole("button", { name: "Close tool", exact: true }).click();
  await expect(source).toBeFocused();
});

test("Workspace tools open in a dedicated dialog without replacing conversation", async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto("/#/workspace-beta");

  await openTools(page);
  await page.getByRole("button", { name: "Key Points", exact: true }).click();
  await page.getByRole("button", { name: "Manual", exact: true }).click();
  await expect(page.locator('iframe[name="studyapp-workspace-workspace"]')).toHaveAttribute(
    "src",
    "/#/core-knowledge?view=key-points",
  );
  await expect(page.locator(".workspace-beta-info-modal")).toHaveCount(0);
  await expect(page.getByRole("dialog", { name: "Key Points" })).toBeVisible();
  await page.getByRole("button", { name: "Close tool" }).click();
  await expect(page.getByRole("region", { name: "Answers in Workspace" })).toBeVisible();
  await expect(page.locator(".workspace-beta-persistent-agent")).toHaveCount(0);
});


test("dashboard shortcuts reuse Library, Structured Study and Split PDF routes", async ({ page }) => {
  await page.goto("/#/workspace-beta");
  await page.getByText("Saved materials", { exact: true }).click();
  const modal = page.locator(".workspace-beta-info-modal");
  for (const [name, path] of [["Open Library", "/#/library"], ["Structured Study", "/#/study/theory"]]) {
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
