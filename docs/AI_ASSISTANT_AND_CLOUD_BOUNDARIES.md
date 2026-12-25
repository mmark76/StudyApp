# AI Assistant and Cloud Boundaries

_Last updated: 2026-08-16_

## Purpose

This document defines the boundary between StudyApp's local-first study workflow
and its three browser/PWA AI Assistant modes. A separately started StudyApp
Local edition has one additional, explicit local connection described below.

## Current modes

### StudyApp Local model runners

The Windows Local Talk Bar defaults to Ollama and also offers LM Studio and
connected ChatGPT. For local models, StudyApp sends the question and selected
source data as one user message. The reply is held in the active Workspace
session. There is no saved index or automatic file scan. Ordinary Talk Bar requests do not activate the legacy bounded study session planner. Selecting
Search web uses the same Talk Bar message as the online query when the user explicitly confirms that query and the selected provider (Ollama, Tavily, Exa or Brave). Only that query and that provider's authentication credential go to its fixed HTTPS endpoint. Selected files and conversation history remain local. If readable selected files have no matching excerpts, confirmed web search proceeds without them and labels the answer; local-only questions still require relevant excerpts, and extraction/indexing failures stay explicit. In Windows Local, each independently managed provider key is stored in a fixed current-user DPAPI record; the original Ollama record and fallback remain compatible. The masked input is cleared after submission, and neither saved key nor upstream error body is returned, stored in the browser, included in prompts or logged. A saved record takes precedence over that provider's environment fallback; a damaged record blocks only that fallback until replaced or removed. Status/save/remove are local-only; selection does not verify connectivity, spend credits or perform a query. Provider terms/usage limits apply; no automatic fallback. Three bounded validated source excerpts are returned at most, with attribution preserved; web turns are not persisted to chat-history archives. Ordinary local chat can replay up to four recent complete
question-and-answer pairs (6,000 characters total) within the same provider.
File, web and study-agent turns are not replayed. The ChatGPT Talk Bar always
sends the typed question and may include the same bounded context only after
explicit per-session opt-in and a matching connection ID. Users can turn the
context off at any time; connection changes clear the decision and history.
No file, study-tool or other provider conversation is included. The StudyApp plugin link opens a separate ChatGPT page.
The separate Local Server, Ollama and LM Studio header controls distinguish
companion availability from local conversation-model discovery. Status checks
are loopback-only, send no study material and make no inference requests.

## Windows Local quick summary

The Workspace can prepare a summary from one file already selected in Tools.
Selecting **With AI** in the Summary dialog starts the preparation directly;
the mode selector is hidden and no second Create click is required. A failed or
cancelled run can be retried; every retry keeps the original consent requirements.
ChatGPT transfer still requires
the separate, existing per-run confirmation, and saving remains explicit.
The ordinary Summary and Main Points workflow remains available separately.
The quick action follows the selected Ollama or ChatGPT provider without
fallback. Ollama receives all readable text in bounded batches through a dedicated
local-only summary endpoint, with no tool calls or web search. For a selected PDF,
connected ChatGPT receives the original file (up to 50 MB) in one Responses API
request only after the user chooses **Agree** to the per-action cloud disclosure.
StudyApp reads the PDF page count locally without extracting text or filtering
pages. The original bytes, filename and page count are sent to the connected
account; the request uses `store: false` and is bound to the approved connection.
If PDF input is rejected or the model fails, the tool reports the failure and
does not silently fall back to extracted text, another model or another provider.
Page citations are checked for valid physical page numbers, not semantic accuracy.
For non-PDF files and the separate manual multi-source workflow, ChatGPT retains
the existing approved extracted-text, bounded-chunk path. A Summary-only input
is never passed to the ordinary ChatGPT composer. Drafts are validated, shown
for review, and saved using the existing local Library summary storage only
after the user chooses Save.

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

### 1. StudyApp AI Assistant — available

