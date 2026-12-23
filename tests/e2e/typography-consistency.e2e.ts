import { webTest as test } from "./workspace-dashboard";
import { openAppMenu, openTools } from "./workspace-dashboard";
import { expect, type FrameLocator, type Page } from "@playwright/test";

type FontChoice = "serif" | "rounded";

async function setFontChoice(page: Page, fontChoice: FontChoice): Promise<void> {
  await page.goto("/");
  await page.evaluate(async (choice) => {
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.open("generic-study-app");
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const database = request.result;
        const transaction = database.transaction("settings", "readwrite");
        transaction.onerror = () => reject(transaction.error);
        transaction.oncomplete = () => { database.close(); resolve(); };
        transaction.objectStore("settings").put({
          key: "appearance-settings",
          value: {
            colorScheme: "amber",
            backgroundTone: "warm",
            fontChoice: choice,
            textSize: "comfortable",
            uiDensity: "comfortable",
          },
        });
      };
    });
  }, fontChoice);
}

async function expectFrameControlsUseActiveFont(frame: FrameLocator, fontChoice: FontChoice): Promise<void> {
  await expect.poll(() => frame.locator("html").getAttribute("data-font-choice")).toBe(fontChoice);
  const mismatch = await frame.locator("body").evaluate(() => {
    const activeFont = getComputedStyle(document.documentElement).fontFamily;
    return [...document.querySelectorAll<HTMLElement>("button, input, select, textarea")]
      .filter((element) => getComputedStyle(element).display !== "none")
      .find((element) => getComputedStyle(element).fontFamily !== activeFont)
      ?.outerHTML;
  });
  expect(mismatch).toBeUndefined();
}

async function expectShellControlsUseActiveFont(page: Page) {
  const mismatch = await page.locator(".workspace-beta-phase-one").evaluate((shell) => {
    const activeFont = getComputedStyle(document.documentElement).fontFamily;
    return [...shell.querySelectorAll<HTMLElement>("button, input, select, textarea")]
      .filter((element) => getComputedStyle(element).display !== "none")
      .find((element) => getComputedStyle(element).fontFamily !== activeFont)
      ?.outerHTML;
  });
  expect(mismatch).toBeUndefined();
}

test("Workspace BETA desktop preserves the selected font in sources, tools and Summary modal", async ({ page }) => {
  await setFontChoice(page, "serif");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/#/workspace-beta");
  await page.getByText("Saved materials", { exact: true }).click();
  await page.getByRole("button", { name: "Open Library", exact: true }).click();

  await expectFrameControlsUseActiveFont(page.frameLocator('iframe[name="studyapp-workspace-info-modal"]'), "serif");
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await expectShellControlsUseActiveFont(page);
  await openTools(page);
  await page.getByRole("button", { name: "Summary of Uploaded Material", exact: true }).click();
  await page.getByRole("button", { name: "Manual", exact: true }).click();
  const workspace = page.frameLocator('iframe[name="studyapp-workspace-workspace"]');
  await workspace.getByRole("link", { name: "Open summary setup" }).click();
  const summaryModal = page.frameLocator('iframe[name="studyapp-workspace-info-modal"]');
  await expect(summaryModal.locator(".summary-page textarea")).toHaveCount(2);
  await expectFrameControlsUseActiveFont(summaryModal, "serif");
});

test("Workspace BETA mobile Greek preserves the selected font across all three panels", async ({ page }) => {
  await setFontChoice(page, "rounded");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/#/workspace-beta");
  await openAppMenu(page);
  await page.getByRole("button", { name: "GR", exact: true }).click();

  await page.keyboard.press("Escape");
  await page.getByText("Αποθηκευμένο υλικό", { exact: true }).click();
  await page.getByRole("button", { name: "Άνοιγμα Βιβλιοθήκης", exact: true }).click();
  await expectFrameControlsUseActiveFont(page.frameLocator('iframe[name="studyapp-workspace-info-modal"]'), "rounded");
  await page.keyboard.press("Escape");
  await expectShellControlsUseActiveFont(page);
  await expect(page.getByRole("heading", { name: "Χώρος εργασίας", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Προτεραιότητες - Τι πρέπει να γίνει μετά", exact: true })).toBeVisible();
  await expectShellControlsUseActiveFont(page);
});
