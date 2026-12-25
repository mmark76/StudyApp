export type DesktopPlatform = "windows" | "linux" | "macos" | "unsupported";

export interface ChatGptPlanConnectionStatus {
  connected: boolean;
  connectionState: "connected" | "disconnected" | "unreadable";
  planUsageAuthorized: boolean;
  preparationRequired?: boolean;
  approvalState?: "idle" | "pending" | "cancelled" | "expired" | "failed";
  scope: "current-windows-user" | "current-desktop-user";
  desktopPlatform?: DesktopPlatform;
  chatGptSupported?: boolean;
  connectionId?: string | null;
  revocationUnconfirmed?: boolean;
  message?: string;
}

export interface ChatGptPlanModel {
  slug: string;
  displayName: string;
}

export interface ChatGptPlanAnswer {
  answer: string;
}

export interface ApprovedStudyPassage {
  sourceId: string;
  documentTitle: string;
  page: number;
  text: string;
}

export interface CompleteSummaryPart extends ApprovedStudyPassage {
  section: string;
  citation: string;
}

export class LocalCompanionError extends Error {
  setupRequired: boolean;
  code?: string;

  constructor(message: string, setupRequired = false, code?: string) {
    super(message);
    this.name = "LocalCompanionError";
    this.setupRequired = setupRequired;
    this.code = code;
  }
}

/** Fixed messages only; never render upstream-provided diagnostics. */
export function structuredChatGptError(
  error: unknown,
  text: (english: string, greek: string) => string,
): string | undefined {
  if (!(error instanceof LocalCompanionError)) return undefined;
  switch (error.code) {
    case "model_unavailable":
      return text("This ChatGPT model isn't available. Choose another model and try again.",
        "Αυτό το μοντέλο ChatGPT δεν είναι διαθέσιμο. Επίλεξε άλλο μοντέλο και δοκίμασε ξανά.");
    case "provider_request_invalid":
      return text("ChatGPT did not accept the request format for this tool. Try another model.",
        "Το ChatGPT δεν δέχτηκε τη μορφή αιτήματος αυτού του εργαλείου. Δοκίμασε άλλο μοντέλο.");
    case "provider_transport":
      return text("ChatGPT couldn't be reached or is temporarily unavailable. Try again later.",
        "Η επικοινωνία με το ChatGPT απέτυχε ή η υπηρεσία δεν είναι προσωρινά διαθέσιμη. Δοκίμασε αργότερα.");
    case "provider_response_invalid":
      return text("ChatGPT didn't return a complete usable response. Try again.",
        "Το ChatGPT δεν επέστρεψε πλήρη, αξιοποιήσιμη απάντηση. Δοκίμασε ξανά.");
    default:
      return undefined;
  }
}

const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost"]);
const TEST_LOCAL_PORTS = new Set(["4173", "8876"]);

export function isStudyAppLocalEdition(
  locationValue?: Pick<Location, "hostname" | "port" | "protocol">,
): boolean {
  const currentLocation = locationValue ?? (
    typeof window === "undefined" ? undefined : window.location
  );
  return Boolean(
    currentLocation &&
    currentLocation.protocol === "http:" &&
    LOCAL_HOSTS.has(currentLocation.hostname) &&
    (currentLocation.port === "8767" ||
      (import.meta.env.MODE === "e2e" && currentLocation.hostname === "127.0.0.1" &&
        TEST_LOCAL_PORTS.has(currentLocation.port))),
  );
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  headers.set("Content-Type", "application/json");
  const response = await fetch(path, {
    ...init,
    cache: "no-store",
    headers,
  });
  const payload: unknown = await response.json();
  if (!response.ok || !payload || typeof payload !== "object") {
    const responseBody = payload as Record<string, unknown> | null;
    const error = responseBody && "error" in responseBody
      ? responseBody.error
      : "The local ChatGPT connection could not be completed.";
    const setupRequired = responseBody?.setupRequired === true;
    const code = typeof responseBody?.code === "string" ? responseBody.code : undefined;
    throw new LocalCompanionError(
      typeof error === "string" ? error : "The local ChatGPT connection could not be completed.",
      setupRequired,
      code,
    );
  }
  return payload as T;
}

export async function getChatGptPlanConnection(): Promise<ChatGptPlanConnectionStatus> {
  const status = await request<ChatGptPlanConnectionStatus>("/api/chatgpt-plan/connection", {
    signal: AbortSignal.timeout(5000),
  });
  if (typeof status.connected !== "boolean" || typeof status.planUsageAuthorized !== "boolean"
    || !["connected", "disconnected", "unreadable"].includes(status.connectionState)) {
    throw new Error("Invalid local connection status.");
  }
  return status;
}

// The loopback status is authoritative; old Windows companions identify
// themselves through the current-windows-user scope. Never infer Windows from
// browser user-agent or from the absence of platform information.
export function reportedDesktopPlatform(status?: ChatGptPlanConnectionStatus | null): DesktopPlatform | undefined {
  if (status?.desktopPlatform && ["windows", "linux", "macos", "unsupported"].includes(status.desktopPlatform)) return status.desktopPlatform;
  return status?.scope === "current-windows-user" ? "windows" : undefined;
}

