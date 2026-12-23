import { webTest as test } from "./workspace-dashboard";
import { expect } from "@playwright/test";

const actionMenus = [
  [".workspace-beta-dashboard-menu", "User Guide"],
  [".workspace-beta-tools-menu", "Learning Goals"],
] as const;

for (const [selector, action] of actionMenus) {
  test(`Workspace action menu follows the pointer: ${action}`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/#/workspace-beta");
    const menu = page.locator(selector);
    const trigger = menu.locator(":scope > summary");
    const contents = menu.getByRole(action === "User Guide" ? "link" : "button", { name: action, exact: true });

    await expect(menu).not.toHaveAttribute("open", "");
    await trigger.hover();
    await expect(contents).toBeVisible();
    await trigger.click();
    await expect(menu).toHaveAttribute("open", "");

    const triggerBox = (await trigger.boundingBox())!;
    const contentBox = (await contents.boundingBox())!;
    // Traverse the gap with actual pointer movement rather than dispatching synthetic events.
    await page.mouse.move(contentBox.x + contentBox.width / 2, (triggerBox.y + contentBox.y) / 2);
    await contents.hover();
    await expect(menu).toHaveAttribute("open", "");
    const outside = page.getByRole("heading", { name: "Workspace", exact: true });
    await outside.hover();
    await expect(menu).not.toHaveAttribute("open", "");

    await trigger.hover();
    await expect(menu).toHaveAttribute("open", "");
    await outside.click();
    await expect(menu).not.toHaveAttribute("open", "");
  });
}

test("About opens as a nested menu and leaving it keeps the parent open", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/#/workspace-beta");
  const menu = page.locator(".workspace-beta-dashboard-menu");
  const about = menu.locator(".workspace-beta-dashboard-about");
  await menu.locator(":scope > summary").hover();
  await about.locator(":scope > summary").hover();
  await about.getByRole("link", { name: "Privacy & Analytics", exact: true }).hover();
  await expect(about).toHaveAttribute("open", "");
  await menu.getByRole("link", { name: "User Guide", exact: true }).hover();
  await expect(about).not.toHaveAttribute("open", "");
  await expect(menu).toHaveAttribute("open", "");
});

test("keyboard focus keeps a menu open and Escape restores focus", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/#/workspace-beta");
  const menu = page.locator(".workspace-beta-dashboard-menu");
  const trigger = menu.locator(":scope > summary");
  const help = menu.getByRole("link", { name: "User Guide" });

  await trigger.hover();
  await trigger.focus();
  for (let i = 0; i < 10 && !(await help.evaluate((node) => node === document.activeElement)); i++) {
    await page.keyboard.press("Tab");
  }
  await expect(help).toBeFocused();
  await page.mouse.move(5, 470);
  // Allow the close timer to elapse with the keyboard focus inside.
  await page.waitForTimeout(300);
  await expect(help).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).not.toHaveAttribute("open", "");
  await expect(trigger).toBeFocused();
});

test("Priorities content still opens explicitly", async ({ page }) => {
  await page.goto("/#/workspace-beta");
  const priorities = page.locator(".workspace-beta-priorities");
  const summary = priorities.locator(":scope > summary");
  await summary.hover();
  await expect(priorities).not.toHaveAttribute("open", "");
  await summary.click();
  await page.mouse.move(4, 450);
  await expect(priorities).toHaveAttribute("open", "");
  await expect(priorities.getByText("Due date (optional)")).toBeVisible();
});

test.describe("touch menus", () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

  test("header and Tools use tap on their existing controls", async ({ page }) => {
    await page.goto("/#/workspace-beta");
    for (const selector of [".workspace-beta-dashboard-menu", ".workspace-beta-tools-menu"]) {
      const menu = page.locator(selector);
      const trigger = menu.locator(":scope > summary");
      await expect(menu).not.toHaveAttribute("open", "");
      await trigger.tap();
      await expect(menu).toHaveAttribute("open", "");
      await trigger.tap();
      await expect(menu).not.toHaveAttribute("open", "");
    }
  });
});

test("Saved materials and AI options use keyboard controls on the left", async ({ page }) => {
  await page.goto("/#/workspace-beta");
  const sources = page.locator(".workspace-beta-phase-sources");
  const saved = sources.getByText("Saved materials", { exact: true });
  await saved.press("Enter");
  await expect(sources.getByRole("button", { name: "Open Library" })).toBeVisible();
  await saved.press("Enter");
  await expect(sources.getByRole("button", { name: "Open Library" })).toBeHidden();
  const options = sources.getByRole("button", { name: "AI options", exact: true });
  await options.press("Enter");
  await expect(page.getByRole("dialog", { name: "AI options" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(options).toBeFocused();
});

test("mobile clicked dashboard menu survives delayed release version and pointer leave", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  let releaseMetadata!: () => void;
  const gate = new Promise<void>((resolve) => { releaseMetadata = resolve; });
  await page.route("https://api.github.com/repos/mmark76/StudyApp-Releases/releases/latest", async route => {
    await gate;
    await route.fulfill({ json: {
      tag_name: "v1.7.5", draft: false, prerelease: false,
      assets: [{ name: "StudyApp-Local-Windows-Stable-v1.7.5.zip",
        browser_download_url: "https://github.com/mmark76/StudyApp-Releases/releases/download/v1.7.5/StudyApp-Local-Windows-Stable-v1.7.5.zip" }],
    } });
  });
  await page.goto("/#/workspace-beta");
  const menu = page.locator(".workspace-beta-dashboard-menu");
  const trigger = menu.locator(":scope > summary");
  await trigger.click();
  await expect(menu).toHaveAttribute("open", "");
  // A delayed version check can reflow a narrow header under a stationary pointer.
  releaseMetadata();
  await expect(page.getByRole("link", { name: "Download for Windows v1.7.5" })).toBeVisible();
  await page.mouse.move(2, 800);
  await page.waitForTimeout(350);
  await expect(menu).toHaveAttribute("open", "");
  await menu.getByRole("button", { name: "GR", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Χώρος εργασίας", exact: true })).toBeVisible();
  await page.locator("main").click({ position: { x: 2, y: 2 } });
  await expect(menu).not.toHaveAttribute("open", "");
});
