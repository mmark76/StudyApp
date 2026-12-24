import { expect, test } from "@playwright/test";
import { openTools } from "./workspace-dashboard";

const tools = [
  ["Learning Goals", "Manual", "/#/core-knowledge?view=goals"],
  ["Key Points", "Manual", "/#/core-knowledge?view=key-points"],
  ["Important Terms", "Manual", "/#/core-knowledge?view=terms"],
  ["Summary of Uploaded Material", "Manual", "/#/summary?workspace=beta"],
  ["Flashcards", "My flashcards", "/#/flashcards"],
  ["Quiz", "Manual", "/#/quiz"],
] as const;

for (const width of [1440, 390]) {
  test(`Local tool chooser appears exactly once per open at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const providerRequests: string[] = [];
    await page.route("**/api/**", async route => {
      // Local status/model discovery uses POST too; only allow these known read-only checks.
      const path = new URL(route.request().url()).pathname;
      const statusPaths = ["/api/openai-api/status", "/api/claude-api/status", "/api/gemini-api/status", "/api/grok-api/status", "/api/deepseek-api/status", "/api/qwen-api/status", "/api/kimi-api/status", "/api/mistral-api/status", "/api/minimax-api/status", "/api/glm-api/status", "/api/runpod-api/status", "/api/local-model/ollama/web-key/status", "/api/chat-history/status", "/api/local-model/ollama/models"];
      if (route.request().method() === "POST" && !statusPaths.includes(path)) providerRequests.push(path);
      await route.fulfill({ json: {} });
    });
    await page.goto("/#/workspace-beta");
    await page.getByRole("textbox", { name: "Talk Bar" }).fill("Keep my conversation");
    for (const [name, manual, path] of tools) {
      await openTools(page);
      const trigger = page.getByRole("button", { name, exact: true });
      const dialog = page.getByRole("dialog", { name, exact: true });
      const frame = dialog.locator("iframe");
      const chooser = dialog.getByRole("group", { name: "Tool mode" });
      await trigger.click();
      await expect(chooser).toBeVisible();
      await expect(chooser.getByRole("button")).toHaveCount(2);
      await expect(frame).toHaveCount(0);
      await chooser.getByRole("button", { name: manual, exact: true }).click();
      await expect(frame).toHaveAttribute("src", path);
      await expect(chooser).toHaveCount(0);
      await dialog.getByRole("button", { name: "Close tool" }).click();
      await expect(trigger).toBeFocused();
      await trigger.click();
      await expect(chooser).toBeVisible();
      await chooser.getByRole("button", { name: "With AI", exact: true }).click();
      await expect(chooser).toHaveCount(0);
      await expect(frame).toHaveCount(0);
      await expect(dialog.getByText(/Choose (a study file|one source file)/i)).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);
      await expect(trigger).toBeFocused();
    }
    await expect(page.getByRole("textbox", { name: "Talk Bar" })).toHaveValue("Keep my conversation");
    expect(providerRequests).toEqual([]);
  });
}
