import { webTest as test } from "./workspace-dashboard";
import { expect } from "@playwright/test";
import { openAppMenu } from "./workspace-dashboard";

const commonOptions = [
  ["Accent colour", "data-color-scheme", "blue"],
  ["Font", "data-font-choice", "mono"],
  ["Text size", "data-text-size", "extra-large"],
  ["Spacing", "data-ui-density", "spacious"],
];

for (const [theme, background] of [["light", "sky"], ["dark", "paper"]]) {
  test(`fresh ${theme} Workspace applies its defaults on a 320px display`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 850 });
    if (theme === "dark") await page.addInitScript(() => localStorage.setItem("studyapp-workspace-theme", "dark"));
    await page.goto("/#/workspace-beta");
    const root = page.locator("html");
    await expect(root).toHaveAttribute("data-workspace-theme", theme);
    for (const [, attribute, value] of commonOptions) await expect(root).toHaveAttribute(attribute, value);
    await expect(root).toHaveAttribute("data-background-tone", background);
    const panels = page.locator(".workspace-beta-phase-one-grid > .workspace-beta-panel");
    expect(await panels.evaluateAll((elements) => elements.map((element) => element.getBoundingClientRect().width))).toEqual([320, 320, 320]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);

    const add = page.getByRole("button", { name: "Add material", exact: true });
    await expect(add).toBeVisible();
    await expect(add).toHaveAttribute("title", "Add material");
    await expect(add.locator("svg")).toHaveAttribute("width", "20");
    await page.getByRole("button", { name: "Hide sources panel" }).press("Space");
    const restore = page.getByRole("button", { name: "Show sources panel" });
    await expect(restore).toBeFocused();
    await expect(add).toBeVisible();
    await restore.press("Enter");
    await expect(page.getByRole("button", { name: "Calendar", exact: true })).toBeVisible();

    await page.getByRole("link", { name: "Settings", exact: true }).press("Enter");
    const frame = page.frameLocator('iframe[name="studyapp-workspace-info-modal"]');
    for (const [label, , value] of commonOptions) {
      await expect(frame.getByRole("combobox", { name: label, exact: true })).toHaveValue(value);
    }
    await expect(frame.getByRole("combobox", { name: "Background colour" })).toHaveValue(background);
  });
}

test("theme switching and Reset recompute fallbacks without saving them as overrides", async ({ page }) => {
  await page.goto("/#/workspace-beta");
  const root = page.locator("html");
  const settings = page.getByRole("link", { name: "Settings", exact: true });
  const frame = page.frameLocator('iframe[name="studyapp-workspace-info-modal"]');
  const background = frame.getByRole("combobox", { name: "Background colour" });
  const themeToggle = (label: string) => page.getByRole("button", { name: label });
  const close = page.getByRole("button", { name: "Close", exact: true });
  const menu = page.locator(".workspace-beta-dashboard-menu > summary");

  await settings.press("Enter");
  await frame.getByRole("combobox", { name: "Font", exact: true }).selectOption("serif");
  await expect(root).toHaveAttribute("data-font-choice", "serif");
  await close.click();
  await openAppMenu(page);
  await themeToggle("Switch to dark mode").click();
  await expect(root).toHaveAttribute("data-background-tone", "paper");
  await expect(root).toHaveAttribute("data-font-choice", "serif");

  await menu.press("Escape");
  await settings.press("Enter");
  await expect(background).toHaveValue("paper");
  await background.selectOption("sand");
  await expect(root).toHaveAttribute("data-background-tone", "sand");
  await page.reload();
  await expect(root).toHaveAttribute("data-background-tone", "sand");
  await expect(root).toHaveAttribute("data-font-choice", "serif");
  await expect(root).toHaveAttribute("data-workspace-theme", "dark");

  await openAppMenu(page);
  await themeToggle("Switch to light mode").click();
  await expect(root).toHaveAttribute("data-background-tone", "sand");
  await menu.press("Escape");
  await settings.press("Enter");
  await frame.getByRole("button", { name: "Reset appearance" }).click();
  await expect(background).toHaveValue("sky");
  await expect(root).toHaveAttribute("data-font-choice", "mono");
  await close.click();

  await openAppMenu(page);
  await themeToggle("Switch to dark mode").click();
  await expect(root).toHaveAttribute("data-background-tone", "paper");
  await menu.press("Escape");
  await settings.press("Enter");
  await background.selectOption("rose");
  await expect(root).toHaveAttribute("data-background-tone", "rose");
  await frame.getByRole("button", { name: "Reset appearance" }).click();
  await expect(background).toHaveValue("paper");
  await expect(root).toHaveAttribute("data-workspace-theme", "dark");
});
