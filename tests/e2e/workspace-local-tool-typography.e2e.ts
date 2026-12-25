import { expect, test, type Locator, type Page } from "@playwright/test";
import { mockStudyOutputFolders } from "./study-output-fixture";
import { PDFDocument } from "pdf-lib";

test.use({ serviceWorkers: "block" });

const geometry = "A triangle has three sides. A square has four equal sides. A hexagon has six sides.";
const biology = "Mitochondria produce most ATP in many eukaryotic cells.";
const memory = "Working memory temporarily holds information while you reason.";

async function dimensions(element: Locator) {
  await expect(element).toBeVisible();
  return element.evaluate((node) => {
    const css = getComputedStyle(node);
    const root = getComputedStyle(document.documentElement);
    const base = parseFloat(root.fontSize);
    return {
      actual: parseFloat(css.fontSize),
      body: base * parseFloat(css.getPropertyValue("--workspace-type-body")),
      heading: base * parseFloat(css.getPropertyValue("--workspace-type-heading")),
      family: css.fontFamily,
      activeFamily: root.fontFamily,
      weight: Number(css.fontWeight),
    };
  });
}

async function expectBody(element: Locator) {
  const size = await dimensions(element);
  expect(size.actual).toBeCloseTo(size.body, 1);
  expect(size.family).toBe(size.activeFamily);
}

async function expectSupportingBody(element: Locator) {
  const size = await dimensions(element);
  expect(size.actual).toBeLessThanOrEqual(size.body + 0.1);
  expect(size.actual).toBeGreaterThanOrEqual(size.body * 0.9);
  expect(size.family).toBe(size.activeFamily);
}

async function expectCompact(element: Locator) {
  const size = await dimensions(element);
  expect(size.actual).toBeLessThanOrEqual(size.heading + 0.1);
  expect(size.family).toBe(size.activeFamily);
}

async function expectModalHeading(dialog: Locator) {
  const heading = await dimensions(dialog.locator(".workspace-beta-tool-heading h3"));
  expect(heading.actual).toBeCloseTo(heading.heading, 1);
  expect(heading.actual).toBeGreaterThan(heading.body);
  expect(heading.family).toBe(heading.activeFamily);
  const close = await dimensions(dialog.locator(".workspace-beta-tool-heading button"));
  expect(close.actual).toBeCloseTo(close.body, 1);
}

async function expectCompactPopup(dialog: Locator, width: number) {
  const box = (await dialog.boundingBox())!;
  expect(box.width).toBeLessThanOrEqual(Math.min(width, 640) + 1);
  expect(box.height).toBeLessThanOrEqual(900 * .82 + 1);
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(width + 1);
  expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  await expect(dialog.locator(".workspace-beta-tool-heading button")).toBeInViewport();
}

async function localWorkspace(page: Page, model = false) {
  await page.route("https://api.github.com/**", route => route.abort());
  await page.route("**/api/local-session", route => route.fulfill({ json: { ok: true } }));
  await page.route("**/api/chatgpt-plan/connection", route => route.fulfill({ json: {
    connected: false, connectionState: "disconnected", planUsageAuthorized: false, scope: "current-windows-user",
  } }));
  await page.route("**/api/local-model/ollama/models", route =>
    route.fulfill({ json: { models: model ? ["offline-model"] : [], webReady: false } }));
  await page.goto("/#/workspace-beta");
  await page.locator(".workspace-beta-talk-provider").selectOption("ollama");
  if (model) await page.getByLabel("Model", { exact: true }).selectOption("offline-model");
}

async function chooseFile(page: Page, quote: string) {
  await page.locator(".studyapp-left-tools input[type=file]").setInputFiles({
    name: "typography.txt", mimeType: "text/plain", buffer: Buffer.from(quote),
  });
}

const sourceTools = [
  ["Learning Goals", "Στόχοι μάθησης"],
  ["Key Points", "Βασικά σημεία"],
  ["Important Terms", "Σημαντικοί όροι"],
  ["Summary of Uploaded Material", "Περίληψη ανεβασμένου υλικού"],
  ["Flashcards", "Κάρτες"],
  ["Quiz", "Κουίζ"],
] as const;

