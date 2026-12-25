import { test, expect } from "@playwright/test";
import { PDFDocument } from "pdf-lib";
import { openTools } from "./workspace-dashboard";
import { mockStudyOutputFolders } from "./study-output-fixture";

test.use({ serviceWorkers: "block" });
test.beforeEach(({ page }) => mockStudyOutputFolders(page));
type Passage = { title: string; page: number; text: string };
const quote = (n: number) => `Synthetic source page ${n} describes a distinct learning concept.`;
const cases = [
  { title: "Learning Goals", endpoint: "create-learning-goals", create: "Create learning goals with AI", save: "Save learning goals", row: (p: Passage, source: number) => ({ objective: `Explain the material on page ${p.page}.`, source, quote: p.text }), size: 3, last: "Explain the material on page 8." },
  { title: "Key Points", endpoint: "create-key-points", create: "Create key points with AI", save: "Save key points", row: (p: Passage, source: number) => ({ point: `The concept on source page ${p.page} is distinct.`, source, quote: p.text }), size: 3, last: "The concept on source page 8 is distinct." },
  { title: "Important Terms", endpoint: "create-important-terms", create: "Create important terms with AI", save: "Save important terms", row: (p: Passage, source: number) => ({ term: `Concept ${p.page}`, definition: `The distinct learning concept on page ${p.page}.`, source, quote: p.text }), size: 3, last: "Concept 8" },
  { title: "Quiz", endpoint: "create-quiz", create: "Create quiz with AI", save: "Save quiz", row: (p: Passage, source: number) => ({ question: `Question about page ${p.page}?`, options: ["Correct", "Incorrect A", "Incorrect B", "Incorrect C"], correctIndex: 0, explanation: "The source supports this answer.", source, quote: p.text }), size: 3, last: "Question about page 8?" },
  { title: "Flashcards", endpoint: "create-flashcards", create: "Create flashcards with AI", save: "Save cards", row: (p: Passage, source: number) => ({ question: `Card for page ${p.page}?`, answer: `Concept from page ${p.page}.`, source, quote: p.text }), size: 5, last: "Card for page 8?" },
  { title: "Study Roadmaps", endpoint: "create-study-roadmap", create: "Create a Study Roadmap", save: "Save roadmap", row: (p: Passage, source: number) => ({ title: `Concept from page ${p.page}`, objective: "Explain the learning concept.", action: "Write down an example from the page.", source, quote: p.text }), size: 3, last: "Concept from page 8" },
] as const;

