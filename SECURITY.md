# Security Policy

_Last updated: 2026-08-16_

## Current security model

In the Windows Local Talk Bar, selected PDF, DOCX, PPTX, TXT and Markdown text excerpts go to the chosen local
runner. Ollama must report cloud inference disabled and the companion checks the
model capabilities before inference. LM Studio can use remote models through
LM Link, so disconnect LM Link when study material must stay on the PC. The
study tool accepts only a validated duration and returns a study schedule.
For Web search the companion sends only the exact Talk Bar query the user
explicitly confirms to the selected search provider. Selected study files, other conversation history
and the API key are excluded from the web-query payload; the key is used only
as an authorization credential. The Talk Bar
renders model replies as text and accepts only HTTP(S) source links.
The separate Ollama and LM Studio header status checks reuse only the existing
loopback model-list endpoints, with empty JSON bodies. They never start a runner,
load models, send study content, perform inference or change the selected provider.

StudyApp is a bilingual, local-first browser application. Core study content,
files, links, progress, sessions and settings remain in the current browser.

The browser/PWA AI Assistant has three modes:

- StudyApp AI Assistant — active external link to the dedicated Custom GPT;
- ChatGPT App / MCP — inactive and marked Coming soon;
- StudyApp AI — inactive and marked Coming soon.

Windows Local Settings and the Workspace update notice check public GitHub
release metadata without sending study data or credentials. The notice only
opens Settings; it does not download or install packages. Installation requires
the explicit **Update** action,
a same-origin JSON request to the loopback companion, a newer stable version,
and the exact official Windows ZIP and published SHA-256 checksum. The updater
limits downloads and extraction, stages into a separate version directory,
and does not overwrite the current version or change user data. The launcher
uses the existing Windows user's Python environment, not administrator rights,
and retains the last working package if the new server cannot start.

The separately started StudyApp Local edition has an optional fourth connection:
ChatGPT plan use. It is deliberately outside the browser/PWA boundary. Its
loopback-only companion stores the connection under the current Windows user
with DPAPI and sends explicitly submitted questions; the Talk Bar may include
recent turns only after an explicit per-session history opt-in for the same
current connection. It neither receives
nor automatically reads Library/IndexedDB material. No PWA real AI request,
credit purchase or charge is enabled.

The single Local tab sends a same-origin heartbeat. Closing the tab or missing
its heartbeat cancels pending approval and stops the listener after its grace
period. Existing authorization remains DPAPI-protected for the current Windows
user and is reused on restart. The loopback Host/Origin checks still apply.
Explicit Disconnect clears local credentials, attempts provider revocation,
and records a non-secret warning if revocation cannot be confirmed.
Already-submitted requests cannot be unsent.

The retired optional Windows launcher used per-user registration after explicit
installation. New packages omit setup/removal batch wrappers, and the current
UI no longer invokes its protocol. Releases and in-app updates leave existing
registrations untouched. The retained legacy handler accepts only fixed
`open`, `stop`, `start`, and `stop-local` requests under `studyapp-local://`,
rejecting parameters and alternate paths. Existing registrations still use its
guarded process checks and native confirmation. The direct Windows Stop file
refuses to stop unrelated processes; the Local header asks the confirmed
companion to shut down only when ChatGPT is disconnected and approval is not
pending. The browser/PWA cannot inspect Local status or data. Loopback
Host/Origin checks remain unchanged.

When the local connection is ready, ChatGPT is available in the Local Talk Bar. This
surface exists only at the StudyApp Local loopback origin, keeps messages in the
active React page state, renders answers as plain text, and uses the same
explicit-question, `store: false` companion request. It is not available in the
browser/PWA edition and cannot access study data automatically.
The model picker receives only the signed-in account's displayable model names
and slugs from the companion. OAuth credentials remain in protected Windows
storage. The companion rejects a selected model missing from the account's
current catalog before sending the question to OpenAI. The ChatGPT composer
accepts explicitly submitted questions. Its optional prior-turn replay requires
explicit consent, matches the connection ID against the protected record,
validates at most four complete question/answer pairs and a total of 6,000
characters, and assigns user/assistant roles itself. Declining or turning off
consent sends only the current question. History is session-only and isolated
by provider; no source or tool data travels in the cloud history. The companion
rejects the former
`ask-with-sources` route. Direct requests use `store: false` and the answer
remains in the active page state.

