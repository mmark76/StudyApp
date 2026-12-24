import { PDFDocument } from "pdf-lib";
import { readFile } from "node:fs/promises";
import { test, expect, type Page } from "@playwright/test";

const connection = { connected: false, connectionState: "disconnected", planUsageAuthorized: false, scope: "current-windows-user" };
async function setup(page: Page) {
  await page.route("**/api/chatgpt-plan/connection", (route) => route.fulfill({ json: connection }));
  await page.route("**/api/local-model/ollama/models", (route) => route.fulfill({ json: { models: ["local-model"], webReady: false } }));
  await page.route("**/api/local-model/lm-studio/models", (route) => route.fulfill({ status: 503, json: { error: "not reachable" } }));
}
async function openPlugins(page: Page) {
  const trigger = page.locator(".workspace-beta-header").getByRole("button", { name: "Plugins", exact: true });
  await expect(trigger).toBeVisible();
  await trigger.click();
  return page.getByRole("dialog", { name: "Plugins", exact: true });
}

test("plugin catalogue preserves bundled PDF and Writer preferences without installation or deletion", async ({ page }) => {
  await setup(page);
  let externalRequests = 0;
  await page.route("**/api/writer/**", (route) => { externalRequests++; return route.abort(); });
  await page.goto("/#/workspace-beta");
  const tools = page.locator(".studyapp-right-tools");
  await expect(tools.getByRole("button", { name: "Split PDF Tool", exact: true })).toBeVisible();
  await expect(tools.getByRole("button", { name: "Writer & Translator", exact: true })).toBeVisible();
  const catalog = await openPlugins(page);
  const writer = catalog.getByRole("article", { name: "Writer & Translator" });
  const pdf = catalog.getByRole("article", { name: "Split PDF Tool" });
  await expect(writer.locator(".workspace-plugin-state")).toHaveText("Unavailable");
  await expect(pdf.locator(".workspace-plugin-state")).toHaveText("Available");
  await expect(writer.getByText("Not configured", { exact: true })).toBeHidden();
  await expect(catalog.getByRole("article", { name: "Ollama", exact: true })).toContainText("Available");
  await expect(catalog.getByRole("article", { name: "LM Studio", exact: true })).toContainText("Unavailable");
  await writer.getByRole("button", { name: "Writer & Translator", exact: true }).click();
  await expect(writer.getByText("Not configured", { exact: true })).toBeVisible();
  await writer.getByRole("button", { name: "Disable", exact: true }).click();
  await pdf.getByRole("button", { name: "Split PDF Tool", exact: true }).click();
  await pdf.getByRole("button", { name: "Disable", exact: true }).click();
  await expect(writer).toContainText("Disabled");
  await expect(pdf).toContainText("Disabled");
  await catalog.getByRole("button", { name: "Close tool" }).click();
  await expect(page.getByRole("button", { name: "Split PDF Tool", exact: true })).toHaveCount(0);
  await expect(tools.getByRole("button", { name: "Writer & Translator", exact: true })).toHaveCount(0);
  await page.reload();
  await expect(tools.getByRole("button", { name: "Writer & Translator", exact: true })).toHaveCount(0);
  await openPlugins(page);
  await pdf.getByRole("button", { name: "Split PDF Tool", exact: true }).click();
  await pdf.getByRole("button", { name: "Enable", exact: true }).click();
  await writer.getByRole("button", { name: "Writer & Translator", exact: true }).click();
  await writer.getByRole("button", { name: "Enable", exact: true }).click();
  await catalog.getByRole("button", { name: "Close tool" }).click();
  await expect(tools.getByRole("button", { name: "Split PDF Tool", exact: true })).toBeVisible();
  await expect(tools.getByRole("button", { name: "Writer & Translator", exact: true })).toBeVisible();
  expect(externalRequests).toBe(0);
});

