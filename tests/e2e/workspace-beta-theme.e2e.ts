import { webTest as test } from "./workspace-dashboard";
import { openAiOptions, openAppMenu, openTools } from "./workspace-dashboard";
import { expect, type Locator } from "@playwright/test";

function luminance(rgb: string): number {
  const channels = rgb.match(/[\d.]+/gu)?.slice(0, 3).map(Number);
  if (!channels || channels.length !== 3) throw new Error(`Unsupported color: ${rgb}`);
  const linear = channels.map((value) => {
    const channel = value / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return (0.2126 * linear[0]) + (0.7152 * linear[1]) + (0.0722 * linear[2]);
}

function contrastRatio(foreground: string, background: string): number {
  const light = Math.max(luminance(foreground), luminance(background));
  const dark = Math.min(luminance(foreground), luminance(background));
  return (light + 0.05) / (dark + 0.05);
}

test("Workspace BETA propagates light and dark presentation to mounted content", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/#/workspace-beta");
  await expect.poll(() => page.evaluate(() => document.documentElement.dataset.workspaceTheme)).toBe("light");
  await openAppMenu(page);
  await page.getByRole("button", { name: "Switch to dark mode" }).click();
  await expect.poll(() => page.evaluate(() => document.documentElement.dataset.workspaceTheme)).toBe("dark");
  await page.getByText("Saved materials", { exact: true }).click();
  await page.getByRole("button", { name: "Open Library", exact: true }).click();
  const sources = page.frameLocator('iframe[name="studyapp-workspace-info-modal"]');
  await expect(sources.locator("html")).toHaveAttribute("data-workspace-theme", "dark");
  await page.getByRole("button", { name: "Close", exact: true }).click();

  await openTools(page);
  await page.getByRole("button", { name: "Learning Goals", exact: true }).click();
  await page.getByRole("button", { name: "Manual", exact: true }).click();
  await expect(page.locator('iframe[name="studyapp-workspace-workspace"]')).toBeAttached();
  const workspace = page.frame({ name: "studyapp-workspace-workspace" });
  if (!workspace) throw new Error("Workspace frame was not available");
  await expect.poll(() => workspace.evaluate(() => document.documentElement.dataset.workspaceTheme)).toBe("dark");
  await page.reload();
  await expect.poll(() => page.evaluate(() => document.documentElement.dataset.workspaceTheme)).toBe("dark");
});

test("Workspace BETA shows the standard StudyApp update notification", async ({ page }) => {
  await page.goto("/#/workspace-beta");
  await page.evaluate(() => window.__STUDYAPP_E2E_PWA_UPDATE__?.show("success"));
  const toast = page.locator(".pwa-update-toast");
  await expect(toast.getByRole("heading", { name: "Update available" })).toBeVisible();
  await toast.getByRole("button", { name: "Later" }).click();
  await expect(toast).toHaveCount(0);
});

for (const mode of ["light", "dark"] as const) {
  test(`Workspace source and AI choices retain readable contrast in ${mode}`, async ({ page }) => {
    await page.addInitScript((theme) => localStorage.setItem("studyapp-workspace-theme", theme), mode);
    await page.goto("/#/workspace-beta");
    await page.getByText("Saved materials", { exact: true }).click();
    for (const name of ["Open Library", "Structured Study"]) {
      const action = page.getByRole("button", { name, exact: true });
      await expect(action).toBeVisible();
      expect((await elementContrast(action)).text).toBeGreaterThanOrEqual(4.5);
    }
    await openAiOptions(page);
    const dialog = page.getByRole("dialog", { name: "AI options", exact: true });
    const assistant = dialog.getByRole("link", { name: /StudyApp AI Assistant/u });
    await expect(assistant).toBeVisible();
    expect((await elementContrast(assistant)).text).toBeGreaterThanOrEqual(4.5);
    await expect(dialog.getByRole("button", { name: /OpenAI API/u })).toBeDisabled();
  });
}

async function elementContrast(target: Locator) {
  const { foreground, background, outline, outlineStyle, visibleFocus } = await target.evaluate((element) => {
    const canvas = document.createElement("canvas");
    canvas.width = 1;
    canvas.height = 1;
    const context = canvas.getContext("2d", { willReadFrequently: true })!;
    const ancestors: Element[] = [];
    for (let node: Element | null = element; node; node = node.parentElement) ancestors.push(node);

    const draw = (color: string) => {
      context.fillStyle = color;
      context.fillRect(0, 0, 1, 1);
    };
    const sample = () => `rgb(${Array.from(context.getImageData(0, 0, 1, 1).data).slice(0, 3).join(",")})`;
    draw("white");
    for (const node of ancestors.reverse()) draw(getComputedStyle(node).backgroundColor);
    const background = sample();
    const style = getComputedStyle(element);
    draw(style.color);
    const foreground = sample();
    draw(background);
    draw(style.outlineColor);
    return { foreground, background, outline: sample(), outlineStyle: style.outlineStyle, visibleFocus: element.matches(":focus-visible") };
  });

  return {
    text: contrastRatio(foreground, background),
    outline: contrastRatio(outline, background),
    outlineStyle,
    visibleFocus,
  };
}

for (const theme of ["light", "dark"] as const) {
  test(`Workspace menu and navigation state contrast in ${theme}`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.addInitScript((theme) => localStorage.setItem("studyapp-workspace-theme", theme), theme);
    await page.goto("/#/workspace-beta");
    const menu = page.locator(".workspace-beta-dashboard-menu");
    const summary = menu.locator(":scope > summary");
    const dropdown = menu.locator(".workspace-beta-info-popover");
    await summary.hover();
    await expect(dropdown).toBeVisible();
    const selectedLanguage = dropdown.getByRole("button", { name: "EN", exact: true });
    await expect(selectedLanguage).toHaveAttribute("aria-pressed", "true");
    expect((await elementContrast(selectedLanguage)).text).toBeGreaterThanOrEqual(4.5);

    for (const item of await dropdown.locator("nav :is(a[href], button:not(:disabled), summary):visible").all()) {
      await item.hover();
      expect((await elementContrast(item)).text, `hover: ${await item.textContent()}`).toBeGreaterThanOrEqual(4.5);
    }
    const about = dropdown.locator(".workspace-beta-dashboard-about");
    await about.locator(":scope > summary").hover();
    for (const item of await about.locator("a[href]").all()) {
      await item.hover();
      expect((await elementContrast(item)).text, `About hover: ${await item.textContent()}`).toBeGreaterThanOrEqual(4.5);
    }
    await page.mouse.move(3, 400);

    // Traverse both levels of the actual menu with Tab, Enter and Shift+Tab.
    await summary.press("Escape");
    await summary.press("Enter");
    const checked = new Set<string>();
    for (let i = 0; i < 24; i++) {
      await page.keyboard.press("Tab");
      const focused = dropdown.locator(":focus");
      if (await focused.count() === 0) break;
      const name = (await focused.textContent())?.trim() ?? "";
      const colors = await elementContrast(focused);
      expect(colors.visibleFocus, `keyboard: ${name}`).toBe(true);
      expect(colors.text, `keyboard: ${name}`).toBeGreaterThanOrEqual(4.5);
      expect(colors.outlineStyle, `keyboard outline: ${name}`).not.toBe("none");
      expect(colors.outline, `keyboard outline: ${name}`).toBeGreaterThanOrEqual(3);
      checked.add(name);
      if (name === "About" && await about.getAttribute("open") === null) await page.keyboard.press("Enter");
    }
    expect(checked.has("User Guide")).toBe(true);
    expect(checked.has("Privacy & Analytics")).toBe(true);

    const tools = page.locator(".workspace-beta-tools-menu");
    const toolsTrigger = tools.locator(":scope > summary");
    await toolsTrigger.hover();
    const goal = tools.getByRole("button", { name: "Learning Goals", exact: true });
    await goal.click();
    await expect(page.getByRole("dialog", { name: "Learning Goals" })).toBeVisible();
    await page.getByRole("button", { name: "Close tool" }).click();
    await openTools(page);
    expect((await elementContrast(goal)).text).toBeGreaterThanOrEqual(4.5);
    await goal.hover();
    expect((await elementContrast(goal)).text).toBeGreaterThanOrEqual(4.5);
    await toolsTrigger.focus();
    await page.keyboard.press("Tab");
    await expect(tools.getByRole("button", { name: "Search selected PDFs", exact: true })).toBeFocused();
    await page.keyboard.press("Tab");
    const splitPdf = tools.getByRole("button", { name: "Split PDF Tool", exact: true });
    await expect(splitPdf).toBeFocused();
    const splitColors = await elementContrast(splitPdf);
    expect(splitColors.visibleFocus).toBe(true);
    expect(splitColors.text).toBeGreaterThanOrEqual(4.5);
    expect(splitColors.outline).toBeGreaterThanOrEqual(3);
    await page.keyboard.press("Tab");
    await expect(goal).toBeFocused();
    const colors = await elementContrast(goal);
    expect(colors.visibleFocus).toBe(true);
    expect(colors.text).toBeGreaterThanOrEqual(4.5);
    expect(colors.outline).toBeGreaterThanOrEqual(3);
  });
}

