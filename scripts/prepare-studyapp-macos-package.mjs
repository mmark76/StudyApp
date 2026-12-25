import { chmod, cp, lstat, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { extname, join, relative, resolve } from "node:path";

// Deliberate runtime-only list. Windows scripts, tests, dev dependencies,
// .env, source maps, credentials and user data never enter the Mac bundle.
const companionFiles = [
  "browser_session.py", "chat_history.py", "study_outputs.py", "credential_vault.py",
  "desktop_platform.py", "linux_secret_service.py", "mac_keychain.py",
  "openai_connection.py", "server.py", "study_imports.py", "writer_plugin.py", "local_update.py",
  "legacy_cleanup.py", "local_model.py", "studyapp_ollama.py", "studyapp_lm_study.py",
  "local_stream.py", "managed_ollama.py", "openai_direct.py",
  "claude_direct.py", "gemini_direct.py", "compatible_cloud_direct.py", "compatible_cloud_vault.py", "runpod_direct.py",
];
const extensions = new Set([
  ".html", ".js", ".mjs", ".css", ".svg", ".webmanifest", ".csv", ".json",
  ".wasm", ".woff", ".woff2", ".ttf", ".ico", ".png", ".jpg", ".jpeg", ".webp", ".txt",
]);
const root = resolve(process.cwd());
if (!process.argv[2]) throw new Error("Provide an empty macOS package destination.");
const output = resolve(process.argv[2]);
if (output === root) throw new Error("Refusing to stage at repository root.");
try {
  if (!(await lstat(output)).isDirectory() || (await readdir(output)).length)
    throw new Error("The macOS package destination must be an empty regular directory.");
} catch (error) {
  if (error?.code !== "ENOENT") throw error;
}

async function requireFile(path) {
  if (!(await lstat(path)).isFile()) throw new Error(`Required runtime file is not regular: ${relative(root, path)}`);
}
async function runtimeDistFiles(directory) {
  if (!(await lstat(directory)).isDirectory()) throw new Error("Invalid production dist directory.");
  const files = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const source = join(directory, entry.name);
    if (entry.name.startsWith(".") || /^(?:node_modules|src|tests?|__pycache__)$/i.test(entry.name)) {
      throw new Error(`Unexpected development file: ${relative(root, source)}`);
    }
    if (entry.isDirectory()) files.push(...await runtimeDistFiles(source));
    else if (entry.isFile() && extensions.has(extname(entry.name).toLowerCase())) files.push(source);
    else throw new Error(`Unexpected production dist entry: ${relative(root, source)}`);
  }
  return files;
}
await requireFile(join(root, "dist", "index.html"));
for (const file of companionFiles) await requireFile(join(root, "local-companion", file));
for (const file of ["StudyApp", "README.txt"]) await requireFile(join(root, "packaging", "macos", file));
const version = (await readFile(join(root, "VERSION"), "utf8")).trim();
if (!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version)) throw new Error("Invalid release version.");
const distFiles = await runtimeDistFiles(join(root, "dist"));
const contents = join(output, "StudyApp.app", "Contents");
const resources = join(contents, "Resources");
await mkdir(join(contents, "MacOS"), { recursive: true });
await mkdir(join(resources, "local-companion"), { recursive: true });
for (const source of distFiles) {
  const target = join(resources, relative(root, source));
  await mkdir(resolve(target, ".."), { recursive: true });
  await cp(source, target);
}
for (const file of companionFiles) await cp(join(root, "local-companion", file), join(resources, "local-companion", file));
const launch = join(contents, "MacOS", "StudyApp");
await cp(join(root, "packaging", "macos", "StudyApp"), launch);
await chmod(launch, 0o755);
await cp(join(root, "packaging", "macos", "README.txt"), join(output, "README.txt"));
await writeFile(join(resources, "RELEASE.txt"),
  `product=StudyApp Local macOS\nversion=${version}\nlauncher=StudyApp.app\n`, "utf8");
await writeFile(join(contents, "Info.plist"), `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleName</key><string>StudyApp</string>
  <key>CFBundleDisplayName</key><string>StudyApp Local</string>
  <key>CFBundleIdentifier</key><string>com.markellosecosystem.studyapp</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleExecutable</key><string>StudyApp</string>
  <key>CFBundleShortVersionString</key><string>${version}</string>
  <key>CFBundleVersion</key><string>${version}</string>
  <key>LSMinimumSystemVersion</key><string>13.0</string>
  <key>LSUIElement</key><true/>
</dict></plist>
`, "utf8");
