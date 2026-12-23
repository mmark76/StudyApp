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