The bilingual AI options comparison page is static local presentation. It
compares the current and planned modes but does not activate a remote mode,
inspect local study data, call an AI provider or change account or charging
behaviour. The header's disabled **AI / API** Coming soon indicator likewise
does not initiate any connection, data transfer or payment.

## Analytics boundary

The production StudyApp domain uses the central cookie-less analytics collector.
It records only aggregate visit counts by UTC hour, domain and country, solely
to help the administrator understand overall traffic. It must not use analytics
cookies, visitor identifiers, page paths, referrers, device details or events,
or store an analytics consent choice in the browser. A first-visit informational
notice may persist only its dismissal state; it is not consent and never alters
collection.

Analytics must not read or transmit study content, uploaded files, flashcards,
library records, IndexedDB content, AI prompts or generated study material.

## General boundaries

The Local Ollama flashcard action processes complete readable selected documents in bounded sequential batches, with no web calls, tools, cloud fallback or conversation history. Each response is validated against its own excerpts; no partial or failed result can be saved. ChatGPT's existing bounded consent scope is unchanged.

For the Local full-document Ollama summary, the companion processes every
readable chunk in bounded sequential batches (up to six 1000-character chunks
per initial request), then combines compact intermediate summaries locally.
Each step has a 15-minute timeout, and the complete job can take considerably
longer. Intermediate outputs are bounded to 600 tokens; the final response
may use up to 1400. Structured source IDs are constrained to the exact original
chunks in each request; combinations can cite only references present in their
validated inputs. No source ID is synthesized or substituted. Coverage means
every readable chunk was processed, not that every detail or claim is
guaranteed correct. Cancellation stops scheduling further requests; the
in-flight local inference may finish. There is no sampled or cloud fallback,
no automatic save, and no new external transfer.

Summary and Main Points reads only sources selected by the user. In StudyApp
Local, it checks the 50 MB per-file and per-job defaults, shows complete page,
section and chunk coverage, and blocks AI generation if extraction is incomplete.
Explicit consent covers sending all selected readable text in multiple bounded
requests. Selecting With AI or retrying never bypasses this per-run consent. The companion revalidates each request, preserves Sign in with ChatGPT,
`store: false`, `stream: true`, and disables provider-side input truncation.
Document text and intermediate summaries are untrusted data. Model output is
validated as bounded plain text with known source markers, shown as an editable
draft, and saved only by explicit action. A generated summary is a local TXT
blob, excluded from the JSON backup. Citations aid review; they do not prove
the model's claims are correct. RAG-based targeted AI Studio questions are
under construction and unavailable.

- Keep core study data local by default.
- Do not upload study material without explicit selection and confirmation.
- Do not add analytics, tracking, accounts, storage or sync without owner approval.
- Treat files, imported data, remote responses and generated content as untrusted.
- Do not render user-controlled or model-generated HTML.
- Allow only approved URL protocols.
- Keep external links protected with `noopener noreferrer`.
- Never commit secrets, tokens, private URLs, backups, database exports or payment credentials.
- Provider and payment secrets must remain server-side.
- Vite environment variables are public configuration and must not contain secrets.

## StudyApp AI Assistant

The available Assistant link may:

- show the approved dedicated StudyApp AI Assistant Custom GPT URL;
- open that URL through a user-activated external link in a new tab.

The bilingual typewriter welcome is local presentation only. Its text,
punctuation timing, skip action and reduced-motion handling do not read storage,
inspect study material or initiate any remote request.

The brief Opening label, decorative spinner and hero-avatar effect are also
local presentation only. They do not call `window.open`, prevent the anchor's
default action, delay navigation or alter the approved destination. Pointer and
tab-order suppression during the short state reduces accidental repeated
activation without removing the link's `href`.

The available Assistant link must not:

- call the OpenAI API;
- read the StudyApp library or IndexedDB;
- read, copy or send study material;
- use the clipboard;
- send content automatically;
- use `window.open` or scripted popup positioning;
- automate, scrape, embed or inspect the ChatGPT website;
- read the user's ChatGPT session or response;
- use or simulate a real StudyApp balance.

