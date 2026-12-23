import { expect, test } from "@playwright/test";

const iconGroups = {
  material: ["document", "target", "list"],
  practice: ["cards", "repeat", "help", "chart"],
  utility: ["edit", "split"],
} as const;

const groupSizes = { material: 6, practice: 4, utility: 2 } as const;

const themes = {
  light: { material: "rgb(56, 103, 132)", practice: "rgb(40, 104, 93)", utility: "rgb(139, 100, 47)" },
  dark: { material: "rgb(154, 185, 209)", practice: "rgb(128, 183, 170)", utility: "rgb(211, 175, 121)" },
} as const;

for (const language of ["en", "el"]) {
  for (const width of [1440, 390]) {
    for (const theme of ["light", "dark"] as const) {
      test(`Local Tools icons have accessible scoped colors (${language}, ${width}px, ${theme})`, async ({ page }) => {
        await page.setViewportSize({ width, height: 900 });
        await page.addInitScript(({ language, theme }) => {
          localStorage.setItem("studyapp.language.v1", language);
          localStorage.setItem("studyapp-workspace-theme", theme);
        }, { language, theme });
        await page.goto("/#/workspace-beta");

        const tools = page.locator(".studyapp-right-tools");
        const icons = tools.locator(".workspace-beta-menu-icon");
        // Writer setup moved to the optional Plugins catalogue, not the right-hand Tools.
        await expect(icons).toHaveCount(12);
        await expect(tools.locator('.workspace-beta-menu-icon[data-icon="download"]')).toHaveCount(0);
        const pluginEntry = page.locator(".workspace-beta-dashboard-menu").getByRole("button", {
          name: language === "en" ? "Plugins" : "Πρόσθετα", exact: true, includeHidden: true,
        });
        await expect(pluginEntry).toHaveCount(1);
        await expect(pluginEntry.locator('.workspace-beta-menu-icon[data-icon="archive"]')).toHaveAttribute("aria-hidden", "true");
        for (const group of ["material", "practice", "utility"] as const) {
          const members = tools.locator(iconGroups[group].map((name) => `.workspace-beta-menu-icon[data-icon="${name}"]`).join(", "));
          await expect(members).toHaveCount(groupSizes[group]);
          for (const member of await members.all()) {
            await expect(member).toHaveAttribute("aria-hidden", "true");
            await expect(member).toHaveAttribute("focusable", "false");
            await expect(member).toHaveCSS("color", themes[theme][group]);
            await expect(member.locator("path")).toHaveCSS("stroke", themes[theme][group]);
          }
        }

        // Icon accents must contrast with the surrounding surface, never
        // change labels or replace accessible control names.
        const contrast = await icons.evaluateAll((elements) => {
          function luminance(color: string) {
            const channels = color.match(/[\d.]+/g)!.slice(0, 3).map((value) => Number(value) / 255)
              .map((value) => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
            return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
          }
          return elements.map((element) => {
            const owner = element.parentElement!;
            let surface: Element | null = owner;
            while (surface && getComputedStyle(surface).backgroundColor === "rgba(0, 0, 0, 0)") surface = surface.parentElement;
            const fg = luminance(getComputedStyle(element).color);
            const bg = luminance(getComputedStyle(surface ?? document.documentElement).backgroundColor);
            const label = owner.querySelector("span");
            return {
              ratio: (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05),
              labelUnchanged: !label || getComputedStyle(label).color === getComputedStyle(owner).color,
              distinctIcon: getComputedStyle(element).color !== getComputedStyle(owner).color,
            };
          });
        });
        expect(contrast.every(({ ratio, labelUnchanged, distinctIcon }) => ratio >= 3 && labelUnchanged && distinctIcon)).toBe(true);

        const name = language === "en" ? "Learning Goals" : "Στόχοι μάθησης";
        const goal = tools.getByRole("button", { name, exact: true });
        await goal.focus();
        await page.keyboard.press("Tab");
        await page.keyboard.press("Shift+Tab");
        await expect(goal).toBeFocused();
        await expect(goal).toHaveCSS("outline-style", "solid");
        await expect(goal.locator(".workspace-beta-menu-icon")).toHaveCSS("color", themes[theme].material);
        await goal.press("Enter");
        const dialog = page.getByRole("dialog", { name, exact: true });
        await expect(dialog).toBeVisible();
        await dialog.getByRole("button", { name: language === "en" ? "Close tool" : "Κλείσιμο εργαλείου" }).click();
        await expect(goal).toBeFocused();
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width + 1);
      });
    }
  }
}