export async function getChatGptPlanModels(): Promise<ChatGptPlanModel[]> {
  const payload = await request<unknown>("/api/chatgpt-plan/models");
  if (!payload || typeof payload !== "object" || !("models" in payload) || !Array.isArray(payload.models)
    || !payload.models.every((model: unknown) => model && typeof model === "object"
      && "slug" in model && typeof model.slug === "string" && model.slug.length > 0
      && "displayName" in model && typeof model.displayName === "string" && model.displayName.length > 0)) {
    throw new LocalCompanionError("The local ChatGPT model list is invalid.");
  }
  return payload.models as ChatGptPlanModel[];
}

export function startChatGptPlanConnection(): Promise<ChatGptPlanConnectionStatus> {
  return request("/api/chatgpt-plan/connection", {
    method: "POST",
    body: JSON.stringify({ confirmConnection: true }),
  });
}

export function prepareChatGptPlanConnection(): Promise<{ state: "SETUP_STARTED" | "READY" }> {
  return request("/api/chatgpt-plan/setup", {
    method: "POST",
    body: JSON.stringify({ confirmSetup: true }),
  });
}

export function removeChatGptPlanConnection(): Promise<ChatGptPlanConnectionStatus> {
  return request("/api/chatgpt-plan/connection", {
    method: "DELETE",
    body: JSON.stringify({ confirmRemoval: true }),
  });
}

export type TalkContextTurn = { question: string; answer: string };
export type ApprovedTalkContext = { turns: TalkContextTurn[]; connectionId: string };

export function askChatGptPlan(question: string, model?: string, signal?: AbortSignal, context?: ApprovedTalkContext): Promise<ChatGptPlanAnswer> {
  return request("/api/chatgpt-plan/ask", {
    method: "POST", signal,
    body: JSON.stringify({ confirmExternalRequest: true, question, ...(model ? { model } : {}),
      ...(context?.turns.length ? { conversationHistory: context.turns,
        confirmConversationHistory: true, connectionId: context.connectionId } : {}) }),
  });
}

export type LocalRunner = "ollama" | "lm-studio";
export function generateChatGptPlanKeyPoints(
  passages: readonly LocalPdfExcerpt[], language: "en" | "el", model: string, signal: AbortSignal,
  directApi: DirectApiProvider | false = false,
): Promise<ChatGptPlanAnswer> {
  if (directApi) return directApiRequest(directApi, "create-key-points", { confirmExternalRequest: true, passages, language, model }, signal);
  return request("/api/chatgpt-plan/create-key-points", {
    method: "POST", signal,
    body: JSON.stringify({ confirmExternalRequest: true, passages, language, model }),
  });
}

export type LocalDocumentFormat = "docx" | "pptx" | "txt" | "markdown";
export type LocalPdfExcerpt = { title: string; page: number; text: string; format?: LocalDocumentFormat };
export type LocalStudySource = (LocalPdfExcerpt & { type: "pdf" })
  | { type: "document"; title: string; part: number; format: LocalDocumentFormat; text: string }
  | { type: "web"; title: string; url: string; text: string };
export interface LocalStudyQuestion {
  model: string;
  message: string;
  agent: boolean;
  passages: LocalPdfExcerpt[];
  pdfOverview?: "complete" | "sampled";
  selectedPdfs?: string[];
  webQuery?: string;
  webProvider?: WebSearchProvider;
  confirmWeb?: true;
  conversationHistory?: TalkContextTurn[];
}

function localPost(path: string, body: object, signal?: AbortSignal) {
  if (!isStudyAppLocalEdition()) throw new LocalCompanionError("Open StudyApp Local to use a local model.");
  return request<Record<string, unknown>>(path, { method: "POST", body: JSON.stringify(body), signal });
}

export function generateChatGptPlanGoals(
  passages: readonly LocalPdfExcerpt[], language: "en" | "el", model: string, signal: AbortSignal,
  directApi: DirectApiProvider | false = false,
): Promise<ChatGptPlanAnswer> {
  if (directApi) return directApiRequest(directApi, "create-learning-goals", { confirmExternalRequest: true, passages, language, model }, signal);
  return request("/api/chatgpt-plan/create-learning-goals", {
    method: "POST", signal,
    body: JSON.stringify({ confirmExternalRequest: true, passages, language, model }),
  });
}

export async function configureStudyAppStart() {
  const result = await localPost("/api/local-start/configure", { confirmed: true }, AbortSignal.timeout(5000));
  if (result.requested !== true) throw new LocalCompanionError("Could not open Start configuration. Run Configure StudyApp Start.bat.");
}

export async function stopStudyAppLocal() {
  const result = await localPost("/api/local-session", { state: "stop-server" }, AbortSignal.timeout(5000));
  if (result.ok !== true) throw new LocalCompanionError("The stop could not be confirmed.");
}

