# StudyApp Local ChatGPT-plan companion

This folder belongs to the optional Windows-only **StudyApp Local** edition. It
does not alter the browser/PWA edition.

For a first installation, obtain the version-matched Windows Setup EXE and
its SHA-256 file from the authorized private GitHub release, if both are
listed. Verify it by running `Get-FileHash -Algorithm SHA256 <path-to-EXE>`
and comparing the hash with the checksum file. The EXE is unsigned, and Windows
may show a SmartScreen warning. Open it yourself and select Install. Setup
automatically creates the App folder under the actual Windows Documents folder
(`Documents\StudyApp\App` by default). You can choose a different parent.
The browser cannot execute the installer automatically. Setup refuses any
existing App folder, and does not change Windows registry, Chat History/Data
siblings, existing credentials or browser storage. It includes the same
runtime-only payload as the portable ZIP, not the development repository.
Setup extracts the verified package only; no dependency is downloaded by the EXE.
The optional Start choice or desktop shortcut runs the first-start checks described below.

To use the portable ZIP instead, extract the complete version-matched ZIP.
Both editions contain `Start StudyApp Local.bat` at the package root. Run that
file directly. It serves the bundled `dist/` application only at
`http://127.0.0.1:8767`. Python 3.10+ for Windows is required; the launcher
reuses an existing compatible runtime/StudyApp virtual environment and offers
Python 3.12 from Windows Package Manager only if missing and approved.
It creates its environment without pip and opens the Local edition in the default browser.
Neither Git nor Node.js is needed. Ollama and LM Studio are optional. The application offers an explicit connection
with an eligible ChatGPT account; the refresh token is encrypted with Windows
DPAPI and can be read only by that Windows user.

The existing in-app updater is unchanged. For an existing managed installation,
use the verified Setup matching the active release and its **Create / repair
shortcut for existing StudyApp** action to redirect the recognized desktop
shortcut to the reviewed stable App-root StudyApp Start.bat without reinstalling.
It adds that launcher and Easy Start StudyApp.bat only if absent, never overwriting
different existing files. The original Start StudyApp Local.bat remains intact.
The repaired launcher chooses the active version's helper and managed server;
a rollback without Easy Start still launches the core app.
The installer refuses modified or unrecognized launchers and unrelated links. If it cannot access the private
release metadata, use the authorized GitHub release and retain the previous
installation until the replacement is checked. Setup is first-install only:
it does not replace an existing App folder. There is no automatic uninstaller;
after stopping StudyApp, manually retire only the App folder if needed and
keep the sibling history/data folders and browser storage. Keep backups before
removing anything.

If starting directly and a previous StudyApp Local window still owns port 8767,
run the adjacent `Stop StudyApp Local Server.bat` first. It stops only a process whose
command line is the bundled StudyApp Local server; it refuses to stop an
unrelated process.
If another application is using port 8767, close that application before
starting StudyApp Local. The StudyApp stop file does not stop unrelated apps.
Keep that terminal open while using the app; it closes
shortly after the server stops.

## Optional Start-only Windows launcher and shortcuts

Use Connections → Local Server → Configure Start launcher while Local is running,
or run `Configure StudyApp Start.bat` from the installed or updated Windows
package. The native Windows dialog lets you enable or remove both the browser
Start-only registration and Desktop / Start Menu shortcuts for the current
Windows account. No registration or shortcuts are installed automatically.
No elevation or old Web launcher is required.

The new `studyapp-start://start` URI accepts only that exact Start activation.
It never accepts commands, paths, stop operations or parameters, and cannot
trust which website invokes it: every activation requires native confirmation.
If port 8767 is already in use or cannot be verified it does not start, open
or stop another process. The fixed original `Start StudyApp Local.bat` selects
the active managed package. If the browser tab is no longer available, use the
shortcut or direct BAT instead. Existing Start and Stop BAT files remain.

Running the same configuration again can remove matching shortcuts and the
owned registration without removing the app, credentials or user files.

## Legacy browser launcher

The website is download-only. New Windows packages no longer include the
optional Web launch-button setup and removal batch files. Start and stop the app
using its direct batch files; no Windows protocol registration is needed.
The guarded protocol handler remains for compatibility with existing
per-user registrations. Installing or updating StudyApp Local does not alter
those registrations. Before deleting an old package registered by the legacy
launcher, you can use its own `Disable Launch Button.bat` to remove that
registration. The uninstaller refuses to remove registrations belonging to other
packages.

## Data boundary

- no OpenAI API key is requested or stored;
- StudyApp sends only a question the user explicitly submits in the Local page;
- it does not scan, read, upload or automatically include Library/IndexedDB
  content;
- responses use `store: false` and are held only in the current page session;
- selecting **Disconnect** deletes the protected local connection record and
  attempts provider-side revocation. A non-secret warning appears if revocation
  cannot be confirmed; local credentials are removed regardless;
