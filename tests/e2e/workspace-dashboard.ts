import { test as base, type Page } from "@playwright/test";

// Use the same build and server for Web behavior on a distinct origin.
export const webTest = base.extend({
  baseURL: async ({ baseURL }, use) => {
    if (!baseURL) throw new Error("Workspace test server is required");
    const url = new URL(baseURL);
    url.hostname = "localhost";
    await use(url.href);
  },
});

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
  const localTools = page.locator(".workspace-beta-phase-tools #workspace-tools-title");
  if (await localTools.count()) {
    const restore = page.getByRole("button", { name: "Show Tools panel", exact: true });
    if (await restore.isVisible()) await restore.click();
    return;
  }
  await openDisclosure(page, ".workspace-beta-tools-menu");
}

export async function openAiOptions(page: Page) {
  if (await page.locator(".workspace-beta-ai-options").isVisible()) return;
  await page.locator(".workspace-beta-ai-options-trigger").click();
}

export async function openConnections(page: Page) {
  const trigger = page.locator(".studyapp-connections-trigger");
  if (await trigger.getAttribute("aria-expanded") !== "true") await trigger.click();
  return page.locator(".studyapp-connections-panel");
}

export async function openWebSearchMenu(page: Page) {
  await openConnections(page);
  const trigger = page.getByRole("button", { name: /^(?:Web search|Αναζήτηση στον ιστό) · /u });
  if (await trigger.getAttribute("aria-expanded") !== "true") await trigger.click();
  return page.getByRole("region", { name: /^(?:Web search|Αναζήτηση στον ιστό)$/u });
}

export async function openLocalChatMenu(page: Page) {
  await openConnections(page);
  const trigger = page.getByRole("button", { name: /^(?:Sign in with |Σύνδεση με )?ChatGPT · /u });
  if (await trigger.getAttribute("aria-expanded") !== "true") await trigger.click();
  return page.getByRole("region", { name: "ChatGPT", exact: true });
}

export async function openLocalChat(page: Page) {
  const menu = await openLocalChatMenu(page);
  await menu.getByRole("button", { name: "Open Chat", exact: true }).click();
}
