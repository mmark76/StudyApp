import { expect, test } from "@playwright/test";

for (const [language, viewport] of [
  ["en", { width: 1917, height: 1077 }],
  ["en", { width: 390, height: 844 }],
  ["el", { width: 320, height: 720 }],
] as const) {
  test(`Sources guide is compact and honest (${language}, ${viewport.width}px)`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.addInitScript(lang => localStorage.setItem("studyapp.language.v1", lang), language);
    await page.route("https://api.github.com/**", route => route.abort());
    const posts: string[] = [];
    await page.route("**/api/**", route => {
      const path = new URL(route.request().url()).pathname;
      if (path === "/api/chatgpt-plan/connection") return route.fulfill({ json: { connected: false, connectionState: "disconnected", planUsageAuthorized: false, scope: "current-windows-user" } });
      if (path === "/api/study-import/capability") return route.fulfill({json:{supported:false,saved:false}});
      if (path.endsWith("/models")) return route.fulfill({ json: { models: [], webReady: false } });
      if (path.endsWith("/status") || path === "/api/local-session") return route.fulfill({ json: { configured: false } });
      if (route.request().method() === "POST") posts.push(path);
      return route.fulfill({ json: {} });
    });
    await page.goto("/#/workspace-beta");
    const panel = page.locator(".workspace-beta-phase-sources");
    const title = language === "en" ? "What material can I import?" : "Τι υλικό μπορώ να εισαγάγω?";
    const opener = panel.getByRole("button", { name: title, exact: true });
    const dialog = page.getByRole("dialog", { name: title, exact: true });
    await expect(opener).toBeVisible();
    await expect(dialog).toHaveCount(0);
    const imports = panel.locator(".studyapp-left-tools");
    await expect(imports.getByRole("button")).toHaveCount(3);
    await opener.focus();
    await opener.press("Enter");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("listitem")).toHaveCount(7);
    await expect(dialog.getByText("PDF, DOCX, PPTX, TXT, MD.", {exact: false})).toBeVisible();
    await expect(dialog.getByText(language === "en" ? /direct audio and video analysis is not supported yet/ : /η άμεση ανάλυση ήχου και βίντεο δεν υποστηρίζεται ακόμη/)).toBeVisible();
    const close = dialog.getByRole("button", { name: language === "en" ? "Close" : "Κλείσιμο", exact: true });
    await expect(close).toBeFocused();
    const bounds = await dialog.boundingBox();
    expect(bounds!.width).toBeLessThanOrEqual(Math.min(432, viewport.width - 8) + 1);
    expect(bounds!.height).toBeLessThanOrEqual(viewport.height * .82 + 1);
    await page.keyboard.press("Tab");
    await expect(close).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(opener).toBeFocused();
    await opener.click();
    await close.click();
    await expect(opener).toBeFocused();
    await expect(imports.getByRole("button")).toHaveCount(3);
    expect(posts).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width + 1);
  });
}