for (const [language, theme, width] of [["en", "dark", 1440], ["el", "light", 390]] as const) {
  test("All Local tool entry points use consistent typography (" + language + ", " + theme + ", " + width + "px)", async ({ page }) => {
    test.setTimeout(60_000);
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(({ language, theme }) => {
      localStorage.setItem("studyapp.language.v1", language);
      localStorage.setItem("studyapp-workspace-theme", theme);
    }, { language, theme });
    await localWorkspace(page);
    await chooseFile(page, biology);
    const right = page.locator(".studyapp-right-tools");
    const close = language === "en" ? "Close tool" : "Κλείσιμο εργαλείου";
    const ai = language === "en" ? "With AI" : "Με AI";

    for (const [en, el] of sourceTools) {
      const title = language === "en" ? en : el;
      const tool = right.getByRole("button", { name: title, exact: true });
      await tool.click();
      const dialog = page.getByRole("dialog", { name: title, exact: true });
      await expectModalHeading(dialog);
      await expectCompactPopup(dialog, width);
      await dialog.getByRole("button", { name: ai, exact: true }).click();
      await expectCompactPopup(dialog, width);
      const source = dialog.locator("p:visible").filter({ hasText: "typography.txt" });
      await expectBody(source);
      await expect(dialog.locator("p:visible").first()).toBeVisible();
      await dialog.getByRole("button", { name: close, exact: true }).click();
      await expect(tool).toBeFocused();

      // The manual variant is still a separate embedded document.
      await tool.click();
      const manual = en === "Flashcards"
        ? (language === "en" ? "My flashcards" : "Οι κάρτες μου")
        : (language === "en" ? "Manual" : "Χειροκίνητα");
      await dialog.getByRole("button", { name: manual, exact: true }).click();
      const content = dialog.frameLocator("iframe").locator(".workspace-panel-embed-main");
      await expect(content).toBeVisible();
      await expectCompact(content.locator("p:visible:not(.eyebrow)").first());
      await dialog.getByRole("button", { name: close, exact: true }).click();
    }

    for (const [en, el] of [
      ["Review", "Επανάληψη"], ["Progress", "Πρόοδος"],
    ] as const) {
      const title = language === "en" ? en : el;
      await right.getByRole("button", { name: title, exact: true }).click();
      const dialog = page.getByRole("dialog", { name: title, exact: true });
      await expectModalHeading(dialog);
      const content = dialog.frameLocator("iframe").locator(".workspace-panel-embed-main");
      await expect(content).toBeVisible();
      await expectCompact(content.locator("p:visible:not(.eyebrow)").first());
      await dialog.getByRole("button", { name: close, exact: true }).click();
    }

    for (const [en, el] of [
      ["Study Roadmaps", "Χάρτες μελέτης"], ["Search selected PDFs", "Αναζήτηση σε επιλεγμένα PDF"],
      ["Writer & Translator", "Writer & Translator"],
    ] as const) {
      const title = language === "en" ? en : el;
      await right.getByRole("button", { name: title, exact: true }).click();
      const dialog = page.getByRole("dialog", { name: title, exact: true });
      await expectModalHeading(dialog);
      await expectBody(dialog.locator("p:visible").first());
      await dialog.getByRole("button", { name: close, exact: true }).click();
    }

    await right.getByRole("button", { name: language === "en" ? "Split PDF Tool" : "Εργαλείο χωρισμού PDF", exact: true }).click();
    const splitDialog = page.getByRole("dialog");
    const split = splitDialog.frameLocator("iframe").locator("#split-pdf");
    await expectSupportingBody(split.locator("p:not(.eyebrow)").first());
    await expectSupportingBody(split.locator("label").first());
    await splitDialog.getByRole("button", { name: language === "en" ? "Close" : "Κλείσιμο", exact: true }).click();

    const pluginTitle = language === "en" ? "Plugins" : "Πρόσθετα";
    await page.getByRole("button", { name: pluginTitle, exact: true }).click();
    const pluginDialog = page.getByRole("dialog", { name: pluginTitle, exact: true });
    await expectModalHeading(pluginDialog);
    await expectCompactPopup(pluginDialog, width);
    await expectCompact(pluginDialog.locator("p:visible").first());
    await pluginDialog.getByRole("button", { name: close, exact: true }).click();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width + 1);
  });
}

