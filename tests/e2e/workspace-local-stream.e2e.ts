import { expect, test } from "@playwright/test";

test.use({ serviceWorkers: "block" });

for (const provider of ["ollama", "lm-studio"] as const) {
  test(`${provider} streams provisional text, saves only on completion, and cancels exact run`, async ({ page }) => {
    const appended: unknown[] = [];
    await page.route("**/api/local-session", (route) => route.fulfill({ json: { ok: true } }));
    await page.route("**/api/chatgpt-plan/connection", (route) => route.fulfill({ json: {
      connected: false, planUsageAuthorized: false, connectionState: "disconnected", scope: "current-windows-user",
    } }));
    await page.route("**/api/local-model/*/models", (route) => route.fulfill({ json: { models: ["fixture"], webReady: false } }));
    await page.route("**/api/chat-history/*", (route) => {
      const action = route.request().url().split("/").at(-1);
      if (action === "append") { appended.push(route.request().postDataJSON()); return route.fulfill({ json: { saved: true } }); }
      return route.fulfill({ json: action === "read" ? { generation: "a".repeat(32), turns: [] } :
        { enabled: true, baseFolder: "C:\\Fixture", folder: "C:\\Fixture\\Chat History", generation: "a".repeat(32) } });
    });
    await page.addInitScript(() => {
      const realFetch = window.fetch;
      let controller: ReadableStreamDefaultController<Uint8Array>;
      const state = { runId: "", cancelled: "", endpoint: "" };
      const stub = { state, emit: (line: string) => {
        const bytes = new TextEncoder().encode(line + "\n");
        for (const byte of bytes) controller.enqueue(new Uint8Array([byte]));
      }, close: () => controller.close(), fail: () => controller.error(new TypeError("private raw transport details")) };
      Object.assign(window, { localStreamStub: stub });
      window.fetch = async (input, init) => {
        const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
        if (url.endsWith("/stream/cancel")) {
          state.cancelled = JSON.parse(String(init?.body)).runId;
          return new Response('{"ok":true}', { headers: { "Content-Type": "application/json" } });
        }
        if (/\/api\/local-model\/(ollama|lm-studio)\/stream$/.test(url)) {
          state.runId = JSON.parse(String(init?.body)).runId;
          state.endpoint = url;
          return new Response(new ReadableStream<Uint8Array>({ start(c) {
            controller = c;
            stub.emit('{"type":"start"}');
            stub.emit('{"type":"text","text":"Αρχή"}');
          } }), { headers: { "Content-Type": "application/x-ndjson" } });
        }
        return realFetch(input, init);
      };
    });
    await page.goto("/#/workspace-beta");
    if (provider !== "ollama") await page.getByLabel("AI provider").selectOption(provider);
    await page.getByLabel("Model", { exact: true }).selectOption("fixture");
    const box = page.getByRole("textbox", { name: "Talk Bar" });
    await box.fill("Synthetic question");
    await box.press("Enter");
    await expect(page.getByRole("article", { name: "Provisional answer" })).toContainText("Αρχή");
    expect(appended).toHaveLength(0);
    await page.evaluate(() => {
      const stub = (window as unknown as {localStreamStub: {emit: (line: string) => void; close: () => void}}).localStreamStub;
      stub.emit('{"type":"text","text":" τέλος"}');
      stub.emit('{"type":"complete","answer":"Αρχή τέλος","sources":[]}');
      stub.close();
    });
    await expect(page.getByText("Αρχή τέλος", { exact: true })).toBeVisible();
    await expect.poll(() => appended.length).toBe(1);

    await box.fill("Cancel this");
    await box.press("Enter");
    await expect(page.getByRole("article", { name: "Provisional answer" })).toBeVisible();
    const id = await page.evaluate(() => (window as unknown as {localStreamStub: {state: {runId: string}}}).localStreamStub.state.runId);
    await page.getByRole("button", { name: "Cancel request", exact: true }).click();
    await expect(page.getByRole("article", { name: "Provisional answer" })).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => (window as unknown as {localStreamStub: {state: {cancelled: string}}}).localStreamStub.state.cancelled)).toBe(id);
    expect(appended).toHaveLength(1);

    await box.fill("Truncated reply");
    await box.press("Enter");
    await expect(page.getByRole("article", { name: "Provisional answer" })).toBeVisible();
    await page.evaluate(() => (window as unknown as {localStreamStub: {close: () => void}}).localStreamStub.close());
    await expect(page.getByText("The local model disconnected before completing its answer.")).toBeVisible();
    await expect(page.getByRole("article", { name: "Provisional answer" })).toHaveCount(0);
    expect(appended).toHaveLength(1);

    await box.fill("Invalid stream");
    await box.press("Enter");
    await expect(page.getByRole("article", { name: "Provisional answer" })).toBeVisible();
    await page.evaluate(() => (window as unknown as {localStreamStub: {emit: (line: string) => void}}).localStreamStub.emit("malformed-private-json"));
    await expect(page.getByRole("alert")).toContainText("The local server sent invalid streaming data.");
    await expect(page.getByText("malformed-private-json", { exact: false })).toHaveCount(0);
    expect(appended).toHaveLength(1);

    await box.fill("Transport failure");
    await box.press("Enter");
    await expect(page.getByRole("article", { name: "Provisional answer" })).toBeVisible();
    await page.evaluate(() => (window as unknown as {localStreamStub: {fail: () => void}}).localStreamStub.fail());
    await expect(page.getByRole("alert")).toContainText("Connection to StudyApp Local was interrupted.");
    await expect(page.getByRole("article", { name: "Provisional answer" })).toHaveCount(0);
    expect(appended).toHaveLength(1);
  });
}
