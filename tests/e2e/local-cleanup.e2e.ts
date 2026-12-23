import { expect, test } from "@playwright/test";
import { webTest } from "./workspace-dashboard";

test("Local Settings explicitly reviews and backs up only matching obsolete files even when update checks fail", async ({ page }) => {
  let reviews = 0, moves = 0;
  await page.route("**/releases/latest", (route) => route.fulfill({ status: 404, json: {} }));
  await page.route("**/api/local-cleanup/preview", (route) => {
    reviews += 1;
    expect(route.request().method()).toBe("POST");
    expect(route.request().postDataJSON()).toEqual({});
    return route.fulfill({ json: { available: true, sourceTag: "v1.7.4", reviewId: "test-review", files: [
      { path: "Enable Launch Button.bat", status: "eligible" },
      { path: "Disable Launch Button.bat", status: "modified" },
    ] } });
  });
  await page.route("**/api/local-cleanup/move", (route) => {
    moves += 1;
    expect(route.request().postDataJSON()).toEqual({ sourceTag: "v1.7.4", reviewId: "test-review", confirm: true, files: ["Enable Launch Button.bat"] });
    return route.fulfill({ json: { available: true, sourceTag: "v1.7.4", backup: "StudyApp obsolete backup fixture", files: [
      { path: "Enable Launch Button.bat", status: "moved" },
    ] } });
  });
  await page.goto("/#/workspace-beta");
  await page.getByRole("link", { name: "Settings", exact: true }).press("Enter");
  const frame = page.frameLocator('iframe[name="studyapp-workspace-info-modal"]');
  const review = frame.getByRole("button", { name: "Review obsolete files" });
  await expect(review).toBeVisible();
  expect(reviews).toBe(0);
  expect(moves).toBe(0);
  await review.click();
  const move = frame.getByRole("button", { name: "Move verified files to backup (1)" });
  await expect(move).toBeVisible();
  await expect(frame.getByText("Disable Launch Button.bat: Modified, kept", { exact: true })).toBeVisible();
  expect(reviews).toBe(1);
  expect(moves).toBe(0);
  await move.click();
  await expect(frame.getByText("Moved files: 1", { exact: true })).toBeVisible();
  await expect(frame.getByText("StudyApp obsolete backup fixture", { exact: false })).toBeVisible();
  await expect(frame.getByText("Disable Launch Button.bat: Modified, kept", { exact: true })).toBeVisible();
  expect(moves).toBe(1);
});

webTest("Web does not offer or call Local obsolete file cleanup", async ({ page }) => {
  let calls = 0;
  await page.route("**/api/local-cleanup/**", (route) => { calls += 1; return route.abort(); });
  await page.goto("/#/workspace-beta");
  await page.getByRole("link", { name: "Settings", exact: true }).press("Enter");
  const frame = page.frameLocator('iframe[name="studyapp-workspace-info-modal"]');
  await expect(frame.getByRole("heading", { name: "Settings" })).toBeVisible();
  await expect(frame.getByRole("button", { name: "Review obsolete files" })).toHaveCount(0);
  expect(calls).toBe(0);
});
