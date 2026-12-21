import { webTest as test } from "./workspace-dashboard";
import { openAppMenu } from "./workspace-dashboard";
import { expect } from "@playwright/test";

test("port note explains both safe options and closes with Escape", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/#/workspace-beta");
  await openAppMenu(page);
  const trigger = page.getByRole("button", { name: "IMPORTANT NOTE", exact: true });
  const stop = page.getByRole("link", { name: "Stop StudyApp Local", exact: true });
  await expect(stop).toHaveAttribute("href", "studyapp-local://stop");
  await expect(stop).toHaveCSS("text-decoration-line", "none");
  await expect(stop).toHaveCSS("border-top-style", "none");
  await expect(stop.locator("svg")).toHaveAttribute("aria-hidden", "true");
  const noteBox = await trigger.boundingBox();
  const stopBox = await stop.boundingBox();
  expect(noteBox).not.toBeNull();
  expect(stopBox).not.toBeNull();
  expect(stopBox!.y > noteBox!.y || stopBox!.x >= noteBox!.x + noteBox!.width).toBe(true);
  await trigger.click();
  const dialog = page.getByRole("dialog", { name: "Starting StudyApp Local" });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("port 8767");
  await expect(dialog).toContainText("only after your confirmation");
  await expect(dialog).toContainText("cannot start until port 8767 is available");
  await page.keyboard.press("Escape");
  await expect(dialog).not.toBeVisible();
  await expect(trigger).toBeFocused();
});

test("port note is available in the mobile menu in Greek", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/#/workspace-beta");
  await openAppMenu(page);
  await page.getByRole("button", { name: "GR", exact: true }).click();
  const stop = page.getByRole("link", { name: "Διακοπή StudyApp Local", exact: true });
  await expect(stop).toBeVisible();
  await expect(stop).toHaveAttribute("href", "studyapp-local://stop");
  await page.getByRole("button", { name: "ΣΗΜΑΝΤΙΚΗ ΣΗΜΕΙΩΣΗ", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Εκκίνηση του StudyApp Local" });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("μόνο μετά την επιβεβαίωσή σου");
  await dialog.getByRole("button", { name: "Κλείσιμο" }).click();
  await expect(dialog).not.toBeVisible();
});
