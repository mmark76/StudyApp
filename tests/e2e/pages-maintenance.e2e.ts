import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { once } from "node:events";

test("the maintenance worker retires the cached Web app and preserves other storage", async ({ page }) => {
  const newWorker = await readFile("ops/pages-maintenance-sw.js", "utf8");
  let maintenance = false;
  const server = createServer((request, response) => {
    if (request.url === "/sw.js") {
      response.writeHead(200, { "Content-Type": "application/javascript", "Cache-Control": "no-store" });
      response.end(maintenance ? newWorker : oldWorker);
      return;
    }
    response.writeHead(200, { "Content-Type": "text/html" });
    response.end("<h1>Maintenance</h1>");
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Missing test server address.");
  const scope = `http://127.0.0.1:${address.port}/`;
  const cacheName = `workbox-precache-v2-${scope}`;
  const oldWorker = `
    self.addEventListener("install", (event) => {
      event.waitUntil(caches.open(${JSON.stringify(cacheName)}).then((cache) =>
        cache.put("/", new Response("<h1>Old Workspace</h1>", { headers: { "Content-Type": "text/html" } }))
      ).then(() => self.skipWaiting()));
    });
    self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));
    self.addEventListener("fetch", (event) => {
      if (event.request.mode === "navigate") event.respondWith(caches.match("/"));
    });
  `;
  try {
    await page.goto(scope);
    await page.evaluate(async () => {
      localStorage.setItem("studyapp.test", "existing data");
      await caches.open("other-cache");
      await navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" });
      await navigator.serviceWorker.ready;
    });
    await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
    await page.reload();
    await expect(page.getByRole("heading", { name: "Old Workspace" })).toBeVisible();
    maintenance = true;
    await page.evaluate(async () => { await (await navigator.serviceWorker.getRegistration())?.update(); });
    await expect.poll(() => page.evaluate((name) => caches.has(name), cacheName)).toBe(false);
    await page.reload();
    await expect(page.getByRole("heading", { name: "Maintenance" })).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem("studyapp.test"))).toBe("existing data");
    expect(await page.evaluate(() => caches.has("other-cache"))).toBe(true);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
