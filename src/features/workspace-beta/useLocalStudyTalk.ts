import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLanguage } from "../../i18n/LanguageContext";
import { askChatGptPlan, askDirectApi, directApiRequest, directApiProviders, directApiRecord, directApiProviderNames, isDirectApiProvider, directApiModelPreference, type DirectApiProvider, streamLocalTalk, getChatGptPlanModels, getLocalModels, LocalCompanionError,
  type ChatGptPlanModel, type LocalRunner, type LocalStudySource, type WebSearchProvider, webSearchProviders, webSearchProviderNames } from "../../infrastructure/local-companion/localCompanionClient";
import { useChatHistoryArchive } from "./useChatHistoryArchive";
import { appendChatHistory, getChatHistorySettings } from "../../infrastructure/local-companion/localCompanionClient";
import { recentTalkContext } from "./talkConversationContext";
import { nonPdfBytes } from "./studyFileLimits";
import { isLocalStudyFileName } from "./localStudyFileExtraction";
import { asksAboutAttachments, MAX_STUDY_PDF_BYTES, prepareLocalPdfStudy,
  wantsStructuredStudy, type PdfIndexRef } from "./localStudyPdfs";

export type StudyProvider = LocalRunner | "chatgpt" | DirectApiProvider;
type Stage = "read" | "index" | "web" | "answer";
type Turn = {
  question: string;
  answer: string;
  sources: LocalStudySource[];
  sampled: boolean;
  webWithoutLocalMatches?: boolean;
  skippedPages?: number;
  structured: boolean;
  contextEligible: boolean;
  connectionId?: string;
  archiveId?: string;
};

export const providerNames: Record<StudyProvider, string> = { ollama: "Ollama", chatgpt: "ChatGPT", ...directApiProviderNames, "lm-studio": "LM Studio" };