export function requestChatGptPlanStudySuggestions(
  snapshot: import("../../features/progress/progressAiSuggestions").ProgressSnapshot,
  language: "en" | "el",
  signal: AbortSignal,
): Promise<ChatGptPlanAnswer> {
  return request("/api/chatgpt-plan/progress-suggestions", {
    method: "POST", signal,
    body: JSON.stringify({ confirmExternalRequest: true, snapshot, language }),
  });
}

export type WebSearchProvider = "ollama" | "tavily" | "exa" | "brave";
export const webSearchProviders: readonly WebSearchProvider[] = ["ollama", "tavily", "exa", "brave"];
export const webSearchProviderNames: Record<WebSearchProvider, string> = { ollama: "Ollama", tavily: "Tavily", exa: "Exa", brave: "Brave" };

export interface OllamaWebKeyStatus {
  configured: boolean;
  stored: boolean;
  environment: boolean;
  canStore: boolean;
}

export const MAX_OLLAMA_WEB_KEY_LENGTH = 4096;

async function webKeyRequest(
  provider: WebSearchProvider,
  action: "status" | "save" | "remove",
  body: object,
  signal?: AbortSignal,
): Promise<OllamaWebKeyStatus> {
  if (!isStudyAppLocalEdition() || !webSearchProviders.includes(provider)) throw new LocalCompanionError("Open StudyApp Local and choose a web-search provider.");
  // A credential-bearing request must never follow a redirect, and no
  // response-provided text is surfaced by this dedicated local endpoint.
  const response = await fetch("/api/local-model/" + provider + "/web-key/" + action, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
    credentials: "omit",
    mode: "same-origin",
    redirect: "error",
    referrerPolicy: "no-referrer",
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(10000)]) : AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new LocalCompanionError("Local key setup unavailable.");
  const value: unknown = await response.json();
  if (!value || typeof value !== "object") throw new LocalCompanionError("Invalid local key status.");
  const { configured, stored, environment, canStore } = value as Record<string, unknown>;
  if (typeof configured !== "boolean" || typeof stored !== "boolean" ||
      typeof environment !== "boolean" || typeof canStore !== "boolean") {
    throw new LocalCompanionError("Invalid local key status.");
  }
  return { configured, stored, environment, canStore };
}

export const WEB_SEARCH_CHECK_QUERY = "What is the capital of France?";
const webSearchCheckReasons = ["key-required", "auth", "payment", "limit", "timeout", "network", "invalid", "rejected", "unavailable"] as const;
export type WebSearchCheckResult = { verified: true } | { verified: false; reason: typeof webSearchCheckReasons[number]; httpStatus?: number };

export async function checkWebSearchConnection(provider: WebSearchProvider, signal: AbortSignal): Promise<WebSearchCheckResult> {
  if (!isStudyAppLocalEdition() || !webSearchProviders.includes(provider)) throw new LocalCompanionError("Open StudyApp Local and choose a web-search provider.");
  const response = await fetch("/api/local-model/" + provider + "/web-key/check", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ confirmed: true }),
    cache: "no-store", credentials: "omit", mode: "same-origin", redirect: "error", referrerPolicy: "no-referrer",
    signal: AbortSignal.any([signal, AbortSignal.timeout(30_000)]),
  });
  if (!response.ok) throw new LocalCompanionError("Web search connection check unavailable.");
  const value: unknown = await response.json();
  if (value && typeof value === "object") {
    const { verified, reason, httpStatus } = value as Record<string, unknown>;
    if (verified === true) return { verified: true };
    if (verified === false && typeof reason === "string" && webSearchCheckReasons.includes(reason as typeof webSearchCheckReasons[number])) {
      return { verified: false, reason: reason as typeof webSearchCheckReasons[number],
        ...(typeof httpStatus === "number" && Number.isInteger(httpStatus) && httpStatus >= 100 && httpStatus <= 599 ? { httpStatus } : {}) };
    }
  }
  throw new LocalCompanionError("Invalid web search connection check.");
}

export function getWebKeyStatus(provider: WebSearchProvider, signal?: AbortSignal) {
  return webKeyRequest(provider, "status", {}, signal);
}

export function saveWebKey(provider: WebSearchProvider, key: string) {
  return webKeyRequest(provider, "save", { key });
}

export function removeWebKey(provider: WebSearchProvider) {
  return webKeyRequest(provider, "remove", {});
}

// Keep the original API for any existing caller.
export const getOllamaWebKeyStatus = (signal?: AbortSignal) => getWebKeyStatus("ollama", signal);
export const saveOllamaWebKey = (key: string) => saveWebKey("ollama", key);
export const removeOllamaWebKey = () => removeWebKey("ollama");

export async function getLocalModels(runner: LocalRunner, signal?: AbortSignal) {
  const result = await localPost(`/api/local-model/${runner}/models`, {}, signal);
  if (!Array.isArray(result.models) || !result.models.every((model: unknown) => typeof model === "string")) {
    throw new LocalCompanionError("Invalid local model list.");
  }
  return { models: result.models as string[], webReady: result.webReady === true };
}

