import { expect } from "@playwright/test";
import { webTest as test } from "./workspace-dashboard";

for (const [width, motion] of [[1440, "no-preference"], [390, "no-preference"], [390, "reduce"]] as const) {
  test(`Workspace motion follows preference at ${width}px, ${motion}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: motion });
    await page.goto("/#/workspace-beta");

    const body = page.locator(".workspace-beta-phase-one-grid");
    const sources = page.locator(".workspace-beta-phase-sources .workspace-beta-column-menu");
    const summary = sources.locator(":scope > summary");
    const tools = page.locator(".workspace-beta-tools-menu");
    const toolsTrigger = tools.locator(":scope > summary");
    await expect(body).toHaveCSS("animation-name", motion === "reduce" ? "none" : "workspace-appear");
    // Keep both openings keyboard-driven so the hover behavior does not affect the test.
    await summary.press("Enter");
    await expect(sources.locator(".workspace-beta-column-choices")).toHaveCSS(
      "animation-name", motion === "reduce" ? "none" : "workspace-disclosure-appear",
    );
    await expect(summary).toHaveCSS("list-style-type", "none");
    const arrow = await summary.evaluate(element => {
      const style = getComputedStyle(element, "::before");
      return { border: style.borderRightWidth, width: parseFloat(style.width) };
    });
    expect(arrow.border).toBe("1px");
    expect(arrow.width).toBeLessThan(10);
    await summary.press("Escape");
    await toolsTrigger.press("Enter");
    const popup = tools.locator(".workspace-beta-tools-body");
    await expect(popup).toHaveCSS("animation-name", motion === "reduce" ? "none" : "workspace-disclosure-appear");
    await expect(tools.getByRole("button", { name: "Learning Goals", exact: true })).toBeVisible();
    const gear = page.locator(".workspace-beta-footer-settings");
    await expect(gear.locator("svg")).toHaveAttribute("width", "22");
    await expect(gear).toHaveCSS("width", "44px");
    await expect(gear).toHaveCSS("height", "44px");
  });
}