for (const c of cases) test(`${c.title} sends every page in bounded ordered batches after one consent`, async ({ page }) => {
  const calls: number[][] = [];
  await page.route("**/api/local-model/ollama/models", route => route.fulfill({ json: { models: ["offline"], webReady: false } }));
  await page.route("**/api/chatgpt-plan/models", route => route.fulfill({ json: { models: [{ slug: "model-a", displayName: "Model A" }] } }));
  await page.route("**/api/chatgpt-plan/connection", route => route.fulfill({ json: { connected: true, connectionState: "connected", planUsageAuthorized: true, connectionId: "full-material", scope: "current-windows-user", preparationRequired: false } }));
  await page.route("**/api/chatgpt-plan/" + c.endpoint, route => {
    const body = route.request().postDataJSON();
    expect(body.confirmExternalRequest).toBe(true);
    const passages: Passage[] = body.passages;
    calls.push(passages.map(p => p.page));
    expect(passages.length).toBeLessThanOrEqual(c.size);
    for (const p of passages) expect(p.text).toBe(quote(p.page));
    const rows = passages.map((p, index) => c.row(p, index + 1));
    const answer = c.title === "Study Roadmaps"
      ? { contents: [], chapters: [], sections: [], concepts: rows.slice(-1), references: [], diagrams: [], keywords: [], keyPhrases: [] }
      : rows;
    return route.fulfill({ json: { answer: JSON.stringify(answer) } });
  });
  const pdf = await PDFDocument.create();
  for (let i = 1; i <= 8; i++) pdf.addPage().drawText(quote(i), { x: 30, y: 700, size: 12 });
  await page.goto("/#/workspace-beta");
  await page.locator(".studyapp-left-tools input[type=file]").setInputFiles({ name: "complete.pdf", mimeType: "application/pdf", buffer: Buffer.from(await pdf.save()) });
  await page.getByLabel("AI provider").selectOption("chatgpt");
  await expect(page.getByLabel("Model", { exact: true })).toHaveValue("model-a");
  await openTools(page);
  await page.getByRole("button", { name: c.title, exact: true }).click();
  const dialog = page.getByRole("dialog", { name: c.title, exact: true });
  if (c.title !== "Study Roadmaps") await dialog.getByRole("button", { name: "With AI", exact: true }).click();
  expect(calls).toHaveLength(0);
  page.once("dialog", async consent => {
    expect(consent.message()).toContain("all 8 pages");
    expect(consent.message()).toContain(`in ${Math.ceil(8 / c.size)} requests`);
    expect(calls).toHaveLength(0);
    await consent.accept();
  });
  await dialog.getByRole("button", { name: c.create }).click();
  await expect(dialog.getByText(c.last, { exact: true })).toBeVisible();
  expect(calls.flat()).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  expect(calls).toHaveLength(Math.ceil(8 / c.size));
  await expect(dialog.getByRole("button", { name: c.save, exact: true })).toBeVisible();
  await dialog.getByRole("button", { name: c.save, exact: true }).click();
  await expect(dialog.getByText(/Saved in|saved in|Roadmap saved/).first()).toBeVisible();
  const stored = await page.evaluate(async () => new Promise<Record<string, unknown>[]>((resolve, reject) => {
    const open = indexedDB.open("generic-study-app");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const request = db.transaction("settings", "readonly").objectStore("settings").getAll();
      request.onerror = () => { reject(request.error); db.close(); };
      request.onsuccess = () => { resolve(request.result); db.close(); };
    };
  }));
  expect(JSON.stringify(stored)).toContain(c.last);
  if (c.title === "Important Terms" || c.title === "Key Points" || c.title === "Learning Goals") {
    const units = stored.find(row => row.key === "imported-study-units")?.value as { objectives: string[]; summary: string[]; keyTerms: string[] }[];
    expect(units[units.length - 1].objectives.length + units[units.length - 1].summary.length + units[units.length - 1].keyTerms.length).toBe(8);
  }
  if (c.title === "Quiz") {
    const decks = stored.find(row => row.key === "generated-ai-quizzes")?.value as { questions: unknown[] }[];
    expect(decks[decks.length - 1].questions).toHaveLength(8);
  }
  if (c.title === "Flashcards") expect(stored.find(row => row.key === "imported-flashcards")?.value).toHaveLength(8);

});

for (const c of cases.filter(c => c.title === "Study Roadmaps" || c.title === "Flashcards")) test(`${c.title} keeps verified items from mixed model responses and covers every page`, async ({ page }) => {
  const calls: number[][] = [];
  await page.route("**/api/local-model/ollama/models", route => route.fulfill({ json: { models: ["offline"], webReady: false } }));
  await page.route("**/api/chatgpt-plan/models", route => route.fulfill({ json: { models: [{ slug: "model-a", displayName: "Model A" }] } }));
  await page.route("**/api/chatgpt-plan/connection", route => route.fulfill({ json: { connected: true, connectionState: "connected", planUsageAuthorized: true, connectionId: "mixed-response", scope: "current-windows-user", preparationRequired: false } }));
  await page.route("**/api/chatgpt-plan/" + c.endpoint, route => {
    const body = route.request().postDataJSON();
    expect(body.confirmExternalRequest).toBe(true);
    const passages: Passage[] = body.passages;
    calls.push(passages.map(p => p.page));
    const valid = passages.map((p, index) => c.row(p, index + 1));
    const invalid = { ...c.row(passages[0], 1), quote: "A fabricated passage never present in the selected material." };
    const rows = [...valid, invalid];
    const answer = c.title === "Study Roadmaps"
      ? { contents: [], chapters: [], sections: [], concepts: rows, references: [], diagrams: [], keywords: [], keyPhrases: [] }
      : rows;
    return route.fulfill({ json: { answer: JSON.stringify(answer) } });
  });
  const pdf = await PDFDocument.create();
  for (let i = 1; i <= 8; i++) pdf.addPage().drawText(quote(i), {x: 30, y: 700, size: 12});
  await page.goto("/#/workspace-beta");
  await page.locator(".studyapp-left-tools input[type=file]").setInputFiles({ name: "mixed.pdf", mimeType: "application/pdf", buffer: Buffer.from(await pdf.save()) });
  await page.getByLabel("AI provider").selectOption("chatgpt");
  await expect(page.getByLabel("Model", { exact: true })).toHaveValue("model-a");
  await openTools(page);
  await page.getByRole("button", { name: c.title, exact: true }).click();
  const dialog = page.getByRole("dialog", { name: c.title, exact: true });
  if (c.title === "Flashcards") await dialog.getByRole("button", { name: "With AI", exact: true }).click();
  page.once("dialog", async consent => {
    expect(consent.message()).toContain("all 8 pages");
    await consent.accept();
  });
  await dialog.getByRole("button", { name: c.create }).click();
  await expect(dialog.getByRole("button", { name: c.save, exact: true })).toBeVisible();
  expect(calls.flat()).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  expect(calls).toHaveLength(Math.ceil(8 / c.size));
  await expect(dialog.getByText(/candidate (items|cards) were omitted because their format or source evidence was invalid/)).toContainText(String(calls.length));
  await expect(dialog.getByText("A fabricated passage never present in the selected material.", { exact: true })).toHaveCount(0);
});