export function generateChatGptPlanRoadmap(
  passages: readonly LocalPdfExcerpt[], language: "en" | "el", model: string, signal: AbortSignal,
  directApi: DirectApiProvider | false = false,
): Promise<ChatGptPlanAnswer> {
  if (directApi) return directApiRequest(directApi, "create-study-roadmap", { confirmExternalRequest: true, passages, language, model }, signal);
  return request("/api/chatgpt-plan/create-study-roadmap", {
    method: "POST", signal,
    body: JSON.stringify({ confirmExternalRequest: true, passages, language, model }),
  });
}

export async function getLocalPdfEmbeddings(runner: LocalRunner | "pdf-search", input: string[], model: string | undefined, signal: AbortSignal) {
  const endpoint = runner === "pdf-search" ? "/api/local-pdf-search/embeddings" : `/api/local-model/${runner}/embeddings`;
  const result = await localPost(endpoint, { input, model }, signal);
  const vectors: unknown = result.vectors;
  if (!Array.isArray(vectors) || vectors.length !== input.length ||
    !vectors.every((vector: unknown) => Array.isArray(vector) && vector.length > 0 &&
      vector.length <= 4096 && vector.every((value: unknown) => typeof value === "number" && Number.isFinite(value)))) {
    throw new LocalCompanionError("The provider returned invalid PDF vectors.");
  }
  return { model: typeof result.model === "string" ? result.model : undefined, vectors: vectors as number[][] };
}

function isStudySource(value: unknown): value is LocalStudySource {
  if (!value || typeof value !== "object" || !("title" in value) || typeof value.title !== "string" ||
    !("text" in value) || typeof value.text !== "string" || !("type" in value)) return false;
  return value.type === "pdf"
    ? "page" in value && typeof value.page === "number" && Number.isInteger(value.page) && value.page > 0
    : value.type === "document"
      ? "part" in value && typeof value.part === "number" && Number.isInteger(value.part) && value.part > 0
        && "format" in value && typeof value.format === "string" && ["docx", "pptx", "txt", "markdown"].includes(value.format)
      : value.type === "web" && "url" in value && typeof value.url === "string";
}

export async function askLocalModel(runner: LocalRunner, body: LocalStudyQuestion, signal: AbortSignal) {
  const direct = runner === "lm-studio" && !body.agent && !body.passages.length && !body.webQuery && !body.selectedPdfs;
  const endpoint = `/api/local-model/${runner}/${runner === "ollama" || direct ? "ask" : "study"}`;
  // The companion gives local inference 15 minutes. Allow a little extra
  // for request setup and for its timeout message to reach the browser.
  const deadline = AbortSignal.timeout(920_000);
  let result: Awaited<ReturnType<typeof localPost>>;
  try {
    result = await localPost(endpoint, direct ? { model: body.model, message: body.message,
      ...(body.conversationHistory?.length ? { conversationHistory: body.conversationHistory } : {}) } : body,
      AbortSignal.any([signal, deadline]));
  } catch (failure) {
    if (deadline.aborted && !signal.aborted) {
      throw new LocalCompanionError("The local model did not respond within the allotted 15 minutes. Try a faster model or a shorter question.");
    }
    throw failure;
  }
  if (typeof result.answer !== "string" || !result.answer.trim()) throw new LocalCompanionError("The model returned no answer.");
  return { answer: result.answer, sources: Array.isArray(result.sources) ? result.sources.filter(isStudySource) : [] };
}

export interface LocalSummaryPart {
  text: string;
  sourceIds: number[];
  location?: string;
}

export interface LocalSummaryRequest {
  phase: "extract" | "combine";
  parts: LocalSummaryPart[];
  final: boolean;
}

export async function summarizeOllamaDocumentParts(
  body: LocalSummaryRequest & { model: string; language: "en" | "el" }, signal: AbortSignal, runner: LocalRunner = "ollama",
) {
  // One bounded inference receives a fresh deadline; there is no 15-minute
  // deadline for the entire multi-batch document.
  const result = await localPost(`/api/local-model/${runner}/summarize-parts`, body,
    AbortSignal.any([signal, AbortSignal.timeout(920_000)]));
  if (typeof result.answer !== "string" || !result.answer.trim()) {
    throw new LocalCompanionError("The model returned no local summary.", false, "sampled-summary-incomplete");
  }
  return result.answer;
}

export async function askOllamaSampledSummary(
  body: Pick<LocalStudyQuestion, "model" | "message" | "passages">, signal: AbortSignal,
) {
  // Allow the companion to report its 15-minute inference timeout after setup.
  const deadline = AbortSignal.timeout(920_000);
  const result = await localPost("/api/local-model/ollama/ask",
    { ...body, agent: false, pdfOverview: "sampled", task: "sampled-summary" },
    AbortSignal.any([signal, deadline]));
  if (typeof result.answer !== "string" || !result.answer.trim()) {
    throw new LocalCompanionError("The model returned no sampled summary.", false, "sampled-summary-format");
  }
  return result.answer;
}

