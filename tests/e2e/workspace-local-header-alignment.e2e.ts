import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";

const latestApi = "https://api.github.com/repos/mmark76/StudyApp-Releases/releases/latest";

for (const [width, language, hasUpdate] of [[1440, "en", false], [1920, "el", true]] as const) {
  test(`Local header actions are grouped at the right (${width}, ${language}, update=${hasUpdate})`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(lang => localStorage.setItem("studyapp.language.v1", lang), language);
    const tag = hasUpdate ? "v999.10.0" : `v${readFileSync("VERSION", "utf8").trim()}`;
    const name = `StudyApp-Local-Windows-Stable-${tag}.zip`;
    const url = `https://github.com/mmark76/StudyApp-Releases/releases/download/${tag}/${name}`;
    await page.route(latestApi, route => route.fulfill({ json: { tag_name: tag, draft: false, prerelease: false,
      assets: [{ name, browser_download_url: url }, { name: name + ".sha256", browser_download_url: url + ".sha256" }] } }));
    await page.goto("/#/workspace-beta");
    const header = page.locator(".workspace-beta-header");
    await expect(header.locator("a.workspace-beta-windows-download")).toBeVisible();
    await expect(header.locator(".workspace-beta-update-notice")).toHaveCount(hasUpdate ? 1 : 0);
    const { brand, items, right } = await header.evaluate(el => {
      const box = (selector: string) => {
        const node = el.querySelector(selector);
        if (!node) throw new Error("Missing header control: " + selector);
        const { left, right, top, bottom } = node.getBoundingClientRect();
        return { left, right, top, bottom };
      };
      return { brand: box(".workspace-beta-dashboard-brand"),
        items: [...(el.querySelector(".workspace-beta-update-notice") ? [box(".workspace-beta-update-notice")] : []),
          box(".studyapp-header-services"), box(".workspace-beta-header-ai-options"), box(".workspace-beta-header-plugins"),
          box(".workspace-beta-windows-download"), box(".workspace-beta-dashboard-menu")],
        right: el.getBoundingClientRect().right };
    });
    expect(items[0].left - brand.right).toBeGreaterThan(40);
    expect(right - items.at(-1)!.right).toBeLessThan(32);
    for (let i = 1; i < items.length; i++) {
      expect(items[i].left - items[i-1].right).toBeGreaterThanOrEqual(-1);
      expect(items[i].left - items[i-1].right).toBeLessThan(24);
      expect(items[i].top).toBeLessThan(items[i-1].bottom);
    }
    await header.locator(".studyapp-connections-trigger").click();
    await expect(header.locator(".studyapp-connections-panel")).toBeVisible();
    await expect(header.locator(".studyapp-connections-panel")).toBeInViewport();
  });
}

test("Local header retains narrow-screen wrapping and no horizontal overflow", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route(latestApi, route => route.fulfill({ json: {} }));
  await page.goto("/#/workspace-beta");
  const header = page.locator(".workspace-beta-header");
  for (const selector of [".studyapp-connections-trigger", ".workspace-beta-header-ai-options", ".workspace-beta-header-plugins", ".workspace-beta-windows-download", ".workspace-beta-dashboard-menu"]) {
    await expect(header.locator(selector)).toBeInViewport();
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});
