# Architecture

_Last updated: 2026-08-21_

## Summary

StudyApp is a bilingual, local-first React single-page application. Core study
features run in the browser and store data in IndexedDB.

The owner-approved stable top-level information architecture is:

```text
Home → Sources → Practice → AI Studio
```

`Split PDF Tool` and `User Guide` are secondary navigation. `Sources` is a
hub over the existing Library and Structured Study areas. `Practice` groups
practice-content management, flashcards, review, quiz and progress. `AI Studio`
is the current entry point for the available StudyApp AI Assistant, an optional
StudyApp Local ChatGPT-plan connection, and the two planned AI modes.

The completed stable UI baseline is preserved at branch
`stable/ui-final-2026-08-19`, commit
`e705086af2f393e70a345f2159689446f2e41871`.

The browser/PWA AI Assistant exposes three separate modes:

- StudyApp AI Assistant — active external link to the dedicated Custom GPT;
- ChatGPT App / MCP — visible but inactive;
- StudyApp AI — visible but inactive paid/API mode.

The separately started StudyApp Local edition provides a fourth, explicit
ChatGPT-plan connection. It is not part of the browser/PWA transport: a
loopback-only Windows companion keeps DPAPI-protected credentials outside the
browser and sends a user-submitted question with `store: false`. The Local
Talk Bar may include bounded same-connection prior turns after explicit session
opt-in; it never reads or includes Library/IndexedDB material automatically.

Each top-level Local browser document registers its own identifier over loopback.
Inactivity, hidden tabs, suspended tabs and missing heartbeat signals never stop
the companion. An explicit leave from the last registered document starts a
30-second grace period to permit refresh or reopening. If the browser crashes or
does not deliver a close event, use explicit Stop; an idle timeout is not used.
The companion discards pending approval and stops its own listener without
clearing an existing DPAPI-protected ChatGPT authorization.
Explicit Disconnect clears that authorization and attempts provider revocation.
This lifecycle does not control the ChatGPT website.

The public website is download-only. New packages use the direct Windows
Start/Stop batch files; the Workspace header stops the confirmed companion
locally, only when ChatGPT is disconnected and approval is not pending.
The legacy per-user protocol handler continues to accept its four fixed
requests for existing registrations, but there are no new launch-button
wrappers or protocol links in the current UI. Releases and in-app updates do
not alter the Windows registry. Loopback Host/Origin checks remain unchanged.

The **Connections** dropdown groups the Local Server, Ollama, LM Studio, ChatGPT, Web search and future API controls. The compact header indicator covers companion/server status, not model readiness or all services collectively. Ollama and LM Studio controls check the existing model-list
endpoints only for the Local edition, when the companion is confirmed, on
focus, explicit check and a bounded interval while visible. Availability is
not proof of successful inference. The **AI / API** row remains disabled. Web search shows only local key configuration, without an extra online check. Its masked API Keys manager is in the Connections dropdown, while the optional checkbox is below the single Talk Bar. The submitted message becomes the search query only after per-request confirmation.

No PWA production AI request, real credit operation or payment is enabled.

## Workspace BETA boundary

StudyApp Local has one Talk Bar for Ollama, LM Studio and the optional ChatGPT
plan connection. The composer and conversation share in-memory state, and
provider or connection changes cancel active requests. Optional local chat history is a separate companion-owned archive: preferences in the per-user app-data root, readable bounded JSON under the Windows Documents Known Folder's `StudyApp/Chat History` or an explicitly chosen parent. Successful ordinary pairs only, partitioned by provider and a one-way hash of the exact current ChatGPT connection ID. Atomic writes, configuration generations and the existing Host/Origin checks guard mutations. Restoration is a display operation, separate from the live context buffer; explicit Resume may include saved pairs within the unchanged four-pair/6,000-character window. Cloud resume requires fresh session approval. No app files or credentials are moved. The browser extracts text from selected PDF, DOCX, PPTX, TXT and Markdown files and ranks selected passages. It calls the Local companion for model
discovery, embeddings, inference and the optional web query. The three desktop
panels lay out their contents independently.

Workspace BETA is the only user-facing application. The root URL opens BETA,
and normal builds redirect legacy Standard routes to it. The former Standard
shell remains in the repository as historical reference and is available only
in the dedicated E2E build mode. Legal pages remain directly reachable without
showing the historical shell.

