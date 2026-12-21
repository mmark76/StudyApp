# StudyApp Local ChatGPT-plan companion

This folder belongs to the optional Windows-only **StudyApp Local** edition. It
does not alter the browser/PWA edition.

The Windows release contains `Start StudyApp Local.bat` at its top level. After
extracting the complete ZIP, run that file to start directly, or run `Enable Launch Button.bat`
and choose to open the app after setup. Both paths
serve the bundled `dist/` application only at `http://127.0.0.1:8767`. Python 3
is the only prerequisite; the launcher creates the local virtual environment
and opens the Local edition
in the default browser. The application then offers an explicit connection with
an eligible ChatGPT account. Connection approval happens in the user's browser;
the refresh token is encrypted with Windows DPAPI and can be read only by that
Windows user.

If starting directly and a previous StudyApp Local window still owns port 8767,
run the adjacent `Stop StudyApp Local Server.bat` first. It stops only a process whose
command line is the bundled StudyApp Local server; it refuses to stop an
unrelated process. The installed launcher handles this check automatically.
If another application is using port 8767, close that application before
starting StudyApp Local. The StudyApp stop file does not stop unrelated apps.
If you started directly, keep that terminal open while using the app; it closes
shortly after the server stops.

## Optional browser launcher

After extracting the complete Windows package, run `Enable Launch Button.bat`
once. It registers `studyapp-local://open` and `studyapp-local://stop` for the current
Windows user only and does not require administrator rights. Setup displays
its result for seven seconds, then offers to open StudyApp Local and reminds
you to close any online StudyApp tab. The **Open
StudyApp Local** action in the browser/PWA can then invoke the native handler.
The handler accepts only these fixed requests. Open starts this package’s Local server and opens Workspace BETA. Stop checks port 8767 and asks for confirmation before stopping the verified server. If another eligible same-user application owns the port, it offers a separate confirmation identifying the process and warning about unsaved work. Protected or unverifiable processes are not stopped. Re-run Enable Launch Button.bat from the new package to use Stop.

Before moving or deleting the extracted package, run `Disable Launch Button.bat`.
If you move the package, run the installer again from the new
folder. The uninstaller refuses to remove a launcher registered by a different
extracted package.

## Data boundary

- no OpenAI API key is requested or stored;
- StudyApp sends only a question the user explicitly submits in the Local page;
- it does not scan, read, upload or automatically include Library/IndexedDB
  content;
- responses use `store: false` and are held only in the current page session;
- selecting **Disconnect** deletes the protected local connection record;
- each successful Local server startup clears that record and requires a fresh
  preparation and a fresh ChatGPT browser approval. Study material is not deleted;
- the single Local tab keeps the server session alive. Closing it clears the
  local connection and stops the server after a short grace period; a refresh
  during that period keeps it open. If the close signal is lost, the server
  stops after 90 seconds without a heartbeat. Browser suspension can also delay
  heartbeats and end the session. A server that never receives a tab heartbeat
  stops after 120 seconds. The companion attempts to revoke the renewable
  session at OpenAI; if unconfirmed, a non-secret warning appears on the next
  Local connection screen. The local credentials are removed regardless.

The connected Workspace chat lists models for the selected ChatGPT account.
The companion retains the token, returns only display names and slugs to the
Local UI, and verifies the selected slug against a fresh catalog before each
inference request. Public distribution of this personal Local integration still
requires review of the applicable OpenAI terms.

Select **Prepare connection** once per server session. **Connect** becomes
available when preparation succeeds. If the optional identity-validation
dependency is missing, finish the Windows setup window, restart StudyApp Local,
and select **Prepare connection** again.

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
enable Study mode, search the web or open the Tools menu. The Workspace
shows your messages on the right and replies on the left.
Each question and each reply has its own **Copy message** button.
In the Talk Bar, the selected model receives your message without a StudyApp
system prompt. Document excerpts, web results and selected filenames are sent as
data when used.

In the header, select **Local** for server actions or **ChatGPT** for connection
and **Open Chat**. **Download for Windows** in the header links to the official
GitHub release. Use the separately supplied ZIP to install this private pilot.

### Ollama setup

1. Install Ollama and a local conversation model. `qwen3:8b` is an example of a
   model for chat and tool calling. No models are downloaded by StudyApp.
2. Open `Start Ollama for StudyApp.bat` and leave its window open. The launcher
   runs Ollama locally on port 11435 with cloud inference disabled for that
   process. It leaves the normal Ollama instance on port 11434 alone. If your
   existing server on 11434 already reports cloud disabled, StudyApp can use it
   without the additional launcher.
3. Open `Start StudyApp Local.bat`. Choose Ollama in the Talk Bar, then choose a
   model. Refresh the list after starting Ollama or installing a model.

### LM Studio setup

1. In LM Studio, open **Model Server** (called Developer in some versions) and
   start its server on loopback port 1234. Load a conversation model. Choose
   one with tool calling support if you want to use Study mode.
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
- **Study mode:** a tool-capable model can use a bounded study-plan tool
  to divide a session into recall, practice and review. It can run at most two
  validated tool calls in a single round and has no access to the shell or your
  filesystem. Use this checkbox only when you want the model to use tools.
- **Search web:** set `OLLAMA_API_KEY` in the Windows environment and restart
  StudyApp Local. Use an API key from your Ollama account. Enable Search web and
  type the separate query you want sent to Ollama's web service. This is the
  same search service for Ollama and LM Studio. The web service receives only
  that query. The Workspace lists links and snippets returned by web search.
  No key is placed in the browser or in the ZIP.

You can ask using PDF sources, web sources or both. Switching modes does not
send a request. Cancel stops the browser from waiting; the runner may finish an
already-started inference.
