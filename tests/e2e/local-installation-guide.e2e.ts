import { openAppMenu } from "./workspace-dashboard";
import { expect, test } from "@playwright/test";

test("Workspace BETA opens the bilingual StudyApp Local installation guide", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/#/workspace-beta");

  await openAppMenu(page);
  await page.getByRole("link", { name: "Installation & Update Guide", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Installation & Update Guide" });
  await expect(dialog).toBeVisible();
  const guide = page.frameLocator("iframe.workspace-beta-info-modal-frame");
  await expect(guide.getByRole("heading", { name: "First-time installation" })).toBeVisible();
  await expect(guide.getByRole("heading", { name: "Update StudyApp Local" })).toBeVisible();
  await expect(guide.getByText("Keep this Terminal running. You can minimize it, but do not close it.")).toBeVisible();
  await expect(guide.getByText("Use Download for Windows in the header for the official GitHub release.")).toBeVisible();
  await expect(guide.getByText("Run Start StudyApp Local.bat directly", { exact: false })).toBeVisible();
  await expect(guide.getByText("If the matching Setup EXE and SHA-256 are both listed", { exact: false })).toBeVisible();
  await expect(guide.getByText("Documents / StudyApp / App", { exact: false })).toBeVisible();
  await expect(guide.getByText("Sign in with authorized repository access.", { exact: false })).toBeVisible();
  await expect(guide.getByText("Enable the Web launch button (optional)")).toHaveCount(0);

  await dialog.getByRole("button", { name: "Close" }).click();
  await openAppMenu(page);
  await page.getByRole("button", { name: "GR", exact: true }).click();
  await page.getByRole("link", { name: "Οδηγός εγκατάστασης και ενημέρωσης", exact: true }).click();
  const greekDialog = page.getByRole("dialog", { name: "Οδηγός εγκατάστασης και ενημέρωσης" });
  const greekGuide = page.frameLocator("iframe.workspace-beta-info-modal-frame");
  await expect(greekDialog).toBeVisible();
  await expect(greekGuide.getByRole("heading", { name: "Πρώτη εγκατάσταση" })).toBeVisible();
  await expect(greekGuide.getByRole("heading", { name: "Ενημέρωση StudyApp Local" })).toBeVisible();
  await expect(greekGuide.getByText("Διατήρησε το παράθυρο ανοιχτό. Μπορείς να το ελαχιστοποιήσεις, αλλά όχι να το κλείσεις.")).toBeVisible();
  await expect(greekGuide.getByText("Χρησιμοποίησε τη Λήψη για Windows στο header για την επίσημη έκδοση στο GitHub.")).toBeVisible();
  await expect(greekGuide.getByText("Εκτέλεσε απευθείας το Start StudyApp Local.bat", { exact: false })).toBeVisible();
  await expect(greekGuide.getByText("Αν διατίθενται το αντίστοιχο Setup EXE και SHA-256", { exact: false })).toBeVisible();
  await expect(greekGuide.getByText("Έγγραφα / StudyApp / App", { exact: false })).toBeVisible();
  await expect(greekGuide.getByText("Ενεργοποίησε την εκκίνηση από τη Web έκδοση (προαιρετικό)")).toHaveCount(0);
});

test("mobile Workspace menu includes the Local installation guide", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/#/workspace-beta");
  await openAppMenu(page);
  await page.getByRole("link", { name: "Installation & Update Guide", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Installation & Update Guide" })).toBeVisible();
});

test("mobile User Guide has a working import jump link", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/#/workspace-beta");
  await openAppMenu(page);
  await page.getByRole("link", { name: "User Guide", exact: true }).click();
  const guide = page.frameLocator("iframe.workspace-beta-info-modal-frame");
  await guide.getByRole("link", { name: "Study Material Import", exact: true }).click();
  await expect(guide.getByRole("heading", { name: "Study Material Import", exact: true })).toBeInViewport();
  await expect(guide.locator("#study-material-import")).toBeFocused();
});
