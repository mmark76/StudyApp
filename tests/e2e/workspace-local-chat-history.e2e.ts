import { streamFixture } from "./localTalkStreamFixture";
import { expect, test, type Page } from "@playwright/test";

test.use({ serviceWorkers: "block" });

type Pair = { id: string; question: string; answer: string };
const generation = "a".repeat(32);
const savedFixture: Pair = { id: "c".repeat(32), question: "Saved earlier question", answer: "Saved earlier answer" };

async function installHistoryFixture(page: Page, initialEnabled: boolean) {
  let enabled = initialEnabled;
  let revision = generation;
  let baseFolder = "C:\\Users\\Synthetic\\Documents";
  const ollama: Pair[] = [];
  const first: Pair[] = [savedFixture];
  const second: Pair[] = [{ id: "d".repeat(32), question: "Other connection question", answer: "Other connection answer" }];
  const appended: Record<string, unknown>[] = [];
  const payloads: Record<string, unknown>[] = [];
  const cloud: Record<string, unknown>[] = [];
  let account = "connection-a";
  let releaseCancel = () => {};
  const canceledResponseGate = new Promise<void>((resolve) => { releaseCancel = resolve; });
  const settings = () => ({ enabled, baseFolder, folder: baseFolder + "\\StudyApp\\Chat History", generation: revision });
  await page.route("**/api/chat-history/*", async (route) => {
    const path = route.request().url().split("/").at(-1);
    const body = route.request().postDataJSON() as Record<string, unknown>;
    const pairs = body.provider === "chatgpt" ? (body.connectionId === "connection-a" ? first : second) : ollama;
    if (path === "status") return route.fulfill({ json: settings() });
    if (path === "configure") {
      enabled = body.enabled === true;
      baseFolder = String(body.baseFolder);
      revision = "b".repeat(32);
      return route.fulfill({ json: settings() });
    }
    if (path === "read") return route.fulfill({ json: { generation: revision, turns: enabled ? pairs : [] } });
    if (path === "append") {
      if (!enabled || body.generation !== revision) return route.fulfill({ json: { saved: false } });
      appended.push(body);
      pairs.push({ id: String(body.id), question: String(body.question), answer: String(body.answer) });
      return route.fulfill({ json: { saved: true } });
    }
    if (path === "clear") {
      ollama.splice(0); first.splice(0); second.splice(0);
      revision = "e".repeat(32);
      return route.fulfill({ json: settings() });
    }
    return route.fulfill({ json: { opened: true } });
  });
  await page.route("**/api/chatgpt-plan/connection", (route) => route.fulfill({
    json: { connected: true, connectionState: "connected", planUsageAuthorized: true, scope: "current-windows-user", connectionId: account },
  }));
  await page.route("**/api/chatgpt-plan/models", (route) => route.fulfill({ json: { models: [{ slug: "model-a", displayName: "Model A" }] } }));
  await page.route("**/api/local-model/ollama/models", (route) => route.fulfill({ json: { models: ["local-model"], webReady: false } }));
  await page.route("**/api/local-model/lm-studio/models", (route) => route.fulfill({ json: { models: ["local-model"], webReady: false } }));
  await page.route("**/api/local-model/ollama/stream", async (route) => {
    const request = route.request().postDataJSON();
    payloads.push(request);
    if (request.message === "Fail") return route.fulfill({ contentType: "application/x-ndjson", body: '{"type":"start"}\n{"type":"error","message":"Synthetic failure"}\n' });
    if (request.message === "Cancel me") {
      await canceledResponseGate;
      return route.fulfill(streamFixture("Canceled answer")).catch(() => undefined);
    }
    return route.fulfill(streamFixture("Answer to " + request.message));
  });
  await page.route("**/api/chatgpt-plan/ask", (route) => {
    const request = route.request().postDataJSON();
    cloud.push(request);
    return route.fulfill({ json: { answer: "Answer to " + request.question } });
  });
  return { appended, payloads, cloud, ollama, releaseCancel, useAccount: (id: string) => { account = id; } };
}

async function ask(page: Page, text: string) {
  const box = page.getByRole("textbox", { name: "Talk Bar" });
  await box.fill(text);
  await box.press("Enter");
}

