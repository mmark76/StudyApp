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

test("Workspace BETA mobile shows three closed full-width panels in order", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/#/workspace-beta");
  const panels = page.locator(".workspace-beta-phase-one-grid > .workspace-beta-panel");
  await expect(panels.locator("summary > h2")).toHaveText(["Sources and Material", "Workspace", "Priorities - must do next"]);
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

test("Workspace BETA mobile Sources iframe fills the full panel height", async ({ page }) => {
  await page.goto("/#/workspace-beta");
  for (const viewport of [{ width: 390, height: 844 }, { width: 320, height: 568 }]) {
    await page.setViewportSize(viewport);
    await page.mouse.move(0, 0);
    await page.reload();

    await page.locator(".workspace-beta-source-heading summary").press("Enter");
    await page.getByRole("button", { name: "Sources", exact: true }).press("Enter");
    const geometry = await page.locator(".workspace-beta-phase-sources").evaluate((panel) => {
      const wrap = panel.querySelector<HTMLElement>(".workspace-beta-frame-wrap");
      const frame = panel.querySelector<HTMLIFrameElement>(".workspace-beta-frame");
      if (!wrap || !frame) throw new Error("Sources iframe was not found");
      return {
        panel: panel.getBoundingClientRect().height,
        wrap: wrap.getBoundingClientRect().height,
        frame: frame.getBoundingClientRect().height,
      };
    });

    expect(geometry.panel).toBeGreaterThan(350);
    expect(geometry.wrap).toBeGreaterThan(200);
    expect(Math.abs(geometry.frame - geometry.wrap)).toBeLessThanOrEqual(2);

    const footer = page.locator(".workspace-beta-global-footer");
    const panelBottom = await page.locator(".workspace-beta-phase-sources").evaluate(
      (panel) => panel.getBoundingClientRect().bottom + window.scrollY,
    );
    const footerTop = await footer.evaluate((element) =>
      element.getBoundingClientRect().top + window.scrollY,
    );
    expect(footerTop).toBeGreaterThanOrEqual(panelBottom - 1);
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