test("Writer installer only opens after an explicit checked release and confirmation", async ({ page }) => {
  await setup(page);
  const calls: unknown[] = [];
  const digest = "a".repeat(64);
  await page.route("**/api/writer/catalog", (route) => {
    calls.push(route.request().postDataJSON());
    return route.fulfill({ json: { supported: true, tag: "v0.1.0-alpha.8", digest } });
  });
  await page.route("**/api/writer/install", (route) => {
    calls.push(route.request().postDataJSON());
    return route.fulfill({ json: { state: "SETUP_REQUESTED" } });
  });
  await page.goto("/#/workspace-beta");
  const catalog = await openPlugins(page);
  expect(calls).toEqual([]);
  await expect(catalog.getByRole("button", { name: /^Install v/ })).toHaveCount(0);
  await catalog.getByRole("button", { name: "Writer & Translator", exact: true }).click();
  await catalog.getByRole("button", { name: "Check installer" }).click();
  const install = catalog.getByRole("button", { name: "Install v0.1.0-alpha.8" });
  await expect(install).toBeVisible();
  page.once("dialog", (dialog) => dialog.dismiss());
  await install.click();
  expect(calls).toEqual([{ confirmed: true }]);
  page.once("dialog", (dialog) => dialog.accept());
  await install.click();
  await expect(catalog.getByText(/Setup requested/)).toBeVisible();
  expect(calls).toEqual([{ confirmed: true }, { tag: "v0.1.0-alpha.8", digest, confirmed: true }]);
});

