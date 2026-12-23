import { webTest as test } from "./workspace-dashboard";
import { openTools } from "./workspace-dashboard";
import { expect } from "@playwright/test";

test("local development shows the informational notice without loading analytics", async ({
  page,
}) => {
  await page.goto("/");

  const notice = page.getByRole("complementary", { name: "Cookie-less analytics" });
  await expect(notice).toBeVisible();
  await expect(page.locator("#studyapp-cookieless-analytics")).toHaveCount(0);
  await expect(
    page.locator('script[src*="googletagmanager.com"]'),
  ).toHaveCount(0);
  await expect(
    page.evaluate(() => window.localStorage.getItem("studyapp.analyticsNoticeDismissed.v1")),
  ).resolves.toBeNull();
  await notice.getByRole("button", { name: "Close" }).click();
  await expect(notice).toBeHidden();
  await expect(
    page.evaluate(() => window.localStorage.getItem("studyapp.analyticsNoticeDismissed.v1")),
  ).resolves.toBe("true");
});

test("analytics information explains the cookie-less aggregate boundary", async ({ page }) => {
  await page.goto("/#/legal/analytics");

  await expect(
    page.getByRole("heading", { name: "Analytics information" }),
  ).toBeVisible();
  await expect(page.getByText("No analytics cookies are used.")).toBeVisible();
  await expect(
    page.getByText("The collector records only aggregate visit counts by UTC hour, domain and country."),
  ).toBeVisible();
  await expect(
    page.getByText("It does not store visitor identifiers, page paths, referrers, device details or events."),
  ).toBeVisible();
});

test("Workspace BETA does not duplicate the notice or analytics script in its panel frames", async ({
  page,
}) => {
  await page.goto("/#/workspace-beta");

  await expect(
    page.getByRole("complementary", { name: /analytics choice/i }),
  ).toHaveCount(0);
  await expect(page.locator("#studyapp-cookieless-analytics")).toHaveCount(0);

  await page.getByText("Saved materials", { exact: true }).click();
  await page.getByRole("button", { name: "Open Library", exact: true }).click();
  const library = page.frameLocator('iframe[name="studyapp-workspace-info-modal"]');
  await expect(library.getByRole("heading", { name: "Library", exact: true })).toBeVisible();
  await expect(library.getByRole("complementary", { name: /analytics choice/i })).toHaveCount(0);
  await expect(library.locator("#studyapp-cookieless-analytics")).toHaveCount(0);
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await openTools(page);
  await page.getByRole("button", { name: "Learning Goals", exact: true }).click();
  await page.getByRole("button", { name: "Manual", exact: true }).click();
  const workspace = page.frameLocator('iframe[name="studyapp-workspace-workspace"]');
  await expect(workspace.getByRole("heading", { name: "Learning Goals", exact: true })).toBeVisible();
  await expect(workspace.getByRole("complementary", { name: /analytics choice/i })).toHaveCount(0);
  await expect(workspace.locator("#studyapp-cookieless-analytics")).toHaveCount(0);
});

test("Privacy & Analytics retains both disclosures without changing collection", async ({ page }) => {
  await page.goto("/#/legal/privacy");
  await expect(page.getByRole("heading", { name: "Privacy & Analytics" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Local data" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Analytics", exact: true })).toBeVisible();
  await expect(page.getByText("The collector records only aggregate visit counts by UTC hour, domain and country.")).toBeVisible();
  await expect(page.locator("#studyapp-cookieless-analytics")).toHaveCount(0);
});
