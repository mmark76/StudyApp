import { expect, test } from "@playwright/test";

test("Connections controls only the dedicated Ollama run and confirms Stop", async ({ page }) => {
  const runId = "a".repeat(32);
  let controlled = false;
  let external = false;
  const actions: string[] = [];
  await page.route("**/api/chatgpt-plan/connection", (route) => route.fulfill({
    json: { connected: false, planUsageAuthorized: false, connectionState: "disconnected" },
  }));
  await page.route("**/api/local-model/ollama/runner/*", (route) => {
    const action = route.request().url().split("/").at(-1) ?? "";
    if (action !== "status") actions.push(action);
    if (action === "start") controlled = true;
    if (action === "stop") {
      expect(route.request().postDataJSON()).toEqual({ runId, confirmStop: true });
      controlled = false;
      external = true;
    }
    return route.fulfill({ json: controlled ? { state: "ready", runId }
      : { state: external ? "external-ready" : "off" } });
  });
  await page.goto("/#/workspace-beta");
  await page.getByRole("button", { name: /^Connections/ }).click();
  await page.getByRole("button", { name: /^Ollama ·/ }).click();
  await page.getByRole("button", { name: "Start Ollama", exact: true }).click();
  await expect(page.getByText("StudyApp-owned Ollama is ready.")).toBeVisible();
  const stop = page.getByRole("button", { name: "Stop Ollama", exact: true });
  page.once("dialog", (dialog) => void dialog.dismiss());
  await stop.click();
  expect(actions).toEqual(["start"]);
  page.once("dialog", (dialog) => void dialog.accept());
  await stop.click();
  await expect(page.getByText(/StudyApp did not start it/)).toBeVisible();
  await expect(stop).toHaveCount(0);
  expect(actions).toEqual(["start", "stop"]);
});


test("Add Model is compact, local only, consent-gated, cancellable, and refreshes the model selector", async ({ page }) => {
  const runId = "b".repeat(32);
  let state = "idle";
  let models = ["qwen3:4b"];
  const requests: string[] = [];
  await page.route("**/api/chatgpt-plan/connection", route => route.fulfill({ json: {
    connected: false, planUsageAuthorized: false, connectionState: "disconnected",
  } }));
  await page.route("**/api/local-model/ollama/models", route => route.fulfill({ json: { models, webReady: false } }));
  await page.route("**/api/local-model/ollama/runner/status", route => route.fulfill({ json: { state: "ready", runId } }));
  await page.route("**/api/local-model/ollama/pull/*", route => {
    const action = route.request().url().split("/").at(-1) ?? "";
    if (action === "start") {
      expect(route.request().postDataJSON()).toEqual({ model: "qwen3:8b", confirmed: true });
      requests.push(action);
      state = "running";
    } else if (action === "cancel") {
      expect(route.request().postDataJSON()).toEqual({ runId });
      requests.push(action);
      state = "cancelled";
    }
    return route.fulfill({ json: state === "idle" ? { state } : { state, runId, model: "qwen3:8b",
      phase: state === "running" ? "downloading" : "finished", completed: 25, total: 100 } });
  });
  await page.goto("/#/workspace-beta");
  await expect(page.getByText("Add Model", { exact: true })).not.toBeVisible();
  expect(requests).toEqual([]);
  await page.getByRole("button", { name: /^Connections/ }).click();
  await page.getByRole("button", { name: /^Ollama ·/ }).click();
  await page.getByText("Add Model", { exact: true }).click();
  const field = page.getByLabel("Model name", { exact: true });
  const button = page.getByRole("button", { name: "Download model", exact: true });
  await expect(page.getByRole("link", { name: "Ollama model library" })).toHaveAttribute("href", "https://ollama.com/library");
  await field.fill("qwen3:cloud");
  await button.click();
  await expect(page.getByText(/not a URL or cloud model/)).toBeVisible();
  expect(requests).toEqual([]);
  await field.fill("qwen3:8b");
  page.once("dialog", dialog => void dialog.dismiss());
  await button.click();
  expect(requests).toEqual([]);
  page.once("dialog", dialog => void dialog.accept());
  await button.click();
  await expect(page.getByLabel("Current layer download")).toHaveAttribute("value", "25");
  await page.getByRole("button", { name: "Cancel download" }).click();
  await expect(page.getByText(/Download cancelled/)).toBeVisible();
  expect(requests).toEqual(["start", "cancel"]);
  page.once("dialog", dialog => void dialog.accept());
  await button.click();
  await expect(page.getByRole("button", { name: "Cancel download" })).toBeVisible();
  models = [...models, "qwen3:8b"];
  state = "completed";
  await expect(page.getByText(/Download completed/)).toBeVisible();
  await expect(page.getByLabel("Model", { exact: true }).locator('option[value="qwen3:8b"]')).toHaveCount(1);
  expect(requests).toEqual(["start", "cancel", "start"]);
});