- the Local server remains running while the StudyApp browser tab is idle,
  hidden or suspended, with no inactivity deadline. A confirmed last-document
  close starts a 30-second grace period for refresh or reopening. If a browser
  crashes or cannot deliver the close signal, use explicit Stop. Only StudyApp's
  own companion and managed Ollama runner are stopped, not an external runner.
  Pending approval is cancelled on shutdown without removing an existing
  DPAPI-protected authorization. Study material is not deleted.

The connected Workspace chat lists models for the selected ChatGPT account.
The companion retains the token, returns only display names and slugs to the
Local UI, and verifies the selected slug against a fresh catalog before each
inference request. Public distribution of this personal Local integration still
requires review of the applicable OpenAI terms.

Select **Connect** to open browser approval. If the optional identity-validation
component is missing, choose **Prepare connection**, confirm the setup in the
Windows window, and restart StudyApp Local from the same folder. It detects the
installed component and shows **Connect** without a second Prepare step. A newly
extracted folder may need this optional setup once.

While approval is pending, finish it in the browser. The Local app distinguishes
denied, expired, and failed approval so you can retry. If the companion does not
respond, check that the Local server is running. If the saved connection cannot
be read, remove it using the Local app before connecting again.

## Local Talk Bar

Use the single Talk Bar at the bottom of the Workspace. Ollama is the default.
Open Chat selects ChatGPT and focuses that field. ChatGPT sends only your
current question and model after you approve plan use. LM Studio continues to
run on your computer. Choose the provider and model in the Talk Bar. Use
**Tools** under **Sources and Material** in the left panel to select files,
search the web or open the Tools menu. The Workspace
shows your messages on the right and replies on the left.
Each question and each reply has its own **Copy message** button.
In the Talk Bar, the selected model receives your message without a StudyApp
system prompt. Document excerpts, web results and selected filenames are sent as
data when used.

In the header, select **Local** for server actions or **ChatGPT** for connection
and **Open Chat**. **Download for Windows** in the header points to GitHub releases; private release access requires an authorized signed-in account. Use the verified setup EXE when listed or the portable ZIP.

### Ollama setup

1. Install Ollama and a local conversation model. `qwen3:8b` is an example of a
   model for chat and tool calling. The first-launch optional Easy Start checks
   whether Ollama is installed, offers the official Windows installer if missing,
   and separately offers the small starter model `qwen2.5:0.5b` (~398 MB) only if
   not already available. It downloads only through a temporary, verified,
   StudyApp-owned local process on port 11435, and never modifies or stops
   external Ollama. Decline or cancellation does not prevent StudyApp starting.
   After the first setup attempt, normal launches do not repeat it; explicitly
   run `Easy Start StudyApp.bat` inside the Windows App folder to retry.
2. Open `Start Ollama for StudyApp.bat` and leave its window open. The launcher
   runs Ollama locally on port 11435 with cloud inference disabled for that
   process. It leaves the normal Ollama instance on port 11434 alone. If your
   existing server on 11434 already reports cloud disabled, StudyApp can use it
   without the additional launcher.
3. Open `Start StudyApp Local.bat`. Choose Ollama in the Talk Bar, then choose a
   model. Refresh the list after starting Ollama or installing a model.

### LM Studio setup

1. In LM Studio, open **Model Server** (called Developer in some versions) and
   start its server on loopback port 1234. Load a conversation model.
2. To ask about PDFs, load `text-embedding-nomic-embed-text-v1.5` in LM Studio
   as well. Choose LM Studio in the Talk Bar and pick your loaded model.
3. Use models loaded on this device for private material. LM Link can route
   requests to other connected devices even when the API address is localhost.
   Keep LM Link disconnected when you want everything processed on this PC.

### Sources and tools for both runners

- **Choose files:** select up to eight PDF, DOCX, PPTX, UTF-8 TXT or Markdown files, 50 MB total. The selected runner
  embeds the text and retrieves up to three passages. Ollama supports
  `bge-m3`, `embeddinggemma` or `nomic-embed-text`. The conversation model uses the passages, and the
  Workspace shows filenames and page, slide or part numbers. Images and scanned pages require OCR first.
  The index stays in memory. An experimental similarity threshold is used.
- **Ask for a summary:** with files selected, a summary request reads the text
  directly and bypasses the embedding search. Short selections can fit in full.
  For longer selections, StudyApp includes up to five excerpts distributed
  across the text and labels the answer as a summary of sampled excerpts.
- **Ask for structured study:** say “φτιάξε δομημένη μελέτη” or “create a
  structured study guide”. You can specify sections, key concepts, or
  self-check questions in your message. The model's draft stays in the chat.
