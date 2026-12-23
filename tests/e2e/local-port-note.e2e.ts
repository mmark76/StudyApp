import { webTest as test, openAppMenu } from "./workspace-dashboard";
import { expect } from "@playwright/test";

test("port guidance stays in the installation guide; the retired protocol has no Stop link", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/#/workspace-beta");
  await openAppMenu(page);
  await expect(page.getByRole("button", { name: "IMPORTANT NOTE", exact: true })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Stop StudyApp Local", exact: true })).toHaveCount(0);
  await expect(page.locator('a[href^="studyapp-local:"]')).toHaveCount(0);
  const trigger = page.getByRole("link", { name: "Installation & Update Guide", exact: true });
  await trigger.click();
  const dialog = page.getByRole("dialog", { name: "Installation & Update Guide" });
  const guide = page.frameLocator("iframe.workspace-beta-info-modal-frame");
  await expect(guide.getByRole("heading", { name: /Port 8767/ })).toBeVisible();
  await expect(guide.getByText("It refuses to stop unrelated processes.", { exact: false })).toBeVisible();
  await expect(guide.getByText("cannot start until port 8767 is available", { exact: false })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).not.toBeVisible();
  await expect(trigger).toBeFocused();
});

test("mobile Greek guide retains port guidance without the legacy Stop link", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/#/workspace-beta");
  await openAppMenu(page);
  await page.getByRole("button", { name: "GR", exact: true }).click();
  await expect(page.getByRole("link", { name: "Διακοπή StudyApp Local", exact: true })).toHaveCount(0);
  await page.getByRole("link", { name: "Οδηγός εγκατάστασης και ενημέρωσης", exact: true }).click();
  const guide = page.frameLocator("iframe.workspace-beta-info-modal-frame");
  await expect(guide.getByRole("heading", { name: /Θύρα 8767/ })).toBeVisible();
  await expect(guide.getByText("Αποθήκευσε την εργασία σου και εκτέλεσε το Stop StudyApp Local Server.bat", { exact: false })).toBeVisible();
});