export function useLocalStudyTalk(enabled: boolean, chatReady: boolean, connectionId?: string | null, directApiSupported = false) {
  const { text } = useLanguage();
  const [selectedProvider, setProvider] = useState<StudyProvider | null>(null);
  const providerSelected = selectedProvider !== null && !(selectedProvider === "chatgpt" && !chatReady) &&
    !(isDirectApiProvider(selectedProvider) && !directApiSupported);
  // Keep the internal provider discriminant typed for existing tool props.
  // Never discover models, restore provider history or send a request until explicitly selected.
  const provider: StudyProvider = providerSelected && selectedProvider ? selectedProvider : "ollama";
  const [apiConfiguration, setApiConfiguration] = useState<Record<DirectApiProvider, boolean | null>>(() => directApiRecord(() => null));
  const [apiModelLists, setApiModelLists] = useState<Record<DirectApiProvider, ChatGptPlanModel[]>>(() => directApiRecord(() => []));
  const apiConfigured = isDirectApiProvider(provider) ? apiConfiguration[provider] : null;
  const activeApiModels = isDirectApiProvider(provider) ? apiModelLists[provider] : null;
  useEffect(() => {
    if (!enabled || !directApiSupported) {
      setApiConfiguration(directApiRecord(() => false));
      setApiModelLists(directApiRecord(() => []));
      return;
    }
    setApiConfiguration(directApiRecord(() => null));
    const controller = new AbortController();
    for (const api of directApiProviders) void directApiRequest<{ configured: boolean }>(api, "status", {}, controller.signal)
      .then(({ configured }) => {
        if (controller.signal.aborted || typeof configured !== "boolean") return;
        setApiConfiguration((current) => ({ ...current, [api]: configured }));
        // Keep legacy OpenAI preference semantics; new providers require an
        // explicit model check on each new session before becoming selectable.
        const previous = api === "openai-api" && configured ? window.localStorage.getItem(directApiModelPreference(api)) : null;
        if (previous) setApiModelLists((current) => current[api].length ? current :
          { ...current, [api]: [{ slug: previous, displayName: previous }] });
      }).catch(() => {});
    return () => controller.abort();
  }, [enabled, directApiSupported]);
  const [models, setModels] = useState<ChatGptPlanModel[]>([]);
  const [model, setModel] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [loading, setLoading] = useState(false);
  const [webProvider, setWebProvider] = useState<WebSearchProvider>(() => {
    try {
      const stored = localStorage.getItem("studyapp-web-search-provider") as WebSearchProvider | null;
      if (enabled && stored && webSearchProviders.includes(stored)) return stored;
    } catch { /* Local preference unavailable; use Ollama. */ }
    return "ollama";
  });
  const webProviderRef = useRef(webProvider);
  // Retain local key configuration when switching the Talk Bar to ChatGPT.
  // Status checks remain local; no online verification is performed.
  const [webKeyConfigured, setWebKeyConfigured] = useState<boolean | null>(null);
  // An explicit Disconnect suspends the selected search provider for this browser session; the key is retained.
  const [disconnectedWebProviders, setDisconnectedWebProviders] = useState<Partial<Record<WebSearchProvider, boolean>>>({});
  const webDisconnected = webKeyConfigured === true && disconnectedWebProviders[webProvider] === true;
  const webReady = providerSelected && provider !== "chatgpt" && !isDirectApiProvider(provider) && webKeyConfigured === true && !webDisconnected;
  const webStatusRevision = useRef(0);
  const [error, setError] = useState("");
  const [pending, setPending] = useState("");
  const [provisional, setProvisional] = useState("");
  const [stage, setStage] = useState<Stage>("answer");
  const [history, setHistory] = useState<Record<StudyProvider, Turn[]>>(() => ({ ollama: [], chatgpt: [], ...directApiRecord<Turn[]>(() => []), "lm-studio": [] }));
  const [chatContextDecision, setChatContextDecision] = useState<{ connectionId: string; allowed: boolean } | null>(null);
  const [files, setFiles] = useState<File[]>([]);
  // Dedicated Summary input: it never flows into the general ChatGPT composer.
  const [summaryFile, setSummaryFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState("");
  const [web, setWeb] = useState(false);
  const updateWebReady = useCallback((searchProvider: WebSearchProvider, configured: boolean, resetSearch = false) => {
    if (searchProvider !== webProviderRef.current) return;
    webStatusRevision.current += 1;
    setWebKeyConfigured(configured);
    if (!configured || resetSearch) {
      setWeb(false);
    }
  }, []);
  function changeWebConnection(searchProvider: WebSearchProvider, connected: boolean) {
    if (request.current || searchProvider !== webProviderRef.current) return;
    setDisconnectedWebProviders(current => ({ ...current, [searchProvider]: !connected }));
    if (!connected) setWeb(false);
  }
  function selectWebProvider(next: WebSearchProvider) {
    if (request.current || next === webProviderRef.current || !webSearchProviders.includes(next)) return;
    webProviderRef.current = next;
    webStatusRevision.current += 1;
    setWebProvider(next);
    setWebKeyConfigured(null);
    setWeb(false);
    try { localStorage.setItem("studyapp-web-search-provider", next); } catch { /* Non-secret preference only. */ }
  }
  const composer = useRef<HTMLTextAreaElement>(null);
  const request = useRef<AbortController | null>(null);
  const activeScope = useRef("");
  const cache: PdfIndexRef = useRef(null);
  const scope = providerSelected ? `${provider}:${provider === "chatgpt" ? connectionId ?? "" : ""}` : "unselected";
  activeScope.current = scope;
  const archive = useChatHistoryArchive(enabled && providerSelected && !isDirectApiProvider(provider), isDirectApiProvider(provider) ? "ollama" : provider, connectionId);
  const [resumeScope, setResumeScope] = useState("");
  const [historyNotice, setHistoryNotice] = useState("");
  const resumeKey = archive ? scope + ":" + archive.generation : "";
  const savedContextResumed = Boolean(resumeKey && resumeScope === resumeKey);
  useEffect(() => { setResumeScope(""); setHistoryNotice(""); }, [scope, archive?.generation]);

  const liveTurns = useMemo(() => !providerSelected ? [] : provider === "chatgpt"
    ? history.chatgpt.filter((turn) => turn.connectionId === (connectionId ?? undefined)) : history[provider],
  [history, provider, providerSelected, connectionId]);
  const savedTurns = useMemo<Turn[]>(() => {
    const liveIds = new Set(liveTurns.map((turn) => turn.archiveId));
    return (archive?.turns ?? []).filter((pair) => !liveIds.has(pair.id)).map((pair) => ({
      ...pair, archiveId: pair.id, sources: [], sampled: false, structured: false,
      contextEligible: true, connectionId: provider === "chatgpt" ? connectionId ?? undefined : undefined,
    }));
  }, [archive, liveTurns, provider, connectionId]);
  const visibleMessages = useMemo(() => providerSelected ? [...savedTurns, ...liveTurns] : [], [savedTurns, liveTurns, providerSelected]);
  function turnsForContext() {
    return savedContextResumed ? [...savedTurns, ...liveTurns] : liveTurns;
  }
  function changeSavedContext(allowed: boolean) {
    if (!allowed) { setResumeScope(""); return; }
    if (!resumeKey || !savedTurns.length) return;
    if (provider === "chatgpt") {
      if (!chatReady || !connectionId || !window.confirm(text(
        "Resume this saved ChatGPT conversation? Up to four recent question-and-answer pairs (6,000 characters total) may be sent to this connected ChatGPT account for replies in this session. No other providers, attachments, or study-tool results are included. You can stop this at any time.",
        "Συνέχιση της αποθηκευμένης συνομιλίας ChatGPT; Έως τέσσερα πρόσφατα ζεύγη ερώτησης και απάντησης (6.000 χαρακτήρες συνολικά) μπορεί να αποσταλούν στον συνδεδεμένο λογαριασμό ChatGPT για απαντήσεις σε αυτή τη συνεδρία. Δεν περιλαμβάνονται άλλοι πάροχοι, αρχεία ή αποτελέσματα εργαλείων μελέτης. Μπορείς να το διακόψεις οποτεδήποτε.",
      ))) return;
      setChatContextDecision({ connectionId, allowed: true });
    }
    setResumeScope(resumeKey);
  }

  function cancel() {
    request.current?.abort();
    request.current = null;
    setPending("");
    setProvisional("");
  }

  function select(next: StudyProvider | null) {
    if (next === null && !providerSelected) return;
    if (isDirectApiProvider(next) && (!directApiSupported || !apiConfiguration[next] || !apiModelLists[next].length)) return;
    if ((providerSelected && next === provider) || (next === "chatgpt" && !chatReady)) return;
    cancel();
    setError("");
    setProvider(next);
    setModels([]);
    setModel("");
    if (providerSelected || next === "chatgpt" || isDirectApiProvider(next)) {
      setFiles([]);
      setFileError("");
      cache.current = null;
    }
    setWeb(false);
  }

  useEffect(() => {
    if (!directApiSupported) setProvider(current => isDirectApiProvider(current) ? null : current);
  }, [directApiSupported]);

  useEffect(() => {
    if (!chatReady) setProvider((current) => current === "chatgpt" ? null : current);
    setHistory((previous) => ({ ...previous, chatgpt: [] }));
    setChatContextDecision(null);
  }, [chatReady, connectionId]);

  useEffect(() => {
    setPending("");
    setProvisional("");
    return () => { request.current?.abort(); request.current = null; };
  }, [scope, enabled]);

  useEffect(() => {
    setModels([]);
    setModel("");
    if (!enabled) { setWebKeyConfigured(null); setLoading(false); return; }
    if (!providerSelected) { setLoading(false); setError(""); setWeb(false); return; }
    if (isDirectApiProvider(provider)) {
      const previous = window.localStorage.getItem(directApiModelPreference(provider));
      setModels(activeApiModels ?? []);
      setModel(activeApiModels?.some((item) => item.slug === previous) ? previous ?? "" : "");
      setLoading(false);
      return;
    }
    setLoading(true);
    const revision = webStatusRevision.current;
    const controller = new AbortController();
    const result = provider === "chatgpt"
      ? getChatGptPlanModels().then((items) => ({ items, webReady: false }))
      : getLocalModels(provider, controller.signal).then(({ models, webReady }) => ({
        items: models.map((name) => ({ slug: name, displayName: name })), webReady,
      }));
    void result.then(({ items, webReady }) => {
      if (controller.signal.aborted) return;
      setModels(items);
      if (revision === webStatusRevision.current && webProviderRef.current === "ollama" && provider !== "chatgpt") {
        setWebKeyConfigured(webReady);
        if (!webReady) setWeb(false);
      }
      if (provider === "chatgpt") setModel(items[0]?.slug ?? "");
      if (!items.length) setError(text("No conversation models available.", "Δεν υπάρχουν διαθέσιμα μοντέλα συνομιλίας."));
    }).catch(() => {
      if (controller.signal.aborted) return;
      setError(provider === "ollama"
        ? text("Start Ollama for StudyApp and refresh models.", "Εκκίνησε το Ollama για το StudyApp και ανανέωσε τα μοντέλα.")
        : text(`Check that ${providerNames[provider]} is connected.`, `Έλεγξε τη σύνδεση του ${providerNames[provider]}.`));
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [enabled, provider, providerSelected, refresh, scope, text, activeApiModels]);

  function clearFiles() {
    cache.current = null;
    setFiles([]);
    setSummaryFile(null);
    setFileError("");
  }

  function chooseFiles(selected: File[]) {
    if (!selected.length) return;
    if (selected.some((file) => !isLocalStudyFileName(file.name)) ||
        nonPdfBytes(selected) > MAX_STUDY_PDF_BYTES) {
      setFileError(text("Choose readable PDF, DOCX, PPTX, TXT or MD files (non-PDF files 50 MB total).", "Επίλεξε αναγνώσιμα αρχεία PDF, DOCX, PPTX, TXT ή MD (αρχεία εκτός PDF 50 MB συνολικά)."));
      return;
    }
    cache.current = null;
    setFiles(selected);
    setSummaryFile(selected.length === 1 ? selected[0] : null);
    setFileError("");
  }

  const chatContextAllowed = Boolean(connectionId && chatContextDecision?.connectionId === connectionId && chatContextDecision.allowed);
  const chatContextAvailable = Boolean(chatReady && connectionId);
  // Default preference is on, but only explicit approval can authorize sending history.
  const chatContextSelected = chatContextAvailable && (chatContextDecision?.connectionId !== connectionId || chatContextAllowed);
  function approveChatContext() {
    return window.confirm(text(
      "Use up to four recent question-and-answer pairs from this ChatGPT conversation (6,000 characters total) for replies in this session? No attachments, study-tool results or local-model conversations are included. You can turn this off at any time.",
      "Να χρησιμοποιούνται έως τέσσερα πρόσφατα ζεύγη ερώτησης και απάντησης από αυτή τη συνομιλία ChatGPT (6.000 χαρακτήρες συνολικά) για τις απαντήσεις της τρέχουσας συνεδρίας; Δεν περιλαμβάνονται αρχεία, αποτελέσματα εργαλείων μελέτης ή συνομιλίες με τοπικά μοντέλα. Μπορείς να το απενεργοποιήσεις οποιαδήποτε στιγμή.",
    ));
  }
  function changeChatContext(allowed: boolean) {
    if (!chatReady || !connectionId) return;
    const agreed = allowed && approveChatContext();
    if (!agreed) setResumeScope("");
    setChatContextDecision({ connectionId, allowed: agreed });
  }

  const sourceBlocked = !providerSelected || (isDirectApiProvider(provider) ? !apiConfigured : provider !== "chatgpt" && Boolean(fileError || (web && !webReady)));
  async function ask(question: string, onAccepted: () => void, onFailed: () => void) {
    if (!providerSelected || request.current || loading || sourceBlocked || !model || !question) return;
    if (isDirectApiProvider(provider) && !window.confirm(provider === "runpod-api" ? text(
      "Send only this message to your configured RunPod endpoint? This may wake billable workers. No files or previous messages will be sent.",
      "Να σταλεί μόνο αυτό το μήνυμα στο ρυθμισμένο RunPod endpoint σου; Μπορεί να ενεργοποιηθούν χρεώσιμοι workers. Δεν θα σταλούν αρχεία ή προηγούμενα μηνύματα.") : text(
      `Send only this message to ${providerNames[provider]}? Charges may apply. No files or previous messages will be sent.`,
      `Να σταλεί μόνο αυτό το μήνυμα στο ${providerNames[provider]}; Ενδέχεται να υπάρξει χρέωση. Δεν θα σταλούν αρχεία ή προηγούμενα μηνύματα.`))) return;
    const webQuery = !isDirectApiProvider(provider) && provider !== "chatgpt" && web ? question : undefined;
    if (webQuery && (webQuery.length > 300 || !window.confirm(text(
      `Send this exact query to ${webSearchProviderNames[webProvider]}’s online search service?\n\n${webQuery}\n\nSelected files and conversation history are not sent to the search service. The answer uses your selected local model.`,
      `Αποστολή αυτού ακριβώς του ερωτήματος στη διαδικτυακή υπηρεσία αναζήτησης ${webSearchProviderNames[webProvider]};\n\n${webQuery}\n\nΤα επιλεγμένα αρχεία και το ιστορικό συνομιλίας δεν αποστέλλονται στην υπηρεσία αναζήτησης. Η απάντηση χρησιμοποιεί το επιλεγμένο τοπικό μοντέλο.`,
    )))) return;
    const controller = new AbortController();
    request.current = controller;
    setPending(question);
    setProvisional("");
    setStage("answer");
    setError("");
    onAccepted();
    try {
      // Snapshot storage preference at send time, even while the initial archive is loading.
      // A settings change invalidates this generation on the companion.
      let generationAtSend = archive?.generation;
      if (!isDirectApiProvider(provider) && !generationAtSend && (provider === "chatgpt" || (!files.length && !web))) {
        try {
          const settings = await getChatHistorySettings(AbortSignal.any([controller.signal, AbortSignal.timeout(1000)]));
          if (settings.enabled) generationAtSend = settings.generation;
        } catch { /* Older/unavailable companions must not prevent ordinary chat. */ }
      }
      controller.signal.throwIfAborted();
      const archiveId = generationAtSend ? crypto.randomUUID().replace(/-/g, "") : undefined;
      let turn: Turn;
      if (provider === "chatgpt") {
        const previous = connectionId ? recentTalkContext(turnsForContext().filter((item) => item.connectionId === connectionId)) : [];
        let allowed = chatContextAllowed;
        if (previous.length && connectionId && chatContextDecision?.connectionId !== connectionId) {
          allowed = approveChatContext();
          setChatContextDecision({ connectionId, allowed });
        }
        const result = await askChatGptPlan(question, model, controller.signal,
          allowed && previous.length && connectionId ? { turns: previous, connectionId } : undefined);
        if (typeof result.answer !== "string" || !result.answer.trim()) throw new LocalCompanionError(
          text("ChatGPT returned no answer.", "Το ChatGPT δεν επέστρεψε απάντηση."));
        turn = { question, answer: result.answer, sources: [], sampled: false, structured: false,
          contextEligible: true, connectionId: connectionId ?? undefined };
      } else if (isDirectApiProvider(provider)) {
        const result = await askDirectApi(provider, question, model, controller.signal);
        turn = { question, answer: result.answer, sources: [], sampled: false, structured: false, contextEligible: false };
      } else {
        const selectedPdfs = !web && asksAboutAttachments(question) ? files.map((file) => file.name) : undefined;
        const pdf = selectedPdfs ? { passages: [], overview: undefined, skippedPages: 0 } : await prepareLocalPdfStudy(
          provider, files, question, controller.signal, cache, setStage,
        );
        controller.signal.throwIfAborted();
        const noLocalMatches = Boolean(files.length && !selectedPdfs && !pdf.passages.length);
        if (noLocalMatches && !webQuery) {
          throw new Error(text("No relevant text in the selected files. Try a more specific question.",
            "Δεν βρέθηκε σχετικό κείμενο στα επιλεγμένα αρχεία. Δοκίμασε πιο συγκεκριμένη ερώτηση."));
        }
        setStage(web ? "web" : "answer");
        // Source-bearing and web turns are not carried forward as ordinary chat.
        const contextEligible = !files.length && !selectedPdfs && !web;
        const previous = contextEligible ? recentTalkContext(turnsForContext()) : [];
        const batchSize = pdf.overview ? 5 : 3;
        const total = Math.max(1, Math.ceil(pdf.passages.length / batchSize), Math.ceil((selectedPdfs?.length ?? 0) / 8));
        const answers: string[] = [];
        const sources: LocalStudySource[] = [];
        for (let index = 0; index < total; index++) {
          controller.signal.throwIfAborted();
          const passages = pdf.passages.slice(index * batchSize, (index + 1) * batchSize);
          const prefix = total > 1 ? text(`Batch ${index + 1}/${total}`, `Ομάδα ${index + 1}/${total}`) + "\n" : "";
          if (prefix) setProvisional(current => current + (index ? "\n\n" : "") + prefix);
          const offset = sources.length;
          const result = await streamLocalTalk(provider, {
            model, message: question, agent: false, passages,
            pdfOverview: total > 1 && pdf.overview ? "sampled" : pdf.overview, selectedPdfs: selectedPdfs?.slice(index * 8, (index + 1) * 8),
            ...(previous.length ? { conversationHistory: previous } : {}),
            ...(webQuery && index === 0 ? { webQuery, confirmWeb: true, ...(webProvider === "ollama" ? {} : { webProvider }) } : {}),
          }, (delta) => {
            if (request.current === controller && activeScope.current === scope) {
              setProvisional((previous) => previous + delta);
              setStage("answer");
            }
          }, controller.signal);
          // Local source IDs restart at 1 for each model call. Renumber only explicit
          // bracketed source markers; the original source order and text are preserved.
          const reply = total > 1 ? result.answer.replace(/\[S(\d+)(?=,|\])/gu, (marker, id: string) => {
            const source = Number(id);
            return source >= 1 && source <= result.sources.length ? `[S${offset + source}` : marker;
          }) : result.answer;
          answers.push(prefix + reply);
          sources.push(...result.sources);
        }
        const result = { answer: answers.join("\n\n"), sources };
        turn = { question, ...result, sampled: false, skippedPages: pdf.skippedPages,
          webWithoutLocalMatches: Boolean(webQuery && noLocalMatches), structured: wantsStructuredStudy(question), contextEligible };
      }
      if (request.current !== controller || activeScope.current !== scope) return;
      const ordinary = turn.contextEligible && !turn.structured && !turn.sources.length
        && typeof turn.answer === "string" && Boolean(turn.answer.trim());
      if (!isDirectApiProvider(provider) && archiveId && generationAtSend && ordinary) {
        turn = { ...turn, archiveId };
        void appendChatHistory(provider, connectionId, { id: archiveId, question: turn.question, answer: turn.answer }, generationAtSend)
          .then((result) => {
            if (activeScope.current === scope && result.saved !== true) setHistoryNotice(text(
              "This answer was not saved because history settings changed.", "Η απάντηση δεν αποθηκεύτηκε επειδή άλλαξαν οι ρυθμίσεις ιστορικού."));
          }).catch(() => {
            if (activeScope.current === scope) setHistoryNotice(text(
              "Answer received, but local history could not be saved. Check Settings.", "Η απάντηση λήφθηκε, αλλά το τοπικό ιστορικό δεν αποθηκεύτηκε. Έλεγξε τις Ρυθμίσεις."));
          });
      }
      setHistory((previous) => ({ ...previous, [provider]: [...previous[provider], turn] }));
      setWeb(false);
    } catch (failure) {
      if (request.current !== controller || activeScope.current !== scope) return;
      onFailed();
      if (failure instanceof LocalCompanionError && failure.code === "model_unavailable") {
        setError(text("Selected model is no longer available. Choose a model and try again.",
          "Το επιλεγμένο μοντέλο δεν είναι πλέον διαθέσιμο. Διάλεξε μοντέλο και δοκίμασε ξανά."));
        if (!isDirectApiProvider(provider)) setRefresh((value) => value + 1);
      } else {
        setError(failure instanceof Error ? failure.message : text("Could not complete the request.", "Το αίτημα δεν ολοκληρώθηκε."));
      }
    } finally {
      if (request.current === controller) {
        request.current = null;
        setPending("");
        setProvisional("");
      }
    }
  }

  return {
    provider, providerSelected, select, composer, models, model, setModel: (value: string) => {
      if (!providerSelected) return;
      if (isDirectApiProvider(provider)) window.localStorage.setItem(directApiModelPreference(provider), value);
      setModel(value);
    }, loading, error, pending, provisional, stage, ask, cancel, sourceBlocked,
    messages: visibleMessages, historyNotice, hasSavedHistory: providerSelected && savedTurns.length > 0,
    savedContextResumed, changeSavedContext, refreshModels: () => { if (!providerSelected) return; setError(""); setRefresh((value) => value + 1); },
    directApiSupported, apiConfigured, apiConfiguration, apiModelLists,
    setApiModels: (api: DirectApiProvider, items: ChatGptPlanModel[]) => {
      if (provider === api) cancel();
      setApiModelLists(current => ({ ...current, [api]: items }));
      if (!items.length) window.localStorage.removeItem(directApiModelPreference(api));
    },
    setApiConfigured: (api: DirectApiProvider, configured: boolean) => {
      if (provider === api) cancel();
      window.localStorage.removeItem(directApiModelPreference(api));
      setApiConfiguration(current => ({ ...current, [api]: configured }));
      setHistory(previous => ({ ...previous, [api]: [] }));
    },
    chatReady, connectionId, chatContextAvailable, chatContextSelected, changeChatContext, files, fileError, chooseFiles, clearFiles, summaryFile, setSummaryFile, web, setWeb, webReady, webKeyConfigured, webDisconnected, changeWebConnection, webProvider, selectWebProvider, updateWebReady,
  };
}

export type LocalStudyTalk = ReturnType<typeof useLocalStudyTalk>;
