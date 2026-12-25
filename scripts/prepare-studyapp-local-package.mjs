import { cp, lstat, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { extname, join, relative, resolve } from "node:path";

const requiredCompanionFiles = [
  "README.md",
  "browser_session.py",
  "chat_history.py",
  "study_outputs.py",
  "credential_vault.py",
  "desktop_platform.py",
  "openai_connection.py",
  "openai_direct.py", "claude_direct.py", "gemini_direct.py", "compatible_cloud_direct.py", "compatible_cloud_vault.py", "runpod_direct.py",
  "requirements-chatgpt-plan.txt",
  "server.py", "study_imports.py",
  "writer_plugin.py",
  "local_update.py",
  "legacy_cleanup.py",
  "launch_managed.py",
  "start_launcher.py",
  "easy_start.py",
  "local_model.py",
  "local_stream.py",
  "studyapp_ollama.py",
  "managed_ollama.py",
  "studyapp_lm_study.py",
  "install-studyapp-local-launcher.ps1",
  "setup-chatgpt-connection.ps1",
  "stop-studyapp-local.ps1",
  "stop-verified-studyapp-local.ps1",
  "studyapp-local-protocol.ps1",
  "uninstall-studyapp-local-launcher.ps1",
];

const root = resolve(process.cwd());
const outputArgument = process.argv[2];

if (!outputArgument) {
  throw new Error("Provide an empty destination directory for the StudyApp Local package.");
}

const output = resolve(outputArgument);
if (output === root) {
  throw new Error("Refusing to stage the StudyApp Local package at the repository root.");
}

try {
  if ((await readdir(output)).length > 0) {
    throw new Error("The StudyApp Local package destination must be empty.");
  }
} catch (error) {
  if (!(error instanceof Error) || !error.message.includes("ENOENT")) throw error;
}

async function requireFile(path) {
  try {
    if (!(await lstat(path)).isFile()) throw new Error("Not a regular file");
  } catch {
    throw new Error(`Required StudyApp Local package file is missing: ${relative(root, path)}`);
  }
}

await requireFile(join(root, "dist", "index.html"));
await requireFile(join(root, "Start StudyApp Local.bat"));
await requireFile(join(root, "Easy Start StudyApp.bat"));
await requireFile(join(root, "Start Ollama for StudyApp.bat"));
await requireFile(join(root, "Stop StudyApp Local Server.bat"));
await requireFile(join(root, "Configure StudyApp Start.bat"));
await requireFile(join(root, "installer", "StudyApp Desktop.ico"));
for (const file of requiredCompanionFiles) {
  await requireFile(join(root, "local-companion", file));
}

// The distributable ZIP and installer share this runtime-only allowlist.
const allowedDistExtensions = new Set([
  ".html", ".js", ".mjs", ".css", ".svg", ".webmanifest", ".csv", ".json",
  ".wasm", ".woff", ".woff2", ".ttf", ".ico", ".png", ".jpg", ".jpeg", ".webp", ".txt",
]);
async function runtimeDistFiles(directory) {
  if (!(await lstat(directory)).isDirectory()) throw new Error("Invalid dist directory.");
  const files = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const source = join(directory, entry.name);
    if (entry.name.startsWith(".") || /^(?:node_modules|src|tests?|__pycache__)$/i.test(entry.name)) {
      throw new Error(`Unexpected development file in production dist: ${relative(root, source)}`);
    }
    if (entry.isDirectory()) files.push(...await runtimeDistFiles(source));
    else if (entry.isFile() && allowedDistExtensions.has(extname(entry.name).toLowerCase())) files.push(source);
    else throw new Error(`Unexpected production dist entry: ${relative(root, source)}`);
  }
  return files;
}
const distFiles = await runtimeDistFiles(join(root, "dist"));
await mkdir(output, { recursive: true });
for (const source of distFiles) {
  const target = join(output, relative(root, source));
  await mkdir(resolve(target, ".."), { recursive: true });
  await cp(source, target);
}
await mkdir(join(output, "local-companion"), { recursive: true });
for (const file of requiredCompanionFiles) {
  await cp(join(root, "local-companion", file), join(output, "local-companion", file));
}
await cp(join(root, "Start StudyApp Local.bat"), join(output, "Start StudyApp Local.bat"));
// Exact duplicate under a distinct stable name for explicit repair of older roots.
await cp(join(root, "Start StudyApp Local.bat"), join(output, "StudyApp Start.bat"));
await cp(join(root, "Easy Start StudyApp.bat"), join(output, "Easy Start StudyApp.bat"));
await cp(join(root, "Start Ollama for StudyApp.bat"), join(output, "Start Ollama for StudyApp.bat"));
await cp(join(root, "Stop StudyApp Local Server.bat"), join(output, "Stop StudyApp Local Server.bat"));
await cp(join(root, "Configure StudyApp Start.bat"), join(output, "Configure StudyApp Start.bat"));
await cp(join(root, "installer", "StudyApp Desktop.ico"), join(output, "StudyApp Desktop.ico"));

const version = (await readFile(join(root, "VERSION"), "utf8")).trim();
await writeFile(
  join(output, "RELEASE.txt"),
  `product=StudyApp Local Windows\nversion=${version}\nlauncher=Start StudyApp Local.bat\n`,
  "utf8",
);
