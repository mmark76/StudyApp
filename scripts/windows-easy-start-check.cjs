"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { spawnSync } = require("node:child_process");

test("actual Windows launcher performs one-time optional check, reuses local venv, and retries on Easy Start", { skip: process.platform !== "win32" }, t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "StudyApp Easy Start "));
  t.after(() => fs.rmSync(root, { force: true, recursive: true }));
  const companion = path.join(root, "local-companion");
  fs.mkdirSync(companion);
  fs.mkdirSync(path.join(root, "dist"));
  fs.writeFileSync(path.join(root, "dist/index.html"), "<html></html>");
  for (const name of ["Start StudyApp Local.bat", "Easy Start StudyApp.bat"]) {
    fs.copyFileSync(path.resolve(name), path.join(root, name));
  }
  // Real launcher and real installed Python/venv, only optional downloads and
  // network application startup replaced with inert fixture scripts.
  fs.writeFileSync(path.join(companion, "easy_start.py"), "from pathlib import Path\nwith Path('optional.log').open('a') as f: f.write('optional\\n')\n");
  fs.writeFileSync(path.join(companion, "launch_managed.py"), "from pathlib import Path\nwith Path('launch.log').open('a') as f: f.write('launch\\n')\n");
  const marker = path.join(companion, ".chatgpt-plan-venv", ".studyapp-first-run-v1");
  const run = (name, cwd=root) => {
    const result = spawnSync(process.env.ComSpec || "cmd.exe", ["/d", "/c", "call", name], {
      cwd, input: "\r\n", encoding: "utf8", timeout: 90000, windowsHide: true,
      // Do not permit a missing Python install in this test. The CI runner
      // already has Python. An unexpected prompt gets only a newline, not Y.
    });
    assert.equal(result.status, 0, result.stdout + "\n" + result.stderr);
  };
  run("Start StudyApp Local.bat");
  assert.ok(fs.existsSync(marker));
  assert.equal(fs.readFileSync(path.join(root, "optional.log"), "utf8").trim(), "optional");
  run("Start StudyApp Local.bat");
  assert.equal(fs.readFileSync(path.join(root, "optional.log"), "utf8").trim(), "optional");
  run("Easy Start StudyApp.bat");
  assert.equal(fs.readFileSync(path.join(root, "optional.log"), "utf8").trim().split(/\r?\n/).length, 2);
  assert.equal(fs.readFileSync(path.join(root, "launch.log"), "utf8").trim().split(/\r?\n/).length, 3);
  const updated = path.join(root, ".studyapp-versions", "v9.9.9");
  fs.mkdirSync(path.join(updated, "dist"), {recursive:true});
  fs.mkdirSync(path.join(updated, "local-companion"), {recursive:true});
  fs.copyFileSync(path.join(root, "dist/index.html"), path.join(updated, "dist/index.html"));
  fs.copyFileSync(path.join(companion, "easy_start.py"), path.join(updated, "local-companion/easy_start.py"));
  for (const name of ["Start StudyApp Local.bat", "Easy Start StudyApp.bat"]) {
    fs.copyFileSync(path.resolve(name), path.join(updated,name));
  }
  fs.writeFileSync(path.join(root, "RELEASE.txt"), "fixture");
  run("Easy Start StudyApp.bat", updated);
  assert.ok(!fs.existsSync(path.join(updated,"local-companion/.chatgpt-plan-venv")));
});
