import type { Page } from "@playwright/test";

/** Browser-only suite uses a Vite preview, not the native companion. */
export async function mockStudyOutputFolders(page: Page) {
  await page.route("**/api/study-output/*", route => route.fulfill({
    json: route.request().url().endsWith("/capability") ? { supported: true }
      : route.request().url().endsWith("/prepare") ? { prepared: true } : { saved: true },
  }));
}
