import { test as localTest, expect } from "@playwright/test";
import { webTest, openAiOptions } from "./workspace-dashboard";

for (const [edition, test] of [["local", localTest], ["web", webTest]] as const) {
  for (const language of ["en", "el"] as const) {
    for (const width of [1440, 390]) {
      test(`AI options compare fifteen AI options by connection type: ${edition} ${language} ${width}`, async ({ page }) => {
        await page.setViewportSize({ width, height: 900 });
        await page.addInitScript(({ language, width }) => {
          localStorage.setItem("studyapp.language.v1", language);
          localStorage.setItem("studyapp-workspace-theme", width === 390 ? "light" : "dark");
        }, { language, width });
        if (edition === "local") await page.route("**/api/chatgpt-plan/connection", route => route.fulfill({ json: { connected: false, connectionState: "disconnected", planUsageAuthorized: false, scope: "current-windows-user" } }));
        await page.goto("/#/workspace-beta");
        await openAiOptions(page);
        if (edition === "web") {
          await page.getByRole("button", { name: language === "en" ? "Compare AI options" : "Σύγκριση επιλογών AI", exact: true }).click();
        }
        const frame = page.frameLocator('iframe[name="studyapp-workspace-info-modal"]');
        const table = frame.getByRole("table", { name: language === "en" ? "Comparison of StudyApp AI options" : "Σύγκριση επιλογών AI του StudyApp" });
        await expect(table).toBeVisible();
        await expect(table.getByRole("columnheader")).toHaveCount(7);
        await expect(table.locator('th[scope="colgroup"][colspan="3"]')).toHaveText("Cloud AI (13)");
        await expect(table.locator('th[scope="colgroup"][colspan="1"]')).toHaveText("Local AI (2)");
        await expect(table.locator(".studyapp-feature-beta")).toHaveCount(1);
        for (const provider of ["Custom GPT / Plugin", "Sign in with ChatGPT", "Ollama", "LM Studio"]) {
          await expect(table.getByRole("columnheader", { name: new RegExp(provider.replace("/", "\\/"), "u") })).toBeVisible();
        }
        await expect(table.getByRole("columnheader", { name: /Ollama \/ LM Studio/u })).toHaveCount(1);
        await expect(table.getByRole("row").nth(2).getByRole("cell")).toHaveCount(4);
        const directProviders = frame.getByRole("region", { name: language === "en" ? "Cloud API connections (11)" : "Συνδέσεις cloud API (11)" });
        await expect(directProviders.getByRole("listitem")).toHaveCount(11);
        await expect(directProviders.locator(".studyapp-feature-beta")).toHaveCount(11);
        await expect(directProviders.locator('[data-cost-kind="region-dependent"]')).toHaveCount(1);
        await expect(directProviders.locator('[data-cost-kind="free-tier"]')).toHaveCount(0);
        await expect(directProviders.getByRole("link", { name: language === "en" ? "Provider terms" : "Όροι παρόχου" })).toHaveAttribute("href", "https://aistudio.google.com/docs/terms#use-restrictions");
        await expect(directProviders.locator('[data-cost-kind="initial-quota"]')).toHaveCount(1);
        await expect(directProviders.locator('[data-cost-kind="usage-charges"]')).toHaveCount(9);
        for (const provider of ["OpenAI API", "Claude API", "Gemini API", "Grok API", "DeepSeek API", "Qwen API", "Kimi API", "Mistral API", "MiniMax API", "GLM API", "RunPod API"]) {
          await expect(directProviders.getByText(provider, { exact: false }).first()).toBeVisible();
        }
        await expect(table.getByText(language === "en" ? "Coming soon" : "Σύντομα", { exact: true })).toHaveCount(0);
        await expect(table.getByText(language === "en" ? "Windows Local only" : "Μόνο Windows Local", { exact: true })).toHaveCount(edition === "web" ? 2 : 0);
        await expect(table.getByText(language === "en" ? "StudyApp Local only" : "Μόνο StudyApp Local", { exact: true })).toHaveCount(edition === "web" ? 1 : 0);
        await expect(table.getByText(language === "en" ? /not the original PDF/u : /όχι το πρωτότυπο PDF/u).first()).toBeVisible();
        await expect(table.getByText(language === "en" ? /billed separately from ChatGPT Plus/u : /χωριστά από το ChatGPT Plus/u)).toBeVisible();
        const scroller = frame.getByRole("region", { name: language === "en" ? "Scrollable comparison table" : "Πίνακας σύγκρισης με κύλιση" });
        const before = await scroller.evaluate(el => ({ client: el.clientWidth, scroll: el.scrollWidth, viewport: el.ownerDocument.documentElement.clientWidth, document: el.ownerDocument.documentElement.scrollWidth }));
        expect(before.document).toBeLessThanOrEqual(before.viewport + 1);
        if (width === 390) {
          expect(before.scroll).toBeGreaterThan(before.client);
          await scroller.focus();
          await expect(scroller).toBeFocused();
          await scroller.evaluate(el => { el.scrollLeft = el.scrollWidth; });
          expect(await scroller.evaluate(el => el.scrollLeft)).toBeGreaterThan(0);
        }
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width + 1);
        await page.getByRole("button", { name: language === "en" ? "Close" : "Κλείσιμο", exact: true }).click();
        await expect(page.locator(".workspace-beta-info-modal")).toHaveCount(0);
      });
    }
  }
}