export function generateChatGptPlanFlashcards(
  passages: readonly LocalPdfExcerpt[], language: "en" | "el", model: string | undefined, signal: AbortSignal,
  directApi: DirectApiProvider | false = false,
): Promise<ChatGptPlanAnswer> {
  if (directApi) return directApiRequest(directApi, "create-flashcards", { confirmExternalRequest: true, passages, language, model }, signal);
  return request("/api/chatgpt-plan/create-flashcards", {
    method: "POST", signal,
    body: JSON.stringify({ confirmExternalRequest: true, passages, language, ...(model ? { model } : {}) }),
  });
}

export function askChatGptPlanWithPdfPassages(
  question: string,
  passages: readonly ApprovedStudyPassage[],
  model?: string,
): Promise<ChatGptPlanAnswer> {
  return request("/api/chatgpt-plan/ask-with-sources", {
    method: "POST",
    body: JSON.stringify({
      confirmExternalRequest: true,
      question,
      ...(model ? { model } : {}),
      passages: passages.map(({ sourceId, documentTitle, page, text }) => ({ sourceId, documentTitle, page, text })),
    }),
  });
}

export function summarizeChatGptPdf(
  filename: string, pdfBase64: string, pages: number, language: "en" | "el",
  model: string, connectionId: string, signal: AbortSignal,
): Promise<ChatGptPlanAnswer> {
  return request("/api/chatgpt-plan/summarize-pdf", {
    method: "POST", signal,
    body: JSON.stringify({ confirmExternalRequest: true, filename, pdfBase64, pages, language, model, connectionId }),
  });
}

export function summarizeCompleteDocumentParts(
  phase: "extract" | "combine",
  parts: readonly CompleteSummaryPart[],
  model: string,
  signal?: AbortSignal,
  directApi: DirectApiProvider | false = false,
): Promise<ChatGptPlanAnswer> {
  if (directApi) return directApiRequest(directApi, "summarize-parts", { confirmExternalRequest: true, phase, parts, model }, signal);
  return request("/api/chatgpt-plan/summarize-parts", {
    method: "POST",
    signal,
    body: JSON.stringify({ confirmExternalRequest: true, phase, parts, model }),
  });
}

export function generateChatGptPlanQuiz(
  passages: readonly LocalPdfExcerpt[], language: "en" | "el", model: string, signal: AbortSignal,
  directApi: DirectApiProvider | false = false,
): Promise<ChatGptPlanAnswer> {
  if (directApi) return directApiRequest(directApi, "create-quiz", { confirmExternalRequest: true, passages, language, model }, signal);
  return request("/api/chatgpt-plan/create-quiz", {
    method: "POST", signal,
    body: JSON.stringify({ confirmExternalRequest: true, passages, language, model }),
  });
}

export function generateChatGptPlanImportantTerms(
  passages: readonly LocalPdfExcerpt[], language: "en" | "el", model: string, signal: AbortSignal,
  directApi: DirectApiProvider | false = false,
): Promise<ChatGptPlanAnswer> {
  if (directApi) return directApiRequest(directApi, "create-important-terms", { confirmExternalRequest: true, passages, language, model }, signal);
  return request("/api/chatgpt-plan/create-important-terms", {
    method: "POST", signal,
    body: JSON.stringify({ confirmExternalRequest: true, passages, language, model }),
  });
}

export const WRITER_FOLDER_KEY = "studyapp-writer-folder";

export function openWriterFromFolder(folder: string): Promise<{ state: "START_REQUESTED" }> {
  return request("/api/writer/open", {
    method: "POST",
    body: JSON.stringify({ folder, confirmed: true }),
  });
}

export function explainChatGptPlanReviewCard(
  card: { question: string; answer: string }, language: "en" | "el", model: string, signal: AbortSignal,
): Promise<ChatGptPlanAnswer> {
  return request("/api/chatgpt-plan/explain-review-card", {
    method: "POST", signal,
    body: JSON.stringify({ confirmExternalRequest: true, card, language, model }),
  });
}

export function checkWriterFolder(folder: string, signal?: AbortSignal): Promise<{ valid: true; folder?: string }> {
  return request("/api/writer/check-folder", {
    method: "POST", signal, body: JSON.stringify({ folder }),
  });
}

export async function findDefaultWriterFolder(): Promise<string | null> {
  const result = await request<{ folder: string | null }>("/api/writer/find-default", {
    method: "POST", signal: AbortSignal.timeout(10_000), body: JSON.stringify({}),
  });
  if (result.folder === null) return null;
  if (typeof result.folder !== "string" || !result.folder.trim()) throw new Error("Invalid Writer folder response.");
  return result.folder;
}

export type WriterCatalogRelease = { supported: true; tag: string; digest: string };
export async function checkWriterRelease(): Promise<WriterCatalogRelease | null> {
  const result = await request<Record<string, unknown>>("/api/writer/catalog", {
    method: "POST", signal: AbortSignal.timeout(140_000), body: JSON.stringify({ confirmed: true }),
  });
  if (result?.supported !== true || result.tag === null) return null;
  if (typeof result.tag !== "string" || !/^v(?:0|[1-9]\d{0,8})\.(?:0|[1-9]\d{0,8})\.(?:0|[1-9]\d{0,8})(?:-alpha\.(?:0|[1-9]\d{0,8}))?$/.test(result.tag)
    || typeof result.digest !== "string" || !/^[a-f0-9]{64}$/.test(result.digest)) throw new Error("Unverified Writer release");
  return { supported: true, tag: result.tag, digest: result.digest };
}
export function installWriterRelease(release: WriterCatalogRelease): Promise<{ state: "SETUP_REQUESTED" }> {
  return request("/api/writer/install", {
    method: "POST", signal: AbortSignal.timeout(400_000),
    body: JSON.stringify({ tag: release.tag, digest: release.digest, confirmed: true }),
  });
}

