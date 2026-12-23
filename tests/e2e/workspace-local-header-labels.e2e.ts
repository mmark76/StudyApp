import { expect, test } from "@playwright/test";
import { openConnections } from "./workspace-dashboard";

const latestApi = "https://api.github.com/repos/mmark76/StudyApp-Releases/releases/latest";
const releaseIndex = "https://github.com/mmark76/StudyApp-Releases/releases";
const tag = "v1.7.99";
const assetName = `StudyApp-Local-Windows-Stable-${tag}.zip`;
const downloadUrl = `${releaseIndex}/download/${tag}/${assetName}`;
const verified = {
  tag_name: tag, draft: false, prerelease: false,
  assets: [{ name: assetName, browser_download_url: downloadUrl }],
};

test.use({ serviceWorkers: "block" });

for (const language of ["en", "el"] as const) {
  for (const width of [1917, 390, 320]) {
    test(`Local Server and verified Windows version remain accessible (${language}, ${width}px)`, async ({ page }) => {
      await page.setViewportSize({ width, height: width === 1917 ? 1077 : 900 });
      await page.addInitScript((language) => localStorage.setItem("studyapp.language.v1", language), language);
      await page.route(latestApi, (route) => route.fulfill({ json: verified }));
      await page.route("**/api/chatgpt-plan/connection", (route) => route.fulfill({ json: {
        connected: false, connectionState: "disconnected", planUsageAuthorized: false, scope: "current-windows-user",
      } }));
      await page.route("**/api/local-model/ollama/models", (route) => route.fulfill({ json: { models: ["local-model"], webReady: false } }));
      await page.route("**/api/local-model/lm-studio/models", (route) => route.fulfill({ json: { models: [], webReady: false } }));
      await page.goto("/#/workspace-beta");

      const header = page.locator(".workspace-beta-header");
      const connections = header.locator(".studyapp-connections-trigger");
      await expect(connections).toHaveAttribute("aria-expanded", "false");
      await openConnections(page);
      const label = language === "en" ? "Local Server" : "Τοπικός Server";
      const on = language === "en" ? "On" : "Ενεργός";
      const server = header.getByRole("button", { name: `${label} · ${on}`, exact: true });
      const download = header.getByRole("link", { name: `${language === "en" ? "Download for Windows" : "Λήψη για Windows"} ${tag}`, exact: true });
      const api = header.getByRole("button", { name: `AI / API · ${language === "en" ? "Coming soon" : "Σύντομα"}`, exact: true });
      await expect(api).toBeDisabled();
      await expect(api).toBeInViewport();
      await expect(api.locator(".studyapp-header-state")).toBeVisible();
      await expect(api).not.toHaveAttribute("aria-expanded", /.+/);
      await expect(api).not.toHaveAttribute("aria-controls", /.+/);
      await expect(api.locator(".studyapp-header-dot")).toHaveAttribute("data-tone", "neutral");
      const signIn = language === "en" ? "Sign in with ChatGPT · Disconnected" : "Σύνδεση με ChatGPT · Αποσυνδεδεμένο";
      await expect(header.getByRole("button", { name: signIn, exact: true })).toBeInViewport();
      await expect(server).toBeInViewport();
      const ollama = header.getByRole("button", { name: language === "en" ? "Ollama · Available" : "Ollama · Διαθέσιμο", exact: true });
      const lmStudio = header.getByRole("button", { name: language === "en" ? "LM Studio · No models" : "LM Studio · Χωρίς μοντέλα", exact: true });
      await expect(ollama).toBeInViewport();
      await expect(lmStudio).toBeInViewport();
      await expect(ollama.locator(".studyapp-header-state")).toBeVisible();
      await lmStudio.click();
      const modelStatus = header.getByRole("region", { name: "LM Studio", exact: true });
      await expect(modelStatus).toBeInViewport();
      const bounds = await modelStatus.boundingBox();
      expect(bounds!.x).toBeGreaterThanOrEqual(0);
      expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width);
      await page.keyboard.press("Escape");
      await expect(connections).toHaveAttribute("aria-expanded", "false");
      await expect(connections).toBeFocused();
      await openConnections(page);
      await expect(server.locator("strong")).toHaveText(label);
      await expect(server.locator(".studyapp-header-state")).toHaveText(on);
      await expect(download).toBeInViewport();
      await expect(download).toHaveAttribute("href", downloadUrl);
      await expect(download).toHaveAttribute("rel", "noopener noreferrer");

      await server.press("Enter");
      const disclosure = header.getByRole("region", { name: label, exact: true });
      await expect(disclosure.getByText(language === "en" ? "Local server" : "Τοπικός server", { exact: true })).toBeVisible();
      await expect(disclosure.getByRole("button", { name: language === "en" ? "Stop server" : "Διακοπή server", exact: true })).toBeEnabled();
      await page.keyboard.press("Escape");
      await expect(disclosure).toBeHidden();
      await expect(connections).toBeFocused();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width + 1);
    });
  }
}

for (const invalid of ["unavailable", "draft", "prerelease", "wrong asset"] as const) {
  test(`No stale version is advertised when refreshed release metadata is ${invalid}`, async ({ page }) => {
    let checked = false;
    await page.clock.setFixedTime(new Date("2026-01-01T10:00:00Z"));
    await page.route(latestApi, (route) => {
      if (!checked) return route.fulfill({ json: verified });
      if (invalid === "unavailable") return route.fulfill({ status: 503 });
      if (invalid === "draft") return route.fulfill({ json: { ...verified, draft: true } });
      if (invalid === "prerelease") return route.fulfill({ json: { ...verified, prerelease: true } });
      return route.fulfill({ json: { ...verified, assets: [{ name: assetName, browser_download_url: "https://example.com/false.zip" }] } });
    });
    await page.goto("/#/workspace-beta");
    const header = page.locator(".workspace-beta-header");
    const versioned = header.getByRole("link", { name: `Download for Windows ${tag}`, exact: true });
    await expect(versioned).toHaveAttribute("href", downloadUrl);
    checked = true;
    await page.clock.setFixedTime(new Date("2026-01-01T10:02:00Z"));
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await expect(header.getByRole("link", { name: "Download for Windows", exact: true })).toHaveAttribute("href", releaseIndex);
    await expect(versioned).toHaveCount(0);
  });
}

test("Local status row leaves dashboard controls operable when it wraps", async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 850 });
  await page.route(latestApi, (route) => route.fulfill({ json: verified }));
  await page.route("**/api/chatgpt-plan/connection", (route) => route.fulfill({ json: {
    connected: false, connectionState: "disconnected", planUsageAuthorized: false, scope: "current-windows-user",
  } }));
  await page.route("**/api/local-model/ollama/models", (route) => route.fulfill({ json: { models: ["local-model"], webReady: false } }));
  await page.route("**/api/local-model/lm-studio/models", (route) => route.fulfill({ status: 503, json: { error: "runner unavailable" } }));
  await page.goto("/#/workspace-beta");
  await openConnections(page);
  await expect(page.getByRole("button", { name: "Ollama · Available", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "LM Studio · Unavailable", exact: true })).toBeVisible();
  const menu = page.locator(".workspace-beta-dashboard-menu");
  const trigger = menu.locator(":scope > summary");
  await trigger.click();
  const dropdown = menu.locator(".workspace-beta-info-popover");
  await expect(dropdown).toBeVisible();
  const box = await dropdown.boundingBox();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(1000);
  await dropdown.getByRole("button", { name: "GR", exact: true }).click();
  await trigger.press("Escape");
  await page.getByRole("button", { name: "Επιλογές AI", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Σύγκριση επιλογών AI", exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(1000);
});
