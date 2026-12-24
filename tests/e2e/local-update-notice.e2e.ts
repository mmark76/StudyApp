import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { webTest } from "./workspace-dashboard";

const latestApi = "https://api.github.com/repos/mmark76/StudyApp-Releases/releases/latest";
const newer = "v999.10.0";
function release(tag: string, extra: Record<string, unknown> = {}) {
  const name = `StudyApp-Local-Windows-Stable-${tag}.zip`;
  return { tag_name: tag, draft: false, prerelease: false,
    assets: [{ name, browser_download_url: `https://github.com/mmark76/StudyApp-Releases/releases/download/${tag}/${name}` },
      { name: `${name}.sha256`, browser_download_url: `https://github.com/mmark76/StudyApp-Releases/releases/download/${tag}/${name}.sha256` }], ...extra };
}

test.use({ serviceWorkers: "block" });

for (const [language, width] of [["en", 1440], ["el", 390]] as const) {
  test(`Local update notice is visible and opens Settings without installing (${language}, ${width})`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript((lang) => localStorage.setItem("studyapp.language.v1", lang), language);
    let outerChecks = 0;
    let installCalls = 0;
    await page.route(latestApi, route => {
      if (route.request().frame().name() !== "studyapp-workspace-info-modal") outerChecks += 1;
      return route.fulfill({ json: release(newer) });
    });
    await page.route("**/api/local-update/install", route => { installCalls += 1; return route.abort(); });
    await page.goto("/#/workspace-beta");
    const notice = page.getByRole("button", { name: `${language === "en" ? "Update available" : "Διαθέσιμη ενημέρωση"} · ${newer}` });
    await expect(notice).toBeVisible();
    expect(outerChecks).toBe(1);
    expect(installCalls).toBe(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width + 1);
    await notice.press("Enter");
    const frame = page.frameLocator('iframe[name="studyapp-workspace-info-modal"]');
    await expect(frame.getByRole("button", { name: `${language === "en" ? "Update" : "Ενημέρωση"} (${newer})` })).toBeVisible();
    expect(installCalls).toBe(0);
  });
}

for (const [label, metadata] of [
  ["older", release("v0.1.0")],
  ["preview", release(newer, { prerelease: true })],
  ["no checksum", release(newer, { assets: [release(newer).assets[0]] })],
  ["untrusted asset", release(newer, { assets: [{ name: `StudyApp-Local-Windows-Stable-${newer}.zip`, browser_download_url: "https://example.com/download.zip" }] })],
] as const) {
  test(`Local notice stays hidden for ${label} release metadata`, async ({ page }) => {
    await page.route(latestApi, route => route.fulfill({ json: metadata }));
    const response = page.waitForResponse(latestApi);
    await page.goto("/#/workspace-beta");
    await response;
    await expect(page.getByRole("button", { name: /Update available/ })).toHaveCount(0);
  });
}

test("An already open Local Workspace announces a later release on return", async ({ page }) => {
  const installed = `v${readFileSync("VERSION", "utf8").trim()}`;
  let current = release(installed);
  let checks = 0;
  await page.clock.setFixedTime(new Date("2026-01-01T10:00:00Z"));
  await page.route(latestApi, route => { checks += 1; return route.fulfill({ json: current }); });
  await page.goto("/#/workspace-beta");
  await expect(page.getByRole("link", { name: `Download for Windows ${installed}`, exact: true }))
    .toHaveAttribute("href", current.assets[0].browser_download_url);
  await expect(page.getByRole("button", { name: /Update available/ })).toHaveCount(0);
  expect(checks).toBe(1);
  current = release(newer);
  await page.clock.setFixedTime(new Date("2026-01-01T10:02:00Z"));
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(page.getByRole("button", { name: `Update available · ${newer}` })).toBeVisible();
  await expect(page.getByRole("link", { name: `Download for Windows ${newer}`, exact: true }))
    .toHaveAttribute("href", current.assets[0].browser_download_url);
  expect(checks).toBe(2);
});

webTest("Web Workspace never shows a Windows Local update notice", async ({ page }) => {
  await page.route(latestApi, route => route.fulfill({ json: release(newer) }));
  const response = page.waitForResponse(latestApi);
  await page.goto("/#/workspace-beta");
  await response;
  await expect(page.getByRole("button", { name: /Update available/ })).toHaveCount(0);
});


test("Local uses only the versioned update notice even if a PWA refresh is announced", async ({ page }) => {
  await page.route(latestApi, route => route.fulfill({ json: release(newer) }));
  await page.goto("/#/workspace-beta");
  const notice = page.getByRole("button", { name: `Update available · ${newer}` });
  await expect(notice).toBeVisible();
  await page.evaluate(() => window.__STUDYAPP_E2E_PWA_UPDATE__?.show("success"));
  await expect(page.locator(".pwa-update-toast")).toHaveCount(0);
  await expect(notice).toBeVisible();
});
