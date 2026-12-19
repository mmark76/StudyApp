import type { Page } from "@playwright/test";

async function openDisclosure(page: Page, selector: string) {
  const disclosure = page.locator(selector);
  if (await disclosure.getAttribute("open") === null) {
    await disclosure.locator(":scope > summary").click();
  }
}

export function openAppMenu(page: Page) {
  return openDisclosure(page, ".workspace-beta-dashboard-menu");
}

export async function openAbout(page: Page) {
  await openAppMenu(page);
  await openDisclosure(page, ".workspace-beta-dashboard-about");
}

export function openWorkspaceMenu(page: Page) {
  return openDisclosure(page, ".workspace-beta-phase-workspace .workspace-beta-column-menu");
}

export function openSourcesMenu(page: Page) {
  return openDisclosure(page, ".workspace-beta-phase-sources .workspace-beta-column-menu");
}

export async function openSources(page: Page) {
  await openSourcesMenu(page);
  await page.getByRole("button", { name: "Sources", exact: true }).click();
}

export async function openTools(page: Page) {
  await openWorkspaceMenu(page);
  await openDisclosure(page, ".workspace-beta-tools-menu");
}

export async function openAiOptions(page: Page) {
  if (await page.locator(".workspace-beta-ai-options").isVisible()) return;
  await openWorkspaceMenu(page);
  await page.getByRole("button", { name: "AI Assistant", exact: true }).click();
}

export async function openAgent(page: Page) {
  await openWorkspaceMenu(page);
  const agent = page.getByRole("button", { name: "AI Agent bar", exact: true });
  if (await agent.getAttribute("aria-expanded") !== "true") {
    await agent.click();
  } else {
    const expand = page.getByRole("button", { name: "Show AI Agent panel", exact: true });
    if (await expand.isVisible()) await expand.click();
  }
}
