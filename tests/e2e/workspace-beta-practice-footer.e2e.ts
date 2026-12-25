import { openAbout } from "./workspace-dashboard";
import { expect, test } from "@playwright/test";

test("Workspace BETA has one full-width versioned footer below all three panels", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/#/workspace-beta");
  const footer = page.locator(".workspace-beta-global-footer");
  const main = page.locator(".workspace-beta-main");
  const grid = page.locator(".workspace-beta-phase-one-grid");
  await expect(footer).toBeVisible();
  await expect(footer).toContainText("© 2026 Markellos Markides. All rights reserved.");
  await expect(footer.locator(".workspace-beta-footer-version")).toHaveText(/^v\d+\.\d+\.\d+$/u);
  await expect(footer.locator(".workspace-beta-footer-privacy")).toHaveText("You choose where your study material is processed: on your device with local AI, or in the cloud with your explicit approval.");
  expect(await footer.evaluate((element) => {
    const identity = element.querySelector<HTMLElement>(".workspace-beta-footer-identity")!;
    const privacy = element.querySelector<HTMLElement>(".workspace-beta-footer-privacy")!;
    return parseFloat(getComputedStyle(privacy).fontSize) < parseFloat(getComputedStyle(identity).fontSize)
      && identity.getBoundingClientRect().bottom <= privacy.getBoundingClientRect().top + 1;
  })).toBe(true);
  await openAbout(page);
  await expect(page.locator(".workspace-beta-info-meta")).toContainText("You choose where your study material is processed: on your device with local AI, or in the cloud with your explicit approval.");
  await expect(page.locator(".workspace-beta-info-version")).toHaveText(/^v\d+\.\d+\.\d+_\d{8}_\d{4}_(?:[0-9a-f]{7}|local)$/u);
  const [footerBox, mainBox, gridBox] = await Promise.all([footer.boundingBox(), main.boundingBox(), grid.boundingBox()]);
  if (!footerBox || !mainBox || !gridBox) throw new Error("Workspace layout is not measurable");
  expect(Math.abs(footerBox.x - gridBox.x)).toBeLessThan(2);
  expect(Math.abs(footerBox.width - gridBox.width)).toBeLessThan(2);
  expect(footerBox.y).toBeGreaterThanOrEqual(mainBox.y + mainBox.height - 1);
});

test("Workspace BETA footer remains contained on mobile", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/#/workspace-beta");
  const footer = page.locator(".workspace-beta-global-footer");
  await expect(footer).toBeVisible();
  const rect = await footer.boundingBox();
  expect(rect?.x).toBeGreaterThanOrEqual(0);
  expect((rect?.x ?? 0) + (rect?.width ?? 0)).toBeLessThanOrEqual(392);
});


test("Workspace footer copyright is localized and stays within a narrow screen", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.addInitScript(() => localStorage.setItem("studyapp.language.v1", "el"));
  await page.goto("/#/workspace-beta");
  const footer = page.locator(".workspace-beta-global-footer");
  await expect(footer).toContainText("© 2026 Markellos Markides. Με επιφύλαξη παντός δικαιώματος.");
  await expect(footer.locator(".workspace-beta-footer-version")).toHaveText(/^v\d+\.\d+\.\d+$/u);
  await expect(footer.locator(".workspace-beta-footer-privacy")).toHaveText("Επιλέγεις πού γίνεται η επεξεργασία του υλικού μελέτης σου: στη συσκευή σου με τοπική AI ή στο cloud με τη ρητή έγκρισή σου.");
  expect(await footer.evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
});
