import { expect, test } from "@playwright/test";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { renderDownloadPage } from "../../scripts/stage-pages-download.mjs";

const asset = "StudyApp-Local-Windows-Stable-v1.7.1.zip";
const url = `https://github.com/mmark76/StudyApp-Releases/releases/download/v1.7.1/${asset}`;
const setup = "StudyApp-Local-Windows-Setup-v1.7.1.exe";
const setupUrl = `https://github.com/mmark76/StudyApp-Releases/releases/download/v1.7.1/${setup}`;

test("the download landing replaces the old Workspace link and fits phone and desktop", async ({ page }) => {
  const template = await readFile("ops/pages-download.html", "utf8");
  const release = {
    tag_name: "v1.7.1", draft: false, prerelease: false,
    assets: [asset, `${asset}.sha256`, setup, `${setup}.sha256`].map(name => ({ name, browser_download_url: `https://github.com/mmark76/StudyApp-Releases/releases/download/v1.7.1/${name}`, size: 1024 })),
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
      await expect(page).toHaveURL(`${origin}/?viewport=${width}`);
      const download = page.getByRole("link", { name: "Download for Windows" });
      await expect(download).toHaveAttribute("href", setupUrl);
      const exeChecksum = page.getByRole("link", { name: "Windows Setup SHA-256", exact: true });
      const zipChecksum = page.getByRole("link", { name: "Windows ZIP SHA-256", exact: true });
      await expect(exeChecksum).toBeVisible();
      await expect(zipChecksum).toBeVisible();
      await expect(exeChecksum).toHaveAttribute("href", `${setupUrl}.sha256`);
      await expect(zipChecksum).toHaveAttribute("href", `${url}.sha256`);
      await expect(page.getByRole("heading", { name: "Already using StudyApp? One-time update required" })).toBeVisible();
      await expect(page.getByRole("complementary", { name: /Already using/ })).toContainText("Settings → Update");
      await expect(page.getByRole("link", { name: /Portable ZIP/ })).toHaveAttribute("href", url);
      await page.keyboard.press("Tab");
      await expect(page.getByRole("link", { name: "Ελληνικά" })).toBeFocused();
      await page.keyboard.press("Tab");
      await expect(download).toBeFocused();
      await expect(page.locator("html")).toHaveAttribute("lang", "en");
      await expect(page.getByRole("link", { name: /README/u })).toBeVisible();
      await expect(page.getByRole("textbox", { name: "Talk Bar" })).toHaveCount(0);
      await expect(page.locator("script")).toHaveCount(1);
      await expect(page.locator("script[src], iframe")).toHaveCount(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    }
    await page.getByRole("link", { name: "Ελληνικά" }).click();
    await expect(page.locator("html")).toHaveAttribute("lang", "el");
    await expect(page.getByRole("heading", { name: "Πρώτη εκκίνηση" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Χρησιμοποιείς ήδη το StudyApp; Απαιτείται μία ενημέρωση" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Λήψη για Windows" })).toHaveAttribute("href", setupUrl);
    await expect(page.getByRole("link", { name: "Windows Setup SHA-256", exact: true })).toHaveAttribute("href", `${setupUrl}.sha256`);
    await expect(page.getByRole("link", { name: "Windows ZIP SHA-256", exact: true })).toHaveAttribute("href", `${url}.sha256`);
    await page.goto(`${origin}/el/?source=legacy#/workspace-beta`);
    await expect(page).toHaveURL(`${origin}/el/?source=legacy`);
    await expect(page.locator("html")).toHaveAttribute("lang", "el");
    // A real anchor is preserved; a legacy same-document hash is cleaned
    // without replacing/reloading the document or losing the language/query.
    await page.goto(`${origin}/el/?source=legacy#guides`);
    await expect(page).toHaveURL(`${origin}/el/?source=legacy#guides`);
    await page.evaluate(() => {
      document.body.dataset.sameDocument = "yes";
      window.location.hash = "/workspace-beta";
    });
    await expect(page).toHaveURL(`${origin}/el/?source=legacy`);
    await expect(page.locator("body")).toHaveAttribute("data-same-document", "yes");
    await page.evaluate(() => { window.location.hash = "/workspace-beta-other"; });
    await expect(page).toHaveURL(`${origin}/el/?source=legacy#/workspace-beta-other`);
    await page.getByRole("link", { name: "English" }).click();
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await page.goto(`${origin}/old/path`);
    await expect(page.getByRole("link", { name: "Download for Windows" })).toHaveAttribute("href", setupUrl);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
