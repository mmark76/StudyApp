const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { test } = require("node:test");
const root = path.resolve(__dirname, "..");
const script = path.join(__dirname, "prepare-studyapp-macos-package.mjs");
const runtime = [
  "browser_session.py", "chat_history.py", "study_outputs.py", "credential_vault.py", "desktop_platform.py",
  "linux_secret_service.py", "mac_keychain.py", "openai_connection.py", "server.py", "study_imports.py",
  "writer_plugin.py", "local_update.py", "legacy_cleanup.py", "local_model.py",
  "studyapp_ollama.py", "studyapp_lm_study.py",
  "local_stream.py", "managed_ollama.py", "openai_direct.py",
  "claude_direct.py", "gemini_direct.py", "compatible_cloud_direct.py", "compatible_cloud_vault.py", "runpod_direct.py",
];

function fixture() {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "studyapp-macos-stage-"));
  const source = path.join(directory, "source");
  const dest = path.join(directory, "stage");
  fs.mkdirSync(path.join(source, "local-companion"), { recursive: true });
  fs.mkdirSync(path.join(source, "dist", "assets"), { recursive: true });
  fs.mkdirSync(path.join(source, "packaging", "macos"), { recursive: true });
  for (const name of runtime) fs.writeFileSync(path.join(source, "local-companion", name), "# test fixture\n");
  fs.writeFileSync(path.join(source, "local-companion", "test_secret.py"), "# not runtime\n");
  fs.writeFileSync(path.join(source, "local-companion", "legacy.cmd"), "not runtime");
  fs.writeFileSync(path.join(source, ".env"), "SYNTHETIC_UNRELATED=fixture");
  fs.writeFileSync(path.join(source, "dist", "index.html"), "<div id='root'></div>");
  fs.writeFileSync(path.join(source, "dist", "assets", "app.js"), "console.log('fixture')");
  fs.writeFileSync(path.join(source, "VERSION"), "1.7.11\n");
  for (const name of ["StudyApp", "README.txt"])
    fs.copyFileSync(path.join(root, "packaging", "macos", name), path.join(source, "packaging", "macos", name));
  return { directory, source, dest };
}
function stage(source, dest) {
  return execFileSync(process.execPath, [script, dest], { cwd: source, stdio: "pipe" });
}

test("macOS staging copies only explicit runtime and preserves bundle executable mode", () => {
  const f = fixture();
  try {
    stage(f.source, f.dest);
    const contents = path.join(f.dest, "StudyApp.app", "Contents");
    const companion = path.join(contents, "Resources", "local-companion");
    assert.deepEqual(fs.readdirSync(companion).sort(), runtime.slice().sort());
    assert.match(fs.readFileSync(path.join(contents, "Info.plist"), "utf8"), /CFBundleExecutable<\/key><string>StudyApp/);
    assert.ok(fs.statSync(path.join(contents, "MacOS", "StudyApp")).mode & 0o111);
    assert.match(fs.readFileSync(path.join(contents, "Resources", "RELEASE.txt"), "utf8"), /product=StudyApp Local macOS\nversion=1.7.11/);
    assert.ok(fs.existsSync(path.join(contents, "Resources", "dist", "assets", "app.js")));
    assert.ok(!fs.existsSync(path.join(contents, "Resources", ".env")));
    assert.throws(() => stage(f.source, f.dest)); // no overwrite
  } finally { fs.rmSync(f.directory, { recursive: true, force: true }); }
});

for (const name of [".env", "app.js.map", "private.py"]) {
  test(`macOS staging rejects unexpected production entry ${name}`, () => {
    const f = fixture();
    try {
      fs.writeFileSync(path.join(f.source, "dist", name), "fixture");
      assert.throws(() => stage(f.source, f.dest));
      assert.ok(!fs.existsSync(f.dest));
    } finally { fs.rmSync(f.directory, { recursive: true, force: true }); }
  });
}

test("macOS staging rejects symlinked runtime files", { skip: process.platform === "win32" }, () => {
  const f = fixture();
  try {
    const target = path.join(f.source, "local-companion", "server.py");
    fs.unlinkSync(target);
    fs.symlinkSync(path.join(f.source, ".env"), target);
    assert.throws(() => stage(f.source, f.dest));
    assert.ok(!fs.existsSync(f.dest));
  } finally { fs.rmSync(f.directory, { recursive: true, force: true }); }
});
