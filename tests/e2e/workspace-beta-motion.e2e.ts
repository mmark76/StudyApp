import { expect } from "@playwright/test";
import { webTest as test } from "./workspace-dashboard";

for (const [width, motion] of [[1440, "no-preference"], [390, "no-preference"], [390, "reduce"]] as const) {
  test(`Workspace motion follows preference at ${width}px, ${motion}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: motion });
    await page.goto("/#/workspace-beta");

    const body = page.locator(".workspace-beta-phase-one-grid");
    const sources = page.locator(".workspace-beta-phase-sources");
    const aiOptions = sources.getByRole("button", { name: "AI options", exact: true });
    const tools = page.locator(".workspace-beta-tools-menu");
    const toolsTrigger = tools.locator(":scope > summary");
    await expect(body).toHaveCSS("animation-name", motion === "reduce" ? "none" : "workspace-appear");
    // Keyboard opening and dismissal must remain available for both preferences.
    await aiOptions.press("Enter");
    await expect(page.getByRole("dialog", { name: "AI options", exact: true })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(aiOptions).toBeFocused();
    await toolsTrigger.press("Enter");
    const popup = tools.locator(".workspace-beta-tools-body");
    await expect(popup).toHaveCSS("animation-name", motion === "reduce" ? "none" : "workspace-disclosure-appear");
    await expect(tools.getByRole("button", { name: "Learning Goals", exact: true })).toBeVisible();
    const gear = page.locator(".workspace-beta-footer-settings");
    await expect(gear.locator("svg")).toHaveCSS("width", "26px");
    await expect(gear.locator("svg")).toHaveCSS("height", "26px");
    await expect(gear).toHaveCSS("width", "44px");
    await expect(gear).toHaveCSS("height", "44px");
  });
}
