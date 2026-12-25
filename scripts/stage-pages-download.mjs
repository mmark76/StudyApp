import { readFileSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const repositoryUrl = "https://github.com/mmark76/StudyApp-Releases";

const screenshots = Object.fromEntries(["workspace", "quiz", "roadmap", "connections", "summary", "flashcards", "calendar"].map(name => {
  const bytes = readFileSync(new URL(`../ops/screenshots/${name}.webp`, import.meta.url));
  if (bytes.length > 96 * 1024 || bytes.length < 20 || bytes.toString("ascii", 0, 4) !== "RIFF" || bytes.toString("ascii", 8, 12) !== "WEBP" || bytes.readUInt32LE(4) !== bytes.length - 8) throw new Error("Invalid preview image.");
  return [`__STUDYAPP_SCREENSHOT_${name.toUpperCase()}__`, `data:image/webp;base64,${bytes.toString("base64")}`];
}));

const languageCopy = {
  "en": {
    "LANGUAGE": "en",
    "PREVIEW_TITLE": "Inside StudyApp",
    "WORKSPACE_ALT": "StudyApp desktop workspace with a Connect to Moodle button, source imports and study tools",
    "WORKSPACE_CAPTION": "Workspace · Connect to Moodle (BETA)",
    "QUIZ_ALT": "An example multiple-choice quiz about photosynthesis in StudyApp",
    "QUIZ_CAPTION": "Quiz",
    "ROADMAP_ALT": "An example study roadmap for photosynthesis in StudyApp",
    "ROADMAP_CAPTION": "Study Roadmaps",
    "CONNECTIONS_ALT": "StudyApp connection controls for the local server, Moodle and AI providers",
    "CONNECTIONS_CAPTION": "Connections · Local and cloud AI",
    "SUMMARY_ALT": "An example source-grounded study summary on photosynthesis",
    "SUMMARY_CAPTION": "Summary of uploaded material",
    "FLASHCARDS_ALT": "Example flashcards about photosynthesis",
    "FLASHCARDS_CAPTION": "Flashcards",
    "CALENDAR_ALT": "StudyApp calendar showing sample study priorities and deadlines",
    "CALENDAR_CAPTION": "Priorities & Calendar",
    "PREVIEW_NOTE": "Actual desktop interface with illustrative study material and example results.",
    "COPYRIGHT": "© 2026 Markellos Markides. All rights reserved.",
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
    "PREVIEW_TITLE": "Μια ματιά στο StudyApp",
    "WORKSPACE_ALT": "Ο χώρος μελέτης StudyApp με κουμπί σύνδεσης Moodle, εισαγωγή πηγών και εργαλεία",
    "WORKSPACE_CAPTION": "Χώρος μελέτης · Σύνδεση Moodle (BETA)",
    "QUIZ_ALT": "Παράδειγμα κουίζ πολλαπλής επιλογής για τη φωτοσύνθεση στο StudyApp",
    "QUIZ_CAPTION": "Κουίζ",
    "ROADMAP_ALT": "Παράδειγμα χάρτη μελέτης για τη φωτοσύνθεση στο StudyApp",
    "ROADMAP_CAPTION": "Χάρτες μελέτης",
    "CONNECTIONS_ALT": "Ρυθμίσεις σύνδεσης StudyApp για τον τοπικό διακομιστή, Moodle και παρόχους AI",
    "CONNECTIONS_CAPTION": "Συνδέσεις · Τοπική και cloud AI",
    "SUMMARY_ALT": "Παράδειγμα περίληψης της φωτοσύνθεσης με αναφορές πηγών",
    "SUMMARY_CAPTION": "Περίληψη υλικού",
    "FLASHCARDS_ALT": "Ενδεικτικές κάρτες μελέτης για τη φωτοσύνθεση",
    "FLASHCARDS_CAPTION": "Κάρτες μελέτης",
    "CALENDAR_ALT": "Ημερολόγιο StudyApp με ενδεικτικές προτεραιότητες και προθεσμίες",
    "CALENDAR_CAPTION": "Προτεραιότητες και ημερολόγιο",
    "PREVIEW_NOTE": "Πραγματική εμφάνιση εφαρμογής υπολογιστή με ενδεικτικό υλικό και αποτελέσματα.",
    "COPYRIGHT": "© 2026 Markellos Markides. Με επιφύλαξη παντός δικαιώματος.",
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
  const portableAssets = [
    `StudyApp-Local-Linux-${tag}.tar.gz`,
    `StudyApp-Local-macOS-Unsigned-${tag}-arm64.zip`,
    `StudyApp-Local-macOS-Unsigned-${tag}-x64.zip`,
  ];
  const portableNames = portableAssets.flatMap(name => [name, `${name}.sha256`]);
  const hasPortable = release.assets.some(item => portableNames.includes(item?.name));
  const exactNames = hasPortable ? [...expected, ...portableNames] : expected;
  if (release.assets.length !== exactNames.length || !exactNames.every(name =>
    release.assets.filter(item => item?.name === name && item.browser_download_url === `${base}/${name}` && Number.isSafeInteger(item.size) && item.size > 0).length === 1)) {
    throw new Error("The release has unexpected, incomplete or invalid portable runtime downloads.");
  }
  const lines = language === "en" ? {
    heading: "Linux and macOS portable downloads",
    linux: "Linux · portable tar.gz",
    arm: "macOS · Apple Silicon · unsigned ZIP",
    intel: "macOS · Intel · unsigned ZIP",
    sum: "SHA-256",
    note: "Requires Python 3.12+ and a browser. Extract into a fresh user-owned folder; read the included README. ChatGPT account sign-in, direct OpenAI API, Writer and managed updates are currently Windows-only. Portable updates are manual. Linux smoke-tested on Ubuntu; macOS tested on macOS 15.",
    mac: "macOS preview: unsigned and not notarized. Gatekeeper may block the application. Do not bypass Gatekeeper."
  } : {
    heading: "Λήψεις portable για Linux και macOS",
    linux: "Linux · portable tar.gz",
    arm: "macOS · Apple Silicon · ανυπόγραφο ZIP",
    intel: "macOS · Intel · ανυπόγραφο ZIP",
    sum: "SHA-256",
    note: "Απαιτείται Python 3.12+ και browser. Αποσυμπίεσε σε νέο φάκελο του χρήστη και διάβασε το README που περιλαμβάνεται. Η σύνδεση λογαριασμού ChatGPT, το απευθείας OpenAI API, το Writer και οι αυτόματες αναβαθμίσεις υποστηρίζονται προς το παρόν μόνο στα Windows. Χειροκίνητες ενημερώσεις. Δοκιμή σε Ubuntu και macOS 15.",
    mac: "Δοκιμαστική έκδοση macOS: ανυπόγραφη και χωρίς επικύρωση Apple. Το Gatekeeper ενδέχεται να εμποδίσει την εκκίνηση. Μην το παρακάμψεις."
  };
  const platforms = hasPortable ? `<section aria-labelledby="portable-platforms"><h2 id="portable-platforms">${lines.heading}</h2><ul>${portableAssets.map((name, index) => `<li><a href="${base}/${name}">${[lines.linux, lines.arm, lines.intel][index]}</a> · <a href="${base}/${name}.sha256" aria-label="${[lines.linux, lines.arm, lines.intel][index]} ${lines.sum}">${lines.sum}</a></li>`).join("")}</ul><p>${lines.note}</p><p class="secondary">${lines.mac}</p></section>` : "";
  const values = {
    ...screenshots,
    __STUDYAPP_PORTABLE_PLATFORMS__: platforms,
    __STUDYAPP_WINDOWS_ZIP__: download,
    __STUDYAPP_WINDOWS_SETUP__: installer,
    __STUDYAPP_VERSION__: tag.slice(1),
    __STUDYAPP_README__: `${repositoryUrl}/blob/main/README.md`,
    __STUDYAPP_INSTALL_GUIDE__: `${repositoryUrl}/releases/tag/${tag}`,
    ...Object.fromEntries(Object.entries(languageCopy[language]).map(([key, value]) => [`__STUDYAPP_${key}__`, value])),
    ...(hasPortable ? { __STUDYAPP_DESCRIPTION__: language === "en" ? "Download StudyApp Local for Windows, Linux and macOS." : "Κατέβασε το StudyApp Local για Windows, Linux και macOS.", __STUDYAPP_LEDE__: language === "en" ? "Your study workspace for your computer. Use flashcards, notes and AI tools in the app." : "Ο χώρος μελέτης στον υπολογιστή σου. Κάρτες, σημειώσεις και εργαλεία AI στην εφαρμογή." } : {}),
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