Phase 1 of the approved Workspace BETA refactor presents three persistent desktop areas:

```text
Sources & Materials | AI Studio - Workspace | AI-Assisted Tools
```

Users can resize the columns horizontally. In the Local edition, **Tools** in
the Sources panel opens PDF search and practice views in the central Workspace.
Priorities and the calendar occupy the right panel. The Talk Bar remains at
the bottom of the Workspace, with model controls centered below the input.
Returning from a tool restores the conversation and focuses the composer.
The Web/PWA edition continues to use its existing sources and practice views.
Summary creation and Progress backup, restore and archive retain their
existing data and validation behavior.

The beta reuses existing StudyApp capabilities and local state, but it does not
introduce a new IndexedDB schema, automatic source transfer between panels,
production remote AI calls, MCP, real credits or payment behavior. New
cross-panel data flow, persistence, data-model migration or remote-service
behavior requires separate explicit design and review.

The current beta has focused browser coverage for desktop proportions and
resizing, independent panel scrolling, focus behavior, bilingual presentation,
theme behavior, compact UI, secondary information/modals, PWA update placement,
narrow panels and the mobile single-panel shell. This workspace is the active
production experience; the former Standard shell is retained as historical
source and E2E-only coverage.

## Technology stack

- React 19 and TypeScript;
- Vite and React Router hash routing;
- Dexie over IndexedDB;
- PDF.js and `pdf-lib`;
- Vitest;
- Playwright Chromium for E2E;
- `vite-plugin-pwa`.

## Runtime layers

The Windows Local Summary modal starts local preparation directly on explicit
**With AI** selection; merely opening the manual view never creates a summary.
The mode selector is hidden after AI selection, and retry is available only after
an error or cancellation. Closing the tool returns to the initial manual/AI
choice when reopened.

The Practice Summary and Main Points route reads explicitly selected local
`studyFiles` and imported chapter text. It saves reviewed results as TXT
`studyFiles` with the existing `summary` material type, without a schema change.
StudyApp Local extracts and tracks all readable pages or sections and partitions
them into bounded chunks. Any extraction gap is shown and blocks AI generation.
After explicit consent for multi-request transfer, the separate loopback
`summarize-parts` path processes every chunk and combines the intermediate
summaries hierarchically. RAG-based targeted questions, including the former
`ask-with-sources` path, are under construction and unavailable. Summary does
not save an AI draft automatically; downloads remain client-side.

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

### Browser application

IndexedDB contains:

- `cardProgress` — spaced-repetition state;
- `studySessions` — active and completed study and quiz sessions;
- `studyOperations` — internal idempotency records for committed study actions;
- `settings` — appearance, imported content and saved links;
- `studyFiles` — local file metadata and blobs.

The progress/settings JSON backup does not contain `studyFiles` blobs.

### Language layer

`src/i18n/` contains the application language context and shared translated
labels. The current language is English or Greek and is stored in browser local
storage. It does not change the IndexedDB schema or create an account preference.

New primary user interface must support both languages. Feature data supplied by
the user is not translated automatically.

### Historical Standard application shell

`src/shared/components/AppLayout.tsx` retains the former header, primary and
secondary navigation, main content outlet, PWA update toast and fixed footer.
Normal builds redirect these routes to Workspace BETA. Workspace iframe routes
and legal pages use a minimal embedded shell.

Primary navigation:

```text
Home | Sources | Practice | AI Studio
```

Secondary navigation:

```text
Split PDF Tool | User Guide
```

The lower navigation is intentionally link-like rather than pill-button UI. The
stable shell remains the production reference while Workspace BETA is evaluated
separately.

### Workspace BETA shell

`src/features/workspace-beta/WorkspaceBetaResponsivePage.tsx` selects the
responsive Workspace presentation. Desktop retains the four-panel Workspace
layout; mobile uses the compact header, menu and one-active-panel navigation.

`src/features/workspace-beta/WorkspaceBetaPage.tsx` owns the functional desktop
Workspace composition and the shared panel content used by the responsive
presentation. Workspace-specific helpers manage pointer/focus behavior, Info
menu auto-close behavior and modal document interactions.