The Custom GPT URL is public configuration through
`VITE_STUDYAPP_AI_ASSISTANT_URL`. It must be an approved HTTPS ChatGPT share URL
and must not contain credentials, tokens or private query data. Runtime
validation permits only the exact approved destination, without embedded
credentials, a custom port, query parameters or a fragment. Invalid or missing
configuration falls back to the same approved URL. The rendered external link
must retain `noopener noreferrer`.

The bilingual `/instructions` page is static local documentation for files the
user has already chosen to download. It does not communicate with ChatGPT, read
the StudyApp library or IndexedDB, discover downloaded files, or start an
import. Every add or import remains an explicit action in the existing Library
or Learn & Practice interface.

The bilingual `/ai-assistant-comparison` page is also static local
documentation. It names all four AI options, including the StudyApp AI Assistant
Plugin listing in ChatGPT and Windows-only Sign in with ChatGPT, but does not
read the library, inspect IndexedDB, contact ChatGPT, call the OpenAI API or
perform any StudyApp action.

The Web/PWA-only ZIP versions modal requests public GitHub release metadata only
after the user opens it. It accepts a release only when its tag and official ZIP
asset name and URL match the expected StudyApp release pattern. It does not send
study material, local settings, identifiers or authentication data, and it is
not present in StudyApp Local.

## ChatGPT App / MCP security gate

Before activation, define and test:

- authentication and authorisation;
- exact tool permissions;
- least-privilege read scopes;
- cross-user isolation;
- token expiry, rotation and revocation;
- confirmation for write actions;
- strict tool input and output schemas;
- rate and concurrency limits;
- prompt-injection and malicious-document handling;
- logging, retention and deletion;
- incident response.

Read-only tools should be introduced before tools that change StudyApp data.

## StudyApp AI security gate

The OpenAI API key is a server secret. It must never be exposed in the React
bundle, Vite client variables, logs or browser storage.

Before StudyApp AI activation, define and test:

### User control

- exact task selection;
- exact material selection;
- review of the content to be sent;
- explicit confirmation;
- cancellation before submission where practical;
- no automatic library scan;
- no hidden backup or sync.

### Request safety

- authentication and least privilege;
- request-size and content limits;
- prompt separation between policy, user instruction and source text;
- untrusted-document handling;
- idempotency and replay protection;
- rate, concurrency and spending limits.

### Response safety

- separate runtime schemas for answers, summaries, flashcards and quizzes;
- maximum lengths and item counts;
- rejection of malformed output;
- no execution of generated HTML, code, URLs or instructions;
- user review before local persistence;
- transactional creation of related local records;
- source traceability and uncertainty presentation.

### Logging and retention

- exclude study content and secrets from logs by default;
- redact tokens, payment data and personal content;
- document provider and first-party retention;
- provide deletion and incident-response procedures;
- restrict operational log access.

## Credits and payments

Real credits are inactive.

Before activation:

- balances and history must be server-authoritative;
- purchase, reservation, settlement, release and refund must be idempotent;
- client-provided prices or balances must not be trusted;
- maximum estimated cost must be shown before confirmation;
- failed, cancelled and timed-out tasks need explicit settlement rules;
- duplicate charging, replay, negative balances and race conditions must be tested;
- payment webhooks must be authenticated and replay-safe;
- receipts, taxes, refunds, disputes and recovery must be defined;
- payment and provider secrets must remain server-side.

## Language and consent

Security, privacy, availability and charging statements must communicate the same
facts in English and Greek. Translated copy should remain brief, but must not omit
a material warning or consent requirement.

### Windows Local Study Roadmaps

Windows Local Study Roadmaps use local-only Ollama, or ChatGPT only after confirmation of an exact excerpt count and source title and locations (`store: false`, no tools or web). The original file and images are not uploaded. AI items and keyword/phrase labels have validated text quotes, while editing manually is offline and explicitly labelled manual.

## Local file handling

All file save and open flows must use the central local-file policy. Supported
formats are PDF, DOC/DOCX/PPTX, TXT/Markdown, CSV, PNG, JPEG, WebP and GIF.
Active web content, executable content, unsupported formats and significant
mismatches are rejected.

