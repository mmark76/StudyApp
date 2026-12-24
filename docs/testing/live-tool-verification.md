# Real StudyApp tool verification (developer-only)

The normal CI suite is deterministic and does not spend provider credits. This separate, explicitly authorized suite tests the **installed, running Windows StudyApp** through Chrome and its real Local companion. It uses a small PDF containing invented test-study content (known factual statements about photosynthesis); no user files or personal history are loaded.

## Run on the Windows computer holding the existing key

Start StudyApp normally and ensure the desired direct provider is already configured in Connections. Never send or paste the API key into the test runner, GitHub, a chat, a report, or a terminal. The Windows companion uses its existing protected credential storage. The test does not provision infrastructure, install models, touch any credential, or silently retry another provider.

From a developer checkout with dependencies installed (normal `npm ci`), list the checks without starting a browser or calling any service:

```powershell
npm run test:live -- --list
```

Only after approving the live provider use, choose a model present in your own model list:

```powershell
npm run test:live -- --provider=openai-api --model=gpt-5.4-mini --confirm-live
```

For a previously configured existing RunPod Serverless vLLM endpoint, explicitly pass that provider and its exact model slug. Checking the model list can wake billable workers; worker startup, inference and idle time can be billed even if a test is cancelled. No endpoint or Pod is created or stopped.

```powershell
npm run test:live -- --provider=runpod-api --model=<existing-model> --confirm-live
```

The runner caps allowed generation calls at 13 and model-list checks at 4, with no automatic paid fallback. These are **request limits, not a monetary guarantee**. The provider bills its own prices; check account credit and model pricing before execution. Use an inexpensive supported model and an already-existing scale-to-zero RunPod endpoint where applicable. A missing, expired or unconfigured key or model blocks the run rather than substituting a simulated response.

## Coverage and isolation

- Talk Bar, Learning Goals, Key Points, Important Terms, complete readable-text Summary, Flashcards, Quiz, Study Roadmaps, Review, Progress: actual cloud inference through the selected existing provider, no simulated output. Checks the real successful HTTP result, validated UI draft and relevant factual terms where applicable.
- Search selected PDFs: real local embeddings and PDF extraction (requires an available local embedding model; reports failure otherwise).
- Split PDF: real PDF creation, upload, split and downloaded page count.
- Writer & Translator: separate optional application, not a StudyApp direct-cloud tool; explicitly NOT RUN by this suite. It needs a separate live functional test.
- New non-persistent Chromium context prevents access to the user's existing browser Library and history. Review/Progress use synthetic test-only card/session inputs; these are not fake inference responses.
- Only allowlisted local requests are forwarded unchanged. Reject unrelated provider operations, key saves or removal, chat history writes, stop/update/cleanup actions and external browser requests. No secret is read or logged.
- No save by default. Some tools prepare empty output directories automatically. To also exercise real saves, explicitly add `--save-test-output`. This creates uniquely identifiable synthetic test outputs in StudyApp's normal Documents folders and a fresh test browser's database; the script never deletes user files or removes existing records. Disk write HTTP success is checked separately.
- A per-tool PASS/FAIL/NOT RUN and actual call statuses are written to `test-results/live-tools/<timestamp>.json`. A failed or not-run required check exits nonzero; Writer is separately noted. No screenshot, trace or credential material is recorded. Any real failure must be investigated, not replaced with synthetic replies.

The test runner lives in the private source repository, not the public runtime. CI performs a syntax, inventory and consent-gate check only, with no cloud calls. The BETA label is not removed automatically: confirm actual output quality and functionality for the corresponding provider and tool before changing its maturity.
