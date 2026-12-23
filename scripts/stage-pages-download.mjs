import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const repositoryUrl = "https://github.com/mmark76/StudyApp-Releases";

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
    "EXTRACT_STEP": "Download the Windows installer and run it. Confirm the setup prompt.",
    "PORTABLE_LABEL": "Portable ZIP (manual installation)",
    "LAUNCH_STEP": "Launch StudyApp after setup. For the portable ZIP, extract it and run <code>Start StudyApp Local.bat</code>.",
    "GUIDES_HEADING": "Guides",
    "README_LABEL": "Release repository · README",
    "INSTALL_LABEL": "Release notes and SHA-256 checksums",
    "MIGRATION_HEADING": "Already using StudyApp? One-time update required",
    "MIGRATION_MESSAGE": "If you installed version 1.7.8 or earlier, download and run the Windows installer above once to switch to the new public update service. Save your work and keep your existing data. If Documents/StudyApp/App already exists and setup does not recognize it, use the portable ZIP in a separate folder. Do not overwrite or delete the existing folder. Future updates are available in Settings → Update.",
    "UPDATE_HEADING": "Updating to a newer version",
    "UPDATE_STEP": "From an installation that uses this public release feed, open Settings and select Update. For older installations still pointing to the private repository, manually install the new package once. Keep your existing data and do not overwrite or delete personal files."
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
    "EXTRACT_STEP": "Κατέβασε και εκτέλεσε τον εγκαταστάτη Windows. Επιβεβαίωσε την εγκατάσταση.",
    "PORTABLE_LABEL": "Portable ZIP (χειροκίνητη εγκατάσταση)",
    "LAUNCH_STEP": "Άνοιξε το StudyApp μετά την εγκατάσταση. Για το portable ZIP, αποσυμπίεσε και εκτέλεσε το <code lang=\"en\">Start StudyApp Local.bat</code>.",
    "GUIDES_HEADING": "Οδηγοί",
    "README_LABEL": "Αποθετήριο εκδόσεων · README",
    "INSTALL_LABEL": "Σημειώσεις έκδοσης και SHA-256 checksums",
    "MIGRATION_HEADING": "Χρησιμοποιείς ήδη το StudyApp; Απαιτείται μία ενημέρωση",
    "MIGRATION_MESSAGE": "Αν έχεις την έκδοση 1.7.8 ή παλιότερη, κατέβασε και εκτέλεσε τον εγκαταστάτη Windows πιο πάνω μία φορά για μετάβαση στη νέα δημόσια υπηρεσία ενημερώσεων. Αποθήκευσε την εργασία σου και διατήρησε τα δεδομένα σου. Αν υπάρχει ήδη ο φάκελος Documents/StudyApp/App και ο εγκαταστάτης δεν τον αναγνωρίζει, χρησιμοποίησε το portable ZIP σε ξεχωριστό φάκελο. Μην αντικαταστήσεις ή διαγράψεις τον υπάρχοντα φάκελο. Οι επόμενες ενημερώσεις θα γίνονται από τις Ρυθμίσεις → Update.",
    "UPDATE_HEADING": "Αναβάθμιση σε νεότερη έκδοση",
    "UPDATE_STEP": "Από εγκατάσταση που χρησιμοποιεί το δημόσιο αποθετήριο εκδόσεων, άνοιξε τις Ρυθμίσεις και επίλεξε Update. Για παλιότερη εγκατάσταση που συνδέεται με το ιδιωτικό αποθετήριο, εγκατέστησε το νέο πακέτο μία φορά χειροκίνητα. Διατήρησε τα δεδομένα σου και μην αντικαταστήσεις ή διαγράψεις προσωπικά αρχεία."
  }
};

export function renderDownloadPage(template, release, language = "en") {
  if (!Object.hasOwn(languageCopy, language)) throw new Error("Unsupported landing language.");
  const tag = release?.tag_name;
  if (typeof tag !== "string" || !/^v\d+\.\d+\.\d+$/u.test(tag) || release.draft !== false || release.prerelease !== false) {
    throw new Error("Expected a published stable StudyApp release.");
  }
  const asset = `StudyApp-Local-Windows-Stable-${tag}.zip`;
  const setup = `StudyApp-Local-Windows-Setup-${tag}.exe`;
  const base = `${repositoryUrl}/releases/download/${tag}`;
  const download = `${base}/${asset}`;
  const installer = `${base}/${setup}`;
  const expected = [asset, `${asset}.sha256`, setup, `${setup}.sha256`];
  if (!Array.isArray(release.assets) || !expected.every(name => release.assets.some((item) =>
    item?.name === name && item.browser_download_url === `${base}/${name}` && Number.isSafeInteger(item.size) && item.size > 0
  ))) {
    throw new Error("The stable Windows installer, portable ZIP or their checksums are missing or do not match the official release URLs.");
  }
  const values = {
    __STUDYAPP_WINDOWS_ZIP__: download,
    __STUDYAPP_WINDOWS_SETUP__: installer,
    __STUDYAPP_VERSION__: tag.slice(1),
    __STUDYAPP_README__: `${repositoryUrl}/blob/main/README.md`,
    __STUDYAPP_INSTALL_GUIDE__: `${repositoryUrl}/releases/tag/${tag}`,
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
    writeFile(join(output, "CNAME"), "studyapp.markellosecosystem.com\n"),
    writeFile(join(output, ".nojekyll"), ""),
  ]);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [, , releaseFile, output] = process.argv;
  if (!releaseFile || !output) throw new Error("Usage: node scripts/stage-pages-download.mjs RELEASE_JSON OUTPUT_DIRECTORY");
  await stageDownloadPage(JSON.parse(await readFile(releaseFile, "utf8")), output);
}
