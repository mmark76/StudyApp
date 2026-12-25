import { webTest as test } from "./workspace-dashboard";
import { openAiOptions, openAppMenu, openTools } from "./workspace-dashboard";
import { expect } from "@playwright/test";

test("approved knowledge views stay compact and readable in both themes", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/#/workspace-beta");
  for (const name of ["Learning Goals", "Key Points", "Important Terms"]) {
    await openTools(page);
    await page.getByRole("button", { name, exact: true }).click();
    await page.getByRole("button", { name: "Manual", exact: true }).click();
    const frame = page.frameLocator('iframe[name="studyapp-workspace-workspace"]');
    await expect(frame.getByRole("heading", { name, exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Close tool" }).click();
  }
  await openAppMenu(page);
  await page.getByRole("button", { name: "Switch to dark mode" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-workspace-theme", "dark");
});

test("Sources keeps adding material separate from saved Library and Structured Study", async ({ page }) => {
  await page.goto("/#/workspace-beta");
  await page.getByRole("button", { name: "Choose files", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Sources and Material", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Close tool", exact: true }).click();
  await page.getByText("Saved materials", { exact: true }).click();
  await expect(page.getByRole("button", { name: "Open Library" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Structured Study" })).toBeVisible();
});

for (const locale of ["en", "el"]) {
  test(`Saved material actions fit inside narrow Sources in ${locale}`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript((language) => localStorage.setItem("studyapp.language.v1", language), locale);
    await page.goto("/#/workspace-beta");
    const greek = locale === "el";
    await page.getByText(greek ? "Αποθηκευμένο υλικό" : "Saved materials", { exact: true }).click();
    const action = page.getByRole("button", { name: greek ? "Δομημένη μελέτη" : "Structured Study", exact: true });
    await expect(action).toBeVisible();
    const bounds = await action.boundingBox();
    expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(391);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(391);
  });
}

test("Workspace tool empty states use the same quiet result presentation", async ({ page }) => {
  await page.goto("/#/workspace-beta");
  await openTools(page);
  await page.getByRole("button", { name: "Flashcards", exact: true }).click();
  await page.getByRole("button", { name: "My flashcards", exact: true }).click();
  const workspace = page.frameLocator('iframe[name="studyapp-workspace-workspace"]');
  const emptyState = workspace.locator(".empty-state");
  await expect(emptyState).toContainText("There are no flashcards");
  await expect(emptyState).toHaveCSS("border-top-style", "none");
  await expect(emptyState).toHaveCSS("text-align", "start");

  await page.getByRole("button", { name: "Close tool", exact: true }).click();
  await openTools(page);
  await page.getByRole("button", { name: "Progress", exact: true }).click();
  await expect(workspace.locator(".progress-page--workspace-results .stat-card").first()).toHaveCSS("border-top-style", "none");
  await expect(workspace.locator(".progress-page--workspace-results .content-panel")).toHaveCSS("border-top-style", "none");
});

test("AI Studio and tool controls remain contained at desktop width", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/#/workspace-beta");
  await openAiOptions(page);
  await expect(page.locator(".workspace-beta-ai-option")).toHaveCount(13);
  await page.getByRole("button", { name: "Close tool", exact: true }).click();
  await openTools(page);
  await expect(page.locator(".workspace-beta-tools-grid > button")).toHaveCount(12);
  await expect(page.locator(".workspace-beta-tool-group-heading")).toHaveText(["Source & PDF Tools", "Study & Understanding", "Practice & Progress", "Writing"]);
  await expect(page.locator(".workspace-beta-tools-grid > button").first()).toHaveAttribute("title", /.+/u);
  const overflow = await page.locator(".workspace-beta-phase-one-grid").evaluate((element) =>
    element.scrollWidth - element.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
});
