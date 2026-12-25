import { expect, test } from "@playwright/test";

for (const [theme, language, width] of [["light", "en", 1917], ["dark", "en", 1917], ["dark", "el", 390]] as const) {
  test(`Import controls retain legibility and compact source colors (${theme}, ${language}, ${width})`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(({theme, language}) => {
      localStorage.setItem("studyapp-workspace-theme", theme);
      localStorage.setItem("studyapp.language.v1", language);
    }, {theme, language});
    await page.route("https://api.github.com/**", route => route.abort());
    await page.route("**/api/chatgpt-plan/connection", route => route.fulfill({ json: { connected: false, connectionState: "disconnected", planUsageAuthorized: false, scope: "current-windows-user" } }));
    await page.route("**/api/local-model/*/models", route => route.fulfill({ json: { models: [], webReady: false } }));
    await page.goto("/#/workspace-beta");
    const buttons = page.locator(".studyapp-talk-sources > .studyapp-import-button");
    await expect(buttons).toHaveCount(3);
    const expected = [["device", "rgb(220, 232, 243)"], ["cloud", "rgb(220, 235, 225)"], ["moodle", "rgb(243, 227, 209)"]];
    for (let i=0; i<3; i++) {
      const button = buttons.nth(i);
      await expect(button).toHaveAttribute("data-import-source", expected[i][0]);
      await expect(button).toHaveCSS("background-color", expected[i][1]);
      const bounds = await button.boundingBox();
      expect(bounds!.height).toBeGreaterThanOrEqual(width > 600 ? 24 : 44);
      if (width > 600) expect(bounds!.height).toBeLessThanOrEqual(30);
      await button.focus();
      await expect(button).toBeFocused();
    }
    await page.locator(".studyapp-left-tools input[type=file]").setInputFiles({name:"notes.txt",mimeType:"text/plain",buffer:Buffer.from("Sample notes")});
    await expect(page.locator(".studyapp-talk-sources > .button:not(.studyapp-import-button)")).toHaveCount(1);
    await expect(page.locator(".studyapp-talk-sources > .button:not(.studyapp-import-button)")).not.toHaveCSS("background-color", expected[0][1]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width + 1);
  });
}