test("Greek catalogue can be opened on a narrow screen without horizontal overflow", async ({ page }) => {
  await setup(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => localStorage.setItem("studyapp.language.v1", "el"));
  await page.goto("/#/workspace-beta");
  await page.locator(".workspace-beta-header").getByRole("button", { name: "Πρόσθετα", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Πρόσθετα", exact: true });
  await dialog.getByRole("button", { name: "Εργαλείο χωρισμού PDF", exact: true }).click();
  await expect(dialog.getByText("Ενσωματωμένο πρόσθετο", { exact: false })).toBeVisible();
  expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
});

test("the disabled bundled PDF route stays unavailable, and enabling restores its real tool", async ({ page }) => {
  await setup(page);
  await page.addInitScript(() => {
    if (!sessionStorage.getItem("pluginFixture")) {
      localStorage.setItem("studyapp.plugin.pdf-split.disabled.v1", "true");
      sessionStorage.setItem("pluginFixture", "yes");
    }
  });
  await page.goto("/#/tools");
  await expect(page.getByText("This plugin is disabled.", { exact: false })).toBeVisible();
  await page.goto("/#/workspace-beta");
  const catalog = await openPlugins(page);
  const pdf = catalog.getByRole("article", { name: "Split PDF Tool" });
  await pdf.getByRole("button", { name: "Split PDF Tool", exact: true }).click();
  await pdf.getByRole("button", { name: "Enable", exact: true }).click();
  await pdf.getByRole("button", { name: "Open Split PDF" }).click();
  await expect(page.frameLocator('iframe[name="studyapp-workspace-info-modal"]').getByRole("heading", { name: "Split PDF Tool", exact: true })).toBeVisible();
});

test("configured Writer is checked without launch; no verified release means no Install button", async ({ page }) => {
  await setup(page);
  let launchRequests = 0;
  await page.addInitScript(() => localStorage.setItem("studyapp-writer-folder", "C:\\Writer"));
  await page.route("**/api/writer/check-folder", (route) => route.fulfill({ json: { valid: true } }));
  await page.route("**/api/writer/catalog", (route) => route.fulfill({ json: { supported: true, tag: null } }));
  await page.route("**/api/writer/open", (route) => { launchRequests++; return route.fulfill({ json: { state: "START_REQUESTED" } }); });
  await page.goto("/#/workspace-beta");
  const catalog = await openPlugins(page);
  const writerCard = catalog.getByRole("article", { name: "Writer & Translator" });
  await expect(writerCard.locator(".workspace-plugin-state")).toHaveText("Available");
  await expect(writerCard.getByText("Folder verified", { exact: true })).toBeHidden();
  await writerCard.getByRole("button", { name: "Writer & Translator", exact: true }).click();
  await expect(writerCard.getByText("Folder verified", { exact: true })).toBeVisible();
  await catalog.getByRole("button", { name: "Check installer" }).click();
  await expect(catalog.getByText("No verified Windows installer is available.")).toBeVisible();
  await expect(catalog.getByRole("button", { name: /^Install v/ })).toHaveCount(0);
  expect(launchRequests).toBe(0);
  await catalog.getByRole("button", { name: "Open Writer", exact: true }).click();
  const writer = page.getByRole("dialog", { name: "Writer & Translator", exact: true });
  await expect(writer.getByRole("button", { name: "Open Writer & Translator" })).toBeVisible();
  page.once("dialog", (dialog) => dialog.accept());
  await writer.getByRole("button", { name: "Open Writer & Translator" }).click();
  await expect(writer.getByText("Writer start requested. Check your browser.")).toBeVisible();
  expect(launchRequests).toBe(1);
});

for (const theme of ["light", "dark"] as const) {
  for (const width of [1917, 390] as const) {
    test(`visible header Plugins opens compact readable catalogue (${theme}, ${width}px)`, async ({ page }) => {
      const height = width === 1917 ? 1077 : 844;
      await page.setViewportSize({ width, height });
      await page.addInitScript((theme) => localStorage.setItem("studyapp-workspace-theme", theme), theme);
      await setup(page);
      await page.goto("/#/workspace-beta");
      await page.locator("html").evaluate(el => el.setAttribute("data-text-size", "large"));
      const header = page.locator(".workspace-beta-header");
      const trigger = header.getByRole("button", { name: "Plugins", exact: true });
      await expect(trigger).toBeVisible();
      if (width === 390) expect((await trigger.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      await expect(header.getByRole("button", { name: "AI options", exact: true })).toBeVisible();
      await expect(header.locator(".workspace-beta-dashboard-menu").getByRole("button", { name: "Plugins", exact: true, includeHidden: true })).toHaveCount(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width + 1);
      await trigger.focus();
      await trigger.press("Enter");
      const dialog = page.getByRole("dialog", { name: "Plugins", exact: true });
      await expect(dialog).toBeVisible();
      const summaries = dialog.locator(".workspace-plugin-summary");
      await expect(summaries).toHaveCount(4);
      await expect(dialog.locator(".workspace-plugin-summary[aria-expanded=true]")).toHaveCount(0);
      await expect(dialog.getByLabel("Trusted Writer folder")).toBeHidden();
      await expect(dialog.getByRole("button", { name: "Check installer" })).toHaveCount(0);
      expect((await dialog.boundingBox())!.height).toBeLessThan(height * .65);
      const positions = await summaries.evaluateAll(nodes => nodes.map(node => {
        const { left, top, width } = node.getBoundingClientRect(); return { left, top, width };
      }));
      for (let i = 1; i < positions.length; i++) {
        expect(Math.abs(positions[i].left - positions[0].left)).toBeLessThan(1);
        expect(Math.abs(positions[i].width - positions[0].width)).toBeLessThan(1);
        expect(positions[i].top).toBeGreaterThan(positions[i-1].top);
      }
      if (process.env.STUDYAPP_PLUGIN_SCREENSHOTS === "1" && theme === "dark") {
        await page.screenshot({ path: test.info().outputPath(`plugins-${width}-dark.png`) });
      }
      await summaries.nth(0).press("Enter");
      await expect(summaries.nth(0)).toHaveAttribute("aria-expanded", "true");
      await expect(dialog.getByLabel("Trusted Writer folder")).toBeVisible();
      const metrics = await dialog.evaluate(el => {
        const card = el.querySelector(".workspace-plugin-card")!;
        const text = card.querySelector("p")!;
        const title = el.querySelector("h3")!;
        const size = (node: Element) => parseFloat(getComputedStyle(node).fontSize);
        const box = el.getBoundingClientRect();
        const actions = Array.from(el.querySelectorAll(".workspace-plugin-actions button")).filter(a => a.getClientRects().length > 0);
        function luminance(color: string) {
          const rgb = color.match(/[\d.]+/g)!.slice(0, 3).map(v => Number(v) / 255)
            .map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4);
          return rgb[0] * .2126 + rgb[1] * .7152 + rgb[2] * .0722;
        }
        const ink = luminance(getComputedStyle(text).color);
        const surface = luminance(getComputedStyle(el).backgroundColor);
        const contrast = (Math.max(ink, surface) + .05) / (Math.min(ink, surface) + .05);
        const expectedTitle = parseFloat(getComputedStyle(document.documentElement).fontSize) *
          parseFloat(getComputedStyle(title).getPropertyValue("--workspace-type-heading"));
        return { contrast, body: size(text), heading: size(card.querySelector("strong")!), title: size(title), expectedTitle,
          height: box.height, scrollHeight: el.scrollHeight, clientHeight: el.clientHeight,
          scrollWidth: el.scrollWidth, clientWidth: el.clientWidth,
          top: box.top, bottom: box.bottom, buttonMin: Math.min(...actions.map(a => a.getBoundingClientRect().height)) };
      });
      expect(metrics.contrast).toBeGreaterThanOrEqual(4.5);
      expect(metrics.body).toBeGreaterThanOrEqual(14);
      expect(metrics.body).toBeLessThanOrEqual(15);
      expect(metrics.heading).toBeGreaterThanOrEqual(15);
      expect(metrics.heading).toBeLessThanOrEqual(17);
      // The catalogue title follows the same compact heading token as every tool dialog.
      expect(metrics.title).toBeCloseTo(metrics.expectedTitle, 1);
      expect(metrics.title).toBeGreaterThan(metrics.body);
      expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.clientWidth + 1);
      expect(metrics.top).toBeGreaterThanOrEqual(0);
      expect(metrics.bottom).toBeLessThanOrEqual(height);
      if (width === 1917) expect(metrics.scrollHeight).toBeLessThanOrEqual(metrics.clientHeight + 1);
      else expect(metrics.buttonMin).toBeGreaterThanOrEqual(44);
      await summaries.nth(1).click();
      await expect(summaries.nth(0)).toHaveAttribute("aria-expanded", "false");
      await expect(summaries.nth(1)).toHaveAttribute("aria-expanded", "true");
      await expect(dialog.getByLabel("Trusted Writer folder")).toBeHidden();
      await summaries.nth(3).scrollIntoViewIfNeeded();
      await expect(summaries.nth(3)).toBeInViewport();
      await expect(dialog.getByRole("button", { name: "Close tool" })).toBeInViewport();
      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);
      await expect(trigger).toBeFocused();
    });
  }
}

test("Writer right-panel shortcut repairs a stale saved path only after explicit trust", async ({ page }) => {
  await setup(page);
  const old = "C:\\Users\\Student\\Old Writer";
  const found = "C:\\Users\\Student\\OneDrive\\Documents\\Writer-Translator";
  await page.addInitScript((folder) => localStorage.setItem("studyapp-writer-folder", folder), old);
  const launches: unknown[] = [];
  let finds = 0;
  await page.route("**/api/writer/check-folder", route => {
    const { folder } = route.request().postDataJSON();
    return folder === found
      ? route.fulfill({ json: { valid: true, folder: found } })
      : route.fulfill({ status: 400, json: { error: "Invalid Writer folder", code: "writer_folder_invalid" } });
  });
  await page.route("**/api/writer/find-default", route => { finds++; return route.fulfill({ json: { folder: found } }); });
  await page.route("**/api/writer/open", route => { launches.push(route.request().postDataJSON()); return route.fulfill({ json: { state: "START_REQUESTED" } }); });
  await page.goto("/#/workspace-beta");
  await page.locator(".studyapp-right-tools").getByRole("button", { name: "Writer & Translator", exact: true }).click();
  const writer = page.getByRole("dialog", { name: "Writer & Translator", exact: true });
  const open = writer.getByRole("button", { name: "Open Writer & Translator", exact: true });
  expect(finds).toBe(0);
  page.once("dialog", async (dialog) => { expect(dialog.message()).toContain(found); await dialog.dismiss(); });
  await open.click();
  await expect(writer.getByLabel("Trusted Writer folder")).toHaveValue(found);
  expect(await page.evaluate(() => localStorage.getItem("studyapp-writer-folder"))).toBe(old);
  expect(launches).toEqual([]);
  page.once("dialog", async (dialog) => { expect(dialog.message()).toContain(found); await dialog.accept(); });
  await open.click();
  await expect(writer.getByText("Writer start requested. Check your browser.")).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("studyapp-writer-folder"))).toBe(found);
  expect(launches).toEqual([{ folder: found, confirmed: true }]);
  expect(finds).toBe(1);
});

