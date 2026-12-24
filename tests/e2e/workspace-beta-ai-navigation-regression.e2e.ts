import { webTest as test } from "./workspace-dashboard";
import { openAiOptions, openAppMenu, openTools } from "./workspace-dashboard";
import { expect } from "@playwright/test";

const assistantUrl =
  "https://chatgpt.com/g/g-6a6b687029608191af7b26717f0a2072-studyapp-ai-assistant";

test("Workspace BETA sends the available Assistant card directly to the Custom GPT", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/#/workspace-beta");
  await openAiOptions(page);

  const options = page.locator(".workspace-beta-ai-options");
  await expect(options).toBeVisible();
  const assistantCard = options.getByRole("link", { name: /StudyApp AI Assistant/u });
  await expect(assistantCard).toHaveAttribute("href", assistantUrl);
  await expect(assistantCard).toHaveAttribute("target", "_blank");
  await expect(assistantCard).toHaveAttribute("rel", "noopener noreferrer");
  await expect(assistantCard).toContainText("StudyApp does not send your material.");
  await expect(options.getByRole("button", { name: /Sign in with ChatGPT/u })).toContainText("Available in Windows Local only");
  await expect(options.getByRole("button", { name: /ChatGPT App \/ MCP/u })).toHaveCount(0);
  await expect(options.getByRole("button", { name: /OpenAI API/u })).toContainText("Available in Windows Local only");
  await page.getByRole("button", { name: "Close tool", exact: true }).click();
  await openTools(page);
  const tools = page.locator(".workspace-beta-tools-grid");
  await expect(tools.getByRole("button", { name: "Learning Goals", exact: true })).toHaveAttribute("title", "View goals in imported practice chapters.");
  await expect(tools.getByRole("button", { name: "Summary of Uploaded Material", exact: true })).toHaveAttribute("title", "Choose Library files or chapters to summarize.");
  await expect(tools.getByRole("button", { name: /Progress/u })).toHaveAttribute("title", "View practice results. Backup, restore and archive open separately.");

  await openAiOptions(page);
  await assistantCard.evaluate((element) => {
    element.addEventListener("click", (event) => event.preventDefault(), { once: true });
  });
  await assistantCard.click();
  await expect(options).toBeVisible();
  await expect(page.locator('iframe[name="studyapp-workspace-workspace"]')).toHaveCount(0);

  await openAiOptions(page);
  await page.getByRole("button", { name: "Compare AI options" }).click();
  await expect(page.locator(".workspace-beta-info-modal")).toBeVisible();

  await page.getByRole("button", { name: "Close", exact: true }).click();
  await page.getByRole("button", { name: "Close tool", exact: true }).click();
  await openAppMenu(page);
  await page.getByRole("button", { name: "GR", exact: true }).click();
  await openAiOptions(page);
  await expect(options.getByRole("link", { name: /StudyApp AI Assistant/u })).toContainText("Το StudyApp δεν στέλνει το υλικό σου.");
  await expect(options.getByRole("button", { name: /Σύνδεση με ChatGPT/u })).toContainText("Διαθέσιμο μόνο στο Windows Local");
  await page.getByRole("button", { name: "Κλείσιμο εργαλείου", exact: true }).click();
  await openTools(page);
  await expect(tools.getByRole("button", { name: "Στόχοι μάθησης", exact: true })).toHaveAttribute("title", "Δες στόχους σε εισαγμένα κεφάλαια εξάσκησης.");
  await expect(tools.getByRole("button", { name: /Πρόοδος/u })).toHaveAttribute("title", "Δες αποτελέσματα εξάσκησης. Αντίγραφα, επαναφορά και αρχείο ανοίγουν ξεχωριστά.");
});

test("AI option controls use the compact shared typography hierarchy", async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto("/#/workspace-beta");
  await openAiOptions(page);
  const controls = page.locator(".workspace-beta-ai-option");
  const sizes = await controls.evaluateAll((elements) => elements.map((element) => ({
    family: getComputedStyle(element).fontFamily,
    height: element.getBoundingClientRect().height,
    titleSize: parseFloat(getComputedStyle(element.querySelector("strong") as Element).fontSize),
  })));
  expect(new Set(sizes.map(({ family }) => family))).toHaveProperty("size", 1);
  const rootSize = await page.locator("html").evaluate((element) => parseFloat(getComputedStyle(element).fontSize));
  // Default font metrics differ slightly across Chromium platforms.
  expect(Math.max(...sizes.map(({ height }) => height))).toBeLessThanOrEqual(4.5 * rootSize + 2);
  for (const item of sizes) expect(item.titleSize).toBeLessThanOrEqual(0.84 * rootSize);
});
