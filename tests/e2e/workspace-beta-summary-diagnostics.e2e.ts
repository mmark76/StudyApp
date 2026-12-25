import { expect, test } from "@playwright/test";
import { mockStudyOutputFolders } from "./study-output-fixture";
import { openTools } from "./workspace-dashboard";

test.use({ serviceWorkers: "block" });

const failures = [
  ["sampled-summary-incomplete", "Ollama stopped without returning a complete summary."],
  ["sampled-summary-format", "Ollama returned a summary in an invalid format."],
  ["sampled-summary-citations", "Ollama returned missing or invalid source references."],
  ["local-summary-provider", "Ollama could not complete a local summary request."],
] as const;

for (const [code, message] of failures) {
  test(`complete local summary displays ${code} without saving`, async ({ page }) => {
    let calls = 0;
    await page.route("**/api/local-model/ollama/models", (route) =>
      route.fulfill({ json: { models: ["offline-model"], webReady: false } }));
    await page.route("**/api/local-model/ollama/summarize-parts", (route) => {
      calls += 1;
      expect(route.request().postDataJSON()).toMatchObject({ phase: "extract", final: true, parts: [{ sourceIds: [1] }] });
      return route.fulfill({ status: 502, json: { code, error: "Synthetic provider detail must not be shown" } });
    });
    await page.goto("/#/workspace-beta");
    await page.getByLabel("AI provider").selectOption("ollama");
  await page.getByLabel("Model", { exact: true }).selectOption("offline-model");
    await page.locator(".studyapp-left-tools input[type=file]").setInputFiles({
      name: "biology.txt", mimeType: "text/plain", buffer: Buffer.from("Mitochondria produce most ATP in many eukaryotic cells."),
    });
    await openTools(page);
    await page.getByRole("button", { name: "Summary of Uploaded Material", exact: true }).click();
    const tool = page.getByRole("dialog", { name: "Summary of Uploaded Material", exact: true });
    await tool.getByRole("button", { name: "With AI", exact: true }).click();
    const summary = tool.getByRole("region", { name: "AI summary", exact: true });
    await expect(summary.getByRole("alert")).toContainText(message);
    await expect(summary.getByRole("alert")).toContainText("No draft was saved.");
    await expect(summary.getByRole("alert")).not.toContainText("Synthetic provider detail");
    await expect(summary.getByRole("button", { name: "Save summary", exact: true })).toHaveCount(0);
    expect(calls).toBe(1);
  });
}

// The production companion disk API is mocked in browser-only tests.
test.beforeEach(({ page }) => mockStudyOutputFolders(page));
