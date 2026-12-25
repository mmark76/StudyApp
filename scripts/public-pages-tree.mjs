import { lstat, readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

// Allow precisely this self-contained retired public route cleanup, never arbitrary scripts.
const legacyWorkspaceScript = "<script>(function () { function clearLegacyWorkspaceHash() { if (window.location.hash === \"#/workspace-beta\") { const url = new URL(window.location.href); url.hash = \"\"; window.history.replaceState(window.history.state, \"\", url.href); } } clearLegacyWorkspaceHash(); window.addEventListener(\"hashchange\", clearLegacyWorkspaceHash); })();</script>";
const paths = [".nojekyll", "404.html", "CNAME", "el/index.html", "index.html", "sw.js"];

export async function makePublicPagesTree(directory) {
  async function walk(folder, prefix = "") {
    const found = [];
    for (const name of await readdir(folder)) {
      const file = join(folder, name);
      const path = prefix + name;
      const stat = await lstat(file);
      if (stat.isDirectory() && path === "el") {
        found.push(...await walk(file, path + "/"));
      } else if (stat.isFile() && paths.includes(path) && stat.size <= (path.endsWith(".html") ? 400 : 64) * 1024) {
        found.push(path);
      } else {
        throw new Error("Unexpected public landing entry: " + path);
      }
    }
    return found;
  }
  if (!(await lstat(directory)).isDirectory()) throw new Error("Expected landing directory.");
  const found = (await walk(directory)).sort();
  if (JSON.stringify(found) !== JSON.stringify(paths)) throw new Error("Incomplete landing.");
  const files = Object.fromEntries(await Promise.all(paths.map(async path => {
    const bytes = await readFile(join(directory, path));
    return [path, new TextDecoder("utf-8", { fatal: true }).decode(bytes)];
  })));
  if (files.CNAME !== "studyapp.markellosecosystem.com\n" || files[".nojekyll"] !== "" ||
      files["404.html"] !== files["index.html"] ||
      files["sw.js"] !== await readFile(new URL("../ops/pages-maintenance-sw.js", import.meta.url), "utf8")) {
    throw new Error("Unexpected public landing metadata.");
  }
  const approvedImages = await Promise.all(["workspace", "quiz", "roadmap", "connections", "summary", "flashcards", "calendar"].map(name =>
    readFile(new URL(`../ops/screenshots/${name}.webp`, import.meta.url))));
  for (const [file, language] of [["index.html", "en"], ["el/index.html", "el"]]) {
    const page = files[file];
    const images = [...page.matchAll(/<img src="data:image\/webp;base64,([A-Za-z0-9+/]+={0,2})" alt="[^"<>]+">/gu)];
    const validImages = images.length === approvedImages.length && (page.match(/<img\b/giu) ?? []).length === approvedImages.length &&
      images.every(([, encoded], index) => {
        const bytes = Buffer.from(encoded, "base64");
        return bytes.equals(approvedImages[index]) && bytes.length >= 20 && bytes.length <= 96 * 1024 && bytes.toString("base64") === encoded &&
          bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP" && bytes.readUInt32LE(4) === bytes.length - 8;
      });
    if (!validImages || !page.includes('<html lang="' + language + '">') ||
        !page.includes("https://github.com/mmark76/StudyApp-Releases/releases/download/") ||
        !page.includes(legacyWorkspaceScript) ||
        /__STUDYAPP_|<script|<iframe|github\.com\/mmark76\/StudyApp\//iu.test(page.replace(legacyWorkspaceScript, ""))) {
      throw new Error("Unexpected content in public landing.");
    }
  }
  return { tree: paths.map(path => ({ path, mode: "100644", type: "blob", content: files[path] })) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!process.argv[2]) throw new Error("Usage: node scripts/public-pages-tree.mjs DIRECTORY");
  console.log(JSON.stringify(await makePublicPagesTree(process.argv[2])));
}
