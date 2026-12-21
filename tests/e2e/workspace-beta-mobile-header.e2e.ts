import { webTest as test } from "./workspace-dashboard";
import { openAppMenu } from "./workspace-dashboard";
import { expect } from "@playwright/test";

async function expectNoDocumentOverflow(page: import("@playwright/test").Page) {
  const widths = await page.evaluate(() => ({
    client: document.documentElement.clientWidth,
    scroll: document.documentElement.scrollWidth,
  }));
  expect(widths.scroll).toBeLessThanOrEqual(widths.client + 1);
}

test("Workspace BETA mobile shows three full-width panels in order", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/#/workspace-beta");
  const panels = page.locator(".workspace-beta-phase-one-grid > .workspace-beta-panel");
  await expect(panels.getByRole("heading", { level: 2 })).toHaveText(["Sources and Material", "Workspace", "Priorities - must do next"]);
  await expect(panels.locator("details[open]")).toHaveCount(0);
  await expect(panels.locator("iframe, .workspace-beta-ai-options, .workspace-beta-agent-bar")).toHaveCount(0);
  const boxes = await panels.evaluateAll((elements) => elements.map((element) => {
    const { x, y, width, bottom } = element.getBoundingClientRect();
    return { x, y, width, bottom };
  }));
  for (const box of boxes) {
    expect(box.x).toBe(0);
    expect(box.width).toBe(390);
  }
  expect(boxes[1].y).toBeGreaterThanOrEqual(boxes[0].bottom);
  expect(boxes[2].y).toBeGreaterThanOrEqual(boxes[1].bottom);
  await page.locator(".workspace-beta-phase-tools summary").click();
  await expect(page.getByText("Timeline / Priorities")).toBeVisible();
  await expectNoDocumentOverflow(page);
});

test("Workspace BETA mobile language and modal actions remain valid", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/#/workspace-beta");
  await openAppMenu(page);
  await page.getByRole("button", { name: "GR", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Χώρος εργασίας", exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Ρυθμίσεις", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Ρυθμίσεις" })).toBeVisible();
  await page.getByRole("button", { name: "Κλείσιμο", exact: true }).click();
  await expectNoDocumentOverflow(page);
});

test("Workspace BETA mobile footer follows page scroll instead of staying pinned", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/#/workspace-beta");

  const footer = page.locator(".workspace-beta-global-footer");
  await expect(footer).not.toHaveCSS("position", /^(fixed|sticky)$/u);

  // Simulate a long active panel to confirm the footer remains after the content.
  await page.locator(".workspace-beta-phase-sources").evaluate((element) => {
    (element as HTMLElement).style.minHeight = "160dvh";
  });
  const documentOverflow = await page.evaluate(() =>
    document.documentElement.scrollHeight - window.innerHeight,
  );
  expect(documentOverflow).toBeGreaterThan(0);

  await footer.scrollIntoViewIfNeeded();
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  await expectNoDocumentOverflow(page);
});

test("Workspace BETA mobile Library dialog fits short and narrow viewports", async ({ page }) => {
  await page.goto("/#/workspace-beta");
  for (const viewport of [{ width: 390, height: 844 }, { width: 320, height: 568 }]) {
    await page.setViewportSize(viewport);
    await page.mouse.move(0, 0);
    await page.reload();

    await page.getByText("Saved materials", { exact: true }).press("Enter");
    const trigger = page.getByRole("button", { name: "Open Library", exact: true });
    await trigger.press("Enter");
    const library = page.getByRole("dialog", { name: "Library", exact: true });
    await expect(library).toBeVisible();
    const frame = library.locator('iframe[name="studyapp-workspace-info-modal"]');
    await expect(frame).toHaveAttribute("src", "/#/library");
    const box = (await library.boundingBox())!;
    const content = (await frame.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(viewport.width + 1);
    expect(box.height).toBeLessThanOrEqual(viewport.height + 1);
    expect(content.height).toBeGreaterThan(200);
    expect(content.x + content.width).toBeLessThanOrEqual(box.x + box.width + 1);
    await library.getByRole("button", { name: "Close", exact: true }).click();
    await expect(trigger).toBeFocused();
    
    await expectNoDocumentOverflow(page);
  }
});

test("Workspace BETA desktop keeps all three columns visible", async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto("/#/workspace-beta");
  await expect(page.locator(".workspace-beta-mobile-panel-tabs")).toBeHidden();
  const panels = page.locator(".workspace-beta-phase-one-grid > .workspace-beta-panel");
  await expect(panels).toHaveCount(3);
  for (let index = 0; index < 3; index += 1) await expect(panels.nth(index)).toBeVisible();
});
