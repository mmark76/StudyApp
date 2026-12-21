import { expect, test } from "@playwright/test";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { renderDownloadPage } from "../../scripts/stage-pages-download.mjs";

const asset = "StudyApp-Local-Windows-Stable-v1.7.1.zip";
const url = `https://github.com/mmark76/StudyApp/releases/download/v1.7.1/${asset}`;

test("the download landing replaces the old Workspace link and fits phone and desktop", async ({ page }) => {
  const template = await readFile("ops/pages-download.html", "utf8");
  const release = {
    tag_name: "v1.7.1", draft: false, prerelease: false,
    assets: [{ name: asset, browser_download_url: url, size: 1024 }],
  };
  const english = renderDownloadPage(template, release);
  const greek = renderDownloadPage(template, release, "el");
  const server = createServer((request, response) => {
    const path = new URL(request.url ?? "/", "http://localhost").pathname;
    response.writeHead(path === "/" || path === "/el/" ? 200 : 404, { "Content-Type": "text/html; charset=utf-8" });
    response.end(path === "/el/" ? greek : english);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Missing test server address.");
  const origin = `http://127.0.0.1:${address.port}`;
  try {
    for (const width of [320, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`${origin}/?viewport=${width}#/workspace-beta`);
      await expect(page.getByRole("heading", { level: 1, name: "StudyApp Local" })).toBeVisible();
      const download = page.getByRole("link", { name: "Download for Windows" });
      await expect(download).toHaveAttribute("href", url);
      await page.keyboard.press("Tab");
      await expect(page.getByRole("link", { name: "Ελληνικά" })).toBeFocused();
      await page.keyboard.press("Tab");
      await expect(download).toBeFocused();
      await expect(page.locator("html")).toHaveAttribute("lang", "en");
      await expect(page.getByRole("link", { name: /README/u })).toBeVisible();
      await expect(page.getByRole("textbox", { name: "Talk Bar" })).toHaveCount(0);
      await expect(page.locator("script, iframe")).toHaveCount(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    }
    await page.getByRole("link", { name: "Ελληνικά" }).click();
    await expect(page.locator("html")).toHaveAttribute("lang", "el");
    await expect(page.getByRole("heading", { name: "Πρώτη εκκίνηση" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Λήψη για Windows" })).toHaveAttribute("href", url);
    await page.getByRole("link", { name: "English" }).click();
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await page.goto(`${origin}/old/path`);
    await expect(page.getByRole("link", { name: "Download for Windows" })).toHaveAttribute("href", url);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