export type ChatHistoryProvider = LocalRunner | "chatgpt";
export interface ChatHistorySettings {
  enabled: boolean;
  baseFolder: string;
  folder: string;
  generation: string;
}
export interface SavedChatPair { id: string; question: string; answer: string }
export interface SavedChatHistory { generation: string; turns: SavedChatPair[] }
const historyIdPattern = /^[a-f0-9]{32}$/;
export const CHAT_HISTORY_SETTINGS_EVENT = "studyapp.chat-history.changed.v1";

function chatHistoryRequest<T>(action: string, body: Record<string, unknown> = {}, signal?: AbortSignal): Promise<T> {
  return request("/api/chat-history/" + action, {
    method: "POST", signal: signal ?? AbortSignal.timeout(10_000), body: JSON.stringify(body),
  });
}

function validateHistorySettings(value: ChatHistorySettings): ChatHistorySettings {
  if (typeof value.enabled !== "boolean" || typeof value.baseFolder !== "string" || typeof value.folder !== "string"
    || typeof value.generation !== "string" || !historyIdPattern.test(value.generation)) throw new Error("Invalid local history settings.");
  return value;
}

export async function getChatHistorySettings(signal?: AbortSignal): Promise<ChatHistorySettings> {
  return validateHistorySettings(await chatHistoryRequest<ChatHistorySettings>("status", {}, signal));
}
export async function configureChatHistory(enabled: boolean, baseFolder: string): Promise<ChatHistorySettings> {
  return validateHistorySettings(await chatHistoryRequest<ChatHistorySettings>("configure", { enabled, baseFolder, confirmed: true }));
}
export async function clearChatHistory(): Promise<ChatHistorySettings> {
  return validateHistorySettings(await chatHistoryRequest<ChatHistorySettings>("clear", { confirmed: true }));
}
export function openChatHistoryFolder(): Promise<{ opened: true }> {
  return chatHistoryRequest("open-folder", { confirmed: true });
}
export async function readChatHistory(provider: ChatHistoryProvider, connectionId?: string | null, signal?: AbortSignal): Promise<SavedChatHistory> {
  const value = await chatHistoryRequest<SavedChatHistory>("read", { provider, connectionId: provider === "chatgpt" ? connectionId : null }, signal);
  if (!historyIdPattern.test(value.generation) || !Array.isArray(value.turns) || value.turns.length > 200 ||
    value.turns.some((turn) => !turn || !historyIdPattern.test(turn.id) || typeof turn.question !== "string" || typeof turn.answer !== "string"
      || !turn.question.trim() || !turn.answer.trim() || turn.question.length > 24_000 || turn.answer.length > 120_000)) throw new Error("Invalid local history.");
  return value;
}
export function appendChatHistory(provider: ChatHistoryProvider, connectionId: string | null | undefined, pair: SavedChatPair, generation: string): Promise<{ saved: boolean }> {
  return chatHistoryRequest("append", { provider, connectionId: provider === "chatgpt" ? connectionId : null, generation, ...pair });
}

export type ManagedOllamaState =
  | { state: "off" | "external" | "external-ready" | "unavailable" }
  | { state: "starting" | "ready"; runId: string };

export async function managedOllamaAction(action: "status" | "start" | "stop", runId?: string): Promise<ManagedOllamaState> {
  const result = await localPost(`/api/local-model/ollama/runner/${action}`,
    action === "stop" ? { runId, confirmStop: true } : {}, AbortSignal.timeout(10_000));
  const { state, runId: id } = result;
  if (state === "off" || state === "external" || state === "external-ready" || state === "unavailable") return { state };
  if ((state === "starting" || state === "ready") && typeof id === "string" && /^[a-f0-9]{32}$/u.test(id)) {
    return { state, runId: id };
  }
  throw new LocalCompanionError("Invalid StudyApp Ollama state.");
}


export type OllamaPullState = { state: "idle" } | {
  state: "running" | "cancelling" | "completed" | "cancelled" | "failed";
  runId: string; model: string; phase: "preparing" | "downloading" | "verifying" | "finalizing" | "finished";
  completed: number | null; total: number | null;
};

