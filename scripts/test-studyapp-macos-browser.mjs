import assert from "node:assert/strict";
import { chromium } from "playwright";

const origin = "http://127.0.0.1:8767";
const browser = await chromium.launch({ args: ["--no-proxy-server"] });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  // This smoke test uses only the packaged localhost app, not any live model
  // or cloud service. Browser requests outside the exact origin are blocked.
  await page.route("**/*", route => new URL(route.request().url()).origin === origin
    ? route.continue() : route.abort());
  await page.goto(origin);
  await page.getByRole("textbox", { name: "Talk Bar", exact: true }).waitFor();
  const providers = page.getByLabel("AI provider", { exact: true });
  const available = await providers.locator("option").evaluateAll(options =>
    options.filter(option => !option.disabled).map(option => option.value));
  assert(available.includes("ollama") && available.includes("lm-studio"), JSON.stringify(available));
  assert(!available.includes("chatgpt"), "Unsupported ChatGPT connection must not be selectable");
  assert.deepEqual(await providers.locator("option").evaluateAll(options => options.filter(option => option.value.endsWith("-api")).map(option => option.value)), [], "Direct cloud APIs must be hidden in portable Talk Bar");
  const downloads = page.locator(".workspace-beta-header").getByRole("link", { name: "Downloads", exact: true });
  await downloads.waitFor();
  assert.equal(await downloads.getAttribute("href"), "https://studyapp.markellosecosystem.com/");

  // Preserve the new compact Plugins catalogue, but never offer Windows
  // installer actions or shortcuts in the portable macOS bundle.
  await page.locator(".workspace-beta-header").getByRole("button", { name: "Plugins", exact: true }).click();
  const catalog = page.getByRole("dialog", { name: "Plugins", exact: true });
  const writer = catalog.getByRole("article", { name: "Writer & Translator" });
  const writerStatus = writer.locator(".workspace-plugin-state");
  await writerStatus.getByText("Unavailable", { exact: true }).waitFor();
  assert.equal(await writerStatus.locator("i").getAttribute("data-active"), "false");
  assert.equal(await writer.getByText("Writer is currently available only on Windows.", { exact: true }).isVisible(), false);
  await writer.getByRole("button", { name: "Writer & Translator", exact: true }).click();
  await writer.getByText("Writer is currently available only on Windows.", { exact: true }).waitFor();
  assert.equal(await writer.getByRole("button", { name: "Check installer" }).count(), 0);
  assert.equal(await writer.getByRole("button", { name: "Open Writer", exact: true }).count(), 0);
  assert.equal(await writer.getByRole("button", { name: "Enable", exact: true }).count(), 0);
  await catalog.getByRole("button", { name: "Close tool" }).click();

  // Actual manual study workflow from the right-hand Tools panel.
  await page.getByRole("button", { name: "Learning Goals", exact: true }).click();
  const tool = page.getByRole("dialog", { name: "Learning Goals", exact: true });
  await tool.getByRole("button", { name: "Manual", exact: true }).click();
  await tool.frameLocator("iframe").getByRole("heading", { name: "Learning Goals", exact: true }).waitFor();
  await tool.getByRole("button", { name: "Close tool" }).click();

  // Manual roadmaps still save to the app database on macOS, but the
  // companion capability check prevents Windows Documents operations.
  const outputActions = [];
  page.on("request", request => {
    const path = new URL(request.url()).pathname;
    if (path.startsWith("/api/study-output/")) outputActions.push(path.split("/").at(-1));
  });
  await page.getByRole("button", { name: "Study Roadmaps", exact: true }).click();
  const roadmapDialog = page.getByRole("dialog", { name: "Study Roadmaps", exact: true });
  const roadmap = roadmapDialog.getByRole("region", { name: "Study Roadmaps", exact: true });
  assert.deepEqual(outputActions, []);
  const capability = page.waitForResponse(response => response.url().endsWith("/api/study-output/capability"));
  await roadmap.getByRole("button", { name: "Create manually" }).click();
  assert.deepEqual(await (await capability).json(), { supported: false });
  await roadmap.getByLabel("Roadmap title").fill("Synthetic macOS roadmap");
  await roadmap.getByLabel("Contents", { exact: true }).fill("Review the synthetic notes.");
  await roadmap.getByRole("button", { name: "Save roadmap", exact: true }).click();
  await roadmap.getByText("Roadmap saved.", { exact: true }).waitFor();
  await roadmap.getByText("Saved in StudyApp. File copies to Documents are available on Windows only for now.", { exact: true }).waitFor();
  await roadmap.getByText("Synthetic macOS roadmap", { exact: true }).waitFor();
  assert.deepEqual(outputActions, ["capability"]);
  await roadmapDialog.getByRole("button", { name: "Close tool" }).click();

  // Exercise the same Stop server action that the user sees, not an OS-wide
  // kill command. The Python parent then verifies termination of its listener.
  await page.getByRole("button", { name: /^Connections/u }).click();
  assert.equal(await page.locator(".studyapp-connections-panel button[aria-controls$=\"-api\"]").count(), 0, "Direct cloud settings must be hidden in portable Connections");
  await page.getByRole("button", { name: /^Local Server/u }).click();
  assert.equal(await page.getByRole("button", { name: "Configure Start launcher" }).count(), 0);
  assert.equal(await page.locator('a[href="studyapp-start://start"]').count(), 0);
  page.once("dialog", async dialog => {
    assert(dialog.message().includes("Stop StudyApp Local"));
    await dialog.accept();
  });
  await page.getByRole("button", { name: "Stop server", exact: true }).click();
  await page.getByText("Run the portable launcher to start the server again.", { exact: true }).waitFor();
  assert.equal(await page.locator('a[href="studyapp-start://start"]').count(), 0);
  console.log("Verified macOS packaged browser UI, local providers, manual tool, platform gating and Stop server.");
} finally {
  await browser.close();
}
