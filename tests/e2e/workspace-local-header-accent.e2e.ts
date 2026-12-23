import { expect, test } from "@playwright/test";

test.use({ serviceWorkers: "block" });

// A valid synthetic stable release keeps this visual test independent of live GitHub.
const tag = "v1.7.3";
const assetName = `StudyApp-Local-Windows-Stable-${tag}.zip`;
const downloadUrl = `https://github.com/mmark76/StudyApp-Releases/releases/download/${tag}/${assetName}`;

function rgbChannels(color: string): number[] {
  return color.match(/[\d.]+/gu)!.slice(0, 3).map(Number);
}

function luminance(color: string): number {
  const [red, green, blue] = rgbChannels(color).map((value) => {
    const channel = value / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function contrast(first: string, second: string): number {
  const a = luminance(first), b = luminance(second);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

for (const theme of ["light", "dark"] as const) {
  for (const language of ["en", "el"] as const) {
    test(`Local header uses a readable warm accent for both actions: ${theme}, ${language}`, async ({ page }) => {
      const width = language === "en" ? 1440 : 390;
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript(({ theme, language }) => {
        localStorage.setItem("studyapp-workspace-theme", theme);
        localStorage.setItem("studyapp.language.v1", language);
      }, { theme, language });
      await page.route("https://api.github.com/repos/mmark76/StudyApp-Releases/releases/latest", (route) => route.fulfill({ json: {
        tag_name: tag, draft: false, prerelease: false,
        assets: [{ name: assetName, browser_download_url: downloadUrl }],
      } }));
      await page.goto("/#/workspace-beta");
      const header = page.locator(".workspace-beta-header");
      const options = header.getByRole("button", { name: language === "en" ? "AI options" : "Επιλογές AI", exact: true });
      const download = header.getByRole("link", { name: `${language === "en" ? "Download for Windows" : "Λήψη για Windows"} ${tag}`, exact: true });
      await expect(download).toHaveAttribute("href", downloadUrl);
      const headerBackground = await header.evaluate((element) => getComputedStyle(element).backgroundColor);
      let accent = "";
      for (const action of [options, download]) {
        await expect(action).toBeVisible();
        const styles = () => action.evaluate((element) => {
          const css = getComputedStyle(element);
          return { color: css.color, background: css.backgroundColor, outline: css.outlineColor,
            outlineStyle: css.outlineStyle, outlineWidth: parseFloat(css.outlineWidth) };
        });
        const idle = await styles();
        const [red, green, blue] = rgbChannels(idle.background);
        expect(red).toBeGreaterThan(green);
        expect(green).toBeGreaterThan(blue);
        expect(contrast(idle.color, idle.background)).toBeGreaterThanOrEqual(4.5);
        if (accent) expect(idle.background).toBe(accent);
        accent = idle.background;
        await action.hover();
        const hover = await styles();
        expect(hover.background).not.toBe(idle.background);
        expect(contrast(hover.color, hover.background)).toBeGreaterThanOrEqual(4.5);
        await page.mouse.move(0, 0);
        await page.keyboard.press("Tab");
        await action.focus();
        const focused = await styles();
        expect(focused.outlineStyle).toBe("solid");
        expect(focused.outlineWidth).toBeGreaterThanOrEqual(2);
        expect(contrast(focused.outline, headerBackground)).toBeGreaterThanOrEqual(3);
      }
      await expect(download).toHaveAttribute("href", downloadUrl);
      await options.click();
      await expect(page.getByRole("dialog", { name: language === "en" ? "Compare AI options" : "Σύγκριση επιλογών AI", exact: true })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width + 1);
    });
  }
}