export async function ollamaPullAction(action: "status" | "start" | "cancel", modelOrId?: string): Promise<OllamaPullState> {
  const result = await localPost(`/api/local-model/ollama/pull/${action}`, action === "start"
    ? { model: modelOrId, confirmed: true } : action === "cancel" ? { runId: modelOrId } : {}, AbortSignal.timeout(10_000));
  if (result.state === "idle") return { state: "idle" };
  const states = ["running", "cancelling", "completed", "cancelled", "failed"] as const;
  const phases = ["preparing", "downloading", "verifying", "finalizing", "finished"] as const;
  if (!states.includes(result.state as typeof states[number]) || !phases.includes(result.phase as typeof phases[number])
      || typeof result.runId !== "string" || !/^[a-f0-9]{32}$/u.test(result.runId) || typeof result.model !== "string") {
    throw new LocalCompanionError("Invalid Ollama model download status.");
  }
  const bytes = typeof result.completed === "number" && typeof result.total === "number" &&
    Number.isSafeInteger(result.completed) && Number.isSafeInteger(result.total) &&
    result.completed >= 0 && result.total > 0 && result.completed <= result.total;
  return { state: result.state as typeof states[number], phase: result.phase as typeof phases[number],
    runId: result.runId, model: result.model, completed: bytes ? result.completed as number : null,
    total: bytes ? result.total as number : null };
}

// This route is specific to local Talk Bar turns. Dedicated study tools and
// ChatGPT continue using their existing complete-response routes.
export async function streamLocalTalk(
  runner: LocalRunner, body: LocalStudyQuestion, onText: (delta: string) => void, signal: AbortSignal,
): Promise<{ answer: string; sources: LocalStudySource[] }> {
  if (!isStudyAppLocalEdition()) throw new LocalCompanionError("Open StudyApp Local to use a local model.");
  const runId = crypto.randomUUID().replace(/-/g, "");
  const deadline = AbortSignal.timeout(920_000);
  const combined = AbortSignal.any([signal, deadline]);
  const cancel = () => {
    void localPost("/api/local-model/stream/cancel", { runId }, AbortSignal.timeout(5000)).catch(() => {});
  };
  combined.addEventListener("abort", cancel, { once: true });
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  let streamStarted = false;
  let completed: { answer: string; sources: LocalStudySource[] } | undefined;
  try {
    combined.throwIfAborted();
    const response = await fetch(`/api/local-model/${runner}/stream`, {
      method: "POST", cache: "no-store", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...body, runId }), signal: combined,
    });
    if (!response.ok || !response.body || !response.headers.get("Content-Type")?.includes("application/x-ndjson")) {
      throw new LocalCompanionError("The local streaming request could not be started.");
    }
    reader = response.body.getReader();
    const decoder = new TextDecoder("utf-8", { fatal: true });
    let buffer = "", partial = "", started = false, total = 0;
    while (!completed) {
      const chunk = await reader.read();
      combined.throwIfAborted();
      if (chunk.done) throw new LocalCompanionError("The local model disconnected before completing its answer.");
      total += chunk.value.byteLength;
      if (total > 2_000_000) throw new LocalCompanionError("The local streaming response was too large.");
      try { buffer += decoder.decode(chunk.value, { stream: true }); }
      catch { throw new LocalCompanionError("The local server sent invalid text. Restart StudyApp Local and try again."); }
      let newline: number;
      while ((newline = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, newline);
        buffer = buffer.slice(newline + 1);
        if (!line || line.length > 128_000 || completed) throw new LocalCompanionError("Invalid local streaming event.");
        let event: unknown;
        try { event = JSON.parse(line); }
        catch { throw new LocalCompanionError("The local server sent invalid streaming data. Restart StudyApp Local and try again."); }
        if (!event || typeof event !== "object" || !("type" in event)) throw new LocalCompanionError("Invalid local streaming event.");
        if (event.type === "start" && !started) { started = true; streamStarted = true; }
        else if (!started) throw new LocalCompanionError("The local stream was not started.");
        else if (event.type === "heartbeat") continue;
        else if (event.type === "text" && "text" in event && typeof event.text === "string" && event.text) {
          partial += event.text;
          if (partial.length > 12_000) throw new LocalCompanionError("The local answer exceeded its size limit.");
          onText(event.text);
        } else if (event.type === "complete" && "answer" in event && typeof event.answer === "string"
          && event.answer.trim() && event.answer === partial.trim() && "sources" in event
          && Array.isArray(event.sources) && event.sources.every(isStudySource)) {
          completed = { answer: event.answer, sources: event.sources };
        } else if (event.type === "error" && "message" in event && typeof event.message === "string" && event.message.length <= 512) {
          throw new LocalCompanionError(event.message);
        } else throw new LocalCompanionError("Invalid local streaming event.");
      }
      if (buffer.length > 128_000 || (completed && buffer)) throw new LocalCompanionError("Invalid local streaming response.");
    }
    combined.throwIfAborted();
    return completed;
  } catch (failure) {
    if (deadline.aborted && !signal.aborted) {
      throw new LocalCompanionError("The local model did not respond within the allotted 15 minutes. Try a faster model or a shorter question.");
    }
    if (failure instanceof LocalCompanionError || signal.aborted) throw failure;
    throw new LocalCompanionError(streamStarted
      ? "Connection to StudyApp Local was interrupted. Check Local Server in Connections and retry."
      : "Could not connect to StudyApp Local. Check Local Server in Connections and retry.");
  } finally {
    combined.removeEventListener("abort", cancel);
    if (!completed) cancel();
    void reader?.cancel().catch(() => {});
  }
}