- **Search web:** in **Connections → Web search**, select Ollama (default), Tavily, Exa or Brave. Use the provider's account and key links to obtain your own key, paste it in the masked API Keys form and Save. Separate current-user DPAPI records protect each key; no saved key is returned to the browser or included in a ZIP. Replace or remove the selected key independently. Optional environment fallbacks are `OLLAMA_API_KEY`, `TAVILY_API_KEY`, `EXA_API_KEY`, `BRAVE_SEARCH_API_KEY`; a saved record takes precedence over its own fallback. The old Ollama record is unchanged. Setup and status never contact any online provider; no restart is required. After enabling Search web in the single Talk Bar, Enter or the arrow requests explicit confirmation of the exact query and provider. Only that query goes to the selected HTTPS endpoint using that provider's key. No source files, other conversation turns or credentials go online; three bounded search snippets may be supplied to the selected local model. No automatic fallback or retry. Provider terms and possible charges apply; refer to the current pricing links.


You can ask using PDF sources, web sources or both. Switching modes does not
send a request. Cancel stops the browser from waiting; the runner may finish an
already-started inference.

## Optional obsolete file review / backup (Windows Local)

In Settings, **Review obsolete files** checks only the original managed
installation of known Windows releases v1.7.3 through v1.7.8, after a newer
managed version is active. This requires the original release metadata,
exact launcher anchor hashes, the original managed interpreter and the active
version marker to agree. A standalone or unrecognized installation is not
eligible. The older v1.7.0–v1.7.2 package manifests were also reviewed, but
those versions predate this managed updater and are not modified.

Candidate names are exact historical release filenames with SHA-256 values
computed from committed Git blobs used by the Linux release packaging script:
the two obsolete Enable/Disable Launch Button batch wrappers (through v1.7.7)
and unused bundled developer test modules (through v1.7.8). No other file is
a candidate. The internal guarded protocol handlers remain available; if a
protocol registration may exist, both old wrappers are kept. Registry checks
are read-only. No cleanup is applied to active or rollback version folders,
local configuration, Python environment, credentials, personal material,
browser data or sibling chat history.

The review is read-only and requires a separate explicit click to move the
offered matching files into a uniquely named local backup folder in the
original installation. The confirmation is valid for one review only; files
are rechecked before moving. Missing, modified, linked, unsafe or unverified
files remain in place. A backup review manifest records source release,
filenames and hashes. The result shows moved and retained files. No bytes are
sent over the network and no files or directories are recursively deleted.
If restoration is needed, stop the app first and copy the corresponding
backup file to its original relative path only if that location is free; do
not overwrite any newer or modified file. This action is independent of the
online Update mechanism and can run offline in an eligible already-updated
installation.


### RunPod API (optional, Windows Local only)

Use your own existing RunPod Serverless vLLM endpoint with the OpenAI-compatible chat interface. Copy its opaque endpoint ID and create a restricted RunPod API key scoped to that endpoint. In StudyApp Connections → RunPod API, enter both fields and approve saving. The current Windows user's protected DPAPI record stores the endpoint ID together with the key; the browser receives neither. The app does not verify account ownership or key scope beyond local input validation; choose your own endpoint and restrict the key in the RunPod console.

Select **Check endpoint and load models** to explicitly request its authenticated model list. This sends no study material but can wake Serverless workers and incur charges. A successful listing is not an inference test. Choose RunPod API and one deployed chat-capable model in the Talk Bar; explicitly approve each question or study-tool generation. Only its approved inputs go to your endpoint; outputs follow the existing StudyApp local review/save flow. There is no automatic cloud fallback, external search, account management, resource provisioning, Pod lifecycle operation, shared RunPod Model API selection, arbitrary API URL, or background model-list polling. Removing the saved connection or cancelling the browser request does not stop or delete cloud resources; already-submitted requests may still run and incur charges.

Official instructions: https://docs.runpod.io/serverless/vllm/openai-compatibility · Credentials: https://docs.runpod.io/get-started/credentials · Serverless pricing: https://docs.runpod.io/serverless/pricing.

## Portable study-tool output copies

This release supports output file copies only in StudyApp Local for Windows. On Linux and macOS, the regular in-app database saves continue unchanged; Windows Documents folder operations are unavailable. On Windows, StudyApp creates the relevant folder only when a study output is explicitly generated or saved. The folders are siblings of App and Chat History under the actual Windows Documents → StudyApp folder: Learning Goals, Key Points, Important Terms, Summaries, Flashcards, Quizzes, Study Roadmaps, Review, and Progress. Changing only the Chat History location does not relocate these other folders. A redirected Documents folder (for example via OneDrive) may be synced by Windows; StudyApp itself does not upload those copies.

Reviewed drafts are copied only after the existing Save action succeeds in the StudyApp browser database. Files are UTF-8 JSON or TXT with a timestamp and unique ID. If the file copy fails, the in-app save remains and the tool provides a retry for the same file. Empty folder creation does not save a draft; cancelling/discarding or a failed model response never writes a partial output. These files are readable copies, not a replacement for the existing database/backups. Deleting a record inside StudyApp does not delete its portable copy; remove those files yourself if desired. PDF search, practice-session history, Split PDF and the external Writer are unchanged.