for (const { theme, width } of [{ theme: "dark", width: 1440 }, { theme: "light", width: 390 }]) {
  test(`Workspace Settings rows in ${theme} at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript((theme) => localStorage.setItem("studyapp-workspace-theme", theme), theme);
    await page.goto("/#/workspace-beta");
    if (width < 500) {
      await page.locator(".workspace-beta-dashboard-menu > summary").press("Enter");
      await page.getByRole("button", { name: "GR", exact: true }).press("Enter");
      await page.locator(".workspace-beta-dashboard-menu > summary").press("Escape");
    }
    await page.locator(".workspace-beta-footer-settings").press("Enter");
    const frame = page.frameLocator('iframe[name="studyapp-workspace-info-modal"]');
    const accent = frame.getByRole("combobox", { name: width < 500 ? "Χρώμα έμφασης" : "Accent colour" });
    await expect(accent).toBeEnabled();
    const row = frame.locator(".appearance-settings-grid .appearance-settings-row").first();
    const geometry = await row.evaluate((element) => {
      const rect = (selector: string) => element.querySelector(selector)!.getBoundingClientRect();
      return { descriptionTop: rect(".field-help").top, labelRight: rect("label").right,
        labelTop: rect("label").top, descriptionBottom: rect(".field-help").bottom,
        controlLeft: rect("select").left, controlTop: rect("select").top };
    });
    expect(geometry.descriptionTop).toBeGreaterThan(geometry.labelTop);
    if (width < 500) expect(geometry.controlTop).toBeGreaterThan(geometry.descriptionBottom);
    else expect(geometry.controlLeft).toBeGreaterThan(geometry.labelRight);
    for (const item of [row.locator("label"), row.locator(".field-help"), accent]) {
      expect((await elementContrast(item)).text).toBeGreaterThanOrEqual(4.5);
    }
    await accent.selectOption("emerald");
    await expect(page.locator("html")).toHaveAttribute("data-color-scheme", "emerald");
    await frame.getByRole("button", { name: width < 500 ? "Επαναφορά εμφάνισης" : "Reset appearance" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-color-scheme", "blue");
  });
}