test("Writer lets users select a custom installation and reports an early startup failure", async ({ page }) => {
  await setup(page);
  const chosen = "D:\\My Apps\\Writer-Translator";
  const launches: unknown[] = [];
  let finds = 0;
  await page.route("**/api/writer/check-folder", route => route.fulfill({ json: { valid: true, folder: chosen } }));
  await page.route("**/api/writer/find-default", route => { finds++; return route.fulfill({ json: { folder: null } }); });
  await page.route("**/api/writer/open", route => {
    launches.push(route.request().postDataJSON());
    return route.fulfill({ status: 400, json: { error: "Writer stopped", code: "writer_exited_early" } });
  });
  await page.goto("/#/workspace-beta");
  await page.locator(".studyapp-right-tools").getByRole("button", { name: "Writer & Translator", exact: true }).click();
  const writer = page.getByRole("dialog", { name: "Writer & Translator", exact: true });
  await writer.getByRole("button", { name: "Find default Writer folder" }).click();
  await expect(writer.getByText("No Writer installation was found in the default Documents folder.")).toBeVisible();
  expect(finds).toBe(1);
  await writer.getByLabel("Trusted Writer folder").fill(chosen);
  page.once("dialog", dialog => dialog.accept());
  await writer.getByRole("button", { name: "Open Writer & Translator", exact: true }).click();
  await expect(writer.getByText(/Writer stopped during startup/)).toBeVisible();
  expect(launches).toEqual([{ folder: chosen, confirmed: true }]);
  expect(finds).toBe(1);
});

