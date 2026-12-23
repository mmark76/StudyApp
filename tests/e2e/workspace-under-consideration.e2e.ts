import { expect, test } from "@playwright/test";

const labels = {
  en: ["Notation and Formula Sheet", "Video Lessons", "Worked Exercises", "Short Exercises", "My Submissions", "Practice Exams", "Related Theory Hints", "Review Mistakes"],
  el: ["Συμβολισμοί και Τυπολόγιο", "Βιντεομαθήματα", "Λυμένες ασκήσεις", "Σύντομες ασκήσεις", "Οι υποβολές μου", "Προσομοιώσεις εξετάσεων", "Υποδείξεις σχετικής θεωρίας", "Επανάληψη λαθών"],
};

for (const [language, viewport] of [
  ["en", { width: 1917, height: 1077 }],
  ["el", { width: 390, height: 844 }],
] as const) {
  test(`Under consideration titles are inert in the actual right Tools panel (${language}, ${viewport.width}px)`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.addInitScript(lang => localStorage.setItem("studyapp.language.v1", lang), language);
    const unexpected: string[] = [];
    await page.route("https://api.github.com/**", route => route.abort());
    await page.route("**/api/**", route => {
      const path = new URL(route.request().url()).pathname;
      if (path === "/api/chatgpt-plan/connection") return route.fulfill({ json: {
        connected: false, connectionState: "disconnected", planUsageAuthorized: false, scope: "current-windows-user",
      } });
      if (path.endsWith("/models")) return route.fulfill({ json: { models: ["fixture"], webReady: false } });
      if (path.endsWith("/status") || path === "/api/local-session") return route.fulfill({ json: { configured: false } });
      if (route.request().method() === "POST") unexpected.push(path);
      return route.fulfill({ json: {} });
    });
    await page.goto("/#/workspace-beta");
    const tools = page.locator(".studyapp-right-tools");
    const title = language === "en" ? "Under consideration" : "Υπό εξέταση";
    const candidates = tools.locator("details.studyapp-under-consideration");
    const disclosure = candidates.locator("summary");
    await expect(disclosure).toHaveText(title);
    await expect(disclosure).toBeVisible();
    await expect(candidates.locator("ul")).toBeHidden();
    await expect(candidates).not.toHaveAttribute("open", "");
    await disclosure.focus();
    await disclosure.press("Enter");
    await expect(candidates.locator("ul")).toBeVisible();
    await expect(candidates.getByRole("listitem")).toHaveText(labels[language]);
    await expect(candidates.locator("a, button, input, select, textarea, [tabindex], [role=button], [role=link], [contenteditable]")).toHaveCount(0);
    const url = page.url();
    // Clicking text labels never opens a tool or changes route.
    for (const label of labels[language]) {
      await candidates.getByText(label, { exact: true }).click();
      await expect(page.getByRole("dialog")).toHaveCount(0);
      expect(page.url()).toBe(url);
    }
    expect(unexpected).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width + 1);
    expect(await tools.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    // Existing learning tools continue to operate through their normal chooser.
    const active = tools.getByRole("button", { name: language === "en" ? "Learning Goals" : "Στόχοι μάθησης", exact: true });
    await active.click();
    const dialog = page.getByRole("dialog", { name: language === "en" ? "Learning Goals" : "Στόχοι μάθησης", exact: true });
    await dialog.getByRole("button", { name: language === "en" ? "Manual" : "Χειροκίνητα", exact: true }).click();
    await expect(dialog.locator("iframe")).toHaveAttribute("src", "/#/core-knowledge?view=goals");
    await dialog.getByRole("button", { name: language === "en" ? "Close tool" : "Κλείσιμο εργαλείου" }).click();
    await expect(candidates.getByRole("listitem")).toHaveText(labels[language]);
    await disclosure.click();
    await expect(candidates.locator("ul")).toBeHidden();
    await disclosure.click();
    await expect(candidates.locator("ul")).toBeVisible();
    await disclosure.focus();
    await disclosure.press("Space");
    await expect(candidates.locator("ul")).toBeHidden();
    await expect(active).toBeVisible();
  });
}
