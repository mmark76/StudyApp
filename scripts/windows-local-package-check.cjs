const test = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync, spawnSync } = require("node:child_process");
const { mkdtempSync, mkdirSync, writeFileSync, existsSync, readFileSync, readdirSync, rmSync, symlinkSync } = require("node:fs");
const { join, resolve, dirname } = require("node:path");
const { tmpdir } = require("node:os");
const pack = resolve(__dirname, "prepare-studyapp-local-package.mjs");
const companionFiles = [
  "README.md", "browser_session.py", "chat_history.py", "study_outputs.py", "credential_vault.py", "desktop_platform.py", "openai_connection.py", "openai_direct.py", "claude_direct.py", "gemini_direct.py", "compatible_cloud_direct.py", "compatible_cloud_vault.py", "runpod_direct.py",
  "requirements-chatgpt-plan.txt", "server.py", "study_imports.py", "writer_plugin.py", "local_update.py", "legacy_cleanup.py",
  "launch_managed.py", "start_launcher.py", "easy_start.py", "local_model.py", "local_stream.py", "studyapp_ollama.py", "managed_ollama.py", "studyapp_lm_study.py",
  "install-studyapp-local-launcher.ps1", "setup-chatgpt-connection.ps1",
  "stop-studyapp-local.ps1", "stop-verified-studyapp-local.ps1",
  "studyapp-local-protocol.ps1", "uninstall-studyapp-local-launcher.ps1",
];
const launchers = ["Start StudyApp Local.bat", "Easy Start StudyApp.bat", "StudyApp Start.bat", "Start Ollama for StudyApp.bat", "Stop StudyApp Local Server.bat", "Configure StudyApp Start.bat"];

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), "studyapp-package-check-"));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const files = [
    "VERSION", "dist/index.html", "dist/assets/app.js", "dist/manifest.webmanifest",
    "dist/templates/flashcards-template.json", "installer/StudyApp Desktop.ico", ...launchers,
    ...companionFiles.map((name) => "local-companion/" + name),
    "AGENTS.md", "src/App.tsx", ".git/config", ".env",
    "local-companion/test_local_update.py", "local-companion/test_chat_history.py", "local-companion/test_chat_history_api.py", "local-companion/test_study_outputs.py", "local-companion/test_legacy_cleanup.py", "local-companion/test_legacy_cleanup_api.py", "local-companion/test_ollama_web_key.py", "local-companion/test_managed_ollama.py", "local-companion/test_local_stream.py", "local-companion/test_start_launcher.py", "local-companion/test_easy_start.py", "local-companion/test_openai_direct.py", "local-companion/.chatgpt-plan-venv/secret.txt",
    "local-companion/__pycache__/server.pyc", "local-companion/Start-StudyApp-Local.bat",
    "local-companion/credentials.json", "Enable Launch Button.bat", "Disable Launch Button.bat",
  ];
  for (const file of files) {
    const target = join(root, file);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, file === "VERSION" ? "1.7.8\n" : "fixture");
  }
  return { root, output: join(root, "package") };
}

test("Windows package stages only runtime allowlist, not source, tests or local credentials", (t) => {
  const { root, output } = fixture(t);
  execFileSync(process.execPath, [pack, output], { cwd: root });
  assert.deepEqual(readdirSync(output).sort(), ["RELEASE.txt", "dist", "local-companion", "StudyApp Desktop.ico", ...launchers].sort());
  assert.deepEqual(readdirSync(join(output, "local-companion")).sort(), [...companionFiles].sort());
  assert.ok(existsSync(join(output, "dist/assets/app.js")));
  assert.deepEqual(readFileSync(join(output, "StudyApp Desktop.ico")), readFileSync(join(root, "installer/StudyApp Desktop.ico")));
  assert.deepEqual(readFileSync(join(output, "StudyApp Start.bat")), readFileSync(join(output, "Start StudyApp Local.bat")));
  assert.ok(existsSync(join(output, "dist/templates/flashcards-template.json")));
});

test("Windows package refuses source maps, hidden files and symlinks in dist", (t) => {
  const { root, output } = fixture(t);
  for (const file of ["dist/assets/app.js.map", "dist/.env", "dist/src/App.tsx"]) {
    const target = join(root, file);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, "unexpected");
    assert.notEqual(spawnSync(process.execPath, [pack, output], { cwd: root }).status, 0);
    assert.ok(!existsSync(output));
    rmSync(target);
    if (file.startsWith("dist/src/")) rmSync(dirname(target), { recursive: true });
  }
  if (process.platform !== "win32") {
    symlinkSync(join(root, "AGENTS.md"), join(root, "dist/leak.txt"));
    assert.notEqual(spawnSync(process.execPath, [pack, output], { cwd: root }).status, 0);
    assert.ok(!existsSync(output));
  }
});

test("Windows package refuses a nonempty destination without modifying it", (t) => {
  const { root, output } = fixture(t);
  mkdirSync(output);
  writeFileSync(join(output, "user.txt"), "preserve");
  assert.notEqual(spawnSync(process.execPath, [pack, output], { cwd: root }).status, 0);
  assert.deepEqual(readdirSync(output), ["user.txt"]);
});
