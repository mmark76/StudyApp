import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const repositoryUrl = "https://github.com/mmark76/StudyApp";

const languageCopy = {
  "en": {
    "LANGUAGE": "en",
    "CANONICAL": "https://studyapp.markellosecosystem.com/",
    "LANGUAGE_LABEL": "Language",
    "LANGUAGE_LINKS": "<span lang=\"en\" aria-current=\"page\">English</span><a lang=\"el\" hreflang=\"el\" href=\"/el/\">Ελληνικά</a>",
    "DESCRIPTION": "Download StudyApp Local for Windows.",
    "LEDE": "Your study workspace for Windows. Use flashcards, notes and AI tools in the app on your computer.",
    "DOWNLOAD_LABEL": "Download for Windows",
    "VERSION_LABEL": "Version",
    "START_HEADING": "First launch",
    "PYTHON_STEP": "Make sure Python 3 is installed.",
    "EXTRACT_STEP": "Download and extract the whole ZIP to a folder.",
    "LAUNCH_STEP": "Run <code>Start StudyApp Local.bat</code>. The app opens in your browser.",
    "GUIDES_HEADING": "Guides",
    "README_LABEL": "README · Overview and usage",
    "INSTALL_LABEL": "Installation, startup and troubleshooting",
    "UPDATE_HEADING": "Updating to a newer version",
    "UPDATE_STEP": "Extract the new ZIP to a separate folder and test that it starts before deleting the old folder. See the installation guide if you use the Windows launch button."
  },
  "el": {
    "LANGUAGE": "el",
    "CANONICAL": "https://studyapp.markellosecosystem.com/el/",
    "LANGUAGE_LABEL": "Γλώσσα",
    "LANGUAGE_LINKS": "<a lang=\"en\" hreflang=\"en\" href=\"/\">English</a><span lang=\"el\" aria-current=\"page\">Ελληνικά</span>",
    "DESCRIPTION": "Κατέβασε το StudyApp Local για Windows.",
    "LEDE": "Ο χώρος μελέτης σου για Windows. Κάρτες, σημειώσεις και εργαλεία AI στην εφαρμογή του υπολογιστή σου.",
    "DOWNLOAD_LABEL": "Λήψη για Windows",
    "VERSION_LABEL": "Έκδοση",
    "START_HEADING": "Πρώτη εκκίνηση",
    "PYTHON_STEP": "Βεβαιώσου ότι έχεις εγκατεστημένη την Python 3.",
    "EXTRACT_STEP": "Κατέβασε και αποσυμπίεσε ολόκληρο το ZIP σε φάκελο.",
    "LAUNCH_STEP": "Άνοιξε το <code lang=\"en\">Start StudyApp Local.bat</code>. Η εφαρμογή ανοίγει στον browser σου.",
    "GUIDES_HEADING": "Οδηγοί",
    "README_LABEL": "README · Επισκόπηση και χρήση",
    "INSTALL_LABEL": "Εγκατάσταση, εκκίνηση και αντιμετώπιση προβλημάτων",
    "UPDATE_HEADING": "Αναβάθμιση σε νεότερη έκδοση",
    "UPDATE_STEP": "Αποσυμπίεσε το νέο ZIP σε ξεχωριστό φάκελο και δοκίμασε την εκκίνηση πριν διαγράψεις τον παλιό φάκελο. Δες τον οδηγό εγκατάστασης αν χρησιμοποιείς το κουμπί εκκίνησης των Windows."
  }
};

export function renderDownloadPage(template, release, language = "en") {
  if (!Object.hasOwn(languageCopy, language)) throw new Error("Unsupported landing language.");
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
    ...Object.fromEntries(Object.entries(languageCopy[language]).map(([key, value]) => [`__STUDYAPP_${key}__`, value])),
  };
  return Object.entries(values).reduce((page, [key, value]) => {
    if (!page.includes(key)) throw new Error(`Landing template is missing ${key}.`);
    return page.replaceAll(key, () => value);
  }, template);
}

export async function stageDownloadPage(release, output) {
  // A new directory prevents accidentally including an application bundle or other files.
  await mkdir(output);
  const template = await readFile(new URL("../ops/pages-download.html", import.meta.url), "utf8");
  const retiredWorker = new URL("../ops/pages-maintenance-sw.js", import.meta.url);
  const page = renderDownloadPage(template, release);
  const greek = renderDownloadPage(template, release, "el");
  await mkdir(join(output, "el"));
  await Promise.all([
    writeFile(join(output, "el", "index.html"), greek),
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