const generated = [
  {
    title: "Flashcards", button: "Create flashcards with AI", quote: biology,
    draft: [{ question: "Which organelles produce most ATP?", answer: "Mitochondria.", source: 1, quote: biology }],
    item: "Which organelles produce most ATP?",
  },
  {
    title: "Learning Goals", button: "Create learning goals with AI", quote: biology,
    draft: ["Explain the role of mitochondria in ATP production.", "Identify the organelles that produce most ATP in eukaryotic cells.",
      "Describe ATP production in many eukaryotic cells."].map(objective => ({ objective, source: 1, quote: biology })),
    item: "Explain the role of mitochondria in ATP production.",
  },
  {
    title: "Key Points", button: "Create key points with AI", quote: geometry,
    draft: ["Triangles have three sides.", "All four sides of a square have equal length.",
      "A hexagon has six sides."].map(point => ({ point, source: 1, quote: geometry })),
    item: "Triangles have three sides.",
  },
  {
    title: "Important Terms", button: "Create important terms with AI", quote: geometry,
    draft: [{ term: "Triangle", definition: "A polygon with three sides." },
      { term: "Square", definition: "A shape with four equal sides." }, { term: "Hexagon", definition: "A polygon with six sides." }]
      .map(pair => ({ ...pair, source: 1, quote: geometry })),
    item: "Triangle",
  },
  {
    title: "Quiz", button: "Create quiz with AI", quote: biology,
    draft: [{ question: "Which organelles produce most ATP?", options: ["Mitochondria", "Nucleoli", "Centrioles", "Lysosomes"],
      correctIndex: 0, explanation: "Mitochondria produce most ATP from cellular respiration.", source: 1, quote: biology }],
    item: "Which organelles produce most ATP?",
  },
];

for (const tool of generated) {
  test(tool.title + " generated output, loading and error text use the Workspace body size", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.addInitScript(() => localStorage.setItem("studyapp-workspace-theme", "dark"));
    let attempt = 0;
    let finishFirst!: () => void;
    const first = new Promise<void>(resolve => { finishFirst = resolve; });
    await page.route("**/api/local-model/ollama/ask", async route => {
      ++attempt;
      if (attempt === 1) await first;
      // Flashcards automatically retries invalid output once; fail both attempts to exercise the final alert.
      if (attempt <= (tool.title === "Flashcards" ? 2 : 1)) {
        return route.fulfill({ json: { answer: "invalid draft" } });
      }
      return route.fulfill({ json: { answer: JSON.stringify(tool.draft) } });
    });
    try {
      await localWorkspace(page, true);
      await chooseFile(page, tool.quote);
      await page.locator(".studyapp-right-tools").getByRole("button", { name: tool.title, exact: true }).click();
      const dialog = page.getByRole("dialog", { name: tool.title, exact: true });
      await dialog.getByRole("button", { name: "With AI", exact: true }).click();
      await expectBody(dialog.locator("p:visible").filter({ hasText: "typography.txt" }));
      const create = dialog.getByRole("button", { name: tool.button, exact: true });
      await create.click();
      await expectBody(dialog.getByRole("status"));
      finishFirst();
      await expectBody(dialog.getByRole("alert"));
      // Full-document local Flashcards uses an explicit retry after a failed batch.
      const retry = dialog.getByRole("button", { name: tool.title === "Flashcards" ? "Retry flashcards" : tool.button, exact: true });
      await expect(retry).toBeVisible();
      await retry.click();
      await expectBody(dialog.getByText(tool.item, { exact: true }));
      await expectBody(dialog.locator("ol > li").first());
      await expectBody(dialog.locator("ol > li > p").first());
      const draftHeading = await dimensions(dialog.locator("h4").first());
      expect(draftHeading.actual).toBeCloseTo(draftHeading.heading, 1);
      expect(draftHeading.weight).toBeGreaterThanOrEqual(700);
    } finally { finishFirst(); }
  });
}