Revalidate stored blobs before opening or downloading. Keep original-file and
browser-storage warnings visible.

### Windows Local AI study suggestions

Windows Local AI study suggestions send only the displayed totals for completed sessions after specific ChatGPT consent, with `store: false` and no tools or web. The dedicated endpoint rejects any fields other than numeric aggregate counts and the fixed window. Ollama stays on the loopback runner. No history, timestamps, IDs, files, titles, card text, or fallback enter inference.

## Backup and restore

- Validate the complete backup before replacement.
- Preview the effect and require confirmation.
- Use one transaction for replacement.
- Do not imply that AI or Cloud Core provides backup or sync.
- Do not include local file blobs unless the schema and interface say so.
- Never upload a backup as an AI implementation shortcut.

### Windows Local Review explanations

Windows Local Review never sends the study queue, scores, sessions, card identifiers or files to ChatGPT. Its dedicated endpoint accepts only the confirmed question and answer as study content and uses the existing authorized connection (`store: false`), without tools or web. Ollama requests stay local with no external fallback.

## Study progress integrity

- Card progress, session counters and idempotency records must be written in one
  IndexedDB transaction.
- Stable operation IDs must make retries safe after ambiguous client results.
- Completion UI must follow a committed result, never an optimistic counter.
- Failed writes must preserve the last committed progress and active session.

## Local settings and content-write integrity

- Chapter, flashcard and appearance-setting success messages must follow the
  completed local write.
- Pending locks must prevent rapid duplicate submission.
- A failed write must show a bilingual error and retain the user's entered
  values or latest visible selection.
- The interface must not claim that the latest change was saved after a local
  persistence failure.

## PWA updates

Do not reload an active page automatically. Keep the update prompt under user
control so unfinished input or an active study session is not discarded.
The notification stores only a language-neutral failure code, translates errors
at render time and does not expose raw service-worker exceptions. Update and
Later remain explicit keyboard-accessible actions; both are disabled while an
update is being applied to prevent duplicate requests.

## Dependency and verification gate

Run:

```bash
npm ci
npm run typecheck
npm test
npm run build
```

AI, authentication, payments, parsing and cryptography dependencies require a
focused security and maintenance review.

## Reporting

Report security or privacy concerns privately to the repository owner. Do not
open public issues containing credentials, private data, payment information or
exploitable details.

The optional Writer launcher accepts a user-configured absolute folder only through the StudyApp Local host/origin boundary and after explicit UI confirmation. It verifies the expected Writer files and that the resolved entry script is inside the selected directory, then starts Python with an argument list and no shell. Selecting a Writer folder authorizes execution of code from that folder; select only trusted application files. The folder path is stored in the local browser settings. This endpoint does not send library text or model inputs. These focused checks are not a complete security assessment.

The Privacy & Analytics page combines the existing disclosures without changing analytics collection, consent/dismissal behavior, or any study-data boundary. The legacy analytics route remains available.

### Windows Local Important Terms

The dedicated Windows Local Important Terms action requires a separate per-run confirmation before selected excerpts and their title and locations go to connected ChatGPT (`store: false`); it sends no original file and requests no tools or web. Ollama stays local with no external fallback. The output is treated as untrusted data and shown as plain text with validated excerpt quotes before the user can save.


### Optional plugin catalogue

Writer folder verification and install use local Host + Origin gated POST endpoints; no process starts during a folder check. Only explicitly requested metadata checks contact the fixed official Writer GitHub repository. The companion bounds metadata/checksum/download size and duration, accepts only the expected HTTPS assets and GitHub release-asset redirects, confirms the chosen published tag and SHA-256 from metadata and its exact checksum file before validating downloaded bytes and size. The installer remains unsigned and opens its visible setup UI without shell, silent install or elevation request. The catalogue does not delete Writer folders, user text, model runtimes or PDFs; disabling a bundled/Writer shortcut is a browser-local preference, not a package removal. Future managed uninstall requires explicit ownership evidence and a dedicated data-independent package directory.


### Optional local chat history

