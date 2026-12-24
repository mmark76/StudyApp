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
  assert(!available.includes("chatgpt") && !available.includes("openai-api"), "Unsupported cloud connections must not be selectable");

  // Actual manual study workflow from the right-hand Tools panel.
  await page.getByRole("button", { name: "Learning Goals", exact: true }).click();
  const tool = page.getByRole("dialog", { name: "Learning Goals", exact: true });
  await tool.getByRole("button", { name: "Manual", exact: true }).click();
  await tool.frameLocator("iframe").getByRole("heading", { name: "Learning Goals", exact: true }).waitFor();
  await tool.getByRole("button", { name: "Close tool" }).click();

  // Exercise the same Stop server action that the user sees, not an OS-wide
  // kill command. The Python parent then verifies termination of its listener.
  await page.getByRole("button", { name: /^Connections/u }).click();
  await page.getByRole("button", { name: /^Local Server/u }).click();
  page.once("dialog", async dialog => {
    assert(dialog.message().includes("Stop StudyApp Local"));
    await dialog.accept();
  });
  await page.getByRole("button", { name: "Stop server", exact: true }).click();
  console.log("Verified macOS packaged browser UI, local providers, manual tool, platform gating and Stop server.");
} finally {
  await browser.close();
}