// Fixed provider IDs and official setup links. No caller-supplied cloud endpoint.
export const directApiProviders = ["openai-api", "claude-api", "gemini-api", "grok-api", "deepseek-api", "qwen-api", "kimi-api", "mistral-api", "minimax-api", "glm-api", "runpod-api"] as const;
export type DirectApiProvider = typeof directApiProviders[number];
type ProviderMetadata = {
  label: string;
  company: string;
  keys: string;
  pricing: string;
  discovery: "account" | "catalog";
};
export const directApiProviderMetadata: Readonly<Record<DirectApiProvider, ProviderMetadata>> = {
  "openai-api": { label: "OpenAI API", company: "OpenAI", keys: "https://platform.openai.com/api-keys", pricing: "https://openai.com/api/pricing/", discovery: "account" },
  "claude-api": { label: "Claude API", company: "Anthropic", keys: "https://platform.claude.com/settings/keys", pricing: "https://platform.claude.com/docs/en/about-claude/pricing", discovery: "account" },
  "gemini-api": { label: "Gemini API", company: "Google", keys: "https://aistudio.google.com/apikey", pricing: "https://ai.google.dev/gemini-api/docs/pricing", discovery: "account" },
  "grok-api": { label: "Grok API", company: "xAI", keys: "https://docs.grok.com/developers/quickstart", pricing: "https://docs.grok.com/developers/models", discovery: "account" },
  "deepseek-api": { label: "DeepSeek API", company: "DeepSeek", keys: "https://platform.deepseek.com/api_keys", pricing: "https://api-docs.deepseek.com/quick_start/pricing/", discovery: "account" },
  "qwen-api": { label: "Qwen API", company: "Alibaba Cloud", keys: "https://www.alibabacloud.com/help/en/model-studio/get-api-key", pricing: "https://www.alibabacloud.com/help/en/model-studio/model-pricing", discovery: "catalog" },
  "kimi-api": { label: "Kimi API", company: "Moonshot AI", keys: "https://platform.kimi.ai/docs/get-your-api-key", pricing: "https://platform.kimi.ai/docs/pricing/chat", discovery: "catalog" },
  "mistral-api": { label: "Mistral API", company: "Mistral AI", keys: "https://docs.mistral.ai/getting-started/quickstarts/studio/activate-and-generate-api-key", pricing: "https://docs.mistral.ai/inference/pricing", discovery: "account" },
  "minimax-api": { label: "MiniMax API", company: "MiniMax", keys: "https://platform.minimax.io/docs/api-reference/text-openai-api", pricing: "https://platform.minimax.io/docs/api-reference/api-overview", discovery: "catalog" },
  "glm-api": { label: "GLM API", company: "Z.ai", keys: "https://docs.z.ai/guides/overview/quick-start", pricing: "https://docs.z.ai/guides/llm/glm-5.4", discovery: "catalog" },
  "runpod-api": { label: "RunPod API", company: "RunPod", keys: "https://docs.runpod.io/get-started/credentials", pricing: "https://docs.runpod.io/serverless/pricing", discovery: "account" },
};
export function directApiRecord<T>(factory: (provider: DirectApiProvider) => T): Record<DirectApiProvider, T> {
  return Object.fromEntries(directApiProviders.map(provider => [provider, factory(provider)])) as Record<DirectApiProvider, T>;
}
export const directApiProviderNames = directApiRecord(provider => directApiProviderMetadata[provider].label);
export function isDirectApiProvider(value: unknown): value is DirectApiProvider {
  return typeof value === "string" && directApiProviders.includes(value as DirectApiProvider);
}
export function directApiRequest<T>(provider: DirectApiProvider, action: string, body: Record<string, unknown>, signal?: AbortSignal): Promise<T> {
  if (!isStudyAppLocalEdition() || !isDirectApiProvider(provider)) throw new LocalCompanionError("Direct API access is available only in StudyApp Local.");
  return request<T>("/api/" + provider + "/" + action, { method: "POST", body: JSON.stringify(body), signal });
}
export function directApiModelPreference(provider: DirectApiProvider) { return "studyapp." + provider + ".model"; }
export function directApiDisplayName(provider: unknown): string {
  return isDirectApiProvider(provider) ? directApiProviderNames[provider] : "";
}
export function askDirectApi(provider: DirectApiProvider, question: string, model: string, signal: AbortSignal) {
  return directApiRequest<ChatGptPlanAnswer>(provider, "ask", { question, model, confirmExternalRequest: true }, signal);
}

export function openAiApiRequest<T>(action: string, body: Record<string, unknown>, signal?: AbortSignal): Promise<T> {
  if (!isStudyAppLocalEdition()) throw new LocalCompanionError("OpenAI API is available only in StudyApp Local.");
  return request<T>("/api/openai-api/" + action, { method: "POST", body: JSON.stringify(body), signal });
}

export function askOpenAiApi(question: string, model: string, signal: AbortSignal) {
  return openAiApiRequest<ChatGptPlanAnswer>("ask", { question, model, confirmExternalRequest: true }, signal);
}
