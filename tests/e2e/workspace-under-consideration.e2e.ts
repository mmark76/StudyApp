import { expect, test } from "@playwright/test";

const labels = {
  en: ["Notation and Formula Sheet", "Video Lessons", "Exercises", "Practice Exams"],
  el: ["Συμβολισμοί και Τυπολόγιο", "Βιντεομαθήματα", "Ασκήσεις", "Προσομοιώσεις εξετάσεων"],
};

for (const [language, viewport] of [
  ["en", { width: 1917, height: 1077 }],
  ["en", { width: 390, height: 844 }],
  ["el", { width: 1917, height: 1077 }],
  ["el", { width: 390, height: 844 }],
] as const) {
  test(`Under consideration is a compact read-only dialog in the actual Tools panel (${language}, ${viewport.width}px)`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.addInitScript(lang => localStorage.setItem("studyapp.language.v1", lang), language);
    const unexpected: string[] = [];
    let startupCapabilityChecks = 0;
    await page.route("https://api.github.com/**", route => route.abort());
    await page.route("**/api/**", route => {
      const path = new URL(route.request().url()).pathname;
      if (path === "/api/chatgpt-plan/connection") return route.fulfill({ json: {
        connected: false, connectionState: "disconnected", planUsageAuthorized: false, scope: "current-windows-user",
      } });
      if (path.endsWith("/models")) return route.fulfill({ json: { models: ["fixture"], webReady: false } });
      if (path.endsWith("/status") || path === "/api/local-session") return route.fulfill({ json: { configured: false } });
      // The authorized local startup capability check is read-only and carries no credentials.
      if (path === "/api/study-import/capability") {
        expect(route.request().method()).toBe("POST");
        expect(route.request().postDataJSON()).toEqual({ confirmed: true });
        startupCapabilityChecks++;
        return route.fulfill({ json: { supported: false, saved: false } });
      }
      if (route.request().method() === "POST") unexpected.push(path);
      return route.fulfill({ json: {} });
    });
    await page.goto("/#/workspace-beta");
    await expect.poll(() => startupCapabilityChecks).toBe(1);
    const tools = page.locator(".studyapp-right-tools");
    const groupLabels = language === "en"
      ? ["Source & PDF Tools", "Study & Understanding", "Practice & Progress", "Writing"]
      : ["Εργαλεία πηγών και PDF", "Μελέτη και κατανόηση", "Εξάσκηση και πρόοδος", "Συγγραφή"];
    const rowLabels = language === "en"
      ? [groupLabels[0], "Search selected PDFs", "Split PDF Tool", groupLabels[1], "Learning Goals", "Key Points", "Important Terms", "Summary of Uploaded Material", "Study Roadmaps", groupLabels[2], "Flashcards", "Review", "Quiz", "Progress", groupLabels[3], "Writer & Translator"]
      : [groupLabels[0], "Αναζήτηση σε επιλεγμένα PDF", "Εργαλείο χωρισμού PDF", groupLabels[1], "Στόχοι μάθησης", "Βασικά σημεία", "Σημαντικοί όροι", "Περίληψη ανεβασμένου υλικού", "Χάρτες μελέτης", groupLabels[2], "Κάρτες", "Επανάληψη", "Κουίζ", "Πρόοδος", groupLabels[3], "Writer & Translator"];
    await expect(tools.locator(".workspace-beta-grouped-tools > h4, .workspace-beta-grouped-tools > button")).toHaveText(rowLabels);
    const groupBounds = await tools.locator(".workspace-beta-tool-group-heading").evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().top));
    expect(groupBounds).toHaveLength(4);
    expect(groupBounds.every((top, index) => index === 0 || top > groupBounds[index - 1])).toBe(true);

    const title = language === "en" ? "Under consideration" : "Υπό εξέταση";
    const opener = tools.getByRole("button", { name: title, exact: true });
    const candidateDialog = tools.locator("dialog.studyapp-under-consideration-dialog");
    const dialog = page.getByRole("dialog", { name: title, exact: true });
    const close = dialog.getByRole("button", { name: language === "en" ? "Close" : "Κλείσιμο", exact: true });
    await expect(opener).toBeVisible();
    await expect(opener).toHaveAttribute("aria-haspopup", "dialog");
    await expect(candidateDialog).toBeHidden();
    await expect(tools.locator(".studyapp-under-consideration > ul")).toHaveCount(0);
    const permanentHeight = await tools.locator(".studyapp-under-consideration").evaluate(el => el.getBoundingClientRect().height);
    await opener.focus();
    await opener.press("Enter");
    await expect(dialog).toBeVisible();
    expect(await tools.locator(".studyapp-under-consideration").evaluate(el => el.getBoundingClientRect().height)).toBe(permanentHeight);
    await expect(close).toBeFocused();
    await expect(dialog.getByRole("listitem")).toHaveText(labels[language]);
    await expect(dialog.getByRole("button")).toHaveCount(1);
    await expect(dialog.getByRole("list").locator("a, button, input, select, textarea, [tabindex], [role=button], [role=link], [contenteditable]")).toHaveCount(0);
    await page.keyboard.press("Tab");
    await expect(close).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(close).toBeFocused();
    const popup = await dialog.boundingBox();
    expect(popup).not.toBeNull();
    expect(popup!.width).toBeLessThanOrEqual(Math.min(432, viewport.width - 8) + 1);
    expect(popup!.height).toBeLessThanOrEqual(viewport.height * .82 + 1);
    const url = page.url();
    // Clicking text labels never opens another tool or changes route.
    for (const label of labels[language]) {
      await dialog.getByText(label, { exact: true }).click();
      await expect(page.getByRole("dialog")).toHaveCount(1);
      expect(page.url()).toBe(url);
    }
    await page.keyboard.press("Escape");
    await expect(candidateDialog).toBeHidden();
    await expect(opener).toBeFocused();
    await opener.press("Space");
    await expect(dialog).toBeVisible();
    await close.click();
    await expect(candidateDialog).toBeHidden();
    await expect(opener).toBeFocused();
    await opener.click();
    await expect(dialog).toBeVisible();
    // Click outside the modal (but inside the viewport).
    await page.mouse.click(2, 2);
    await expect(candidateDialog).toBeHidden();
    await expect(opener).toBeFocused();
    expect(startupCapabilityChecks).toBe(1);
    expect(unexpected).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width + 1);
    expect(await tools.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    // Existing learning tools continue to operate through their normal chooser.
    const active = tools.getByRole("button", { name: language === "en" ? "Learning Goals" : "Στόχοι μάθησης", exact: true });
    await active.click();
    const activeDialog = page.getByRole("dialog", { name: language === "en" ? "Learning Goals" : "Στόχοι μάθησης", exact: true });
    await activeDialog.getByRole("button", { name: language === "en" ? "Manual" : "Χειροκίνητα", exact: true }).click();
    await expect(activeDialog.locator("iframe")).toHaveAttribute("src", "/#/core-knowledge?view=goals");
    await activeDialog.getByRole("button", { name: language === "en" ? "Close tool" : "Κλείσιμο εργαλείου" }).click();
    await expect(candidateDialog).toBeHidden();
    await opener.click();
    await expect(dialog.getByRole("listitem")).toHaveText(labels[language]);
    await close.click();
    await expect(candidateDialog).toBeHidden();
    await expect(active).toBeVisible();
  });
}
