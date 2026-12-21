import { webTest as test, openAppMenu } from "./workspace-dashboard";
import { expect } from "@playwright/test";

test("port guidance is consolidated in the installation guide; Stop remains an action", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/#/workspace-beta");
  await openAppMenu(page);
  await expect(page.getByRole("button", { name: "IMPORTANT NOTE", exact: true })).toHaveCount(0);
  const stop = page.getByRole("link", { name: "Stop StudyApp Local", exact: true });
  await expect(stop).toHaveAttribute("href", "studyapp-local://stop");
  await expect(stop).toHaveCSS("text-decoration-line", "none");
  await expect(stop.locator("svg")).toHaveAttribute("aria-hidden", "true");
  const trigger = page.getByRole("link", { name: "Installation & Update Guide", exact: true });
  await trigger.click();
  const dialog = page.getByRole("dialog", { name: "Installation & Update Guide" });
  const guide = page.frameLocator("iframe.workspace-beta-info-modal-frame");
  await expect(guide.getByRole("heading", { name: /Port 8767/ })).toBeVisible();
  await expect(guide.getByText("only after your confirmation", { exact: false })).toBeVisible();
  await expect(guide.getByText("cannot start until port 8767 is available", { exact: false })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).not.toBeVisible();
  await expect(trigger).toBeFocused();
});

test("mobile Greek guide retains port guidance and Stop", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/#/workspace-beta");
  await openAppMenu(page);
  await page.getByRole("button", { name: "GR", exact: true }).click();
  await expect(page.getByRole("link", { name: "Διακοπή StudyApp Local", exact: true })).toHaveAttribute("href", "studyapp-local://stop");
  await page.getByRole("link", { name: "Οδηγός εγκατάστασης και ενημέρωσης", exact: true }).click();
  const guide = page.frameLocator("iframe.workspace-beta-info-modal-frame");
  await expect(guide.getByRole("heading", { name: /Θύρα 8767/ })).toBeVisible();
  await expect(guide.getByText("μόνο μετά την επιβεβαίωσή σου", { exact: false })).toBeVisible();
});
