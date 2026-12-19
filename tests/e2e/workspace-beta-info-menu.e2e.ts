import { expect, test } from "@playwright/test";

test("Workspace BETA keeps Info open while the pointer crosses into the popover", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/#/workspace-beta");

  const menu = page.locator(".workspace-beta-info-menu");
  const summary = menu.locator(":scope > summary");
  const popover = page.locator(".workspace-beta-info-popover");

  await summary.click();
  await expect(popover).toBeVisible();

  await page.evaluate(() => {
    const summaryElement = document.querySelector(".workspace-beta-info-menu > summary");
    if (!(summaryElement instanceof HTMLElement)) throw new Error("Info summary was not found");
    summaryElement.dispatchEvent(new MouseEvent("mouseout", {
      bubbles: true,
      relatedTarget: document.body,
    }));
  });

  await page.waitForTimeout(80);
  await popover.hover();
  await page.waitForTimeout(320);

  await expect(popover).toBeVisible();
  await expect(menu).toHaveAttribute("open", "");
});

test("Workspace BETA menu closes with Escape and restores keyboard focus", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/#/workspace-beta");

  const menu = page.locator(".workspace-beta-info-menu");
  const popover = page.locator(".workspace-beta-info-popover");

  await menu.locator(":scope > summary").click();
  await expect(popover).toBeVisible();

  await popover.getByRole("link", { name: "Help / Instructions" }).focus();
  await page.keyboard.press("Escape");

  await expect(popover).toBeHidden();
  await expect(menu).not.toHaveAttribute("open", "");
  await expect(menu.locator(":scope > summary")).toBeFocused();
});
