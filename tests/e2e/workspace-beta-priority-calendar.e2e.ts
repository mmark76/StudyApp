import { expect, test } from "@playwright/test";

for (const { width, theme } of [{ width: 1440, theme: "light" }, { width: 320, theme: "dark" }]) {
  test(`Workspace Calendar shows saved priorities at ${width}px in ${theme}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 880 });
    await page.clock.setFixedTime(new Date(2026, 11, 18, 12));
    await page.addInitScript((theme) => localStorage.setItem("studyapp-workspace-theme", theme), theme);
    await page.goto("/#/workspace-beta");

    const priorities = page.locator(".workspace-beta-priorities");
    const summary = priorities.locator("summary");
    const calendar = page.getByRole("button", { name: "Calendar", exact: true });
    await expect(calendar).toBeVisible();
    await expect(priorities).not.toHaveAttribute("open", "");
    await summary.press("Enter");
    await priorities.getByLabel("Priority", { exact: true }).fill("Read chapter 3");
    await priorities.getByLabel("Due date (optional)").fill("2026-12-18");
    await priorities.getByRole("button", { name: "Add priority" }).click();
    await expect(summary).toContainText("Read chapter 3");
    await priorities.getByLabel("Priority", { exact: true }).fill("Review notes anytime");
    await priorities.getByRole("button", { name: "Add priority" }).click();
    await expect(priorities.getByText("Review notes anytime", { exact: true })).toBeVisible();
    await summary.press("Enter");

    await calendar.press("Enter");
    const dialog = page.getByRole("dialog", { name: "Calendar" });
    await expect(dialog.getByRole("heading", { name: "December 2026" })).toBeVisible();
    await expect(dialog.locator('td:has(time[datetime="2026-12-18"]) > .workspace-beta-calendar-count')).toHaveText("1");
    await expect(dialog.locator('li:has(time[datetime="2026-12-18"])')).toContainText("Read chapter 3");
    await expect(dialog.getByText("Review notes anytime")).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    const popup = await dialog.boundingBox();
    expect(popup!.width).toBeLessThan(width);
    await dialog.getByRole("button", { name: "Next month" }).click();
    await expect(dialog.getByRole("heading", { name: "January 2027" })).toBeVisible();
    await expect(dialog.getByText("No dated priorities this month.")).toBeVisible();
    await dialog.getByRole("button", { name: "Previous month" }).click();
    await expect(dialog.getByText("Read chapter 3")).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(calendar).toBeFocused();
    await expect(summary).toContainText("Read chapter 3");

    const hide = page.getByRole("button", { name: "Hide Timeline panel" });
    await hide.press("Enter");
    await expect(calendar).toBeHidden();
    const restore = page.getByRole("button", { name: "Show Timeline panel" });
    await expect(restore).toBeFocused();
    await restore.press("Space");
    await expect(calendar).toBeVisible();
    await expect(summary).toContainText("Read chapter 3");
  });
}