test("missing local models use a common status with details in the disclosure", async ({ page }) => {
  await setup(page);
  await page.route("**/api/local-model/ollama/models", (route) => route.fulfill({ json: { models: [], webReady: false } }));
  await page.goto("/#/workspace-beta");
  const catalog = await openPlugins(page);
  const ollama = catalog.getByRole("article", { name: "Ollama", exact: true });
  await expect(ollama.locator(".workspace-plugin-state")).toHaveText("Unavailable");
  await expect(ollama.getByText("No models", { exact: true })).toBeHidden();
  await ollama.getByRole("button", { name: "Ollama", exact: true }).click();
  await expect(ollama.getByText("No models", { exact: true })).toBeVisible();
});

test("Split PDF uploads a real two-page PDF and downloads the selected one-page chunk", async ({ page }) => {
  await setup(page);
  await page.goto("/#/workspace-beta");
  await page.locator(".studyapp-right-tools").getByRole("button", { name: "Split PDF Tool", exact: true }).click();
  const frame = page.frameLocator('iframe[name="studyapp-workspace-info-modal"]');
  const pdf = await PDFDocument.create();
  pdf.addPage().drawText("Page one.");
  pdf.addPage().drawText("Page two.");
  await frame.getByLabel("Add a PDF for splitting").setInputFiles({ name: "synthetic-split.pdf", mimeType: "application/pdf", buffer: Buffer.from(await pdf.save()) });
  await expect(frame.getByText("Detected pages: 2.", { exact: true })).toBeVisible({ timeout: 30000 });
  await frame.getByLabel("From page", { exact: true }).fill("2");
  await frame.getByLabel("To page", { exact: true }).fill("2");
  await frame.getByLabel("Name", { exact: true }).fill("Second page");
  await frame.locator("fieldset").first().locator("select").selectOption("chapter");
  await frame.getByRole("button", { name: "Split PDF", exact: true }).click();
  await expect(frame.getByRole("heading", { name: "Download new PDFs" })).toBeVisible();
  const pending = page.waitForEvent("download");
  await frame.getByRole("button", { name: "Download", exact: true }).click();
  const download = await pending;
  const output = await PDFDocument.load(await readFile((await download.path())!));
  expect(output.getPageCount()).toBe(1);
});