The StudyApp AI Assistant is a minimal external handoff:

1. StudyApp validates the configured dedicated **StudyApp AI Assistant** Custom
   GPT destination;
2. the interface renders it as a normal external link;
3. the user activates the link and works directly in ChatGPT.

The intro presents a bilingual overview of the available Assistant and the two
planned AI options. Its accessible typewriter effect runs entirely in the
browser, provides a complete static copy to assistive technology, supports
immediate completion and shows the full text without animation when reduced
motion is requested. Its deterministic character and punctuation rhythm and
the brief Start Opening/spinner/avatar state are local presentation only. The
Opening state runs alongside the anchor's immediate native new-tab navigation
and does not change the destination or data boundary.

The Custom GPT share URL is public production configuration through
`VITE_STUDYAPP_AI_ASSISTANT_URL`. It identifies the destination only; it is not an
API key, account credential or permission grant.

The StudyApp AI Assistant link does not:

- call the OpenAI API;
- use the StudyApp server-side API key;
- read the StudyApp library or IndexedDB;
- read, copy or send study material;
- use the clipboard;
- send content automatically;
- use StudyApp credits or payments;
- use `window.open` or scripted popup positioning;
- automate, embed, scrape or inspect the ChatGPT website;
- read the ChatGPT response back from the ChatGPT website.

The external ChatGPT service applies its own account, plan, privacy and sharing
rules. StudyApp accepts only the exact approved HTTPS `chatgpt.com` Custom GPT
destination without embedded credentials, a custom port, query parameters or a
fragment. The link uses `noopener noreferrer`. StudyApp does not access or zoom
the external cross-origin page.

The User Guide includes the same bilingual manual import instructions; the Assistant guide retains the permanent `/instructions` link for
the manual generated-file workflow. Files remain in ChatGPT or on the user's
device until the user downloads them and explicitly uses the existing StudyApp
controls. StudyApp does not receive files from ChatGPT automatically. For a new
practice-content set, the documented order is Chapters CSV first and Flashcards
CSV second.

### 2. StudyApp Local Sign in with ChatGPT — optional Windows Local edition

The Practice Summary and Main Points tool may use this same Local connection to
generate a draft from explicitly selected Library files or practice chapters.
It extracts all readable text, tracks pages, sections and chunks, and shows
coverage before transfer. Missing readable content or extraction errors block
generation. The user explicitly approves sending the complete selected text
through multiple bounded `store: false`, `stream: true` requests. Every chunk is
processed, then intermediate summaries are combined hierarchically. The
browser/PWA has manual creation and local storage only. Results are never
automatically added to Library or practice chapters; an explicit Save creates a
local TXT summary with source references. RAG-based targeted questions are under
construction and unavailable. No new provider mode, hosted tool, or cloud
storage is added.
The shared AI Capabilities & Limits disclosure appears in AI Studio and the
Summary tool. It separates StudyApp file and job limits from OpenAI account,
model and usage limits. Remaining account usage is not available to StudyApp,
so the UI does not estimate it. Summary page/section counts and chunk progress
come only from local extraction and actual request completion; failed or
unreadable sections are listed and no complete-coverage claim is shown for them.

This is not a browser/PWA feature. The separately started StudyApp Local server
listens only on `127.0.0.1`, requests browser approval from an eligible ChatGPT
account, and stores the resulting connection encrypted with Windows DPAPI for
the current Windows user. Eligible questions use the user's ChatGPT subscription
or available ChatGPT credits. No OpenAI API key, StudyApp credit, or browser
token storage is used.
The connected Workspace chat lists the current account's displayable models
through the Local companion. A model name and slug may reach the Local browser
UI, but the OAuth token stays in the Windows companion. The chosen model is
revalidated against the account catalog before each request. Account changes
reload the picker. Public-distribution questions are recorded in
`docs/LOCAL_MODEL_SELECTOR.md`.

