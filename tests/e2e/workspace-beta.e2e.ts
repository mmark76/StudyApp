import { webTest as test } from "./workspace-dashboard";
import { openAbout, openAppMenu, openTools } from "./workspace-dashboard";
import { expect } from "@playwright/test";

test("Workspace BETA keeps three functional columns and existing routes", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/#/workspace-beta");
  await expect(page.locator(".workspace-beta-header")).toBeVisible();
  await expect(page.locator(".app-header, .app-footer")).toHaveCount(0);
  await expect(page.locator(".workspace-beta-phase-one-grid > .workspace-beta-panel")).toHaveCount(3);
  await page.getByText("Saved materials", { exact: true }).click();
  await page.getByRole("button", { name: "Open Library", exact: true }).click();
  await expect(page.locator('iframe[name="studyapp-workspace-info-modal"]')).toHaveAttribute("src", "/#/library");
  await page.getByRole("button", { name: "Close", exact: true }).click();

  await openTools(page);
  const progressTool = page.getByRole("button", { name: "Progress", exact: true });
  await expect(progressTool).toHaveAttribute("title", "View practice results. Backup, restore and archive open separately.");
  await progressTool.click();
  await expect(page.locator('iframe[name="studyapp-workspace-workspace"]')).toHaveAttribute("src", "/#/progress?workspace=beta");
  const progressWorkspace = page.frameLocator('iframe[name="studyapp-workspace-workspace"]');
  await expect(progressWorkspace.getByRole("heading", { name: "Progress", exact: true })).toBeVisible();
  await expect(progressWorkspace.getByText("No completed sessions yet.")).toBeVisible();
  await expect(progressWorkspace.getByRole("heading", { name: "Backup", exact: true })).toHaveCount(0);
  await progressWorkspace.getByRole("link", { name: "Open backups and archive" }).click();
  const progressModal = page.frameLocator('iframe[name="studyapp-workspace-info-modal"]');
  await expect(progressModal.getByRole("heading", { name: "Backup", exact: true })).toBeVisible();
  await expect(progressModal.getByRole("button", { name: "Restore backup", exact: true })).toBeVisible();
});

test("Workspace BETA keeps the release download label compact", async ({ page }) => {
  const downloadUrl = "https://github.com/mmark76/StudyApp-Releases/releases/download/v1.5.24/StudyApp-Local-Windows-Stable-v1.5.24.zip";
  await page.route("https://api.github.com/repos/mmark76/StudyApp-Releases/releases/latest", (route) => route.fulfill({ json: {
    tag_name: "v1.5.24",
    assets: [{ name: "StudyApp-Local-Windows-Stable-v1.5.24.zip", browser_download_url: downloadUrl }],
  } }));
  await page.goto("/#/workspace-beta");
  await expect(page.getByRole("link", { name: "Download for Windows v1.5.24", exact: true })).toHaveAttribute("href", downloadUrl);
  await expect(page.locator(".workspace-beta-dashboard-menu .workspace-beta-local-download")).toHaveCount(0);
  await openAppMenu(page);
  const downloads = page.locator(".workspace-beta-header .workspace-beta-local-download");
  await expect(downloads).toHaveCount(1);
  await expect(page.getByRole("button", { name: /Download Stable/u })).toHaveCount(0);
  for (const download of await downloads.all()) {
    const style = await download.evaluate((element) => ({
      fontSize: parseFloat(getComputedStyle(element).fontSize),
      fontWeight: getComputedStyle(element).fontWeight,
    }));
    const rootSize = await page.locator("html").evaluate((element) => parseFloat(getComputedStyle(element).fontSize));
    expect(style.fontSize).toBeLessThanOrEqual(0.67 * rootSize);
    expect(style.fontWeight).toBe("600");
  }
});

test("Workspace BETA keeps ZIP releases out of the Windows Local test origin", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/#/workspace-beta");
  await expect(page.getByRole("button", { name: "ZIP versions", exact: true })).toHaveCount(0);
});

test("Workspace BETA keeps legal, feedback and version information accessible", async ({ page }) => {
  await page.goto("/#/workspace-beta");
  const info = page.locator(".workspace-beta-info-menu");
  await openAbout(page);
  await expect(info.getByRole("link", { name: "User Guide" })).toBeVisible();
  await expect(info.getByRole("link", { name: "Feedback" })).toHaveAttribute("href", /^mailto:/u);
  await expect(info.getByRole("link", { name: "License" })).toBeVisible();
  await expect(info).toContainText("© 2026 Markellos Markides. All rights reserved.");
  await expect(page.locator(".workspace-beta-footer-version")).toContainText(/^v\d+\.\d+\.\d+$/u);
});
