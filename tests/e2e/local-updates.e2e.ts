import { expect, test } from "@playwright/test";
import { webTest } from "./workspace-dashboard";

const latestApi = "https://api.github.com/repos/mmark76/StudyApp-Releases/releases/latest";
const tag = "v999.10.0";
const name = `StudyApp-Local-Windows-Stable-${tag}.zip`;
const url = `https://github.com/mmark76/StudyApp-Releases/releases/download/${tag}/${name}`;

test("Local Settings offers one Update button and submits only the reviewed version", async ({ page }) => {
  let checks = 0;
  let installs = 0;
  await page.route(latestApi, route => {
    // The existing Workspace ZIP link also checks this API from the outer page.
    // Count only requests from the Settings dialog which owns the updater.
    if (route.request().frame().name() === "studyapp-workspace-info-modal") checks += 1;
    return route.fulfill({ json: { tag_name: tag, draft: false, prerelease: false, assets: [{ name, browser_download_url: url }, { name: `${name}.sha256`, browser_download_url: `${url}.sha256` }] } });
  });
  await page.route("**/api/local-update/install", route => {
    installs += 1;
    expect(route.request().method()).toBe("POST");
    expect(route.request().postDataJSON()).toEqual({ tag });
    return route.fulfill({ status: 503, json: { error: "Update unavailable" } });
  });
  await page.goto("/#/workspace-beta");
  await page.getByRole("link", { name: "Settings", exact: true }).press("Enter");
  const frame = page.frameLocator('iframe[name="studyapp-workspace-info-modal"]');
  const update = frame.getByRole("button", { name: /Update \(v999/ });
  await expect(update).toBeVisible();
  expect(checks).toBe(1);
  expect(installs).toBe(0);
  await update.press("Enter");
  await expect(frame.getByText("The update could not be completed.", { exact: false })).toBeVisible();
  expect(installs).toBe(1);
  await expect(update).toBeEnabled();
});

webTest("The Windows update control is not offered in Web Settings", async ({ page }) => {
  await page.goto("/#/workspace-beta");
  await page.getByRole("link", { name: "Settings", exact: true }).press("Enter");
  const frame = page.frameLocator('iframe[name="studyapp-workspace-info-modal"]');
  await expect(frame.getByRole("heading", { name: "Settings" })).toBeVisible();
  await expect(frame.getByRole("heading", { name: "Updates" })).toHaveCount(0);
});