The basic chat composer sends only a question the user types and explicitly submits.
This composer does not scan, read, select, upload, or automatically include Library,
IndexedDB, progress, or study history. Answers use `store: false`, are shown
only in the active Local page session and are not added to StudyApp data.
Once the connection is ready, ChatGPT is available in the shared Talk Bar,
with replies in the Workspace.
It is a Local-only presentation of this explicit-question flow, with the
separately approved, bounded previous-turn option described above. The
browser/PWA keeps its external-link and informational presentation. Disconnect
deletes the protected local connection record.
Closing the single StudyApp Local tab ends the local server session after a
short grace period and cancels pending approval. A heartbeat timeout is used
if the close signal is lost. The approved connection stays protected for the
current Windows user and is reused when StudyApp Local restarts. On first setup,
ChatGPT is optional: choose **Prepare connection** if the verifier is not
already installed. After the optional install, restart StudyApp Local from
the same folder. The app detects the verifier and shows **Connect**; choose
it explicitly to open browser approval. If authorization expires or is
revoked, disconnect and connect again. Explicit Disconnect clears the local
authorization and attempts provider revocation, with a warning if it cannot be
confirmed. It does not sign you out of ChatGPT itself. Already-submitted requests
cannot be unsent. Study data remains in browser storage.

The ChatGPT Talk Bar path rejects the former `ask-with-sources` route and sends
the submitted question with `store: false`. Use the separate Ollama or LM Studio
path for PDF, DOCX, PPTX, TXT or Markdown excerpts and optional web search.

The public website is download-only. New Windows packages start directly with
`Start StudyApp Local.bat`, without Web launch-button registration. The legacy
per-user protocol handler remains compatible with existing registrations,
but the current UI offers no protocol launch or stop actions. Releases and
updates do not alter any registration, consent requirement, credential store,
or Local Host/Origin boundary.

### Windows Local Review explanations

Windows Local Review optionally explains only the currently revealed card. Choosing connected ChatGPT does not send its question and answer until specific per-card confirmation; cancel sends none. Ollama stays on the computer. Saved explanations are a separate optional aid, not new ratings, progress or conversation history.

### ChatGPT App / MCP — outside the current AI options

The planned ChatGPT App will expose approved StudyApp tools through a remote MCP
server if the feature is revisited. It is absent from the current AI options.

Before activation it requires:

- an approved MCP tool list;
- authentication and authorisation;
- explicit access scopes;
- read-only tools before write tools;
- confirmation before changes to StudyApp data;
- privacy and security review;
- ChatGPT platform testing.

### 3. StudyApp AI — coming soon

The planned StudyApp AI will call an AI provider through Markellos Cloud Core.
The OpenAI API key must remain a server secret and must never enter the browser
bundle.

This option is visible but inactive. The current application performs no paid AI
request, credit purchase, reservation or charge.

## Windows Local AI quiz drafts

The Workspace quiz action uses one selected file and up to three sampled,
readable excerpts. Selected Ollama runs through the existing local-only
endpoint without web search or agent tools. Selected connected ChatGPT requires
confirmation for the named source and exact number of excerpts before transfer
through a dedicated loopback endpoint with `store: false`. There is no fallback
and no change to the text-only Talk Bar or disabled general source chat.
Source text and generated content are untrusted. Questions, distinct options,
answer keys and source quotes are validated, then shown for review. Explicit
Save stores a quiz locally in existing settings (included in the existing JSON
backup); the Quiz screen plays the accepted quiz and records completed scores
using the existing quiz session logic. Manual practice quizzes remain separate.

### Windows Local AI study suggestions

Windows Local Progress offers a separately confirmed numeric-only 30-day snapshot: completed sessions and reviewed items by mode, plus quiz correct answers. There is no automatic call, account switch or Talk Bar access. ChatGPT gets no source files or event history; Ollama stays local. A reviewed note is optional and separate from scores and history.

