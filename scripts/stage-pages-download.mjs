import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const repositoryUrl = "https://github.com/mmark76/StudyApp";

export function renderDownloadPage(template, release) {
  const tag = release?.tag_name;
  if (typeof tag !== "string" || !/^v\d+\.\d+\.\d+$/u.test(tag) || release.draft !== false || release.prerelease !== false) {
    throw new Error("Expected a published stable StudyApp release.");
  }
  const asset = `StudyApp-Local-Windows-Stable-${tag}.zip`;
  const download = `${repositoryUrl}/releases/download/${tag}/${asset}`;
  if (!Array.isArray(release.assets) || !release.assets.some((item) =>
    item?.name === asset && item.browser_download_url === download && Number.isSafeInteger(item.size) && item.size > 0
  )) {
    throw new Error("The stable Windows ZIP is missing or does not match the reviewed release URL.");
  }
  const values = {
    __STUDYAPP_WINDOWS_ZIP__: download,
    __STUDYAPP_VERSION__: tag.slice(1),
    __STUDYAPP_README__: `${repositoryUrl}/blob/main/README.md`,
    __STUDYAPP_INSTALL_GUIDE__: `${repositoryUrl}/blob/${tag}/local-companion/README.md`,
  };
  return Object.entries(values).reduce((page, [key, value]) => {
    if (!page.includes(key)) throw new Error(`Landing template is missing ${key}.`);
    return page.replaceAll(key, value);
  }, template);
}

export async function stageDownloadPage(release, output) {
  // A new directory prevents accidentally including an application bundle or other files.
  await mkdir(output);
  const template = await readFile(new URL("../ops/pages-download.html", import.meta.url), "utf8");
  const retiredWorker = new URL("../ops/pages-maintenance-sw.js", import.meta.url);
  const page = renderDownloadPage(template, release);
  await Promise.all([
    writeFile(join(output, "index.html"), page),
    writeFile(join(output, "404.html"), page),
    writeFile(join(output, "sw.js"), await readFile(retiredWorker)),
  ]);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [, , releaseFile, output] = process.argv;
  if (!releaseFile || !output) throw new Error("Usage: node scripts/stage-pages-download.mjs RELEASE_JSON OUTPUT_DIRECTORY");
  await stageDownloadPage(JSON.parse(await readFile(releaseFile, "utf8")), output);
}