test("default history saves ordinary chat, matches settings typography, and respects opt-out", async ({ page }) => {
  const fixture = await installHistoryFixture(page, true);
  await page.goto("/#/workspace-beta");
  await page.getByLabel("AI provider").selectOption("ollama");
  await page.getByLabel("Model", { exact: true }).selectOption("local-model");
  await ask(page, "Default save question");
  await expect(page.getByText("Answer to Default save question", { exact: true })).toBeVisible();
  await expect.poll(() => fixture.appended.length).toBe(1);
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  const settings = page.frameLocator('iframe[name="studyapp-workspace-info-modal"]').getByRole("region", { name: "Chat history" });
  const enable = settings.getByRole("checkbox", { name: "Save chat history on this computer" });
  await expect(enable).toBeChecked();
  const styles = await settings.locator(".appearance-history-toggle").evaluate((label) => {
    const reference = label.parentElement!.querySelector("p")!;
    const a = getComputedStyle(label), b = getComputedStyle(reference);
    return { sameSize: a.fontSize === b.fontSize, sameFamily: a.fontFamily === b.fontFamily, distinctColor: a.color !== b.color };
  });
  expect(styles).toEqual({ sameSize: true, sameFamily: true, distinctColor: true });
  await enable.click();
  await expect(enable).not.toBeChecked();
  await expect(settings.getByText("History is off. Existing saved files are kept.")).toBeVisible();
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await page.reload();
  await page.getByLabel("AI provider").selectOption("ollama");
  await page.getByLabel("Model", { exact: true }).selectOption("local-model");
  await ask(page, "Disabled save question");
  await expect(page.getByText("Answer to Disabled save question", { exact: true })).toBeVisible();
  expect(fixture.appended).toHaveLength(1);
  expect(fixture.ollama).toHaveLength(1);
});

for (const [theme, color] of [["light", "rgb(173, 40, 49)"], ["dark", "rgb(255, 138, 128)"]] as const) {
  test(`Chat history toggle uses readable red without changing typography (${theme})`, async ({ page }) => {
    await installHistoryFixture(page, true);
    await page.addInitScript(theme => localStorage.setItem("studyapp-workspace-theme", theme), theme);
    await page.goto("/#/workspace-beta");
    const gear = page.getByRole("link", { name: "Settings", exact: true });
    await expect(gear.locator("svg")).toHaveCSS("width", "26px");
    await expect(gear.locator("svg")).toHaveCSS("height", "26px");
    await expect(gear).toHaveCSS("width", "44px");
    await expect(gear).toHaveCSS("height", "44px");
    await gear.click();
    const frame = page.frameLocator('iframe[name="studyapp-workspace-info-modal"]');
    await expect(frame.locator("html")).toHaveAttribute("data-workspace-theme", theme);
    const settings = frame.getByRole("region", { name: "Chat history" });
    await expect(settings.getByRole("checkbox", { name: "Save chat history on this computer" })).toBeChecked();
    const label = settings.locator(".appearance-history-toggle");
    await expect(label).toHaveCSS("color", color);
    const styles = await label.evaluate(element => {
      const current = getComputedStyle(element);
      const reference = getComputedStyle(element.parentElement!.querySelector("p")!);
      let background = "rgb(255, 255, 255)";
      for (let node: Element | null = element; node; node = node.parentElement) {
        const value = getComputedStyle(node).backgroundColor;
        if (value !== "rgba(0, 0, 0, 0)" && value !== "transparent") { background = value; break; }
      }
      const luminance = (rgb: string) => {
        const channels = rgb.match(/[\d.]+/gu)!.slice(0, 3).map(Number)
          .map(value => value / 255).map(value => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4);
        return .2126 * channels[0] + .7152 * channels[1] + .0722 * channels[2];
      };
      const a = luminance(current.color), b = luminance(background);
      return { sameSize: current.fontSize === reference.fontSize, sameFamily: current.fontFamily === reference.fontFamily,
        contrast: (Math.max(a, b) + .05) / (Math.min(a, b) + .05) };
    });
    expect(styles.sameSize).toBe(true);
    expect(styles.sameFamily).toBe(true);
    expect(styles.contrast).toBeGreaterThanOrEqual(4.5);
  });
}