## AI options comparison page

The bilingual `/ai-assistant-comparison` page explains three options: the StudyApp
AI Assistant (now listed as a Plugin in ChatGPT while its current StudyApp link
still uses the approved Custom GPT URL), the planned StudyApp AI mode, and Windows-only
Sign in with ChatGPT for eligible accounts. It is static local presentation only.
It does not:

- activate StudyApp AI;
- inspect the library, IndexedDB, progress or study history;
- send material to ChatGPT, Cloud Core or an AI provider;
- create, save or import generated content;
- change account, plan, credit or charging behaviour.

The comparison must keep **Available / Διαθέσιμο** and **Coming soon / Σύντομα**
status wording explicit so future capabilities are not presented as current.
The **AI / API** header pill is also labeled Coming soon and disabled; it has
no provider, billing or data-access action.
ChatGPT account and plan statements describe the external
ChatGPT service and may need revision when OpenAI changes its product rules.

### Windows Local Study Roadmaps

The Windows Local Study Roadmaps action addresses one explicitly selected file and sends up to three approved text excerpts with title and locations only to the selected connected ChatGPT account; Ollama stays on the computer. Image sections refer only to text references. Manual entry, editing and saving do not call AI. There are no Talk Bar attachments, web, tool calls, or provider fallback.

## Future task boundary

The current StudyApp AI Assistant leaves task selection inside ChatGPT. Future remote modes
should use a common StudyApp task model for:

- asking questions;
- creating flashcards;
- creating quizzes;
- summarising;
- explaining concepts.

Common result validation and review may be reused by future modes, but each mode
must keep its transport, availability and charging rules separate.

## Non-negotiable data boundaries

Any remote AI mode must satisfy all of the following:

- never scan or upload the library automatically;
- use only material deliberately selected or pasted by the user;
- show the material before submission;
- require explicit confirmation before content leaves the browser;
- send only the minimum required content;
- keep provider secrets server-side;
- validate remote responses before display or persistence;
- keep generated results as drafts until the user saves them;
- do not turn AI processing into hidden storage, backup or sync;
- do not log study content or secrets by default.

The current StudyApp AI Assistant is an external-link handoff. Opening its configured Custom
GPT page does not itself read or transmit StudyApp study material.

## Credits and payments

Real credits and payments are not active.

Before StudyApp AI can be enabled, the server must provide:

- server-authoritative balances;
- an immutable transaction ledger;
- idempotent purchase, reservation, settlement, release and refund operations;
- protection against duplicate charging and replay;
- clear maximum cost before confirmation;
- no-charge or refund behaviour for failed, cancelled and timed-out tasks;
- receipts, taxes, refunds and dispute handling;
- account or guest-session recovery rules;
- spending and abuse limits.

No client-side value may be treated as a real balance or price authority.

## Language and user-facing copy

The application supports English and Greek. AI mode names, availability and
confirmation text must be available in both languages.

User-facing explanations should remain brief:

- **Available / Διαθέσιμο**;
- **Coming soon / Σύντομα**;
- **No charges yet / Δεν γίνεται χρέωση ακόμη**.

Technical details belong in engineering documentation, not in the primary user
flow.

## Contributor gate

Before activating ChatGPT App/MCP or StudyApp AI:

1. define the exact request, response and permission contract;
2. document what data leaves the browser;
3. define cancellation, retry and failure behaviour;
4. complete security, privacy and legal review;
5. add unit, integration and browser tests;
6. update all living documentation;
7. run the complete repository verification gate.

## Windows Local AI flashcard drafts

