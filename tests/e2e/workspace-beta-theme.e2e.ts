import { openAgent, openAiOptions, openAppMenu, openSources, openTools } from "./workspace-dashboard";
import { expect, test, type Locator } from "@playwright/test";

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
  await openSources(page);
  await expect(page.locator('iframe[name="studyapp-workspace-sources"]')).toBeAttached();
  const sources = page.frame({ name: "studyapp-workspace-sources" });
  if (!sources) throw new Error("Sources frame was not available");
  await expect.poll(() => page.evaluate(() => document.documentElement.dataset.workspaceTheme)).toBe("light");
  await openAppMenu(page);
  await page.getByRole("button", { name: "Switch to dark mode" }).click();
  await expect.poll(() => page.evaluate(() => document.documentElement.dataset.workspaceTheme)).toBe("dark");
  await expect.poll(() => sources.evaluate(() => document.documentElement.dataset.workspaceTheme)).toBe("dark");

  await openTools(page);
  await page.getByRole("button", { name: "Learning Goals", exact: true }).click();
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

test("Workspace choices and Agent status retain readable contrast in dark mode", async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto("/#/workspace-beta");
  await openAppMenu(page);
  const lightMode = page.getByRole("button", { name: "Switch to light mode" });
  if (await lightMode.count()) await lightMode.click();
  await expect(page.locator("html")).toHaveAttribute("data-workspace-theme", "light");
  await openSources(page);
  const sources = page.frameLocator('iframe[name="studyapp-workspace-sources"]');
  await openSources(page);
  const sourceCards = sources.locator(".dashboard-action-card");
  const manualStructuring = sources.getByRole("link", { name: "Manual Structuring - import structured files" });
  const splitPdf = sources.getByRole("link", { name: "Split PDF Tool" });
  const unavailableStructuring = sources.getByRole("button", { name: "AI-Assisted Structuring — Under construction — Not available yet" });
  await openAiOptions(page);
  await openAgent(page);
  const aiCards = page.locator(".workspace-beta-ai-option");
  await openTools(page);
  const toolCards = page.locator(".workspace-beta-tools-grid > button");
  const lightSourceBackgrounds = await sourceCards.evaluateAll((elements) =>
    elements.map((element) => getComputedStyle(element).backgroundColor),
  );
  expect(new Set(lightSourceBackgrounds).size).toBe(2);
  expect(lightSourceBackgrounds).not.toContain("rgba(0, 0, 0, 0)");
  await expect(manualStructuring).toHaveCSS("background-color", "rgb(234, 215, 203)");
  await expect(splitPdf).toHaveCSS("background-color", "rgb(217, 231, 241)");
  // The E2E loopback server models StudyApp Local, whose warning surface stays pink.
  await expect(unavailableStructuring).toHaveCSS("background-color", "rgb(245, 231, 232)");
  await expect(unavailableStructuring).toHaveCSS("color", "rgb(180, 35, 46)");
  const lightActionColors = await Promise.all([manualStructuring, splitPdf].map((action) => action.evaluate((element) => ({
    background: getComputedStyle(element).backgroundColor,
    foreground: getComputedStyle(element).color,
  }))));
  for (const colors of lightActionColors) {
    expect(contrastRatio(colors.foreground, colors.background)).toBeGreaterThanOrEqual(4.5);
  }
  const lightUnavailableColors = await unavailableStructuring.evaluate((element) => ({
    background: getComputedStyle(element).backgroundColor,
    foreground: getComputedStyle(element).color,
  }));
  expect(contrastRatio(lightUnavailableColors.foreground, lightUnavailableColors.background)).toBeGreaterThanOrEqual(4.5);
  const lightAiBackgrounds = await aiCards.evaluateAll((elements) =>
    elements.map((element) => getComputedStyle(element).backgroundColor),
  );
  expect(new Set(lightAiBackgrounds)).toEqual(new Set(["rgba(0, 0, 0, 0)"]));
  await expect(aiCards.first().locator(".workspace-beta-availability.is-available")).toHaveCSS("color", "rgb(38, 115, 77)");
  await expect(page.locator(".workspace-beta-agent-bar .workspace-beta-availability.is-unavailable")).toHaveCSS("color", "rgb(198, 40, 40)");
  const lightBackgrounds = await toolCards.evaluateAll((elements) =>
    elements.map((element) => getComputedStyle(element).backgroundColor),
  );
  expect(new Set(lightBackgrounds)).toEqual(new Set(["rgba(0, 0, 0, 0)"]));
  await openAppMenu(page);
  await page.getByRole("button", { name: "Switch to dark mode" }).click();

  await expect(manualStructuring).toHaveCSS("background-color", "rgb(92, 65, 53)");
  await expect(splitPdf).toHaveCSS("background-color", "rgb(39, 68, 87)");
  await expect(unavailableStructuring).toHaveCSS("background-color", "rgb(58, 40, 42)");
  await expect(unavailableStructuring).toHaveCSS("color", "rgb(255, 157, 163)");

  const targets = [
    aiCards.first(),
    page.locator(".workspace-beta-ai-option:disabled").first(),
    page.locator(".workspace-beta-agent-bar"),
  ];
  for (const target of targets) {
    const colors = await target.evaluate((element) => ({
      background: getComputedStyle(element).backgroundColor === "rgba(0, 0, 0, 0)"
        ? getComputedStyle(element.closest(".workspace-beta-phase-one-grid")!).backgroundColor
        : getComputedStyle(element).backgroundColor,
      foreground: getComputedStyle(element).color,
    }));
    expect(contrastRatio(colors.foreground, colors.background)).toBeGreaterThanOrEqual(4.5);
  }
  await expect(aiCards.first().locator(".workspace-beta-availability.is-available")).toHaveCSS("color", "rgb(142, 211, 168)");
  await expect(page.locator(".workspace-beta-agent-bar .workspace-beta-availability.is-unavailable")).toHaveCSS("color", "rgb(255, 143, 137)");

  const darkSourceColors = await sourceCards.evaluateAll((elements) => elements.map((element) => ({
    background: getComputedStyle(element).backgroundColor,
    foreground: getComputedStyle(element).color,
  })));
  expect(new Set(darkSourceColors.map(({ background }) => background)).size).toBe(2);
  for (const colors of darkSourceColors) {
    expect(contrastRatio(colors.foreground, colors.background)).toBeGreaterThanOrEqual(4.5);
  }
  const darkActionColors = await Promise.all([manualStructuring, splitPdf].map((action) => action.evaluate((element) => ({
    background: getComputedStyle(element).backgroundColor,
    foreground: getComputedStyle(element).color,
  }))));
  for (const colors of darkActionColors) {
    expect(contrastRatio(colors.foreground, colors.background)).toBeGreaterThanOrEqual(4.5);
  }
  const darkUnavailableColors = await unavailableStructuring.evaluate((element) => ({
    background: getComputedStyle(element).backgroundColor,
    foreground: getComputedStyle(element).color,
  }));
  expect(contrastRatio(darkUnavailableColors.foreground, darkUnavailableColors.background)).toBeGreaterThanOrEqual(4.5);

  for (const choices of [aiCards, toolCards]) {
    const colors = await choices.evaluateAll((elements) => elements.map((element) => ({
      ownBackground: getComputedStyle(element).backgroundColor,
      background: getComputedStyle(element.closest(".workspace-beta-phase-one-grid")!).backgroundColor,
      foreground: getComputedStyle(element).color,
    })));
    for (const choice of colors) {
      expect(choice.ownBackground).toBe("rgba(0, 0, 0, 0)");
      expect(contrastRatio(choice.foreground, choice.background)).toBeGreaterThanOrEqual(4.5);
    }
  }

});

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
    expect(checked.has("Help / Instructions")).toBe(true);
    expect(checked.has("Privacy")).toBe(true);

    const tools = page.locator(".workspace-beta-tools-menu");
    const toolsTrigger = tools.locator(":scope > summary");
    await toolsTrigger.hover();
    const goal = tools.getByRole("button", { name: "Learning Goals", exact: true });
    await goal.click();
    await toolsTrigger.hover();
    await expect(goal).toHaveClass(/is-selected/u);
    expect((await elementContrast(goal)).text).toBeGreaterThanOrEqual(4.5);
    await goal.hover();
    expect((await elementContrast(goal)).text).toBeGreaterThanOrEqual(4.5);
    await toolsTrigger.focus();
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