test("ordinary local conversations save only after opt-in, reopen and resume explicitly", async ({ page }) => {
  const fixture = await installHistoryFixture(page, false);
  await page.goto("/#/workspace-beta");
  await page.getByLabel("AI provider").selectOption("ollama");
  await page.getByLabel("Model", { exact: true }).selectOption("local-model");
  await ask(page, "Before opt in");
  await expect(page.getByText("Answer to Before opt in", { exact: true })).toBeVisible();
  expect(fixture.appended).toHaveLength(0);

  await page.getByRole("link", { name: "Settings", exact: true }).click();
  const settings = page.frameLocator('iframe[name="studyapp-workspace-info-modal"]').getByRole("region", { name: "Chat history" });
  await expect(settings.getByText(/StudyApp\\Chat History/, { exact: false })).toBeVisible();
  page.once("dialog", async (dialog) => { expect(dialog.message()).toContain("Folder synchronization"); await dialog.accept(); });
  const enable = settings.getByRole("checkbox", { name: "Save chat history on this computer" });
  await enable.click();
  await expect(enable).toBeChecked();
  await expect(settings.getByText("Local history enabled.")).toBeVisible();
  await page.getByRole("button", { name: "Close", exact: true }).click();

  await ask(page, "Saved question");
  await expect(page.getByText("Answer to Saved question", { exact: true })).toBeVisible();
  await expect.poll(() => fixture.appended.length).toBe(1);
  expect(fixture.appended[0]).toMatchObject({ provider: "ollama", question: "Saved question", answer: "Answer to Saved question" });
  await page.reload();
  await page.getByLabel("AI provider").selectOption("ollama");
  await expect(page.getByText("Saved question", { exact: true })).toBeVisible();
  await expect(page.getByText("Before opt in", { exact: true })).toHaveCount(0);
  await page.getByLabel("Model", { exact: true }).selectOption("local-model");

  await ask(page, "New session question");
  await expect(page.getByText("Answer to New session question", { exact: true })).toBeVisible();
  expect(fixture.payloads.at(-1)).not.toHaveProperty("conversationHistory");
  await page.getByRole("button", { name: "Resume saved conversation" }).click();
  await ask(page, "Continued question");
  await expect(page.getByText("Answer to Continued question", { exact: true })).toBeVisible();
  expect(fixture.payloads.at(-1)?.conversationHistory).toEqual([
    { question: "Saved question", answer: "Answer to Saved question" },
    { question: "New session question", answer: "Answer to New session question" },
  ]);
  await expect.poll(() => fixture.appended.length).toBe(3);
  await expect(page.getByRole("checkbox", { name: "Study mode" })).toHaveCount(0);
  await page.locator(".studyapp-left-tools input[type=file]").setInputFiles({
    name: "private-fixture.txt", mimeType: "text/plain", buffer: Buffer.from("Synthetic source material"),
  });
  await ask(page, "Which files did I select?");
  await expect(page.getByText("Answer to Which files did I select?", { exact: true })).toBeVisible();
  expect(fixture.payloads.at(-1)?.selectedPdfs).toEqual(["private-fixture.txt"]);
  expect(fixture.payloads.at(-1)?.agent).toBe(false);
  expect(fixture.appended.length).toBe(3);
  await page.getByRole("button", { name: "Clear files" }).click();
  await ask(page, "Fail");
  await expect(page.getByText("Synthetic failure")).toBeVisible();
  expect(fixture.appended.length).toBe(3);
  await ask(page, "Cancel me");
  await expect.poll(() => fixture.payloads.at(-1)?.message).toBe("Cancel me");
  await page.getByRole("button", { name: "Cancel request" }).click();
  await expect(page.getByRole("button", { name: "Cancel request" })).toHaveCount(0);
  fixture.releaseCancel();
  await expect(page.getByText("Canceled answer", { exact: true })).toHaveCount(0);
  expect(fixture.appended.length).toBe(3);

  await page.getByRole("link", { name: "Settings", exact: true }).click();
  page.once("dialog", (dialog) => dialog.accept());
  await settings.getByRole("button", { name: "Delete saved history" }).click();
  await expect(settings.getByText("Saved chat history deleted.")).toBeVisible();
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await page.reload();
  await page.getByLabel("AI provider").selectOption("ollama");
  await expect(page.getByText("Saved question", { exact: true })).toHaveCount(0);
});

test("restored ChatGPT history never replays automatically; explicit resume is bounded and connection-specific", async ({ page }) => {
  const fixture = await installHistoryFixture(page, true);
  await page.goto("/#/workspace-beta");
  await page.getByLabel("AI provider").selectOption("chatgpt");
  await expect(page.getByLabel("Model", { exact: true })).toHaveValue("model-a");
  await expect(page.getByText(savedFixture.question, { exact: true })).toBeVisible();
  expect(fixture.cloud).toEqual([]);
  await ask(page, "First fresh question");
  await expect(page.getByText("Answer to First fresh question", { exact: true })).toBeVisible();
  expect(fixture.cloud[0]).not.toHaveProperty("conversationHistory");
  page.once("dialog", (dialog) => dialog.dismiss());
  await page.getByRole("button", { name: "Resume saved conversation" }).click();
  await expect(page.getByRole("button", { name: "Resume saved conversation" })).toBeVisible();
  page.once("dialog", async (dialog) => { expect(dialog.message()).toContain("6,000 characters"); await dialog.accept(); });
  await page.getByRole("button", { name: "Resume saved conversation" }).click();
  await ask(page, "Explicit continuation");
  await expect(page.getByText("Answer to Explicit continuation", { exact: true })).toBeVisible();
  expect(fixture.cloud[1]).toMatchObject({ confirmConversationHistory: true, connectionId: "connection-a", conversationHistory: [
    { question: savedFixture.question, answer: savedFixture.answer },
    { question: "First fresh question", answer: "Answer to First fresh question" },
  ] });
  fixture.useAccount("connection-b");
  await page.reload();
  await page.getByLabel("AI provider").selectOption("chatgpt");
  await expect(page.getByText("Other connection question", { exact: true })).toBeVisible();
  await expect(page.getByText(savedFixture.question, { exact: true })).toHaveCount(0);
  await expect(page.getByText("Explicit continuation", { exact: true })).toHaveCount(0);
});
