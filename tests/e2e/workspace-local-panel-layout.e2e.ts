import { expect, test } from "@playwright/test";

for (const width of [1440, 390]) {
  test(`Local places sources and priorities left and always-visible tools right at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/#/workspace-beta");
    const left = page.locator(".workspace-beta-phase-sources");
    const upper = left.locator(".workspace-beta-source-material");
    const lower = left.locator(".workspace-beta-left-priorities");
    const right = page.locator(".workspace-beta-phase-tools");
    const center = page.locator(".workspace-beta-phase-workspace");
    await expect(left.getByRole("heading", { name: "Sources & Material" })).toBeVisible();
    await expect(upper.getByRole("button", { name: "Import from this device" })).toBeVisible();
    await expect(lower.getByRole("heading", { name: "Priorities & Calendar" })).toBeVisible();
    await expect(lower.getByRole("button", { name: "Calendar" })).toBeVisible();
    await expect(lower).toHaveCSS("border-top-width", "1px");
    const topBox = (await upper.boundingBox())!;
    const bottomBox = (await lower.boundingBox())!;
    expect(bottomBox.y).toBeGreaterThanOrEqual(topBox.y + topBox.height - 1);
    await expect(left.getByRole("button", { name: "Learning Goals", exact: true })).toHaveCount(0);
    await expect(right.getByRole("heading", { name: "Tools", exact: true })).toBeVisible();
    await expect(right.locator("details.workspace-beta-tools-menu")).toHaveCount(0);
    const tool = right.getByRole("button", { name: "Learning Goals", exact: true });
    await expect(tool).toBeVisible();
    await expect(right.getByRole("button", { name: "Summary of Uploaded Material", exact: true })).toBeVisible();
    await expect(center.locator("input[type=file], iframe")).toHaveCount(0);
    const aiOptions = page.locator(".workspace-beta-header").getByRole("button", { name: "AI options", exact: true });
    await expect(aiOptions).toBeVisible();
    await expect(left.getByRole("button", { name: "AI options", exact: true })).toHaveCount(0);
    await aiOptions.click();
    const aiModal = page.getByRole("dialog", { name: "Compare AI options", exact: true });
    await expect(aiModal).toBeVisible();
    await expect(aiModal.locator("iframe")).toHaveAttribute("src", "/#/ai-assistant-comparison");
    await expect(aiModal.frameLocator("iframe").getByRole("table", { name: "Comparison of StudyApp AI options" })).toBeVisible();
    await expect(page.getByRole("dialog", { name: "AI options", exact: true })).toHaveCount(0);
    await aiModal.getByRole("button", { name: "Close", exact: true }).click();
    await expect(aiOptions).toBeFocused();
    const talk = center.getByRole("textbox", { name: "Talk Bar" });
    await talk.fill("Keep my conversation");
    await upper.locator("input[type=file]").setInputFiles({ name: "test.txt", mimeType: "text/plain", buffer: Buffer.from("Example") });
    await right.getByRole("button", { name: "Hide Tools panel" }).click();
    await expect(tool).toBeHidden();
    await right.getByRole("button", { name: "Show Tools panel" }).click();
    await tool.click();
    const modal = page.getByRole("dialog", { name: "Learning Goals", exact: true });
    await expect(modal).toBeVisible();
    await modal.getByRole("button", { name: "With AI", exact: true }).click();
    await expect(modal.getByText("test.txt", { exact: false })).toBeVisible();
    await modal.getByRole("button", { name: "Close tool" }).click();
    await expect(tool).toBeFocused();
    await expect(talk).toHaveValue("Keep my conversation");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width + 1);
  });
}

for (const viewportWidth of [1920, 1440, 1024, 761]) {
  test(`Local defaults to symmetric side panels at ${viewportWidth}px`, async ({ page }) => {
    await page.setViewportSize({ width: viewportWidth, height: 900 });
    await page.goto("/#/workspace-beta");
    const panels = page.locator(".workspace-beta-phase-one-grid > .workspace-beta-panel");
    await expect(panels).toHaveCount(3);
    const widths = await panels.evaluateAll((elements) => elements.map((element) => element.getBoundingClientRect().width));
    const available = widths.reduce((sum, width) => sum + width, 0);
    const side = Math.max(180, available * 0.2);
    expect(widths[0]).toBeCloseTo(side, 0);
    expect(widths[2]).toBeCloseTo(side, 0);
    expect(widths[1]).toBeCloseTo(available - 2 * side, 0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewportWidth + 1);
  });
}
