import { chmod, cp, lstat, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { extname, join, relative, resolve } from "node:path";

const requiredCompanionFiles = [
  "browser_session.py", "chat_history.py", "study_outputs.py", "credential_vault.py",
  "desktop_platform.py", "linux_secret_service.py", "openai_connection.py",
  "server.py", "study_imports.py", "writer_plugin.py", "local_update.py", "legacy_cleanup.py",
  "local_model.py", "studyapp_ollama.py", "studyapp_lm_study.py",
  "local_stream.py", "managed_ollama.py", "openai_direct.py",
  "claude_direct.py", "gemini_direct.py", "compatible_cloud_direct.py", "compatible_cloud_vault.py", "runpod_direct.py",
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
await requireFile(join(root, "packaging/linux/Start StudyApp Local.sh"));
await requireFile(join(root, "packaging/linux/README.txt"));
for (const file of requiredCompanionFiles) {
  await requireFile(join(root, "local-companion", file));
}

// The portable Linux archive contains only reviewed runtime files.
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
await cp(join(root, "packaging/linux/Start StudyApp Local.sh"), join(output, "Start StudyApp Local.sh"));
await chmod(join(output, "Start StudyApp Local.sh"), 0o755);
await cp(join(root, "packaging/linux/README.txt"), join(output, "README.txt"));

const version = (await readFile(join(root, "VERSION"), "utf8")).trim();
await writeFile(
  join(output, "RELEASE.txt"),
  `product=StudyApp Local Linux\nversion=${version}\nlauncher=Start StudyApp Local.sh\n`,
  "utf8",
);