In StudyApp Local only, the Workspace checks the loopback connection status. If
the current Windows user has approved ChatGPT-plan use, the fourth AI Studio
panel replaces its informational iframe with `WorkspaceLocalChat`. That feature
keeps the conversation only in React state for the active page, sends each
explicitly submitted question through the local companion with `store: false`,
and does not read or include Library/IndexedDB data. The Local Talk Bar keeps
provider-separated ordinary successful turns in React state and can replay at
most four complete pairs (6,000 characters total). Local models receive their
own ordinary turns; source-bearing, web and study-agent turns break the replay
window. For ChatGPT only, explicit session opt-in and a matching current
connection identifier are required for previous turns; the companion validates
plain user/assistant roles and rejects a stale connection. Consent and history
reset on connection changes. No files, passages, tool outputs or other provider
conversations are included in cloud context. The browser/PWA edition
does not mount this conversation surface.
The Windows companion loads displayable models from the selected account's
`/v1/models` catalog using the protected OAuth token. The models endpoint sends
only names and slugs to the Local UI; the connection status carries a random,
non-secret connection identifier so account changes remount the picker. The
companion rechecks the selected slug against the live catalog before a Responses
request.
RAG retrieval is temporarily unavailable while it is being redesigned. The
active Workspace Local composer provides direct ChatGPT questions only, shows
that RAG is under construction, and does not expose file attachment, passage
selection, or source-review controls. The companion rejects its former
`ask-with-sources` route, so a legacy client cannot send passages while RAG is
unavailable. No persistent index or automatic Library scan is used.

Workspace presentation styles remain separate from the stable shell at the CSS
module/file level even though they are currently imported from the application
entry point. Route-level code/style splitting remains a maintainability and
bundle-size follow-up.

### AI Assistant presentation layer

`src/features/assistant/AssistantPanel.tsx` owns a two-screen dialog: the
ChatGPT entry screen and the other-AI-options screen. The dialog traps focus,
makes its application-shell siblings inert while open, closes with Escape and
restores focus to the launcher.

`src/features/assistant/AssistantComparisonPage.tsx` provides a bilingual,
read-only comparison of four AI options: the StudyApp AI Assistant (listed as a
Plugin in ChatGPT; its current StudyApp link still targets the approved Custom
GPT), Windows-only Sign in with ChatGPT through StudyApp Local, and the two
planned AI modes. It links from the AI mode guide, does not activate a remote
mode, does not inspect local study data and does not change account, plan or
charging behaviour.

`src/features/assistant/TypewriterWelcome.tsx` owns the intro-message
presentation. It reserves the complete responsive text layout, exposes one
static full copy to assistive technology and animates only an `aria-hidden`
visual copy. Its deterministic timing distinguishes the initial pause,
ordinary characters, spaces, clause punctuation and sentence punctuation. The
timer is cancelled on completion or unmount; reduced motion displays the
complete text without starting the typewriter.

#### StudyApp AI Assistant

```text
User activates normal external link → dedicated StudyApp AI Assistant Custom GPT tab
```

The application renders the public Custom GPT destination as an anchor with
`target="_blank"` and `rel="noopener noreferrer"`. It does not build or copy a
prompt, inspect IndexedDB, send study data, call `window.open`, automate ChatGPT
or read the ChatGPT response. The user chooses and shares material directly in
ChatGPT. Selecting Start also begins a short local-only Opening label, spinner
and hero-avatar effect. This presentation runs in parallel with the anchor's
immediate native navigation, does not close the panel and does not control or
delay the new tab.

The production URL is public Vite configuration in `.env.production`; it is not a
secret and must not contain credentials or tokens. Runtime validation accepts
the exact approved HTTPS Custom GPT URL without credentials, a custom port,
query parameters or a fragment. Missing or changed configuration falls back to
that approved destination.

`src/features/instructions/StudyAppInstructionsPage.tsx` provides permanent
bilingual documentation for the manual return path. It does not inspect
ChatGPT, read StudyApp data or perform imports. The user downloads generated
files to their device, adds a PDF through Library when applicable, and manually
imports Chapters CSV before Flashcards CSV through Practice.

#### ChatGPT App / MCP

Inactive. Its future boundary is:

```text
ChatGPT → authenticated StudyApp MCP server → approved tools
```

Read-only tools should precede write tools. Every write action requires explicit
confirmation and server-side authorisation.

#### StudyApp AI

Inactive. Its future boundary is:

```text
Selected material
→ review and maximum-cost confirmation
→ authenticated Cloud Core task
→ AI provider through server-side secret
→ validated draft result
→ user review and optional local save
```

The frontend must never contain an OpenAI API key, payment secret or authoritative
credit balance.

### Cloud Core client

The repository may retain provider-neutral Cloud Core client code for future use,
but the application shell no longer performs automatic readiness polling. A
future active remote mode must own its availability checks and must distinguish
service health from task success.

### PWA update presentation

`src/app/pwaUpdate.ts` keeps service-worker update availability, applying state
and a language-neutral failure code in a small external store.
`src/shared/components/PwaUpdateToast.tsx` renders that state as a fixed,
responsive English/Greek notification. Update installation remains an explicit
user action; choosing Later only dismisses the current notification. The
service-worker registration and caching strategy remain owned by `src/main.tsx`.

Windows Local uses a separate version-aware header notice based on the public
GitHub release metadata already used by the download link. The notice opens
Settings; only the existing explicit Update action can install a package.

## Routing

Current stable routes include:

- `/` — Home;
- `/sources` — Sources hub;
- `/library` — Library;
- `/study` and `/study/theory` — Structured Study flows;
- `/units` — structured units;
- `/learn` — Practice hub;
- `/flashcards`, `/review`, `/quiz`, `/progress` — practice flows;
- `/import` — practice-content import;
- `/tools` — Split PDF Tool;
- `/important-info` — User Guide;
- `/appearance` — appearance settings;
- `/ai-assistant-guide` — AI Studio / AI mode guide;
- `/ai-assistant-comparison` — bilingual comparison of current and planned AI modes;
- `/instructions` — manual AI-generated file instructions;
- `/legal/*` — legal information.

Workspace BETA has the separate active route:

- `/workspace-beta` — responsive Workspace BETA shell.

Keeping Workspace on a separate route preserves the stable shell and workflows
while the prototype is evaluated.

## Data-flow boundaries

### Windows Local Study Roadmaps

Windows Local Study Roadmaps retain the six manual Structured Study headings. The AI operation only uses 1–3 bounded text excerpts and displays missing sections explicitly. Manual and source-grounded AI roadmaps share one reviewed local save and backup setting; manual editing does not use a provider or the schedule planner.

### Local file flow

```text
User file → runtime validation → IndexedDB blob → safe open or download
```

### Windows Local AI study suggestions

Progress's optional Windows Local action builds a bounded numeric-only snapshot from locally completed sessions over the last 30 days. It does not send records. Saving a reviewed suggestion writes a separate validated settings entry included in the existing backup schema; rating and progress operations are untouched.

### Backup flow

```text
Supported IndexedDB records → validated JSON export
Valid backup JSON → preview → confirmation → one IndexedDB replacement transaction
```

Internal `studyOperations` records are not exported. Restore clears them inside
the same replacement transaction so restored progress and sessions cannot be
matched to stale operation IDs.

### Windows Local Review explanations

The Review iframe uses its own explicit model selection and existing same-origin Local companion; it does not share the parent Talk Bar's transient state. A saved explanation is stored as a separate validated backup setting linked to the card ID and text revision, without schema or scheduling changes.

### Study-operation flow

```text
Stable operation ID
→ one Dexie transaction
→ progress + active/completed session + idempotency record
→ committed result returned to the UI
```

Retries reuse the operation ID. Existing committed operations return their
stored logical result without applying scheduling or quiz counters again.

### Local form-write flow

```text
Validated chapter, flashcard or appearance change
→ synchronous pending lock
→ awaited IndexedDB write
→ success message and form reset only after commit
```

A failed write retains the user's form values or latest appearance selection
and exposes a bilingual error state. Pending controls prevent rapid duplicate
submissions from producing duplicate writes or success messages.

### StudyApp AI Assistant link flow

```text
User activates external link → browser opens approved Custom GPT in a new tab
→ user works directly in ChatGPT
```

No study material is read or sent by StudyApp. Opening the configured ChatGPT
page is a normal external navigation controlled by the user.