test("late-batch invalid evidence never publishes a partial Important Terms draft", async ({ page }) => {
  let count = 0;
  await page.route("**/api/local-model/ollama/models", route => route.fulfill({ json: { models: ["offline"], webReady: false } }));
  await page.route("**/api/local-model/ollama/ask", route => {
    count++;
    const passages: Passage[] = route.request().postDataJSON().passages;
    const answer = { term: "Concept " + count, definition: "A distinct concept from the selected source.", source: 1,
      quote: count === 3 ? "Invented unsupported evidence quote." : passages[0].text };
    return route.fulfill({ json: { answer: JSON.stringify([answer]) } });
  });
  const pdf = await PDFDocument.create();
  for (let i = 1; i <= 8; i++) pdf.addPage().drawText(quote(i), {x: 30, y: 700, size: 12});
  await page.goto("/#/workspace-beta");
  await page.locator(".studyapp-left-tools input[type=file]").setInputFiles({ name: "complete.pdf", mimeType: "application/pdf", buffer: Buffer.from(await pdf.save()) });
  await page.getByLabel("AI provider").selectOption("ollama");
  await page.getByLabel("Model", { exact: true }).selectOption("offline");
  await openTools(page);
  await page.getByRole("button", { name: "Important Terms", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Important Terms", exact: true });
  await dialog.getByRole("button", { name: "With AI", exact: true }).click();
  await dialog.getByRole("button", { name: "Create important terms with AI" }).click();
  await expect(dialog.getByRole("alert")).toBeVisible();
  expect(count).toBe(3);
  await expect(dialog.getByRole("button", { name: "Save important terms" })).toHaveCount(0);
});

async function mixedSources() {
  const { default: JSZip } = await import("jszip");
  const word = new JSZip();
  word.file("word/document.xml", '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:r><w:t>' + quote(6) + '</w:t></w:r></w:p></w:document>');
  const pdf = await PDFDocument.create();
  for (let i = 1; i <= 4; i++) pdf.addPage().drawText(quote(i), { x: 30, y: 700, size: 12 });
  return [
    { name: "lecture.pdf", mimeType: "application/pdf", buffer: Buffer.from(await pdf.save()) },
    { name: "reading.txt", mimeType: "text/plain", buffer: Buffer.from(quote(5)) },
    { name: "assignment.docx", mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", buffer: await word.generateAsync({ type: "nodebuffer" }) },
  ];
}
const groupNames = ["lecture.pdf", "lecture.pdf", "lecture.pdf", "lecture.pdf", "reading.txt", "assignment.docx"];
for (const provider of ["ollama", "lm-studio", "chatgpt"] as const) {
  for (const c of cases) test(`${provider}: ${c.title} studies PDF, TXT and DOCX together`, async ({ page }) => {
    const received: Passage[] = [];
    let consentCount = 0;
    await page.route("**/api/local-model/ollama/models", route => route.fulfill({ json: { models: ["offline"], webReady: false } }));
    await page.route("**/api/local-model/lm-studio/models", route => route.fulfill({ json: { models: ["offline"], webReady: false } }));
    await page.route("**/api/chatgpt-plan/models", route => route.fulfill({ json: { models: [{ slug: "model-a", displayName: "Model A" }] } }));
    await page.route("**/api/chatgpt-plan/connection", route => route.fulfill({ json: { connected: true, connectionState: "connected", planUsageAuthorized: true, connectionId: "multi-material", scope: "current-windows-user", preparationRequired: false } }));
    const path = provider === "chatgpt" ? "chatgpt-plan/" + c.endpoint : "local-model/" + provider + (provider === "ollama" ? "/ask" : "/study");
    await page.route("**/api/" + path, route => {
      const body = route.request().postDataJSON();
      if (provider === "chatgpt") expect(body.confirmExternalRequest).toBe(true);
      else expect(body.agent).toBe(false);
      const passages: Passage[] = body.passages;
      const offset = received.length;
      received.push(...passages);
      expect(passages.length).toBeLessThanOrEqual(c.size);
      const rows = passages.map((p, index) => c.row({...p, page: offset + index + 1}, index + 1));
      const answer = c.title === "Study Roadmaps"
        ? { contents: [], chapters: [], sections: [], concepts: rows.slice(-1), references: [], diagrams: [], keywords: [], keyPhrases: [] }
        : rows;
      return route.fulfill({ json: { answer: JSON.stringify(answer) } });
    });
    await page.goto("/#/workspace-beta");
    await page.getByLabel("AI provider").selectOption(provider);
    if (provider === "chatgpt") await expect(page.getByLabel("Model", { exact: true })).toHaveValue("model-a");
    else await page.getByLabel("Model", { exact: true }).selectOption("offline");
    const input = page.locator(".studyapp-left-tools input[type=file]");
    await expect(input).toHaveAttribute("multiple", "");
    await input.setInputFiles(await mixedSources());
    await openTools(page);
    await page.getByRole("button", { name: c.title, exact: true }).click();
    const dialog = page.getByRole("dialog", { name: c.title, exact: true });
    if (c.title !== "Study Roadmaps") await dialog.getByRole("button", { name: "With AI", exact: true }).click();
    expect(received).toHaveLength(0);
    page.on("dialog", async consent => {
      consentCount++;
      expect(provider).toBe("chatgpt");
      for (const source of groupNames) expect(consent.message()).toContain(source);
      expect(received).toHaveLength(0);
      await consent.accept();
    });
    await dialog.getByRole("button", { name: c.create }).click();
    await expect(dialog.getByRole("button", { name: c.save, exact: true })).toBeVisible();
    expect(received.map(p => p.title)).toEqual(groupNames);
    expect(received.map(p => p.page)).toEqual([1, 2, 3, 4, 1, 1]);
    expect(received.map(p => p.text)).toEqual(Array.from({length: 6}, (_, i) => quote(i + 1)));
    expect(consentCount).toBe(provider === "chatgpt" ? 1 : 0);
    await dialog.getByRole("button", { name: c.save, exact: true }).click();
    await expect(dialog.getByText(/Saved in|saved in|Roadmap saved/).first()).toBeVisible();
  });

  test(`${provider}: summary considers every selected source`, async ({ page }) => {
    const received: string[] = [];
    let consentCount = 0;
    await page.route("**/api/local-model/ollama/models", route => route.fulfill({ json: { models: ["offline"], webReady: false } }));
    await page.route("**/api/local-model/lm-studio/models", route => route.fulfill({ json: { models: ["offline"], webReady: false } }));
    await page.route("**/api/chatgpt-plan/models", route => route.fulfill({ json: { models: [{ slug: "model-a", displayName: "Model A" }] } }));
    await page.route("**/api/chatgpt-plan/connection", route => route.fulfill({ json: { connected: true, connectionState: "connected", planUsageAuthorized: true, connectionId: "multi-material", scope: "current-windows-user", preparationRequired: false } }));
    await page.route("**/api/chatgpt-plan/summarize-pdf", route => { throw new Error("Mixed source summary must not upload original PDF."); });
    const path = provider === "chatgpt" ? "chatgpt-plan/summarize-parts" : "local-model/" + provider + "/summarize-parts";
    await page.route("**/api/" + path, route => {
      const body = route.request().postDataJSON();
      const parts = body.parts as {text: string; citation?: string; sourceIds?: number[]}[];
      if (body.phase === "extract") received.push(...parts.map(p => p.text));
      const citations = provider === "chatgpt"
        ? body.phase === "extract" ? parts.map(p => p.citation!) : parts.flatMap(p => [...p.text.matchAll(/\[S\d+(?:, p\. \d+)?\]/g)].map(m => m[0]))
        : parts.flatMap(p => p.sourceIds!.map(id => `[S${id}]`));
      const refs = [...new Set(citations)];
      const answer = provider === "chatgpt"
        ? body.phase === "extract" ? {summary:"All theory [0, 1]",mainPoints:["Source-based concept"]}
          : {summary:{text:"All sources",sourceIds:refs.map((_, index)=>index+1)},mainPoints:[{text:"Source-based concept",sourceIds:[refs.length]}]}
        : {summary: "All sources " + refs.join(" "), mainPoints: ["Source-based concept " + refs.at(-1)]};
      return route.fulfill({json: {answer: JSON.stringify(answer)}});
    });
    await page.goto("/#/workspace-beta");
    await page.getByLabel("AI provider").selectOption(provider);
    if (provider === "chatgpt") await expect(page.getByLabel("Model", { exact: true })).toHaveValue("model-a");
    else await page.getByLabel("Model", { exact: true }).selectOption("offline");
    await page.locator(".studyapp-left-tools input[type=file]").setInputFiles(await mixedSources());
    await openTools(page);
    await page.getByRole("button", { name: "Summary of Uploaded Material", exact: true }).click();
    const dialog = page.getByRole("dialog", {name: "Summary of Uploaded Material", exact: true});
    page.on("dialog", async consent => {
      consentCount++;
      expect(provider).toBe("chatgpt");
      for (const source of groupNames) expect(consent.message()).toContain(source);
      expect(received).toHaveLength(0);
      await consent.accept();
    });
    await dialog.getByRole("button", {name: "With AI", exact: true}).click();
    await expect(dialog.getByRole("button", {name: "Save summary", exact: true})).toBeVisible();
    expect(received).toEqual(Array.from({length: 6}, (_, i) => quote(i + 1)));
    expect(consentCount).toBe(provider === "chatgpt" ? 1 : 0);
    await dialog.getByRole("button", {name: "Save summary", exact: true}).click();
    await expect(dialog.getByText("Saved locally in Library → Summaries.")).toBeVisible();
  });
}

test("multiple imports accumulate beyond eight files; each is included before saving", async ({page}) => {
  const received: string[] = [];
  await page.route("**/api/local-model/ollama/models", route => route.fulfill({ json: { models: ["offline"], webReady: false } }));
  await page.route("**/api/local-model/ollama/ask", route => {
    const passages: Passage[] = route.request().postDataJSON().passages;
    received.push(...passages.map(p => p.title));
    return route.fulfill({json:{answer:JSON.stringify(passages.map((p, index) => ({term: p.title, definition: "A distinct source definition.", source: index + 1, quote: p.text}))) }});
  });
  await page.goto("/#/workspace-beta");
  await page.getByLabel("AI provider").selectOption("ollama");
  await page.getByLabel("Model", {exact: true}).selectOption("offline");
  const input = page.locator(".studyapp-left-tools input[type=file]");
  const files = Array.from({length: 12}, (_, index) => ({name: `lesson-${index + 1}.txt`, mimeType: "text/plain", buffer: Buffer.from(quote(index + 1))}));
  await input.setInputFiles(files.slice(0, 7));
  await input.setInputFiles(files.slice(7));
  await openTools(page);
  await page.getByRole("button", {name:"Important Terms", exact:true}).click();
  const dialog = page.getByRole("dialog", {name:"Important Terms", exact:true});
  await dialog.getByRole("button",{name:"With AI",exact:true}).click();
  await dialog.getByRole("button",{name:"Create important terms with AI"}).click();
  await expect(dialog.getByRole("button",{name:"Save important terms"})).toBeVisible();
  expect(received).toEqual(files.map(f=>f.name));
});

test("a PDF over 50 MiB is range-read for theory without sending images or original bytes", async ({ page }) => {
  test.setTimeout(90_000);
  const { randomBytes } = await import("node:crypto");
  const pdf = await PDFDocument.create();
  pdf.addPage().drawText(quote(1), {x: 30, y: 700, size: 12});
  pdf.addPage().drawText(quote(2), {x: 30, y: 700, size: 12});
  // Incompressible non-text payload retains original size without introducing readable material.
  await pdf.attach(randomBytes(53 * 1024 * 1024), "synthetic-binary.bin", {mimeType:"application/octet-stream"});
  const bytes = Buffer.from(await pdf.save({useObjectStreams:false}));
  expect(bytes.length).toBeGreaterThan(50 * 1024 * 1024);
  const received: string[] = [];
  let originalUploads = 0;
  await page.route("**/api/local-model/ollama/models", route => route.fulfill({json:{models:["offline"],webReady:false}}));
  await page.route("**/api/chatgpt-plan/summarize-pdf", route => { originalUploads++; return route.abort(); });
  await page.route("**/api/local-model/ollama/ask", route => {
    const passages: Passage[] = route.request().postDataJSON().passages;
    received.push(...passages.map(p => p.text));
    return route.fulfill({json:{answer:JSON.stringify(passages.map((p,index)=>({term:`Concept ${index+1}`,definition:"Theory explained in the source.",source:index+1,quote:p.text}))) }});
  });
  await page.addInitScript(() => {
    const original = Blob.prototype.arrayBuffer;
    (window as unknown as { largestBlobRead: number; totalBlobRead: number }).largestBlobRead = 0;
    (window as unknown as { largestBlobRead: number; totalBlobRead: number }).totalBlobRead = 0;
    Blob.prototype.arrayBuffer = function () {
      const stats = window as unknown as { largestBlobRead: number; totalBlobRead: number };
      stats.largestBlobRead = Math.max(stats.largestBlobRead, this.size);
      stats.totalBlobRead += this.size;
      if (this.size > 8 * 1024 * 1024) throw new Error("Whole-PDF read blocked by regression fixture.");
      return original.call(this);
    };
  });
  await page.goto("/#/workspace-beta");
  await page.getByLabel("AI provider").selectOption("ollama");
  await page.getByLabel("Model",{exact:true}).selectOption("offline");
  // Use a file path for large uploads, avoiding Playwright's in-memory payload ceiling.
  const fs = await import("node:fs/promises");
  const os = await import("node:os");
  const path = await import("node:path");
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(),"study-app-large-pdf-"));
  try {
    const filename = path.join(tmp, "large-theory.pdf");
    await fs.writeFile(filename, bytes);
    await page.locator(".studyapp-left-tools input[type=file]").setInputFiles(filename);
    await expect(page.getByText("Open original PDFs", {exact:true})).toBeVisible();
    await page.getByText("Open original PDFs", {exact:true}).click();
    await expect(page.getByRole("button", {name:"Open large-theory.pdf", exact:true})).toBeVisible();
    await expect(page.locator(".studyapp-left-tools").getByText("large-theory.pdf", {exact:true})).toHaveCount(1);
    await page.getByText("Open original PDFs", {exact:true}).click();
    await openTools(page);
    await page.getByRole("button",{name:"Important Terms",exact:true}).click();
    const dialog = page.getByRole("dialog",{name:"Important Terms",exact:true});
    await expect(dialog.getByText(/AI studies readable text only/)).toBeVisible();
    await dialog.getByRole("button",{name:"With AI",exact:true}).click();
    await dialog.getByRole("button",{name:"Create important terms with AI"}).click();
    await expect(dialog.getByRole("button",{name:"Save important terms"})).toBeVisible({timeout:60_000});
    expect(received).toEqual([quote(1),quote(2)]);
    expect(originalUploads).toBe(0);
    const reads = await page.evaluate(() => (window as unknown as { largestBlobRead: number; totalBlobRead: number }).totalBlobRead);
    expect(reads).toBeLessThan(bytes.length);
  } finally { await fs.rm(tmp, {recursive:true,force:true}); }
});
