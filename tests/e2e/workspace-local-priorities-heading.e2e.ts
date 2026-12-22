import { expect, test } from "@playwright/test";

for (const language of ["en", "el"]) {
  for (const width of [1917, 1440, 390]) {
    test(`Local priorities uses the shared panel heading typography (${language}, ${width}px)`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript((language) => {
        localStorage.setItem("studyapp.language.v1", language);
        localStorage.setItem("studyapp-workspace-theme", "dark");
      }, language);
      await page.goto("/#/workspace-beta");
      const source = page.locator("#workspace-sources-title");
      const tools = page.locator("#workspace-tools-title");
      const priorities = page.locator("#workspace-timeline-title");
      await expect(priorities).toHaveText(language === "en" ? "Priorities & Calendar" : "Προτεραιότητες και ημερολόγιο");
      await expect(priorities).toBeVisible();

      for (const property of ["font-family", "font-size", "font-weight", "line-height"]) {
        const expected = await source.evaluate((element, property) => getComputedStyle(element).getPropertyValue(property), property);
        await expect(tools).toHaveCSS(property, expected);
        await expect(priorities).toHaveCSS(property, expected);
      }

      if (width === 1917 && language === "en") {
        const lineCount = await priorities.evaluate((element) => {
          const range = document.createRange();
          range.selectNodeContents(element);
          return range.getClientRects().length;
        });
        expect(lineCount).toBe(1);
      }

      const calendar = page.getByRole("button", { name: language === "en" ? "Calendar" : "Ημερολόγιο", exact: true });
      await expect(calendar).toBeVisible();
      await calendar.press("Enter");
      const dialog = page.getByRole("dialog", { name: language === "en" ? "Calendar" : "Ημερολόγιο", exact: true });
      await expect(dialog).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
      await expect(calendar).toBeFocused();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width + 1);
    });
  }
}