test("complete Summary and Roadmap keep generated lists, citations and manual fields compact", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("studyapp-workspace-theme", "light"));
  await page.route("**/api/local-model/ollama/summarize-parts", route => route.fulfill({
    json: { answer: JSON.stringify({ summary: "Mitochondria produce ATP [S1].", mainPoints: ["ATP production [S1]."] }) },
  }));
  const step = { title: "Working memory overview", objective: "Explain temporary information storage.", action: "Write down one example.", source: 1, quote: memory };
  const draft = { contents: [], chapters: [], sections: [], concepts: [step], references: [], diagrams: [],
    keywords: [{ text: "memory", quote: memory, source: 1 }], keyPhrases: [{ text: "Working memory", quote: memory, source: 1 }] };
  await page.route("**/api/local-model/ollama/ask", route => route.fulfill({ json: { answer: JSON.stringify(draft) } }));
  await localWorkspace(page, true);
  await chooseFile(page, biology);
  const tools = page.locator(".studyapp-right-tools");
  await tools.getByRole("button", { name: "Summary of Uploaded Material", exact: true }).click();
  const summary = page.getByRole("dialog", { name: "Summary of Uploaded Material" });
  await summary.getByRole("button", { name: "With AI", exact: true }).click();
  await expectBody(summary.getByText("Mitochondria produce ATP [S1].", { exact: true }));
  await expectBody(summary.getByText("ATP production [S1].", { exact: true }));
  await summary.getByText("Source references", { exact: true }).click();
  await expectBody(summary.locator("details li").first());
  await summary.getByRole("button", { name: "Close tool", exact: true }).click();

  await chooseFile(page, memory);
  await tools.getByRole("button", { name: "Study Roadmaps", exact: true }).click();
  const roadmap = page.getByRole("dialog", { name: "Study Roadmaps", exact: true });
  await roadmap.getByRole("button", { name: "Create a Study Roadmap", exact: true }).click();
  await expectBody(roadmap.getByText(step.title, { exact: true }));
  await expectBody(roadmap.locator("ol > li").first());
  await roadmap.getByRole("button", { name: "Edit as a manual roadmap" }).click();
  await expectBody(roadmap.getByLabel("Roadmap title", { exact: true }));
  await expectBody(roadmap.getByLabel("Contents", { exact: true }));
});

