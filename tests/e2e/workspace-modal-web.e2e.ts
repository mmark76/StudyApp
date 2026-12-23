import { expect } from "@playwright/test";
import { openTools, webTest as test } from "./workspace-dashboard";

test("Web uses Tools on the left and opens a manual modal without contacting the Local companion", async ({ page }) => {
  const localRequests: string[] = [];
  page.on("request", (request) => {
    if (["/api/chatgpt-plan/", "/api/local-model/"].some((prefix) => new URL(request.url()).pathname.startsWith(prefix))) localRequests.push(request.url());
  });
  await page.goto("/#/workspace-beta");
  const workspace = page.getByRole("region", { name: "Workspace", exact: true });
  await expect(workspace.locator("input[type=file], iframe")).toHaveCount(0);
  await expect(workspace.getByRole("textbox", { name: "Talk Bar" })).toBeVisible();
  await openTools(page);
  await page.locator(".workspace-beta-phase-sources").getByRole("button", { name: "Learning Goals", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Learning Goals", exact: true });
  await dialog.getByRole("button", { name: "Manual", exact: true }).click();
  await expect(dialog.locator("iframe")).toBeVisible();
  await dialog.getByRole("button", { name: "Close tool" }).click();
  await openTools(page);
  await page.locator(".workspace-beta-phase-sources").getByRole("button", { name: "Learning Goals", exact: true }).click();
  await dialog.getByRole("button", { name: "With AI" }).click();
  await expect(dialog.getByText("AI for this tool runs in StudyApp Local for Windows.")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await page.getByText("Saved materials", { exact: true }).click();
  await page.getByRole("button", { name: "Open Library", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Library", exact: true })).toBeVisible();
  expect(localRequests).toEqual([]);
});
