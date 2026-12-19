import { expect, test } from "@playwright/test";
import { openAppMenu, openTools } from "./workspace-dashboard";

test("the Sources plus opens the real add form and shows the saved text in Workspace", async ({ page }) => {
  await page.goto("/#/workspace-beta");
  await expect(page.locator(".workspace-beta-ai-option, .workspace-beta-tools-grid > button:visible")).toHaveCount(0);
  const add = page.getByRole("button", { name: "Add material", exact: true });
  await expect(add).toBeVisible();
  await add.click();
  await expect(page.getByRole("heading", { name: "Add source material" })).toBeFocused();
  const libraryType = page.getByLabel("Library type").first();
  await libraryType.selectOption("book");
  await page.getByLabel("Choose local file").setInputFiles({
    name: "Workspace sample.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("A synthetic source to read in Workspace."),
  });
  await page.getByRole("button", { name: "Add file", exact: true }).click();
  const material = page.getByRole("region", { name: "Selected material" });
  await expect(material.getByRole("heading", { name: "Workspace sample" })).toBeFocused();
  await expect(material.locator("pre")).toHaveText("A synthetic source to read in Workspace.");

  await openTools(page);
  await page.getByRole("button", { name: "Learning Goals", exact: true }).click();
  await expect(page.frameLocator('iframe[name="studyapp-workspace-workspace"]').getByRole("heading", { name: "Learning Goals" })).toBeVisible();

  await page.reload();
  await expect(material).toHaveCount(0);
  const command = page.getByRole("textbox", { name: "Talk Bar" });
  await command.fill("Open the Library");
  await command.press("Enter");
  const library = page.frameLocator('iframe[name="studyapp-workspace-info-modal"]');
  await expect(library.getByText("Workspace sample", { exact: true })).toBeVisible();
});

test("Must do next and the Timeline use the same locally saved order", async ({ page }) => {
  await page.goto("/#/workspace-beta");
  const timeline = page.locator(".workspace-beta-priorities");
  const next = timeline.locator(":scope > summary");
  await expect(next).toContainText("Nothing pending");
  await next.click();
  for (const [title, due] of [["Later", "2030-09-30"], ["First deadline", "2030-09-01"], ["Same deadline", "2030-09-01"]]) {
    await timeline.getByLabel("Priority", { exact: true }).fill(title);
    await timeline.getByLabel("Due date (optional)").fill(due);
    await timeline.getByRole("button", { name: "Add priority", exact: true }).click();
    await expect(timeline.getByRole("button", { name: `Complete ${title}`, exact: true })).toBeVisible();
  }
  await expect(next).toContainText("First deadline");
  await expect(timeline.getByRole("button", { name: /^Complete/u })).toHaveText(["Done", "Done", "Done"]);

  await page.reload();
  await expect(next).toContainText("First deadline");
  await expect(timeline).not.toHaveAttribute("open", "");
  await next.click();
  await timeline.getByRole("button", { name: "Complete First deadline", exact: true }).click();
  await expect(next).toContainText("Same deadline");
  await timeline.getByRole("button", { name: "Complete Same deadline", exact: true }).click();
  await expect(next).toContainText("Later");
  await timeline.getByRole("button", { name: "Complete Later", exact: true }).click();
  await expect(next).toContainText("Nothing pending");
  await page.reload();
  await expect(next).toContainText("Nothing pending");
});

test("the mobile Talk Bar accepts EL and EN commands and explains unknown input", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const aiRequests: string[] = [];
  await page.route("**/api/chatgpt-plan/ask**", async (route) => {
    aiRequests.push(route.request().url());
    await route.abort();
  });
  await page.goto("/#/workspace-beta");
  await openAppMenu(page);
  await page.getByRole("button", { name: "GR", exact: true }).click();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Προσθήκη υλικού", exact: true })).toBeVisible();
  await expect(page.getByText("Καμία εκκρεμότητα", { exact: true })).toBeVisible();
  const input = page.getByRole("textbox", { name: "Talk Bar" });
  await input.fill("Γράψε νέες ερωτήσεις");
  await input.press("Enter");
  await expect(page.getByRole("status").getByText(/Άγνωστη εντολή/u)).toBeVisible();
  await input.fill("Δείξε την πρόοδό μου");
  await input.press("Enter");
  const active = page.locator('iframe[name="studyapp-workspace-workspace"]');
  await expect(active).toHaveAttribute("src", "/#/progress?workspace=beta");
  await input.fill("Open the Library");
  await input.press("Enter");
  await expect(page.getByRole("dialog", { name: "Βιβλιοθήκη" })).toBeVisible();
  await page.getByRole("button", { name: "Κλείσιμο", exact: true }).click();
  await expect(input).toBeFocused();
  await expect(active).toHaveAttribute("src", "/#/progress?workspace=beta");
  expect(aiRequests).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});

for (const width of [1440, 390]) {
  test(`one Tools disclosure beside Talk Bar opens the existing manual tools at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto("/#/workspace-beta");
    const menu = page.locator(".workspace-beta-tools-menu");
    await expect(menu).toHaveCount(1);
    await expect(page.locator(".workspace-beta-talk-controls").getByRole("textbox", { name: "Talk Bar" })).toBeVisible();
    const trigger = page.locator(".workspace-beta-talk-controls .workspace-beta-tools-menu > summary");
    await expect(trigger).toHaveText("Tools");
    await expect(page.getByRole("button", { name: "Learning Goals" })).toBeHidden();
    await trigger.focus();
    await page.keyboard.press("Enter");
    await expect(menu).toHaveAttribute("open", "");
    await expect(page.getByRole("button", { name: "Split PDF Tool" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Learning Goals" })).toBeInViewport();
    await expect(menu.getByRole("button", { name: "Writer & Translator" })).toBeVisible();
    await expect(menu.getByText(/Ask AI/u)).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await page.keyboard.press("Enter");
    await expect(menu).not.toHaveAttribute("open", "");
    await page.keyboard.press("Enter");
    await page.getByRole("button", { name: "Learning Goals" }).click();
    await expect(menu).not.toHaveAttribute("open", "");
    await expect(trigger).toBeFocused();
    await expect(page.frameLocator('iframe[name="studyapp-workspace-workspace"]').getByRole("heading", { name: "Learning Goals" })).toBeVisible();
  });
}
