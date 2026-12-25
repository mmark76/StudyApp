import { expect, test } from "@playwright/test";
import { openConnections, openWebSearchMenu } from "./workspace-dashboard";

for (const viewport of [{ width: 1917, height: 1077 }, { width: 390, height: 844 }]) {
  test(`Connections consolidates independent statuses and Web search stays below Talk Bar at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    const inference: string[] = [];
    let keyStatusCalls = 0;
    await page.route("https://api.github.com/**", route => route.abort());
    await page.route("https://ollama.com/**", route => { inference.push(route.request().url()); return route.abort(); });
    await page.route("**/api/local-model/*/ask", route => { inference.push(route.request().url()); return route.abort(); });
    await page.route("**/api/local-model/*/study", route => { inference.push(route.request().url()); return route.abort(); });
    await page.route("**/api/chatgpt-plan/ask", route => { inference.push(route.request().url()); return route.abort(); });
    await page.route("**/api/chatgpt-plan/connection", route => route.fulfill({ json: {
      connected: true, connectionState: "connected", planUsageAuthorized: true, scope: "current-windows-user",
    } }));
    await page.route("**/api/chatgpt-plan/models", route => route.fulfill({ json: { models: [{ slug: "chat-fixture", displayName: "Chat fixture" }] } }));
    await page.route("**/api/local-model/ollama/models", route => route.fulfill({ json: { models: ["local-model"], webReady: true } }));
    await page.route("**/api/local-model/lm-studio/models", route => route.fulfill({ status: 503, json: { error: "Unavailable" } }));
    await page.route("**/api/local-model/ollama/web-key/status", route => {
      keyStatusCalls++;
      return route.fulfill({ json: { configured: true, stored: true, environment: false, canStore: true } });
    });
    await page.goto("/#/workspace-beta");
    const header = page.locator(".workspace-beta-header");
    const trigger = header.locator(".studyapp-connections-trigger");
    await expect(trigger).toHaveAccessibleName("Connections · Server: On");
    await expect(trigger).toHaveAttribute("aria-expanded", "false");
    await expect(header.getByRole("button", { name: "Local Server · On" })).toHaveCount(0);
    await expect(header.locator(".studyapp-connections-trigger:visible")).toHaveCount(1);
    await expect(header.getByRole("button", { name: "AI options", exact: true })).toBeVisible();
    await expect(header.getByRole("button", { name: "Plugins", exact: true })).toBeVisible();
    await expect(header.getByRole("link", { name: /^Download for Windows/ })).toBeVisible();
    await expect(trigger.locator(".studyapp-header-dot")).toHaveAttribute("data-tone", "on");
    await expect(trigger).toHaveCSS("border-top-left-radius", "3px");
    await expect(page.locator(".workspace-beta-talk-input")).toHaveCSS("border-top-left-radius", "3px");
    await expect.poll(() => keyStatusCalls).toBeGreaterThan(0);

    await trigger.focus();
    await trigger.press("Enter");
    const panel = header.getByRole("region", { name: "Connection status and controls" });
    await expect(panel).toBeVisible();
    const previousKeyChecks = keyStatusCalls;
    for (const name of ["Local Server · On", "Ollama · Available", "LM Studio · Unavailable", "Sign in with ChatGPT · Connected", "Web search · Key configured"]) {
      await expect(panel.getByRole("button", { name, exact: true })).toBeVisible();
    }
    await expect(panel.getByRole("button", { name: /^OpenAI API ·/ })).toBeVisible();
    for (const name of ["Local Server · On", "Ollama · Available", "LM Studio · Unavailable", "Sign in with ChatGPT · Connected"]) {
      await expect(panel.getByRole("button", { name, exact: true }).locator(".studyapp-feature-beta")).toHaveCount(0);
    }
    await expect(panel.getByRole("button", { name: /^Web search ·/ }).locator(".studyapp-feature-beta")).toHaveText("BETA");
    await expect(panel.getByRole("button", { name: /^OpenAI API ·/ }).locator(".studyapp-feature-beta")).toHaveText("BETA");
    await expect(panel.getByRole("button", { name: /^OpenAI API ·/ }).locator(".studyapp-connection-cost")).toHaveText("Usage charges");
    await expect(panel.getByRole("button", { name: /^Gemini API ·/ }).locator(".studyapp-connection-cost")).toHaveText("Region / billing");
    await expect(panel.getByRole("button", { name: /^Qwen API ·/ }).locator(".studyapp-connection-cost")).toHaveText("Trial quota");
    await expect(panel.getByRole("button", { name: /^Ollama ·/ }).locator(".studyapp-connection-cost")).toHaveText("No API fee");
    await expect(panel.getByRole("button", { name: /^Web search ·/ }).locator(".studyapp-connection-cost")).toHaveText("Plan dependent");
    await expect(panel.getByRole("button", { name: "LM Studio · Unavailable", exact: true }).locator(".studyapp-header-dot")).toHaveAttribute("data-tone", "neutral");
    const panelBox = (await panel.boundingBox())!;
    expect(panelBox.x).toBeGreaterThanOrEqual(0);
    expect(panelBox.x + panelBox.width).toBeLessThanOrEqual(viewport.width);
    await page.keyboard.press("Tab");
    await expect(panel.getByRole("button", { name: "Local Server · On", exact: true })).toBeFocused();
    const webMenu = await openWebSearchMenu(page);
    const help = webMenu.getByText("Help ?", {exact:true});
    await expect(help).toBeVisible();
    await expect(webMenu.getByText(/not a verified online connection/)).not.toBeVisible();
    await help.click();
    await expect(webMenu.getByText(/not a verified online connection/)).toBeVisible();
    await help.click();
    await expect(webMenu.getByRole("button", { name: "API Keys" })).toBeVisible();
    expect(keyStatusCalls).toBe(previousKeyChecks);
    await page.keyboard.press("Escape");
    await expect(panel).toBeHidden();
    await expect(trigger).toBeFocused();

    await page.getByLabel("AI provider").selectOption("ollama");
    const talk = page.locator(".workspace-beta-talk-bar");
    const checkbox = talk.getByRole("checkbox", { name: "Search web" });
    await expect(talk.locator(".studyapp-talk-web-toggle .studyapp-feature-beta")).toHaveText("BETA");
    await expect(talk.getByLabel("AI provider").locator('option[value="openai-api"]')).toHaveText("OpenAI API · BETA");
    const composer = talk.getByRole("textbox", { name: "Talk Bar" });
    const query = talk.getByRole("searchbox");
    await expect(checkbox).toBeEnabled();
    await expect(page.locator(".studyapp-left-tools").getByRole("checkbox", { name: "Search web" })).toHaveCount(0);
    const composerBox = (await talk.locator(".workspace-beta-talk-input").boundingBox())!;
    expect((await checkbox.boundingBox())!.y).toBeGreaterThanOrEqual(composerBox.y + composerBox.height);
    await expect(query).toHaveCount(0);
    await openConnections(page);
    await talk.getByRole("textbox", { name: "Talk Bar" }).click();
    await expect(panel).toBeHidden();
    await talk.getByRole("textbox", { name: "Talk Bar" }).fill("Private question");
    await talk.getByLabel("Model", { exact: true }).selectOption("local-model");
    await checkbox.check();
    await expect(query).toHaveCount(0);
    await expect(talk.getByRole("textbox")).toHaveCount(1);
    await expect(composer).toHaveValue("Private question");
    await expect(composer).toBeInViewport();
    const send = talk.getByRole("button", { name: "Send to Ollama" });
    await expect(send).toBeEnabled();
    page.once("dialog", async dialog => { expect(dialog.message()).toContain("Private question"); await dialog.dismiss(); });
    await send.click();
    await expect(composer).toHaveValue("Private question");
    expect(inference).toEqual([]);
    await expect(page.locator(".studyapp-left-tools").getByRole("button", { name: "API Keys" })).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width + 1);
    await checkbox.uncheck();
    await expect(query).toHaveCount(0);

    await talk.getByLabel("AI provider").selectOption("chatgpt");
    await expect(checkbox).toHaveCount(0);
    await expect(query).toHaveCount(0);
    await openConnections(page);
    await expect(panel.getByRole("button", { name: "Web search · Key configured", exact: true })).toBeVisible();
    expect(inference).toEqual([]);
  });
}