### Manual generated-file return flow

```text
User downloads files in ChatGPT
→ user opens StudyApp
→ user manually adds the PDF to Library when applicable
→ user manually imports Chapters CSV before Flashcards CSV through Practice
```

The instructions page documents this flow only. It does not receive, discover,
upload or import files automatically.

### Future remote AI flow

```text
Explicit selection → review → confirmation → remote task → validated draft
```

No automatic library scan and no automatic result save are allowed.

## CI and deployment

The full CI workflow runs for pull requests, direct `main` updates and explicit
manual CI dispatches. It executes in the pinned Playwright container
`mcr.microsoft.com/playwright:v1.65.1-noble`:

```text
npm ci → typecheck → unit tests → Playwright E2E → production build
```

GitHub Pages publishes a standalone download page, not the built Workspace.
Successful push CI on `main` and successful manual publication of a reviewed
release trigger Pages. The job checks out that workflow run's commit, validates
the latest stable release metadata and Windows ZIP asset, and uploads a new
artifact directory containing only the download page, its fallback and a worker
that retires the old public Web application cache. The worker does not delete
study data or other storage. The Windows release workflow and application
bundle are unchanged; a release refreshes the landing page's download link.

Repository settings should additionally require the CI gate for merges to
`main` where supported. Workflow-level gating does not replace branch/ruleset
protection against bypassing review or required checks.

## Safety boundaries

- External input is validated at runtime.
- Local file save and open flows share an allowlist.
- Restore validates before one transactional replacement.
- Generated content remains a draft until explicitly saved.
- Provider secrets remain server-side.
- Real credits and ledgers must be server-authoritative and idempotent.
- Mode availability must be represented independently.
- English and Greek wording must communicate the same material facts.
- The StudyApp AI Assistant link does not inspect, automate or embed the ChatGPT website.
- The AI options comparison page is static local presentation and does not itself access or transmit study data.
- Workspace BETA must not silently gain new persistence, automatic cross-panel transfer or remote-service behaviour without explicit review.

## High-risk areas

- IndexedDB migrations and restore;
- browser storage quota and large PDF processing;
- nested split-PDF relationships;
- study-session persistence;
- PWA updates;
- MCP permissions and cross-user isolation;
- prompt injection and untrusted documents;
- remote AI response validation;
- authentication and authorisation;
- credit reservation, settlement, release and refunds;
- privacy and legal alignment when content leaves the browser.

## Testing strategy

Existing unit and IndexedDB tests cover local study logic, files, imports,
backups and updates.

Playwright Chromium tests cover navigation, key study flows, Assistant behaviour,
exact external-link attributes, English and Greek copy, focus
trapping/restoration, inert background, Escape handling, absence of
clipboard/scripted-popup behaviour and transaction failure/retry behaviour for
flashcards, quizzes and review. They also inject deterministic local-write
delay/failure states for chapter, flashcard and appearance-setting persistence.
PWA coverage verifies the compact desktop and mobile update toast, explicit
Update/Later actions, pending-state duplicate prevention and live error
retranslation.

Assistant coverage includes:

- language selection and persistence;
- English and Greek mode labels;
- deterministic bilingual welcome typing, completion and reduced motion;
- a static full screen-reader copy and stable action layout while typing;
- a brief bilingual Start activation state that preserves native link behaviour;
- exact approved StudyApp AI Assistant destination;
- no clipboard or scripted popup call from the Assistant link;
- inactive Coming soon modes;
- keyboard operation and focus behaviour;
- comparison-page content, availability labels and user-cost row ordering.

Workspace BETA browser coverage includes:

- three-column Sources, Workspace and Tools presentation with an explicit tools hide/show control;
- four AI connection cards, inactive future modes, and selected-mode Back to AI options behavior;
- divider resizing and reset;
- wheel scrolling and pointer/focus behavior;
- compact Core Knowledge, Sources and AI presentation;
- dark/light themes and narrow-panel containment;
- secondary information and modal actions;
- PWA update presentation inside the Workspace modal host;
- compact mobile header/menu behavior;
- one-active-panel mobile navigation at 360px, 390px and 412px widths;
- language synchronization when mobile panels activate;
- desktop regression coverage while the mobile shell is enabled responsively.

