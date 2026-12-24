import { expect, test } from "@playwright/test";

test("Windows Local OpenAI API explicitly loads models and sends only the approved question", async ({ page }) => {
  const calls: { action: string; body: Record<string, unknown> }[] = [];
  let configured = false;
  await page.route("**/api/openai-api/*", (route) => {
    const action = new URL(route.request().url()).pathname.split("/").at(-1) ?? "";
    const body = route.request().postDataJSON();
    calls.push({ action, body });
    if (action === "save") configured = true;
    if (action === "models") return route.fulfill({ json: { models: [{ slug: "gpt-4.1-mini", displayName: "gpt-4.1-mini" }] } });
    if (action === "ask") return route.fulfill({ json: { answer: "Synthetic answer" } });
    return route.fulfill({ json: { configured } });
  });
  await page.goto("/#/workspace-beta");
  await page.getByRole("button", { name: "AI options", exact: true }).click();
  const options = page.getByRole("dialog", { name: "AI options", exact: true });
  await options.getByText("OpenAI API", { exact: true }).click();
  const key = options.getByLabel("OpenAI API key", { exact: true });
  await key.fill("sk-test-synthetic");
  await options.getByRole("button", { name: "Save API key" }).click();
  await expect(key).toHaveValue("");
  await expect(options.getByText("Key saved on this computer.")).toBeVisible();
  expect(calls.filter(({ action }) => action === "models")).toEqual([]);
  page.once("dialog", (dialog) => dialog.accept());
  await options.getByRole("button", { name: "Check key and load models" }).click();
  await expect(options.getByText(/Models loaded/)).toBeVisible();
  await options.getByRole("button", { name: "Close tool" }).click();
  await page.getByLabel("AI provider").selectOption("openai-api");
  await page.getByLabel("Model", { exact: true }).selectOption("gpt-4.1-mini");
  const input = page.getByRole("textbox", { name: "Talk Bar" });
  await input.fill("Only this synthetic question");
  page.once("dialog", (dialog) => dialog.dismiss());
  await input.press("Enter");
  expect(calls.filter(({ action }) => action === "ask")).toEqual([]);
  page.once("dialog", (dialog) => dialog.accept());
  await input.press("Enter");
  await expect(page.getByText("Synthetic answer")).toBeVisible();
  expect(calls.filter(({ action }) => action === "ask")).toEqual([
    { action: "ask", body: { question: "Only this synthetic question", model: "gpt-4.1-mini", confirmExternalRequest: true } },
  ]);
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain("sk-test-synthetic");
});