History saving is on by default when no preference has been recorded; an explicit opt-out is preserved across restarts and updates. The companion resolves Windows Documents using its Known Folder identifier; the user may choose another existing local parent. All archive writes stay under the fixed `StudyApp/Chat History` child directory and reject unexpected or linked managed entries. The readable JSON archive is not encrypted by StudyApp; folder permissions and Windows redirection/sync apply. Disclose this in Settings and privacy information and offer another folder; re-enabling or changing the folder still requires confirmation. The settings file is separate from credentials in the existing per-user data root. A lock, bounded schema, atomic replacement and configuration generation prevent partial or stale writes; invalid files are not overwritten or removed. Deletion is confirmed and limited to the validated archive in the selected folder; changing folders or disabling never deletes previous data. All history requests are same-origin loopback POSTs. Exact ChatGPT connection IDs are checked server-side, stored only as partition hashes, and never permit reads of another connection. Archived content does not go to any AI until the user expressly resumes; ChatGPT requires fresh explicit consent, the existing context cap and `store: false`. Failed/canceled, file/source-bearing, study-agent and web/tool turns are excluded.

### Explicit obsolete-installation backup

The Windows Local obsolete-file action performs no automatic cleanup. A
same-origin loopback JSON review creates a short-lived, single-use token
bound to the exact eligible list. The separate move request requires explicit
confirmation and that exact list; it shares the local update lock. The
companion derives the original managed root from its launcher, verifies
historical release metadata, exact launcher hashes, interpreter and active
marker, then matches candidates solely against a static per-release
SHA-256 allowlist. It rejects modified, oversized, hardlinked, symbolic or
reparse-point files and directories; legacy registration checks are read-only
and conservatively keep wrappers when registration may exist. Original bytes
are moved into a unique local backup without overwriting existing files.
The companion never scans or deletes user data, history, credentials,
runtime or rollback version folders, or sends file data to another service.

### Windows Local web-search credentials

The masked API Keys controls store or remove a credential for exactly one of Ollama, Tavily, Exa or Brave. Each has a fixed separate current-user Windows DPAPI record, bounded key and protected blob sizes, regular-file checks, atomic replacement and an independent optional environment fallback. The original Ollama credential file is unchanged. No raw key enters browser storage, logs, model prompts, packages or returned status; the selected provider name is non-secret. Same-origin loopback POST requires matching Host/Origin, fetch site and JSON, and returns only booleans. Save/status/removal never makes online requests.

Only one explicitly authorized query is sent to the selected fixed HTTPS endpoint; authentication uses that provider's documented header and never another provider's credentials. No redirects, retries, automatic fallback, full-page fetch, file/history or identity metadata transfer. Successful responses are size-limited, validated, filtered for credential echoes, and capped at three bounded sources. Upstream error bodies are not read or exposed. A corrupt credential blocks only its own environment fallback until replaced/removed. Removal is local and does not revoke the provider's key. Search results are transient and excluded from chat-history archives; provider terms and usage limits apply. The dedicated local Ollama child receives none of these web-search environment keys.

### Dedicated Windows Ollama lifecycle

Connections → Ollama can explicitly start only a separate local-only Ollama
server at `127.0.0.1:11435`; it never starts or stops the global server at
`11434`. Same-origin JSON POST validation and a per-run confirmation guard
Stop. Ownership is never adopted from a listener, and readiness requires the
IPv4 listener PID to match the child plus the local-only Ollama policy. The
Windows Job Object is retained by the companion and closes only its own child
and descendants at stop or companion shutdown. No web-search API key is passed
to the child. Existing manual instances on 11435 are shown but never stopped.

### Local Talk Bar streaming

Only explicit same-origin Windows Local JSON requests can create or cancel a
stream, using a fresh opaque random run identifier. The companion streams only
bounded answer text and validated source metadata over an NDJSON response;
provider reasoning fields and split inline think tags are discarded. It sends
no raw upstream error response. Local-only checks and separately approved web
query boundaries stay in force. A cancellation closes only the corresponding
upstream socket; it never terminates the underlying model server. Heartbeats
detect disappearance of the browser and do not count as upstream activity.
The 15-minute inference budget and independent three-minute inactivity limit
bound work. Incomplete/cancelled output is discarded and does not enter
conversation context, local history or completed sources.
