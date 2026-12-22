import { expect, test } from "@playwright/test";

const latestApi = "https://api.github.com/repos/mmark76/StudyApp/releases/latest";
const releaseIndex = "https://github.com/mmark76/StudyApp/releases";
const tag = "v1.7.99";
const assetName = `StudyApp-Local-Windows-Stable-${tag}.zip`;
const downloadUrl = `${releaseIndex}/download/${tag}/${assetName}`;
const verified = {
  tag_name: tag, draft: false, prerelease: false,
  assets: [{ name: assetName, browser_download_url: downloadUrl }],
};

test.use({ serviceWorkers: "block" });

for (const language of ["en", "el"] as const) {
  for (const width of [1440, 320]) {
    test(`Local AI and verified Windows version remain accessible (${language}, ${width}px)`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript((language) => localStorage.setItem("studyapp.language.v1", language), language);
      await page.route(latestApi, (route) => route.fulfill({ json: verified }));
      await page.route("**/api/chatgpt-plan/connection", (route) => route.fulfill({ json: {
        connected: false, connectionState: "disconnected", planUsageAuthorized: false, scope: "current-windows-user",
      } }));
      await page.goto("/#/workspace-beta");

      const header = page.locator(".workspace-beta-header");
      const label = language === "en" ? "Local AI" : "Τοπικό AI";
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
      await expect(server).toBeFocused();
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