Firefox, WebKit and manual screen-reader verification remain follow-up gaps.
Future MCP and paid API work requires separate integration and browser tests.

The optional Writer & Translator Tools button is available only in StudyApp Local. Its folder is selected explicitly in local settings; the local companion checks the folder structure and starts the separate application's `app/server.py --open` using Python without a shell. The UI confirms the trusted folder before each launch. The endpoint returns a start request, not a readiness guarantee. The apps remain separate and no library content is transferred automatically.

### Windows Local Important Terms

The Windows Local Important Terms action uses the selected file and sends up to three bounded excerpts to its explicitly chosen provider. Reviewed term/definition strings are stored in a new practice chapter via existing imported-unit settings; the Core Knowledge Terms view and storage model are unchanged.


### Optional plugin catalogue (StudyApp Local)

The workspace's Plugins dialog presents three plugin types: bundled PDF Split (local preference gate, enabled by default, guarded tools route), external Writer (configured trusted Windows folder, optional launch, official verified installer request), and shared external local AI runners (existing status hook, guidance and official links). Preferences use separate browser-local keys and do not modify IndexedDB. No new runtime or dependency is bundled. The Writer installer checks the official repository's published semantic version, exact installer and checksum asset URLs, bounded sizes, GitHub SHA-256 and checksum file; the companion independently re-checks before opening the normal setup UI. The catalogue never treats a setup request as completed installation. There is deliberately no in-app arbitrary-path uninstall or external runner lifecycle management. Future managed add-ons must have explicit package ownership, a dedicated data-independent location, verified manifests, rollback and removal tests. Migrate remaining study tools one at a time behind clear preferences, preserving data, manual workflows and existing access.

### Explicit review of obsolete Windows installation files

The local Settings cleanup action is independent of online update and does
not run automatically. The loopback server requires the original managed root,
known historical release metadata and launcher hashes, current managed
interpreter, and exact active version marker. Its fixed per-release manifest
contains only previously packaged obsolete wrappers and developer tests, with
SHA-256 of their exact reviewed bytes. After the user reviews and explicitly
confirms the server-issued one-use list, the server rechecks each candidate
and moves only still-matching files to a uniquely named local backup.
No arbitrary path, recursive deletion, registry modification, network
operation, history/data change or rollback-version cleanup is introduced.

### Complete local flashcard drafts

The Windows Local Ollama Flashcards action reuses complete document extraction, validates readable coverage, then sends sequential groups of up to five bounded excerpts through the local-only inference endpoint. The 64-group bound is enforced before inference; there is no silent sampling. Each request uses its own 15-minute budget. Model responses are validated against group-relative source IDs and exact evidence quotes, then remapped to global excerpt references and deduplicated. A paginated preview precedes a single atomic save; failed or interrupted runs persist no cards. Connected ChatGPT retains its existing sampled, explicitly consented request.

### Web-search provider keys (Windows Local)

Connections → Web search selects one of Ollama (default), Tavily, Exa and Brave. Separate fixed current-user DPAPI credential records and same-origin loopback POST endpoints save, replace, remove and return only status booleans. The original Ollama filename and environment fallback remain compatible. Optional per-provider Windows environment keys are `OLLAMA_API_KEY`, `TAVILY_API_KEY`, `EXA_API_KEY`, `BRAVE_SEARCH_API_KEY`; a corrupt saved record blocks only its own fallback. The selected provider ID is a non-secret local preference, never a credential. Only the exact confirmed Talk Bar query goes over HTTPS to the selected fixed search endpoint, with that provider's credential in its documented authentication header. No fallback, automatic verification, result caching, source file/history transfer or key in prompts. Local inference remains separate and uses only bounded validated result excerpts, with their original URLs and titles.


REST contracts: [Ollama web search](https://docs.ollama.com/api/web-search), [Tavily Search](https://docs.tavily.com/documentation/api-reference/endpoint/search), [Exa Search](https://exa.ai/docs/reference/search), [Brave LLM Context](https://api-dashboard.search.brave.com/api-reference/ai/llm_context/post). Requests use Tavily basic search, Exa lite highlights, and Brave bounded LLM context; none requests a generated provider answer or sends extra user identity metadata.
