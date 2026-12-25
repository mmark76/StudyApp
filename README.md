# StudyApp

A bilingual, local-first personal knowledge and learning application.

## Get StudyApp Local

StudyApp is distributed privately. If you have repository access, open the
[authorized GitHub releases](https://github.com/mmark76/StudyApp/releases)
while signed in. For a release that lists both the matching
`StudyApp-Local-Windows-Setup-v<version>.exe` and its `.sha256` file:

1. Download the two assets and compare the EXE's SHA-256 with the checksum.
2. Open the EXE yourself and choose Install. Windows may show an unsigned-app /
   SmartScreen warning; use only the verified installer obtained from the
   authorized release. A browser cannot silently start setup.
3. By default setup creates `Documents\StudyApp\App` using Windows' actual
   Documents location. No manual extraction, elevation, or registration is needed.
4. Run `Start StudyApp Local.bat` in App, or choose the explicit launch option
   during setup. Python 3 for Windows with the py launcher is required at runtime.
   Git and Node.js are not needed. Ollama and LM Studio are optional and are
   not installed automatically.

If Setup is not listed for your version, or if you prefer the portable edition,
download and extract the complete version-matched Windows ZIP and run the same
start file. Setup never overwrites an existing App folder; use the supported
update process instead. The existing in-app updater uses release metadata and
may be unavailable while the repository is private; it does not request or
embed credentials. Setup creates no uninstaller and never deletes sibling
history/data or browser storage. Back up your study data before manually
retiring an old app folder. Keep the Chat History/Data folders separate.

In Local Settings, **Review obsolete files** can check the original known managed installation after an update. Nothing moves until you explicitly choose backup. Only exact, verified obsolete files are moved; data, history, modified files and rollback packages stay intact.

See the [Windows setup guide](local-companion/README.md) for details.

## Historical production checkpoint

StudyApp v1.0.0 is **release verified** in production as of 2026-08-20.

- production `main` SHA: `5d94e2744014e1d87a4e65d8462ac98082d3e1ce`;
- deployed build: `v1.0.0_20260820_2202_5d94e27`;
- archival release tag: `archive/stable-release-2026-08-20` (converted from the former `stable/release-2026-08-20` branch);
- DATA-04, WB-01, WB-02 and WB-03: resolved and production smoke-verified;
- Linux CI: typecheck, production build, 268/268 unit tests and 49/49 E2E tests passed;
- production dependency audit: 0 vulnerabilities;
- interactive Chrome production smoke verification: PASS for DATA-04 and WB-01/WB-02/WB-03.

StudyApp supports English and Greek through the **EN / GR** switch in the header.
The selected language is stored locally on the device.

The stable top-level navigation is:

**Home · Sources · Practice · AI Studio**

with **Split PDF Tool** and **User Guide** as secondary navigation.

The core study workflow is available:

- add and organise user-provided study material;
- read source and structured material through Sources;
- split PDFs locally;
- create or import chapters and flashcards;
- practise with flashcards, review and quizzes;
- store progress in the current browser;
- export and restore a progress/settings backup.

## Stable release checkpoints

The current verified release history is preserved at:

- archival tag: `archive/stable-release-2026-08-20`;
- archived former branch tip: `4c6846bcc849969c367ddf121a34fad1088e5b64`;
- verified production source commit: `5d94e2744014e1d87a4e65d8462ac98082d3e1ce`.

The earlier approved UI-only checkpoint remains available for historical reference at:

- branch: `stable/ui-final-2026-08-19`;
- commit: `e705086af2f393e70a345f2159689446f2e41871`.

The August 20 release keeps the approved product model while incorporating the
verified DATA-04 and Workspace blocker fixes. Documentation-only commits preserved
by the archival release tag do not change the application code represented by the
verified production release.

## Workspace BETA — active application

Workspace BETA is the only user-facing StudyApp experience and the default
entry point. Normal builds open BETA from the root URL and redirect legacy
Standard routes to BETA. The Standard shell and its routes remain in the
repository as historical reference; they are available only in the dedicated
E2E build mode.

BETA continues using the existing local IndexedDB database and data model.
Making BETA the sole active experience does not rename, copy, migrate or clear
the existing database.

## AI Assistant

In **StudyApp Local**, the Workspace Talk Bar starts with Ollama. Choose an
installed model, or select LM Studio or a connected ChatGPT plan. Replies appear
in the Workspace. Use **Tools → Choose PDFs** with Ollama or LM Studio, then ask
for an answer, a summary or structured study. The Web search toggle sends the separately confirmed Talk Bar query to one selected online search provider. In Windows Local, go to **Connections → Web search**, choose **Ollama**, **Tavily**, **Exa**, or **Brave**, then open **API Keys**, paste your own provider key and Save. Provider-specific key and pricing links are available there; terms and usage limits are those of your provider. Enable Search web below the Talk Bar, type your query in the same Talk Bar and press Enter or the Send arrow. Review and approve the exact query and provider before it goes online. It must be at most 300 characters; selected files and conversation history are not sent to the search service. When readable selected files have no matching excerpts, confirmed web search can continue without them and the answer shows that limitation. Both Ollama and LM Studio local models use the same selected search provider. Search web is disabled without its configured key. Each key is independently protected in a current-user Windows DPAPI record; setup and status do not contact any online service and there is no automatic fallback.

The **Connections** header dropdown consolidates the separate connection controls. Its compact indicator reflects **Local Server** availability, not overall AI readiness. Inside, **Ollama** and **LM Studio** show whether
conversation models are available, no models are available, or the runner could
not be reached or verified. The checks use existing local model discovery only. **Web search** reports local key configuration, not verified online access. The **Sign in with ChatGPT** row becomes
**ChatGPT** when connected and also links to the StudyApp plugin in ChatGPT,
which opens an external page. **AI / API** is an
inactive Coming soon indicator. **Download for Windows** displays the version
of the verified official GitHub Windows ZIP; if release metadata is unavailable,
it links to the GitHub releases list without a version.

The browser/PWA edition presents three clearly separated options. StudyApp Local
adds a fourth, separate optional connection without changing those browser
boundaries.

The bilingual `/#/ai-assistant-comparison` page describes four AI options: the StudyApp AI Assistant (listed as a Plugin in ChatGPT), the two planned ChatGPT App / MCP and StudyApp AI / API modes, and Windows-only **Sign in with ChatGPT** in StudyApp Local. The existing StudyApp Assistant button still uses its approved Custom GPT link. The comparison is informational only and does not activate AI modes, read study data or change charging behaviour.

### StudyApp AI Assistant — available

StudyApp provides a normal external link to the dedicated **StudyApp AI
Assistant** Custom GPT. The link opens in a new browser tab. The user chooses and
shares any study material directly in ChatGPT.

The permanent bilingual `/#/instructions` page explains how to add files created
by the Assistant to StudyApp. The user downloads each file to their device and
then manually adds the PDF to Library or imports Chapters CSV before Flashcards
CSV through Practice. No file is transferred automatically from ChatGPT.

The bilingual intro explains the available assistant and planned AI options
through an accessible typewriter presentation. The full message is available
immediately to assistive technology, can be revealed on demand and appears
without animation when reduced motion is requested. Deterministic word and
punctuation pauses give the visual typing a calmer rhythm. Activating Start
briefly shows a local Opening state while the unchanged native external link
opens immediately in a new tab.

The available StudyApp AI Assistant link:

- does not use the StudyApp OpenAI API key;
- does not read, copy or send study content;
- does not access the StudyApp library or local database;
- does not use the clipboard;
- does not charge StudyApp credits;
- validates the public production configuration against the exact approved
  HTTPS ChatGPT destination;
- does not automate, position, scrape or inspect the ChatGPT tab.

### StudyApp Local ChatGPT plan connection — optional Windows Local edition

The separately started **StudyApp Local** edition can connect an eligible
ChatGPT account after a browser approval. Eligible questions use the user's
ChatGPT subscription or available ChatGPT credits; they do not use an API key
or StudyApp credits. The encrypted connection is scoped to the current Windows
user. StudyApp Local sends an explicitly submitted question, and only after
per-session opt-in may include up to four recent question-and-answer pairs from
the same connected Talk Bar conversation (6,000 characters total). It does not
automatically inspect, read, include or upload Library/IndexedDB material.
Responses use `store: false` and remain only in the open Local page session.
The connected Workspace chat loads the current account's available models and
lets the user choose one for the session. The companion verifies that choice
again before each request; a changed connection reloads the list. See
`docs/LOCAL_MODEL_SELECTOR.md` for the pending public-distribution review.
The ChatGPT provider in the Local Talk Bar accepts direct questions and rejects
the former passage endpoint. **Use recent conversation** is selected by default;
prior questions and answers are sent only after explicit session consent, and
unchecking withdraws consent. A changed connection requires a fresh decision.
Without consent, only the current question is sent. Ollama and LM Studio ordinary chats use the
same bounded recent-turn window within their own provider. Source-bearing, web
and study-agent turns are not carried forward into ordinary chat. Use Ollama or LM Studio for selected PDF, DOCX, PPTX, TXT or Markdown files.
When connected, ChatGPT replies appear in the Workspace. Disconnect removes the
protected local connection record.
The single Local tab also maintains the local server session. On tab closure,
the companion clears its local connection and stops after a short refresh grace
period; a missing heartbeat also ends the session. StudyApp attempts to revoke
the renewable ChatGPT session and reports an unconfirmed revocation on the next
Local connection screen. It does not sign out the user's ChatGPT account.
Direct Local ChatGPT requests use `store: false`; they do not include Library
material. The Talk Bar includes bounded same-connection conversation history
only with explicit session opt-in.

### Optional local chat history

In Windows Local, **Settings → Chat history** is on by default for users without a saved preference. It saves completed ordinary question/answer pairs in the Windows Documents Known Folder under `StudyApp/Chat History` (or choose another existing parent folder). Saved messages are readable JSON; Windows folder redirection/synchronization such as OneDrive may copy them online. Disable stops future saves without removing files. Changing the parent keeps the previous archive untouched. Open folder lets you copy the archive; Delete saved history confirms deletion of the current archive only. Limits: 200 pairs or 4 MiB without overwriting existing pairs.

Saved conversations restore for their own provider and exact active ChatGPT connection only. They are displayed without automatic replay. **Resume saved conversation** explicitly allows the existing four-pair/6,000-character context window; ChatGPT requires fresh confirmation before any saved pairs are sent and keeps `store: false`. Attachments, source-bearing, structured study, web, tool-result, failed and canceled turns are never automatically saved. Local settings and archive remain separate from application updates and credential storage.


Each compatible release provides two separate downloads:

- `StudyApp-v…zip` is the browser/PWA package; it remains static and has no
  local ChatGPT-plan connection.
- `StudyApp-Local-Windows-v…zip` is the Windows Local package. Extract its
  complete contents. Run `Start StudyApp Local.bat` directly. It opens the bundled app at
  `http://127.0.0.1:8767`; Python 3 is required. Keep the visible server
  window open while using StudyApp Local. Closing it stops the Local app;
  startup errors remain visible in that window. The ChatGPT menu in the header
  has controls for the optional connection. The
  Python environment starts without installing packages; optional connection
  setup is always initiated explicitly by the user. If an earlier StudyApp Local
  server still owns that address, save work and run `Stop StudyApp Local Server.bat`;
  it refuses to stop an unrelated process.

  The public website is now download-only. New Windows packages omit the optional
  Web launch-button setup and removal files; no Windows protocol registration is
  needed to start or update the app. Existing registrations are not changed by
  updating. If you previously registered the legacy launcher, you may remove
  that registration with the old package's `Disable Launch Button.bat` before
  deleting that old extracted folder.

In the Web/PWA header, **ZIP versions** opens a compact list of published
GitHub ZIP releases. The list is requested only when the user opens it, accepts
only the known official asset names and GitHub download URLs, and does not send
study material, settings or account data. It is not shown in StudyApp Local.

### ChatGPT App / MCP — coming soon

The planned ChatGPT App will connect ChatGPT with approved StudyApp tools through
an MCP server. This option is visible but inactive.

### StudyApp AI — coming soon

The planned StudyApp AI will provide automatic results inside StudyApp through
Markellos Cloud Core and the server-side OpenAI API key.

This option is visible but inactive. No real OpenAI request, credit purchase or
charge is currently enabled.

See [`docs/AI_ASSISTANT_AND_CLOUD_BOUNDARIES.md`](docs/AI_ASSISTANT_AND_CLOUD_BOUNDARIES.md).

### Windows Local Review explanations

Windows Local Review can optionally explain the card after you reveal its answer. Choose Ollama locally or explicitly approve sending only that question and answer to connected ChatGPT. You can save the explanation separately without rating or editing the card.

## Product areas

1. **Sources** — hub for source material and structured study.
   - **Library** — books, articles, papers, notes, summaries and supported local files.
   - **Structured Study** — contents, chapters, sections, concepts, references and diagrams.
2. **Practice** — practice-content management, flashcards, due review, quizzes and progress.
3. **AI Studio** — StudyApp AI Assistant now; optional Local ChatGPT plan connection in StudyApp Local; ChatGPT App/MCP and paid StudyApp AI later.
4. **Split PDF Tool** — secondary local PDF splitting and download utility.
5. **User Guide** — secondary product, usage, privacy and supporting information.

### Windows Local AI study suggestions

Windows Local **Progress** can optionally turn the displayed 30-day totals into study suggestions. Pick local Ollama or explicitly approve sending only those totals to connected ChatGPT. Saved suggestions are separate removable notes and remain if you clear statistics.

## Local-first storage and privacy

Practice & Mastery now begins with **Summary and Main Points**. Select a saved
local study file or practice chapter, write or edit a summary and key points, then
save it as a local TXT item in Library → Summaries or download the TXT. The
existing chapter `summary` points are offered as a starting draft. In StudyApp
Local, an eligible Sign in with ChatGPT connection can generate a draft from all
readable text in the selected files and chapters. The initial limits are 50 MB
per file and 50 MB of selected content per job. The tool reports every page or section and
the number of extracted chunks. Missing readable text or extraction errors block
generation and are reported. After the user explicitly approves sending the
complete selected text over multiple requests, every chunk is processed and
the results are combined hierarchically. The result stays editable until saved;
AI citations still need checking against the source. Workspace study tools use only
extractable text, including single-PDF summaries with connected ChatGPT. Original
PDFs remain available locally to open and view their figures and images.
RAG-based targeted questions
in AI Studio are under construction and unavailable. Generated TXT blobs are
excluded from the JSON backup.

Workspace **Sources & Material** accumulates selected PDF, DOCX, PPTX, TXT and Markdown files from the device, cloud imports and Moodle. There is no fixed file-count or original PDF size limit for Workspace text study: PDF.js range-reads the original Blob as needed rather than loading it as a single byte array. Memory pressure, available disk and malformed files can still stop a job. Non-PDF whole-file inputs retain a 50 MB combined memory guard; cloud/Moodle direct downloads retain their separate 50 MB input limit. Learning Goals, Key Points, Important Terms, Summary, Flashcards, Quiz and Study Roadmaps process the entire readable selected material together, using bounded sequential requests to Ollama, LM Studio, connected ChatGPT or the selected direct cloud API. Cloud requests require explicit approval for that material; no original files are sent in the batched text workflows. Images and diagrams are not analyzed or sent, and worked-exercise generation is outside the current tool scope. Image-only PDF pages are counted and disclosed; fully scanned or failed files need OCR or repair before generating. The local model processes each request on the computer; progress and cancellation are available and failed or cancelled runs are not saved. Review the results and source references before saving. Scanned or unreadable pages need OCR; text processing does not inspect image-only content.

The build-time public settings `VITE_SUMMARY_MAX_FILE_MB` and
`VITE_SUMMARY_MAX_JOB_MB` can set whole-number limits from 1 to 500 MB; both
default to 50 MB. The complete-document path never truncates an accepted file
to fit a request. It uses more requests when the selected model needs smaller
inputs and stops with a visible error if a chunk or reduction cannot complete.
The reusable **AI Capabilities & Limits** details in AI Studio and the Summary
feature explain supported formats, StudyApp's local limits, account and model
limits set by OpenAI, the exact class of content sent after consent, and why
remaining ChatGPT usage cannot be displayed. Summary coverage counts come from
completed extraction records; progress separately counts processed chunks. An
unreadable or failed page is reported and prevents an incomplete AI draft.

Study content, progress, settings, links and uploaded file blobs are stored in
the current browser and device. StudyApp currently has no account, cloud
storage, cloud sync or advertising. The production site uses cookie-less
analytics only: aggregate visit counts by UTC hour, domain and country, solely
to help the administrator understand overall traffic. It does not use analytics
cookies or store visitor identifiers, page paths, referrers, device details or
events. Study content, uploaded files, flashcards and local library data are
not read or sent for analytics.

Local browser data can be lost if site data is cleared or the browser or device
fails. StudyApp is not a permanent-storage service or a complete backup
service. Keep original files and required copies outside StudyApp. Available
storage depends on the browser and device.

The JSON backup includes progress, sessions, supported settings, imported
chapters and flashcards, and saved links. It does **not** include uploaded or
generated file blobs. See [`BACKUP_AND_DATA_SAFETY.md`](BACKUP_AND_DATA_SAFETY.md).

Flashcard and review progress, session counters and their internal idempotency
records are committed together in IndexedDB transactions. A failed write leaves
the last successfully committed study state available for retry.

Chapter and flashcard creation report success only after the local IndexedDB
write completes. While a write is pending, duplicate submission is disabled; if
it fails, the entered values remain in the form with a bilingual error message.
Appearance settings likewise distinguish saving, saved and failed states, and
retain the latest visible selection after a failed write.

## PWA updates

When a newer service worker is ready, StudyApp shows a compact bilingual update
toast. The user explicitly chooses **Update / Ενημέρωση** or **Later /
Αργότερα**; StudyApp does not install the update or reload active work
automatically. Update failures remain retryable and follow the currently
selected interface language.

### Windows Local Study Roadmaps

Windows Local **Tools → Study Roadmaps** lets you fill the six Structured Study sections manually or review an AI draft from one selected file. Optional keywords and key phrases appear in Key Concepts. Save and reopen in the same panel; the source file stays in its folder.

## Supported local files

StudyApp accepts PDF, DOC, DOCX, TXT, Markdown, CSV, PNG, JPEG, WebP and GIF after
runtime checks. HTML, SVG, XML, JavaScript, executable content and unsupported or
significantly mismatched file types are rejected.

## Current limitations

- Local file blobs are not included in the JSON backup.
- Browser and device storage capacity and availability are not guaranteed.
- StudyApp AI Assistant opens an external ChatGPT page; ChatGPT applies its own
  account, plan, privacy and sharing rules.
- ChatGPT App / MCP is not active yet.
- StudyApp AI, real credits and payments are not active yet.
- Workspace remains a beta UX area even though its current release-blocking
  interaction defects are resolved.
- DATA-02 and WB-04 remain documented low/non-blocking findings.
- Two high-severity advisories remain in transitive build/dev dependencies;
  the production-only dependency audit is clean.
- Firefox, WebKit and manual screen-reader verification remain follow-up gaps.
- Complete local-file export/import and broader cross-browser coverage remain
  future work.

## Project guidance

- [`VISION.md`](VISION.md) — product direction.
- [`AGENTS.md`](AGENTS.md) — repository rules.
- [`ARCHITECTURE.md`](ARCHITECTURE.md) — application architecture.
- [`DATA_MODEL.md`](DATA_MODEL.md) — persisted data.
- [`SECURITY.md`](SECURITY.md) — security and privacy boundaries.
- [`docs/AI_ASSISTANT_AND_CLOUD_BOUNDARIES.md`](docs/AI_ASSISTANT_AND_CLOUD_BOUNDARIES.md)
  — AI modes and production gates.
- [`V1_1_BACKLOG.md`](V1_1_BACKLOG.md) — deferred work.

## Development

```bash
npm ci
npm run dev
npm run typecheck
npm test
npm run build
```

`npm run dev` serves the development app at `http://localhost:5174/`. If that
port is already occupied, startup fails instead of silently selecting another
port. The separate Windows StudyApp Local edition remains on `127.0.0.1:8767`.
Browser storage is scoped to each origin: data previously saved under
`localhost:5173` is not automatically available under `localhost:5174`.

The production build reads the public `VITE_STUDYAPP_AI_ASSISTANT_URL` setting
from `.env.production` for the dedicated StudyApp Custom GPT link. Runtime
validation falls back to the exact approved HTTPS destination if the setting is
missing or changed. Vite environment variables are public configuration and
must never contain secrets.

## Optional plugins in StudyApp Local

Open **Plugins** in the header next to AI options to manage optional features without changing the core StudyApp installation.

- **Writer & Translator:** Check installer retrieves the public official Writer release metadata and SHA-256 checksum only on request. Install verifies the downloaded EXE, opens its normal unsigned Windows installer after confirmation, and asks you to save its trusted application folder. The folder can also be saved in Settings. Open confirms the folder and requests launch of the separate app; a request does not guarantee installation or startup. Disable hides its shortcut without stopping or deleting the application or its texts. Removal is via the Writer's own uninstaller (if available) or Windows settings, not StudyApp.
- **Split PDF Tool:** bundled local plugin, enabled by default for existing users. Disable hides its shortcut and prevents opening the tool, without deleting PDFs or saved split files. Enable restores it. No separate installation needed.
- **Ollama and LM Studio:** optional external model providers. The catalogue reports local connection/model availability, not installation status, and links to official installers. Start/configure and remove them independently; StudyApp never installs, starts or removes shared model runtimes automatically.

All preferences remain on this device. No study material is sent to the plugin catalogue or the Writer. A future managed-package manifest and dedicated installation directory are prerequisites for in-app removal and installation ownership.


In Windows Local, a discreet **Update available** notice appears in the Workspace
header when public GitHub metadata confirms a newer stable Windows release.
Selecting it opens **Settings → Updates**, where the app checks again. The
notice checks on opening the Workspace and periodically while visible.
If a newer release is available, **Update** downloads and verifies the official ZIP,
installs it beside the current version and restarts the local server. Save any
work before clicking. Your browser data and protected credentials are not copied
or deleted. If the new server fails to start, the launcher returns to the
previous version. Keep using the original launcher. Builds predating this
feature require one manual upgrade using the **Installation & Update Guide**.

In the Windows Local Summary dialog, **With AI** prepares all selected files immediately.
The mode choices disappear during AI work; a failed or cancelled run can be retried.
Close and reopen the tool to return to the manual workflow. ChatGPT still asks
for consent before transfer; the resulting draft is saved only by an explicit action.
Ollama and LM Studio process all readable text locally in bounded batches, then combine
the drafts; every result uses validated original source references. Large
documents may take considerably longer than a single request. Coverage means
every readable chunk was processed, not that every detail is guaranteed
correct. No sampled fallback or automatic save.

The Workspace menu consolidates supporting information into Installation & Update Guide, User Guide, and Privacy & Analytics. The existing guide and legal routes remain available; the manual import instructions and analytics disclosure also appear in their respective combined guides. Server stop and ZIP release actions remain separate controls.

### Windows Local Important Terms

Windows Local **Create important terms with AI** drafts terms and definitions from all readable selected files, using successive groups of source excerpts. Use Ollama or LM Studio locally, or explicitly approve sending the complete readable text in batches to the selected cloud provider. Review and save the draft in a new practice chapter; the original files stay in their folders.