test("PDF search result text follows the same body size", async ({ page }) => {
  await page.route("**/api/local-pdf-search/embeddings", route => route.fulfill({
    json: { vectors: (route.request().postDataJSON().input as string[]).map(() => [1, 0]) },
  }));
  await localWorkspace(page);
  await page.locator(".studyapp-right-tools").getByRole("button", { name: "Search selected PDFs", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Search selected PDFs", exact: true });
  const pdf = await PDFDocument.create();
  pdf.addPage().drawText("A synthetic PDF excerpt.");
  await dialog.getByLabel("Choose PDFs").setInputFiles({ name: "example.pdf", mimeType: "application/pdf", buffer: Buffer.from(await pdf.save()) });
  await dialog.getByLabel("Search query").fill("excerpt");
  await dialog.getByRole("button", { name: "Search PDFs", exact: true }).click();
  await expectBody(dialog.locator("blockquote"));
});

test("Tool typography follows a non-default font and text size", async ({ page }) => {
  await localWorkspace(page);
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  const settings = page.frameLocator('iframe[name="studyapp-workspace-info-modal"]');
  await settings.getByRole("combobox", { name: "Font", exact: true }).selectOption("serif");
  await settings.getByRole("combobox", { name: "Text size", exact: true }).selectOption("compact");
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await chooseFile(page, biology);
  await page.locator(".studyapp-right-tools").getByRole("button", { name: "Flashcards", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Flashcards", exact: true });
  await expectModalHeading(dialog);
  await dialog.getByRole("button", { name: "With AI", exact: true }).click();
  const source = dialog.locator("p:visible").filter({ hasText: "typography.txt" });
  await expectBody(source);
  expect((await dimensions(source)).family).toContain("Georgia");
});

// The production companion disk API is mocked in browser-only tests.
test.beforeEach(({ page }) => mockStudyOutputFolders(page));


for (const [language, theme, width, fontChoice, textSize] of [
  ["en", "dark", 1440, "mono", "extra-large"],
  ["el", "light", 1440, "serif", "large"],
  ["en", "light", 390, "rounded", "compact"],
] as const) {
  test("AI comparison provider list shares typography (" + language + ", " + theme + ", " + width + "px)", async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(({ language, theme }) => {
      localStorage.setItem("studyapp.language.v1", language);
      localStorage.setItem("studyapp-workspace-theme", theme);
    }, { language, theme });
    await localWorkspace(page);
    await expect(page.locator(".workspace-beta-shell")).toBeVisible();
    await page.evaluate(async ({ fontChoice, textSize }) => {
      await new Promise<void>((resolve, reject) => {
        const request = indexedDB.open("generic-study-app");
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const db = request.result;
          const tx = db.transaction("settings", "readwrite");
          tx.onerror = () => reject(tx.error);
          tx.oncomplete = () => { db.close(); resolve(); };
          tx.objectStore("settings").put({
            key: "appearance-settings",
            value: { colorScheme: "amber", backgroundTone: "warm", fontChoice, textSize, uiDensity: "comfortable" },
          });
        };
      });
    }, { fontChoice, textSize });
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-font-choice", fontChoice);
    await expect(page.locator("html")).toHaveAttribute("data-text-size", textSize);
    await page.locator(".workspace-beta-header-ai-options").click();
    const modal = page.locator(".workspace-beta-info-modal");
    await expect(modal).toBeVisible();
    const iframe = modal.frameLocator("iframe");
    const providers = iframe.locator(".assistant-comparison-provider-list");
    await expect(providers).toBeVisible();
    await expect(providers.locator("ol > li")).toHaveCount(11);
    const metrics = await providers.evaluate(el => {
      const root = getComputedStyle(document.documentElement);
      const base = parseFloat(root.fontSize);
      const tokens = getComputedStyle(el);
      const token = (name: string) => base * parseFloat(tokens.getPropertyValue("--workspace-type-" + name));
      const size = (node: Element) => parseFloat(getComputedStyle(node).fontSize);
      const all = [...el.querySelectorAll("h3, p, li, strong, a, span")];
      return {
        familyMatches: all.every(node => getComputedStyle(node).fontFamily === root.fontFamily),
        heading: size(el.querySelector("h3")!),
        table: size(document.querySelector(".assistant-comparison-table tbody td")!),
        paragraphs: Array.from(el.querySelectorAll("p"), size),
        names: Array.from(el.querySelectorAll("li > strong"), size),
        links: Array.from(el.querySelectorAll("li > a"), size),
        badges: Array.from(el.querySelectorAll(".studyapp-feature-beta, .studyapp-connection-cost"), size),
        expectedHeading: token("heading"), expectedBody: token("body"),
        expectedSmall: token("small"), expectedMicro: token("micro"),
        contained: el.scrollWidth <= el.clientWidth + 1,
      };
    });
    expect(metrics.familyMatches).toBe(true);
    expect(metrics.heading).toBeCloseTo(metrics.expectedHeading, 1);
    expect(metrics.table).toBeCloseTo(metrics.expectedSmall, 1);
    for (const size of [...metrics.paragraphs, ...metrics.links]) expect(size).toBeCloseTo(metrics.expectedSmall, 1);
    for (const size of metrics.names) expect(size).toBeCloseTo(metrics.expectedBody, 1);
    for (const size of metrics.badges) expect(size).toBeCloseTo(metrics.expectedMicro, 1);
    expect(metrics.contained).toBe(true);
    expect(await iframe.locator("html").evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  });
}
