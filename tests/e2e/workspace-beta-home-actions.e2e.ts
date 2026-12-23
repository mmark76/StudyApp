import { webTest as test } from "./workspace-dashboard";
import { expect } from "@playwright/test";
import { openAppMenu, openTools } from "./workspace-dashboard";

test("Choose files opens the source form and previews the saved text in its dialog", async ({ page }) => {
  await page.goto("/#/workspace-beta");
  await expect(page.locator(".workspace-beta-ai-option, .workspace-beta-tools-grid > button:visible")).toHaveCount(0);
  const add = page.getByRole("button", { name: "Choose files", exact: true });
  await expect(add).toBeVisible();
  await add.click();
  const sourceDialog = page.getByRole("dialog", { name: "Sources and Material", exact: true });
  await expect(sourceDialog.getByRole("heading", { name: "Add source material" })).toBeVisible();
  const libraryType = page.getByLabel("Library type").first();
  await libraryType.selectOption("book");
  await page.getByLabel("Choose local file").setInputFiles({
    name: "Workspace sample.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("A synthetic source to read in Workspace."),
  });
  await page.getByRole("button", { name: "Add file", exact: true }).click();
  const material = sourceDialog.getByRole("region", { name: "Selected material" });
  await expect(material.getByRole("heading", { name: "Workspace sample" })).toBeVisible();
  await expect(material.locator("pre")).toHaveText("A synthetic source to read in Workspace.");

  await sourceDialog.getByRole("button", { name: "Close tool" }).click();
  await expect(add).toBeFocused();
  await openTools(page);
  await page.getByRole("button", { name: "Learning Goals", exact: true }).click();
  await page.getByRole("button", { name: "Manual", exact: true }).click();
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
  await expect(page.getByRole("textbox", { name: "Talk Bar" })).toHaveAttribute("placeholder", "Type a StudyApp command");
  await openAppMenu(page);
  await page.getByRole("button", { name: "GR", exact: true }).click();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Επιλογή αρχείων", exact: true })).toBeVisible();
  await expect(page.getByText("Καμία εκκρεμότητα", { exact: true })).toBeVisible();
  const input = page.getByRole("textbox", { name: "Talk Bar" });
  await expect(input).toHaveAttribute("placeholder", "Γράψε μια εντολή StudyApp");
  await input.fill("Γράψε νέες ερωτήσεις");
  await input.press("Enter");
  await expect(page.getByRole("status").getByText(/Άγνωστη εντολή/u)).toBeVisible();
  await input.fill("Δείξε την πρόοδό μου");
  await input.press("Enter");
  const active = page.locator('iframe[name="studyapp-workspace-workspace"]');
  await expect(active).toHaveAttribute("src", "/#/progress?workspace=beta");
  await page.getByRole("button", { name: "Κλείσιμο εργαλείου", exact: true }).click();
  await expect(input).toBeFocused();
  await expect(input).toHaveValue("");
  await input.fill("Open the Library");
  await input.press("Enter");
  await expect(page.getByRole("dialog", { name: "Βιβλιοθήκη" })).toBeVisible();
  await page.getByRole("button", { name: "Κλείσιμο", exact: true }).click();
  await expect(input).toBeFocused();
  await expect(active).toHaveCount(0);
  await expect(input).toHaveValue("");
  expect(aiRequests).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});

for (const width of [1440, 390]) {
  test(`one Tools disclosure in Sources opens the existing manual tools at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto("/#/workspace-beta");
    const menu = page.locator(".workspace-beta-tools-menu");
    await expect(menu).toHaveCount(1);
    await expect(page.locator(".workspace-beta-talk-controls").getByRole("textbox", { name: "Talk Bar" })).toBeVisible();
    const trigger = page.locator(".workspace-beta-phase-sources .workspace-beta-tools-menu > summary");
    await expect(trigger).toHaveAccessibleName("Tools");
    await expect(trigger).toHaveText("Tools");
    await expect(trigger).toHaveCSS("list-style-type", "none");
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
    await page.getByRole("button", { name: "Manual", exact: true }).click();
    await expect(menu).not.toHaveAttribute("open", "");
    await expect(page.frameLocator('iframe[name="studyapp-workspace-workspace"]').getByRole("heading", { name: "Learning Goals" })).toBeVisible();
    await page.getByRole("button", { name: "Close tool" }).click();
    await expect(trigger).toBeFocused();
  });
}

test("the Talk Bar starts compact, grows for a long command and keeps Enter to run", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/#/workspace-beta");
  const input = page.getByRole("textbox", { name: "Talk Bar" });
  const height = (await input.boundingBox())!.height;
  await input.fill("Open the Library, then locate and summarize all the chapters that I studied during the past three weeks.");
  expect((await input.boundingBox())!.height).toBeGreaterThan(height);
  await input.press("Enter");
  await expect(page.getByRole("status").getByText(/Unknown command/u)).toBeVisible();
  await input.fill("Show my progress");
  await input.press("Enter");
  await expect(page.locator('iframe[name="studyapp-workspace-workspace"]')).toHaveAttribute("src", "/#/progress?workspace=beta");
  await expect(page.getByRole("separator", { name: "Resize Talk Bar area" })).toBeHidden();
});

test("the Talk Bar zone resizes with keyboard and pointer without changing columns", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/#/workspace-beta");
  const resize = page.getByRole("separator", { name: "Resize Talk Bar area" });
  const zone = page.locator(".workspace-beta-talk-zone");
  const column = page.locator(".workspace-beta-phase-workspace");
  const before = (await zone.boundingBox())!.height;
  const width = (await column.boundingBox())!.width;
  await resize.press("ArrowUp");
  await expect(resize).toBeFocused();
  await expect(resize).toHaveAttribute("aria-valuenow", "84");
  expect((await zone.boundingBox())!.height).toBeGreaterThan(before);
  const target = (await resize.boundingBox())!;
  await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2);
  await page.mouse.down();
  await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2 - 46, { steps: 4 });
  await page.mouse.up();
  await expect(resize).toHaveAttribute("aria-valuenow", "130");
  expect((await column.boundingBox())!.width).toBe(width);
  await resize.press("Home");
  await expect(resize).toHaveAttribute("aria-valuenow", "72");
});
