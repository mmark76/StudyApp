import { webTest as test } from "./workspace-dashboard";
import { openAppMenu, openTools, openAiOptions } from "./workspace-dashboard";
import { expect } from "@playwright/test";

test("Workspace BETA opens secondary AI information without leaving the workspace", async ({ page }) => {
  await page.goto("/#/workspace-beta");
  await openAiOptions(page);
  await page.getByRole("button", { name: "Compare AI options" }).click();
  const modal = page.locator(".workspace-beta-info-modal");
  const frame = page.frameLocator('iframe[name="studyapp-workspace-info-modal"]');
  await expect(modal).toBeVisible();
  await expect(frame.getByRole("heading", { name: "Compare AI options", exact: true })).toBeVisible();
  await expect(frame.getByRole("columnheader", { name: /1\. Custom GPT \/ Plugin/u })).toBeVisible();
  await expect(frame.getByRole("columnheader", { name: /2\. Sign in with ChatGPT/u })).toBeVisible();
  await expect(frame.getByRole("columnheader", { name: /3–13\. Cloud API connections/u })).toBeVisible();
  await expect(frame.locator('thead th[scope="colgroup"][colspan="3"]')).toHaveText("Cloud AI (13)");
  await expect(frame.locator('thead th[scope="colgroup"][colspan="1"]')).toHaveText("Local AI (2)");
  await expect(frame.locator('thead tr:last-child th[scope="col"]')).toHaveCount(4);
  await expect(frame.locator('thead th[rowspan="2"][scope="col"]')).toHaveCount(1);
  await expect(frame.getByRole("columnheader", { name: /14–15\. Ollama \/ LM Studio/u })).toBeVisible();
  await expect(frame.getByRole("region", { name: "Cloud API connections (11)" }).getByRole("listitem")).toHaveCount(11);
  await expect(frame.getByText(/MCP/u)).toHaveCount(0);
  await expect(page).toHaveURL(/#\/workspace-beta$/u);
  await page.getByRole("button", { name: "Close" }).click();
  await expect(modal).toHaveCount(0);
  await page.getByRole("button", { name: "Close tool", exact: true }).click();
  await openAppMenu(page);
  await page.getByRole("button", { name: "GR", exact: true }).press("Enter");
  await page.locator(".workspace-beta-dashboard-menu > summary").press("Escape");
  await openAiOptions(page);
  await page.getByRole("button", { name: "Σύγκριση επιλογών AI" }).press("Enter");
  await expect(frame.getByRole("heading", { name: "Σύγκριση επιλογών AI" })).toBeVisible();
  await expect(frame.locator('thead th[scope="colgroup"][colspan="3"]')).toHaveText("Cloud AI (13)");
  await expect(frame.locator('thead th[scope="colgroup"][colspan="1"]')).toHaveText("Local AI (2)");
  await expect(frame.locator('thead tr:last-child th[scope="col"]')).toHaveCount(4);
  await expect(frame.locator('thead th[rowspan="2"][scope="col"]')).toHaveCount(1);
  await expect(frame.getByRole("columnheader", { name: /14–15\. Ollama \/ LM Studio/u })).toBeVisible();
  await expect(frame.getByRole("region", { name: "Συνδέσεις cloud API (11)" }).getByRole("listitem")).toHaveCount(11);
  await expect(frame.getByText(/MCP/u)).toHaveCount(0);
});

test("Workspace BETA Settings applies appearance changes without losing active work", async ({ page }) => {
  await page.goto("/#/workspace-beta");
  await openTools(page);
  await page.getByRole("button", { name: "Learning Goals", exact: true }).click();
  await page.getByRole("button", { name: "Manual", exact: true }).click();
  const active = page.locator('iframe[name="studyapp-workspace-workspace"]');
  await page.getByRole("button", { name: "Close tool" }).click();
  const settings = page.locator("footer").getByRole("link", { name: "Settings", exact: true });
  await expect(settings).toBeVisible();
  await settings.press("Enter");
  const frame = page.frameLocator('iframe[name="studyapp-workspace-info-modal"]');
  await frame.getByLabel("Accent colour").selectOption("emerald");
  await expect.poll(() => page.locator("html").getAttribute("data-color-scheme")).toBe("emerald");
  await page.getByRole("button", { name: "Close" }).click();
  await expect(settings).toBeFocused();
  await openTools(page);
  await page.getByRole("button", { name: "Learning Goals", exact: true }).click();
  await page.getByRole("button", { name: "Manual", exact: true }).click();
  await expect(active).toHaveAttribute("src", "/#/core-knowledge?view=goals");
});

test("Sources and the three approved knowledge views retain separate responsibilities", async ({ page }) => {
  await page.goto("/#/workspace-beta");
  await page.getByText("Saved materials", { exact: true }).click();
  await expect(page.getByRole("button", { name: "Open Library" })).toBeVisible();
  await openTools(page);
  for (const name of ["Learning Goals", "Key Points", "Important Terms"]) {
    await expect(page.getByRole("button", { name, exact: true })).toBeVisible();
  }
});