In Windows Local, selecting one supported file in the Sources and Tools panel
exposes **Create flashcards with AI**. With ChatGPT selected, the file selector
is exclusively for flashcards and is not visible to the text-only Talk Bar. The action follows the AI selected in the Talk Bar; it
supports local-only Ollama or connected ChatGPT, without fallback. Ollama
processes every readable page or section in source order using up to 64 sequential groups of five 1,000-character excerpts (up to 8 cards per group; up to 512 reviewed cards). Each local request has its own 15-minute inference budget; there is no 15-minute total cutoff. Incomplete extraction or excess input is reported before inference instead of silently sampling. Empty batches and cross-batch duplicate questions are disclosed. Progress and cancellation do not persist partial drafts; only the full reviewed batch is saved. For ChatGPT,
the user must have approved ChatGPT plan use and confirm
the transfer for each request. Up to five readable excerpts of the one selected
file and its title go to the existing ChatGPT plan inference transport through
a dedicated loopback endpoint. No web search, model tool calls, automatic
source selection, or changes to the text-only Talk Bar and disabled
`ask-with-sources` route are enabled. ChatGPT requests use `store: false`, a fixed
developer instruction, and bounded output and input with provider truncation
disabled. Excerpts and model outputs are untrusted; the app validates the
structured response and a verbatim evidence quote for each card. A quote aids
review but is not proof of correctness. A new practice chapter and its cards
are saved locally, atomically, only after review and explicit Save.

### Windows Local Important Terms

Windows Local Important Terms is a separately confirmed action for one selected file, not a Talk Bar attachment workflow. Ollama stays local. Connected ChatGPT receives up to three bounded excerpts with title and source locations only after explicit confirmation; excerpts can include all the readable text of a short file. No web, tool use or provider fallback is enabled.


The optional local Plugins catalogue queries Ollama and LM Studio only through existing read-only model discovery; it does not load models, start or stop external runtimes, or submit prompts. The official Writer installer lookup is separate from all AI providers and transmits no study material or credentials.


Optional local chat history is distinct from ChatGPT account history. It stores only successfully completed ordinary question/answer pairs when enabled (the default only if no preference exists) in the selected local StudyApp data folder, not credentials, attachments, source material, web or study-tool results. The archive is readable local JSON; a redirected or synced folder can copy it online. The companion keeps provider and exact active ChatGPT connection partitions separate; restored messages are shown but never automatically replayed. Resuming a cloud conversation requires new explicit confirmation for the current session, sends no more than the existing four recent pairs and 6,000 characters, keeps `store: false` and never sends another provider or connection's archive.

### Local Talk Bar streaming

Ordinary Windows Local Ollama and LM Studio Talk Bar turns show provisional
answer text as the selected local model produces it. Only explicit successful
completion promotes it into a completed conversational turn and eligible local
history. Cancel discards the provisional draft and shuts down the one upstream
request, not the model process. The companion allows 15 minutes per inference
and stops after three minutes without upstream progress; the visible heartbeat
does not extend these bounds. Dedicated tools (including the full-document
summary), agent routes, and ChatGPT keep their existing complete-response
workflow. Confirmed web queries and the source/history separation are unchanged.

### Windows Local OpenAI API (bring your own key)

OpenAI API is a separate provider from Sign in with ChatGPT. API usage is billed separately from ChatGPT Plus. Set up your own key under Connections → OpenAI API; the Local companion protects it with Windows DPAPI for the current user, in a record separate from ChatGPT sign-in and web-search keys. The key input is not persisted in browser storage, logs, or responses. A deliberate Check key and load models action contacts the official OpenAI models endpoint without study content. Only the chosen supported model identifier is persisted in browser settings.

Every inference uses the official OpenAI Responses endpoint with explicit action-specific consent and `store: false`; this does not promise zero service retention. There is no automatic cloud fallback, web search, raw PDF upload, history/attachment access in ordinary API Talk, or reuse of other providers' messages. Document tools send selected text as disclosed, with filenames and locations; Summary sends all the readable extracted text in bounded batches plus intermediate text for combining, but not the original PDF or unextractable image-only text. Review sends only the chosen card's question and answer; Progress sends only the displayed approved aggregates.
