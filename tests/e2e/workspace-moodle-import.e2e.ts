import { expect, test } from "@playwright/test";
import { openConnections } from "./workspace-dashboard";

test("Moodle connects, imports real file bytes via companion path, syncs calendar and disconnects without storing token", async ({ page }) => {
  await page.route("https://api.github.com/**", route => route.abort());
  await page.route("**/api/chatgpt-plan/connection", route => route.fulfill({ json: {
    connected: false, connectionState: "disconnected", planUsageAuthorized: false, scope: "current-windows-user",
  } }));
  await page.route("**/api/local-model/ollama/models", route => route.fulfill({ json: { models: ["fixture"], webReady: false } }));
  await page.route("**/api/local-model/lm-studio/models", route => route.fulfill({ json: { models: [] } }));
  const requests: string[] = [];
  let calendarCount = 0;
  const site = "https://moodle.example.edu/lms";
  const token = "synthetic_test_token";
  const url = site + "/webservice/pluginfile.php/7/mod_resource/content/1/lecture.txt";
  await page.route("**/api/study-import/*", async route => {
    const action = route.request().url().split("/").pop()!;
    const body = route.request().postDataJSON();
    expect(body.confirmed).toBe(true);
    if (action === "capability") return route.fulfill({ json: { supported: false, saved: false } });
    requests.push(action);
    if (action !== "cloud") { expect(body.site).toBe(site); expect(body.token).toBe(token); }
    if (action === "connect") return route.fulfill({ json: { site, courses: [{ id: 8, name: "Course A" }] } });
    if (action === "calendar") {
      calendarCount++;
      return route.fulfill({ json: { events: [{ id: 2, title: calendarCount === 1 ? "Assignment due" : "Assignment updated", start: Math.floor(Date.now() / 1000) }] } });
    }
    if (action === "files") {
      expect(body.course).toBe(8);
      return route.fulfill({ json: { files: [{ name: "lecture.txt", url, size: 15, module: "Lecture" }] } });
    }
    if (action === "download") {
      expect(body.url).toBe(url);
      return route.fulfill({ json: { name: "lecture.txt", data: Buffer.from("Moodle lecture material").toString("base64") } });
    }
    if (action === "cloud") {
      expect(body).toEqual({ url: "https://files.example.edu/notes.txt", confirmed: true });
      return route.fulfill({ json: { name: "notes.txt", data: Buffer.from("Cloud study notes").toString("base64") } });
    }
    return route.fulfill({ status: 400, json: { error: "Unexpected action" } });
  });
  await page.goto("/#/workspace-beta");
  const sources = page.locator(".studyapp-left-tools");
  await expect(sources.getByRole("button")).toHaveText(["Import from this device", "Import from cloud", "Import from Moodle"]);
  expect(requests).toEqual([]);
  await page.getByRole("button", { name: "Connect to Moodle", exact: true }).click();
  const panel = page.getByRole("region", { name: "Connection status and controls" });
  const rows = panel.locator(".studyapp-header-disclosure > button");
  await expect(rows.nth(1)).toHaveAccessibleName("Moodle · Disconnected");
  const connection = panel.getByRole("region", { name: "Moodle", exact: true });
  await connection.getByLabel("Moodle URL").fill(site);
  await connection.getByLabel("API token").fill(token);
  await connection.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(rows.nth(1)).toHaveAccessibleName("Moodle · Connected");
  await expect(page.getByRole("button", { name: "Connect to Moodle", exact: true })).toHaveCount(0);
  await expect.poll(() => calendarCount).toBe(1);
  await page.keyboard.press("Escape");
  await sources.getByRole("button", { name: "Import from Moodle" }).click();
  const importer = page.getByRole("dialog", { name: "Import from Moodle" });
  await importer.getByLabel("Course", { exact: true }).selectOption("8");
  await importer.getByRole("button", { name: "Load course files" }).click();
  await expect(importer.getByText(/lecture.txt/)).toBeVisible();
  await importer.getByRole("button", { name: "Import", exact: true }).click();
  await expect(importer).toHaveCount(0);
  await expect(sources.getByText("lecture.txt", { exact: true })).toBeVisible();
  await sources.getByRole("button", { name: "Import from cloud" }).click();
  const cloud = page.getByRole("dialog", { name: "Import from cloud" });
  await cloud.getByLabel("Download URL").fill("https://files.example.edu/notes.txt");
  await cloud.getByRole("button", { name: "Download and import" }).click();
  await expect(sources.getByText("lecture.txt, notes.txt", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Calendar", exact: true }).click();
  const calendar = page.getByRole("dialog", { name: "Calendar" });
  await expect(calendar.getByText("Assignment due", { exact: false })).toBeVisible();
  await calendar.getByRole("button", { name: "Sync Moodle Calendar" }).click();
  await expect(calendar.getByText("Assignment updated", { exact: false })).toBeVisible();
  await expect(calendar.getByText("Assignment due", { exact: false })).toHaveCount(0);
  await calendar.getByRole("button", { name: "Close calendar" }).click();
  await openConnections(page);
  await rows.nth(1).click();
  await connection.getByRole("button", { name: "Disconnect" }).click();
  await expect(page.getByRole("button", { name: "Connect to Moodle", exact: true })).toBeVisible();
  await expect(rows.nth(1)).toHaveAccessibleName("Moodle · Disconnected");
  expect(await page.evaluate(() => JSON.stringify(localStorage) + JSON.stringify(sessionStorage))).not.toContain(token);
});


test("Moodle remembers the authorized connection locally, reconnects once, and forgets on Disconnect", async ({ page }) => {
  const site = "https://moodle.example.edu/lms";
  const token = "fixture_only";
  let saved = false, resumes = 0, calendars = 0, forgot = 0;
  await page.route("https://api.github.com/**", route => route.abort());
  await page.route("**/api/chatgpt-plan/connection", route => route.fulfill({json:{connected:false,connectionState:"disconnected",planUsageAuthorized:false,scope:"current-windows-user"}}));
  await page.route("**/api/local-model/*/models", route => route.fulfill({json:{models:[]}}));
  await page.route("**/api/study-import/*", route => {
    const action = route.request().url().split("/").pop(); const body=route.request().postDataJSON();
    expect(body.confirmed).toBe(true);
    if (action === "capability") return route.fulfill({json:{supported:true,saved}});
    if (action === "connect") { expect(body).toEqual({confirmed:true,site,token,remember:true}); saved=true; }
    if (action === "resume") { expect(saved).toBe(true); expect(body).toEqual({confirmed:true}); resumes++; }
    if (action === "connect" || action === "resume") return route.fulfill({json:{site,courses:[{id:8,name:"Course A"}],remembered:true}});
    if (action === "calendar") { expect(body.useSaved).toBe(true); expect(body).not.toHaveProperty("token"); calendars++; return route.fulfill({json:{events:[]}}); }
    if (action === "forget") { expect(body).toEqual({confirmed:true}); saved=false; forgot++; return route.fulfill({json:{saved:false}}); }
    throw new Error("Unexpected Moodle request: " + action);
  });
  await page.goto("/#/workspace-beta");
  await page.getByRole("button", {name:"Connect to Moodle",exact:true}).click();
  const region = page.getByRole("region",{name:"Moodle",exact:true});
  await expect(region.getByRole("checkbox",{name:/Reconnect automatically/})).toBeChecked();
  await region.getByLabel("Moodle URL").fill(site); await region.getByLabel("API token").fill(token);
  await region.getByRole("button",{name:"Connect",exact:true}).click();
  await expect(region.getByText("Automatic connection enabled on this computer.")).toBeVisible();
  await expect.poll(()=>calendars).toBe(1);
  await page.reload();
  await expect.poll(()=>resumes).toBe(1);
  await expect.poll(()=>calendars).toBe(2);
  await expect(page.getByRole("button",{name:"Connect to Moodle",exact:true})).toHaveCount(0);
  await openConnections(page); await page.getByRole("button",{name:"Moodle · Connected",exact:true}).click();
  await region.getByRole("button",{name:"Disconnect",exact:true}).click();
  await expect.poll(()=>forgot).toBe(1);
  await page.reload(); await expect(page.getByRole("button",{name:"Connect to Moodle",exact:true})).toBeVisible();
  expect(resumes).toBe(1);
  expect(await page.evaluate(()=>JSON.stringify(localStorage)+JSON.stringify(sessionStorage))).not.toContain(token);
});
