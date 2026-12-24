// Real, opt-in, developer-only verification of the running Windows StudyApp.
// No API key is read, written, printed or transferred by this script.
import { writeFile, mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { platform } from "node:os";

const ORIGIN = "http://127.0.0.1:8767";
const toolCases = [
  ["Talk Bar", "ask"], ["Learning Goals", "create-learning-goals"],
  ["Key Points", "create-key-points"], ["Important Terms", "create-important-terms"],
  ["Summary of Uploaded Material", "summarize-parts"], ["Flashcards", "create-flashcards"],
  ["Quiz", "create-quiz"], ["Study Roadmaps", "create-study-roadmap"],
  ["Review", "explain-review-card"], ["Progress", "progress-suggestions"],
  ["Search selected PDFs", "local-embeddings"], ["Split PDF Tool", "local-pdf"],
];
const argv = process.argv.slice(2);
const arg = (name) => argv.find(a => a.startsWith("--" + name + "="))?.split("=").slice(1).join("=");
if (argv.includes("--list")) {
  for (const [name, action] of toolCases) console.log(name + " | " + action);
  console.log("Writer & Translator is a separate optional app; not verified by a StudyApp cloud model.");
  process.exit(0);
}
const provider = arg("provider");
const model = arg("model");
const providers = { "openai-api": "OpenAI API", "runpod-api": "RunPod API" };
const label = providers[provider];
const save = argv.includes("--save-test-output");
if (platform() !== "win32" || !label || !model || !/^[a-zA-Z0-9._:/-]{1,120}$/.test(model) || !argv.includes("--confirm-live")) {
  console.error("Run on Windows with StudyApp already running, a saved provider key, --provider=openai-api or runpod-api, --model=<exact model>, and --confirm-live after approving possible charges.");
  process.exit(2);
}
const { chromium, expect } = await import("@playwright/test");
const { PDFDocument, StandardFonts } = await import("pdf-lib");
const run = new Date().toISOString().replaceAll(/[^0-9]/g, "").slice(0, 14);
const sourceName = "StudyApp-live-test-" + run + ".pdf";
const facts = [
  "Photosynthesis converts light energy into chemical energy in plants.",
  "Chlorophyll absorbs sunlight in chloroplasts.",
  "Plants use carbon dioxide and water to make glucose and release oxygen.",
  "Glucose stores chemical energy that cells can use.",
];
const factPattern = /photosynthesi|chlorophyll|chloroplast|glucose|oxygen|carbon dioxide|light energy/i;
const pdf = await PDFDocument.create();
const font = await pdf.embedFont(StandardFonts.Helvetica);
for (let i = 0; i < 2; i++) {
  const page = pdf.addPage([612, 792]);
  page.drawText("StudyApp synthetic test material: Photosynthesis", { x: 30, y: 740, size: 13, font });
  for (let j = 0; j < 2; j++) page.drawText(facts[2*i+j], { x: 30, y: 700-j*20, size: 11, font });
}
const file = { name: sourceName, mimeType: "application/pdf", buffer: Buffer.from(await pdf.save()) };
const report = { run, provider, model, source: sourceName, savesEnabled: save, checks: [], calls: [], blocked: [], diskWrites: [] };
const out = resolve("test-results", "live-tools", run + ".json");
await mkdir(resolve("test-results", "live-tools"), { recursive: true });
const browser = await chromium.launch({ channel: "chrome", headless: true });
const context = await browser.newContext({ acceptDownloads: true, serviceWorkers: "block", viewport: { width: 1440, height: 900 } });
const page = await context.newPage();
page.setDefaultTimeout(25000);
await page.addInitScript(() => { localStorage.setItem("studyapp.language.v1", "en"); });
let generationCount = 0, listCount = 0, activeAction = "", allowPersist = false;
const MAX_INFERENCE_CALLS = 13, MAX_MODEL_LIST_CALLS = 4;
const statePaths = new Set(["/api/study-output/capability", "/api/study-output/prepare", "/api/local-model/ollama/models", "/api/local-model/lm-studio/models", "/api/local-model/ollama/runner/status"]);
const inferenceActions = new Set(toolCases.slice(0,10).map(([, action]) => action));
// Network guard only: requests are either sent unchanged to the actual installed
// companion, or aborted. No fake replies, fixtures for responses, or fallback.
await context.route("**/*", async route => {
  const req = route.request(), url = new URL(req.url()), path = url.pathname;
  if (url.origin !== ORIGIN) return route.abort();
  if (req.method() === "GET") return route.continue();
  if (req.method() !== "POST") return route.abort();
  const body = (() => { try { return req.postDataJSON(); } catch { return {}; } })();
  if (path === "/api/local-session") return body?.state === "active" ? route.continue() : route.abort();
  if (/^\/api\/[^/]+-api\/status$/.test(path) || /\/web-key\/status$/.test(path) || statePaths.has(path)) return route.continue();
  if (path === "/api/study-output/write") return save && allowPersist ? route.continue() : route.abort();
  if (path === "/api/local-pdf-search/embeddings" && activeAction === "local-embeddings") return route.continue();
  if (path === "/api/" + provider + "/models" && body?.confirmProviderCheck === true && listCount < MAX_MODEL_LIST_CALLS) {
    listCount++; return route.continue();
  }
  const action = path.startsWith("/api/" + provider + "/") ? path.split("/").at(-1) : "";
  if (inferenceActions.has(action) && action === activeAction && body?.confirmExternalRequest === true && body?.model === model && generationCount < MAX_INFERENCE_CALLS) {
    // All material and history are synthetic in the new browser context.
    generationCount++;
    report.calls.push({ action, started: Date.now(), status: "pending" });
    return route.continue();
  }
  // Reject writes to key vaults, real chat history, other provider inference,
  // update/stop/cleanup actions, and all unexpected mutations.
  if (/\/(ask|create-[^/]+|summarize-[^/]+|progress-suggestions|explain-review-card|models)$/.test(path)
      && !path.includes("/local-model/") && !path.includes("/chatgpt-plan/models")) report.blocked.push(path);
  return route.abort();
});
page.on("response", response => {
  const path = new URL(response.url()).pathname;
  if (path === "/api/study-output/write") report.diskWrites.push({ status: response.status() });
  if (path.startsWith("/api/" + provider + "/")) {
    const action = path.split("/").at(-1);
    const call = report.calls.find(c => c.action === action && c.status === "pending");
    if (call) { call.status = response.status(); call.elapsedMs = Date.now() - call.started; }
  }
});
page.on("dialog", dialog => {
  const msg = dialog.message();
  // Accept only the provider's cost/transfer confirmation during a selected
  // test step or its authenticated model check. No broad accept-all handler.
  const modelCheck = activeAction === "model-list" && (msg.includes(label) && /check.*list models/i.test(msg) || provider === "runpod-api" && /Check your saved RunPod endpoint.*model list/i.test(msg));
  const runpodTalk = provider === "runpod-api" && activeAction === "ask" && /Send only this message to your configured RunPod endpoint\? This may wake billable workers/i.test(msg);
  if (modelCheck || runpodTalk || (activeAction && inferenceActions.has(activeAction) && msg.includes(label) && /charges may apply|may incur charges/i.test(msg))) void dialog.accept();
  else void dialog.dismiss();
});
const menu = () => page.locator(".studyapp-connections-trigger");
async function closeTool() {
  const close = page.getByRole("button", { name: "Close tool", exact: true });
  if (await close.isVisible()) await close.click();
  const infoClose = page.getByRole("button", { name: "Close", exact: true });
  if (await page.locator(".workspace-beta-info-modal").isVisible() && await infoClose.isVisible()) await infoClose.click();
}
async function openTool(name, mode = false) {
  await closeTool();
  await page.locator(".studyapp-right-tools").getByRole("button", { name, exact: true }).click();
  const dialog = page.getByRole("dialog", { name, exact: true });
  if (mode) await dialog.getByRole("button", { name: "With AI", exact: true }).click();
  return dialog;
}
async function selectModel() {
  await page.goto(ORIGIN + "/#/workspace-beta");
  const footer = await page.locator("footer").innerText();
  report.version = footer.match(/v?\d+\.\d+\.\d+/)?.[0] ?? "unknown";
  await menu().click();
  const btn = page.getByRole("button", { name: new RegExp("^" + label + " ·") });
  await expect(btn).toBeVisible();
  await expect(btn).not.toHaveAccessibleName(new RegExp("required|unavailable|not checked|Windows Local only", "i"));
  await btn.click();
  const detail = page.getByRole("region", { name: label, exact: true });
  const button = detail.getByRole("button", { name: provider === "runpod-api" ? "Check endpoint and load models" : "Check key and load models" });
  await expect(button).toBeEnabled();
  activeAction = "model-list";
  await button.click();
  await expect(btn).toHaveAccessibleName(new RegExp(provider === "runpod-api" ? "Models loaded" : "Verified"), { timeout: 90000 });
  activeAction = "";
  await page.keyboard.press("Escape");
  const select = page.getByLabel("AI provider", { exact: true });
  await select.selectOption(provider);
  const modelSelect = page.getByLabel("Model", { exact: true });
  await expect.poll(() => modelSelect.locator("option").evaluateAll(options => options.map(o => o.value)), { timeout: 30000 }).toContain(model);
  await modelSelect.selectOption(model);
  await expect(modelSelect).toHaveValue(model);
  await page.locator(".studyapp-left-tools input[type=file]").setInputFiles(file);
}
async function officialDraft(name, regionName, create, saveName, savedMessage, auto = false) {
  const tool = await openTool(name, true);
  const area = tool.getByRole("region", { name: regionName, exact: true });
  if (!auto) await area.getByRole("button", { name: create, exact: true }).click();
  const saveButton = area.getByRole("button", { name: saveName, exact: true });
  await expect(saveButton).toBeEnabled({ timeout: 180000 });
  await expect(area).toContainText(factPattern);
  if (save) {
    allowPersist = true;
    try {
      await saveButton.click();
      await expect(area.getByText(savedMessage).first()).toBeVisible({ timeout: 30000 });
    } finally { allowPersist = false; }
  }
  await closeTool();
}
async function seedData() {
  await page.evaluate(fact => new Promise((resolve, reject) => {
    const req = indexedDB.open("generic-study-app");
    req.onerror = () => reject(Error("Test browser data unavailable"));
    req.onsuccess = () => {
      const db = req.result;
      const tx = db.transaction(["settings","cardProgress","studySessions"],"readwrite");
      tx.onerror = () => reject(Error("Could not seed synthetic test data"));
      tx.oncomplete = () => { db.close(); resolve(true); };
      const card = { id:"live-test-card",unitId:"live-test-unit",number:1,question:"Which organelles contain chlorophyll?",answer:fact,tags:[] };
      tx.objectStore("settings").put({key:"imported-study-units",value:[{id:card.unitId,number:1,title:"StudyApp live test unit",summary:[],objectives:[],keyTerms:[]}]});
      tx.objectStore("settings").put({key:"imported-flashcards",value:[card]});
      tx.objectStore("cardProgress").put({cardId:card.id,score:1,repetitions:1,intervalDays:1,nextReviewAt:"2020-01-02T00:00:00.000Z",lastReviewedAt:"2020-01-01T00:00:00.000Z",lapses:0});
      const recent=new Date(Date.now()-3600000).toISOString();
      tx.objectStore("studySessions").put({id:"live-test-quiz",mode:"quiz",startedAt:recent,completedAt:recent,reviewedCards:4,correctAnswers:2});
      tx.objectStore("studySessions").put({id:"live-test-cards",mode:"flashcards",startedAt:recent,completedAt:recent,reviewedCards:5,correctAnswers:0});
    };
  }), facts[1]);
}
const actions = {
  "Talk Bar": async () => {
    const box = page.getByRole("textbox", { name: "Talk Bar" });
    await box.fill("For this live test give a concise answer: Which substance absorbs sunlight in plants?");
    await box.press("Enter");
    await expect(page.getByRole("region", { name: "Answers in Workspace" })).toContainText(/chlorophyll/i, { timeout: 180000 });
  },
  "Learning Goals": () => officialDraft("Learning Goals","AI learning goals","Create learning goals with AI","Save learning goals",/Saved in a new practice chapter/),
  "Key Points": () => officialDraft("Key Points","AI key points","Create key points with AI","Save key points",/Saved in a new practice chapter/),
  "Important Terms": () => officialDraft("Important Terms","AI important terms","Create important terms with AI","Save important terms",/Saved in a new practice chapter/),
  "Summary of Uploaded Material": () => officialDraft("Summary of Uploaded Material","AI summary","", "Save summary",/Saved locally in Library/,true),
  "Flashcards": () => officialDraft("Flashcards","AI flashcards","Create flashcards with AI","Save cards",/Cards saved in a new practice chapter/),
  "Quiz": () => officialDraft("Quiz","AI quiz","Create quiz with AI","Save quiz",/Saved in Quiz/),
  "Study Roadmaps": async () => {
    const tool = await openTool("Study Roadmaps");
    const area = tool.getByRole("region", { name: "Study Roadmaps" });
    await area.getByRole("button", { name: "Create a Study Roadmap" }).click();
    const draft = area.getByRole("region", { name: "Review roadmap draft" });
    await expect(draft.getByRole("heading", { name: "Key Concepts" })).toBeVisible({ timeout: 180000 });
    await expect(draft).toContainText(factPattern);
    if(save) { allowPersist = true; try { await draft.getByRole("button", { name: "Save roadmap" }).click(); await expect(area.getByText("Roadmap saved.",{exact:true})).toBeVisible(); } finally { allowPersist = false; } }
    await closeTool();
  },
  "Review": async () => {
    await seedData();
    await openTool("Review");
    const frame = page.frameLocator("iframe[title='Review workspace']");
    await frame.getByRole("button", { name: "Show answer" }).click();
    await frame.getByLabel("AI provider for this review").selectOption(provider);
    const generate = frame.getByRole("button", { name: "Explain this card with AI" });
    await expect(generate).toBeEnabled({ timeout: 40000 });
    await generate.click();
    const saveButton = frame.getByRole("button", { name: "Save explanation" });
    await expect(saveButton).toBeEnabled({ timeout: 180000 });
    await expect(frame.getByRole("region", { name: "Review AI explanation" })).toContainText(/chlorophyll|chloroplast/i);
    if(save) { allowPersist = true; try { await saveButton.click(); await expect(frame.getByRole("heading",{name:"Saved explanation"})).toBeVisible(); } finally { allowPersist = false; } }
    await closeTool();
  },
  "Progress": async () => {
    await seedData();
    await openTool("Progress");
    const panel = page.frameLocator("iframe[title='Progress workspace']").getByRole("region", { name: "AI study suggestions" });
    await expect(panel.getByRole("row", { name: /Quiz 1 4 2/ })).toBeVisible();
    await panel.getByLabel("AI provider for suggestions").selectOption(provider);
    await panel.getByRole("button", { name: "Get AI study suggestions" }).click();
    const saveButton = panel.getByRole("button", { name: "Save suggestions" });
    await expect(saveButton).toBeEnabled({ timeout: 180000 });
    await expect(panel.getByRole("heading", { name: "Review draft suggestions" })).toBeVisible();
    if(save) { allowPersist = true; try { await saveButton.click(); await expect(panel.getByRole("heading",{name:"Saved study suggestions",exact:true})).toBeVisible(); } finally { allowPersist = false; } }
    await closeTool();
  },
  "Search selected PDFs": async () => {
    const dialog = await openTool("Search selected PDFs");
    await dialog.getByLabel("Choose PDFs").setInputFiles(file);
    await dialog.getByLabel("Search query").fill("chlorophyll absorbs sunlight");
    await dialog.getByRole("button", { name: "Search PDFs", exact: true }).click();
    await expect(dialog.locator("blockquote").filter({hasText:/chlorophyll/i}).first()).toBeVisible({timeout: 90000});
    await closeTool();
  },
  "Split PDF Tool": async () => {
    await closeTool();
    await page.locator(".studyapp-right-tools").getByRole("button", {name:"Split PDF Tool",exact:true}).click();
    const frame = page.frameLocator("iframe[name='studyapp-workspace-info-modal']");
    await frame.getByLabel("Add a PDF for splitting").setInputFiles(file);
    await expect(frame.getByText("Detected pages: 2.",{exact:true})).toBeVisible();
    await frame.getByLabel("From page").first().fill("1");
    await frame.getByLabel("To page").first().fill("1");
    await frame.getByRole("button", {name:"Split PDF",exact:true}).click();
    await expect(frame.getByRole("heading",{name:"Download new PDFs"})).toBeVisible();
    const downloadPromise = page.waitForEvent("download");
    await frame.getByRole("button",{name:"Download",exact:true}).first().click();
    const download = await downloadPromise;
    const { readFile } = await import("node:fs/promises");
    const result = await PDFDocument.load(await readFile(await download.path()));
    if(result.getPageCount()!==1) throw Error("Split result does not have one page");
    await closeTool();
  },
};
try {
  await selectModel();
  for (const [name, action] of toolCases) {
    const began = Date.now(), before = report.calls.length, beforeFiles = report.diskWrites.length;
    activeAction = action;
    let passed = false, reason = "";
    try {
      await actions[name]();
      // Confirm actual HTTP responses, not just a successful UI transition.
      const sent = report.calls.slice(before);
      if (inferenceActions.has(action) && (!sent.length || sent.some(c => c.action !== action || typeof c.status !== "number" || c.status < 200 || c.status >= 300))) throw Error("No successful real provider response");
      if (save && inferenceActions.has(action) && name !== "Talk Bar") {
        await expect.poll(() => report.diskWrites.length, { timeout: 30000 }).toBeGreaterThan(beforeFiles);
        if (report.diskWrites.slice(beforeFiles).some(item => item.status !== 200)) throw Error("Real disk output write did not succeed");
      }
      passed = true;
    } catch (e) {
      // Only safe diagnostic class; no raw request, token, or response logs.
      reason = String(e?.message || "tool failed").split("\n")[0].slice(0, 240);
      try { await closeTool(); } catch {}
    }
    const result = { name, mode: inferenceActions.has(action) ? "real-cloud" : "real-local", status: passed ? "PASS" : "FAIL", reason, elapsedMs: Date.now() - began, providerCalls: report.calls.length - before };
    report.checks.push(result); console.log(result.status + " | " + name + (reason ? " | " + reason : ""));
  }
} catch (e) {
  report.preflight = String(e?.message || "preflight failed").split("\n")[0].slice(0, 240);
  console.error("BLOCKED: " + report.preflight);
} finally {
  activeAction = "";
  await context.close();
  await browser.close();
  for (const [name, action] of toolCases) if (!report.checks.some(c => c.name === name)) report.checks.push({name,mode:inferenceActions.has(action)?"real-cloud":"real-local",status:"NOT RUN",reason:"Preflight blocked or run interrupted."});
  report.checks.push({name:"Writer & Translator",mode:"external-plugin",status:"NOT RUN",reason:"Separate app; requires its own live functional test."});
  report.summary = { passed:report.checks.filter(c=>c.status==="PASS").length, failed:report.checks.filter(c=>c.status==="FAIL").length, notRun:report.checks.filter(c=>c.status==="NOT RUN").length, realProviderCalls:generationCount, modelChecks:listCount };
  await writeFile(out, JSON.stringify(report,null,2), "utf8");
  console.log("Report:", out, JSON.stringify(report.summary));
}
if(report.preflight || report.summary.failed || report.summary.notRun > 1 || report.checks.length!==toolCases.length+1) process.exitCode = 1;
