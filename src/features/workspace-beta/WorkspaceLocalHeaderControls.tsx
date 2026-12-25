import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import { useLanguage } from "../../i18n/LanguageContext";
import { FeatureBetaBadge, useFeatureBetaDescription } from "./FeatureBetaBadge";
import { ConnectionCostBadge, ConnectionCostDetail, ConnectionHelp, directApiCosts, webSearchCosts, type ConnectionCost } from "./ConnectionCostBadge";
import { LocalChatGptConnectionControls } from "../assistant/LocalChatGptConnectionControls";
import type { useLocalChatGptConnection } from "../assistant/useLocalChatGptConnection";
import { WorkspaceOllamaRunner } from "./WorkspaceOllamaRunner";
import { WorkspaceWebSearchKey } from "./WorkspaceWebSearchKey";
import { MoodleConnectionPanel, type MoodleConnector } from "./WorkspaceCloudImports";
import type { useLocalProviderStatus } from "./useLocalProviderStatus";
import { type LocalRunner, type WebSearchProvider, webSearchProviders, webSearchProviderNames, stopStudyAppLocal, configureStudyAppStart, managedOllamaAction, directApiProviders, directApiProviderNames, type DirectApiProvider } from "../../infrastructure/local-companion/localCompanionClient";

interface Props {
  localEdition: boolean;
  moodle?: MoodleConnector;
  selectedProvider?: string;
  onOllamaModelsAdded?: () => void;
  ollamaAddModelRequest?: number;
  windowsFeatures?: boolean;
  directApiSupported?: boolean;
  apiConfiguration?: Record<DirectApiProvider, boolean | null>;
  apiSettings?: (provider: DirectApiProvider, onVerified: (verified: boolean) => void) => ReactNode;
  connection: ReturnType<typeof useLocalChatGptConnection>;
  onRemoved: (revocationUnconfirmed: boolean) => void;
  onOpenChat?: () => void;
  providerStatus: ReturnType<typeof useLocalProviderStatus>;
  webKeyConfigured: boolean | null;
  webProvider: WebSearchProvider;
  onWebProvider: (provider: WebSearchProvider) => void;
  webSearchPending: boolean;
  webDisconnected: boolean;
  onWebConnectionChange: (provider: WebSearchProvider, connected: boolean) => void;
  onWebKeyStatus: (provider: WebSearchProvider, configured: boolean, resetSearch?: boolean) => void;
  stopState: "idle" | "stopping" | "off" | "error";
  setStopState: (value: "idle" | "stopping" | "off" | "error") => void;
}

type HeaderMenu = "local" | "moodle" | "chat" | "web-search" | DirectApiProvider | LocalRunner;
const studyAppPluginUrl = "https://chatgpt.com/plugins/plugin_a02e3160cf748191933b2334c30ed1d9?search=studyapp";

export function WorkspaceLocalHeaderControls({ localEdition, moodle, selectedProvider, onOllamaModelsAdded, ollamaAddModelRequest = 0, windowsFeatures = true, directApiSupported = false, apiConfiguration, apiSettings, connection, onRemoved, onOpenChat, providerStatus, webKeyConfigured, webProvider, onWebProvider, webSearchPending, webDisconnected, onWebConnectionChange, onWebKeyStatus, stopState, setStopState }: Props) {
  const { text } = useLanguage();
  const betaDescription = useFeatureBetaDescription();
  const { status, busy, refresh } = connection;
  const [apiVerified, setApiVerified] = useState<Partial<Record<DirectApiProvider, boolean>>>({});
  const previousConfig = useRef(apiConfiguration);
  const [startSetup, setStartSetup] = useState<"idle" | "opening" | "requested" | "error">("idle");
  const [verifiedWebProvider, setVerifiedWebProvider] = useState<WebSearchProvider | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [open, setOpen] = useState<HeaderMenu | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const confirmed = localEdition && status != null;
  const serverOnline = confirmed && stopState !== "off" && stopState !== "stopping";
  useEffect(() => {
    const prior = previousConfig.current;
    previousConfig.current = apiConfiguration;
    setApiVerified(current => {
      if (stopState === "off" || stopState === "stopping") return {};
      const next = { ...current };
      for (const api of directApiProviders) if (prior?.[api] !== apiConfiguration?.[api]) delete next[api];
      return next;
    });
  }, [apiConfiguration, stopState]);
  useEffect(() => { setVerifiedWebProvider(null); }, [webProvider, webKeyConfigured, serverOnline]);
  const webVerified = serverOnline && webKeyConfigured === true && !webDisconnected && verifiedWebProvider === webProvider;
  const ready = Boolean(serverOnline && status?.connected && status.planUsageAuthorized);
  const pending = serverOnline && status?.approvalState === "pending";
  const stopBlocked = confirmed && (status.connectionState !== "disconnected" || pending);

  const [quickBusy, setQuickBusy] = useState(false);
  const [quickError, setQuickError] = useState(false);
  const localStartNeeded = localEdition && !serverOnline && stopState !== "stopping" && (stopState === "off" || status === null);
  const selectedLocal = selectedProvider === "ollama" || selectedProvider === "lm-studio" ? selectedProvider : null;
  const providerStartNeeded = serverOnline && selectedLocal && providerStatus.statuses[selectedLocal].state === "unavailable";

  // The Talk Bar shortcut reveals the same Connections panel; it never starts a download.
  useEffect(() => {
    if (!ollamaAddModelRequest) return;
    trigger.current?.focus();
    setOpen("ollama");
    setExpanded(true);
  }, [ollamaAddModelRequest]);

  // On narrow screens the compact list is deliberately scrollable. When a
  // disclosure opens, align its row near the top of that list only, so the
  // first controls are immediately reachable without moving the whole page.
  useEffect(() => {
    if (!expanded || !open || !window.matchMedia("(max-width: 640px)").matches) return;
    const frame = requestAnimationFrame(() => {
      const panel = root.current?.querySelector<HTMLElement>(".studyapp-connections-panel");
      const row = root.current?.querySelector<HTMLElement>(`#studyapp-header-${open}`)?.parentElement;
      if (panel && row) panel.scrollTop += row.getBoundingClientRect().top - panel.getBoundingClientRect().top - 8;
    });
    return () => cancelAnimationFrame(frame);
  }, [expanded, open]);

  function showConnection(key: HeaderMenu) {
    trigger.current?.focus();
    setOpen(key);
    setExpanded(true);
  }

  async function quickStartOllama() {
    if (quickBusy || !windowsFeatures || !serverOnline || selectedLocal !== "ollama") return;
    setQuickBusy(true);
    setQuickError(false);
    try {
      const current = await managedOllamaAction("status");
      if (current.state === "off") await managedOllamaAction("start");
    } catch { setQuickError(true); }
    finally {
      setQuickBusy(false);
      providerStatus.refresh();
      showConnection("ollama");
    }
  }

  function closeConnections(restoreFocus = false) {
    setOpen(null);
    setExpanded(false);
    if (restoreFocus) trigger.current?.focus();
  }

  useEffect(() => {
    if (!expanded) return;
    function dismiss(event: PointerEvent | KeyboardEvent) {
      if (event instanceof KeyboardEvent && event.key === "Escape") {
        event.preventDefault();
        closeConnections(true);
      } else if (event.type === "pointerdown" && event.target instanceof Node && !root.current?.contains(event.target)) {
        closeConnections();
      }
    }
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("keydown", dismiss);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("keydown", dismiss);
    };
  }, [expanded]);

  async function stopServer() {
    if (stopBlocked || busy || stopState === "stopping" || stopState === "off") return;
    if (!window.confirm(text("Stop StudyApp Local? Active work may be interrupted.", "Να σταματήσει το StudyApp Local; Μια ενεργή εργασία μπορεί να διακοπεί."))) return;
    setStopState("stopping");
    try {
      await stopStudyAppLocal();
      setStopState("off");
    } catch { setStopState("error"); }
    void refresh();
  }

  async function configureStart() {
    if (!windowsFeatures || !serverOnline || startSetup === "opening") return;
    setStartSetup("opening");
    try { await configureStudyAppStart(); setStartSetup("requested"); }
    catch { setStartSetup("error"); }
  }

  function disclosure(key: HeaderMenu, label: string, state: string, active: boolean, content: ReactNode, help?: ReactNode) {
    const beta = key === "moodle" || key === "web-search" || directApiProviders.some(api => api === key);
    const cost: ConnectionCost | undefined = key === "web-search" ? webSearchCosts[webProvider]
      : key === "ollama" || key === "lm-studio" ? "local"
      : key === "chat" ? "plan-dependent"
      : directApiProviders.some(api => api === key) ? directApiCosts[key as DirectApiProvider] : undefined;
    return <div className={`studyapp-header-disclosure${key === "ollama" || key === "lm-studio" ? " studyapp-header-provider" : ""}`}>
      <button className="studyapp-header-pill" type="button" 
        aria-label={`${label} · ${state}`} aria-description={beta ? betaDescription : undefined} aria-expanded={expanded && open === key} aria-controls={`studyapp-header-${key}`}
        onClick={() => setOpen((current) => current === key ? null : key)}>
        <span className="studyapp-header-dot" data-tone={active ? "on" : "neutral"} aria-hidden="true" />
        <strong>{label}{beta && <FeatureBetaBadge />}{cost && <ConnectionCostBadge cost={cost} />}</strong><span className="studyapp-header-state">{state}</span><span className="studyapp-header-chevron" aria-hidden="true">⌄</span>
      </button>
      <section id={`studyapp-header-${key}`} aria-label={key === "chat" ? "ChatGPT" : label} hidden={!expanded || open !== key} className="studyapp-header-details workspace-beta-local-header-control">{content}{(help || (cost && !directApiProviders.some(api => api === key))) && <ConnectionHelp>{cost && <ConnectionCostDetail cost={cost} provider={key === "web-search" ? webProvider : key} />}{help}</ConnectionHelp>}</section>
    </div>;
  }

  function providerDisclosure(key: LocalRunner, name: string) {
    const value = providerStatus.statuses[key];
    const state = stopState === "off" || stopState === "stopping" ? text("Unavailable", "Μη διαθέσιμο")
      : !confirmed && localEdition && status === undefined ? text("Checking…", "Έλεγχος…")
      : value.state === "checking" ? text("Checking…", "Έλεγχος…")
      : value.state === "available" ? text("Available", "Διαθέσιμο")
      : value.state === "empty" ? text("No models", "Χωρίς μοντέλα")
      : text("Unavailable", "Μη διαθέσιμο");
    return disclosure(key, name, state, serverOnline && value.state === "available", <>
      <strong className="studyapp-connection-result" data-tone={value.state === "available" ? "on" : "neutral"}>{name} · {state}</strong>
      {!localEdition ? <p>{text("Open StudyApp Local to check this provider.", "Άνοιξε το StudyApp Local για τον έλεγχο του παρόχου.")}</p>
        : !serverOnline ? <p>{text("StudyApp Local server must be available first.", "Πρέπει πρώτα να είναι διαθέσιμος ο τοπικός server του StudyApp.")}</p>
        : <>
          {value.state === "available" ? <p>{text("Available conversation models:", "Διαθέσιμα μοντέλα συνομιλίας:")} {value.modelCount}</p>
            : value.state === "empty" ? <p>{key === "ollama"
              ? text("Install a local conversation model in Ollama.", "Εγκατάστησε ένα τοπικό μοντέλο συνομιλίας στο Ollama.")
              : text("Load a conversation model in LM Studio.", "Φόρτωσε ένα μοντέλο συνομιλίας στο LM Studio.")}</p>
            : value.state === "unavailable" ? <p>{key === "ollama"
              ? text("Start Ollama for StudyApp with cloud inference disabled.", "Εκκίνησε το Ollama για το StudyApp με απενεργοποιημένη την επεξεργασία cloud.")
              : text("Start the local server in LM Studio. Open Developer, start the server on port 1234, then check the connection.", "Εκκίνησε τον τοπικό server στο LM Studio. Άνοιξε Developer, εκκίνησε τον server στη θύρα 1234 και έλεγξε τη σύνδεση.")}</p> : null}
          {key === "ollama" && quickError && value.state === "unavailable" && <p role="alert">{text("Could not start Ollama. Check the dedicated server below.", "Δεν έγινε η εκκίνηση Ollama. Έλεγξε τον ξεχωριστό server παρακάτω.")}</p>}
          {key === "ollama" && windowsFeatures &&
            <WorkspaceOllamaRunner visible={expanded && open === "ollama"} addModelRequest={ollamaAddModelRequest} onChange={providerStatus.refresh} onModelsAdded={() => { providerStatus.refresh(); onOllamaModelsAdded?.(); }} />}
          <button className="studyapp-connection-check" type="button" disabled={providerStatus.checking}
            onClick={providerStatus.refresh}>{providerStatus.checking ? text("Checking…", "Έλεγχος…") : text("Check connection", "Έλεγχος σύνδεσης")}</button>
        </>}
    </>, <>
      <p>{text("Model availability is checked without sending a question or loading a model.", "Ελέγχεται η διαθεσιμότητα μοντέλων χωρίς αποστολή ερώτησης ή φόρτωση μοντέλου.")}</p>
          {key === "lm-studio" && <p>{text("Disconnect LM Link for fully local processing.", "Αποσύνδεσε το LM Link για πλήρως τοπική επεξεργασία.")}</p>}
    </>);
  }

  const serverState = stopState === "off" ? text("Off", "Κλειστός") : stopState === "stopping" ? text("Stopping…", "Διακοπή…")
    : confirmed ? text("On", "Ενεργός") : localEdition && status === undefined ? text("Checking…", "Έλεγχος…") : text("Unconfirmed", "Ανεπιβεβαίωτο");
  const chatState = !serverOnline || !windowsFeatures || status?.chatGptSupported === false ? text("Unavailable", "Μη διαθέσιμο") : pending ? text("Pending", "Αναμονή") : ready ? text("Connected", "Συνδεδεμένο")
    : status?.connected ? text("Approval needed", "Χρειάζεται έγκριση")
    : confirmed && status.connectionState === "disconnected" ? text("Disconnected", "Αποσυνδεδεμένο") : text("Unavailable", "Μη διαθέσιμο");

  const chatLabel = text("Sign in with ChatGPT", "Σύνδεση με ChatGPT");

  const webStatus = !serverOnline ? text("Unavailable", "Μη διαθέσιμο")
    : webKeyConfigured === null ? text("Not checked", "Δεν ελέγχθηκε")
    : webVerified ? text("Connected", "Συνδεδεμένο")
    : webDisconnected && webKeyConfigured ? text("Disconnected", "Αποσυνδεδεμένο")
    : webKeyConfigured ? text("Key configured", "Κλειδί ρυθμισμένο") : text("Key required", "Απαιτείται κλειδί");

  const apiStopped = stopState === "off" || stopState === "stopping";
  // The key status is independently reported by its own companion endpoint,
  // even when the separate ChatGPT sign-in status cannot be checked.
  const apiStatus = (api: DirectApiProvider) => apiStopped ? text("Unavailable", "Μη διαθέσιμο")
    : apiConfiguration?.[api] == null ? (serverOnline ? text("Not checked", "Δεν ελέγχθηκε") : text("Unavailable", "Μη διαθέσιμο"))
    : !apiConfiguration?.[api] ? (api === "runpod-api" ? text("Endpoint & key required", "Απαιτούνται endpoint και κλειδί") : text("Key required", "Απαιτείται κλειδί"))
    : apiVerified[api] ? (api === "runpod-api" ? text("Models loaded", "Μοντέλα φορτωμένα") : text("Verified", "Επιβεβαιωμένο")) : (api === "runpod-api" ? text("Endpoint configured", "Endpoint ρυθμισμένο") : text("Key configured", "Κλειδί ρυθμισμένο"));

  const connectionLabel = text("Connections", "Συνδέσεις");
  // The compact indicator is explicitly the Local Server's status, never an
  // aggregate claiming that optional local/cloud services are all available.
  const compactStatus = text(`Server: ${serverState}`, `Server: ${serverState}`);

  return <div className="studyapp-header-services" ref={root} onBlur={(event) => {
    if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) closeConnections();
  }}>
    {localStartNeeded && (windowsFeatures
      ? <a className="studyapp-header-pill studyapp-header-quick-start" href="studyapp-start://start" title={text("Requires the optional Start launcher", "Απαιτείται η προαιρετική ρύθμιση εκκίνησης")} onClick={() => { setStopState("idle"); void refresh(); showConnection("local"); }}>{text("Start server", "Εκκίνηση server")}</a>
      : <button className="studyapp-header-pill studyapp-header-quick-start" type="button" onClick={() => showConnection("local")}>{text("Server start help", "Βοήθεια εκκίνησης server")}</button>)}
    {providerStartNeeded && !(expanded && open === selectedLocal) && (selectedLocal === "ollama" && windowsFeatures
      ? <button className="studyapp-header-pill studyapp-header-quick-start" type="button" disabled={quickBusy} onClick={() => void quickStartOllama()}>{quickBusy ? text("Starting Ollama…", "Εκκίνηση Ollama…") : text("Start Ollama", "Εκκίνηση Ollama")}</button>
      : <button className="studyapp-header-pill studyapp-header-quick-start" type="button" onClick={() => showConnection(selectedLocal === "ollama" ? "ollama" : "lm-studio")}>{selectedLocal === "ollama" ? text("Ollama start help", "Βοήθεια εκκίνησης Ollama") : text("LM Studio start help", "Βοήθεια εκκίνησης LM Studio")}</button>)}
    {localEdition && serverOnline && moodle && !moodle.session && <button className="studyapp-header-pill studyapp-moodle-promo" type="button" onClick={() => showConnection("moodle")}>{text("Connect to Moodle", "Σύνδεση στο Moodle")}</button>}
    <button className="studyapp-header-pill studyapp-connections-trigger" type="button" ref={trigger}
      aria-expanded={expanded} aria-controls="studyapp-connections-panel"
      aria-label={`${connectionLabel} · ${compactStatus}`} title={`${connectionLabel} · ${compactStatus}`}
      onClick={() => expanded ? closeConnections() : setExpanded(true)}>
      <span className="studyapp-header-dot" data-tone={serverOnline ? "on" : "neutral"} aria-hidden="true" />
      <strong>{connectionLabel}</strong><span className="studyapp-connections-trigger-state">{compactStatus}</span>
      <span className="studyapp-header-chevron" aria-hidden="true">⌄</span>
    </button>
    <section className="studyapp-connections-panel" id="studyapp-connections-panel"
      aria-label={text("Connection status and controls", "Κατάσταση και έλεγχος συνδέσεων")} hidden={!expanded}>
    {disclosure("local", text("Local Server", "Τοπικός Server"), serverState, serverOnline, <>
      <strong>{text("Local server", "Τοπικός server")}</strong>
      {!localEdition && <p>{text("Run Start StudyApp Local.bat from the extracted Windows folder.", "Εκτέλεσε το Start StudyApp Local.bat από τον αποσυμπιεσμένο φάκελο Windows.")}</p>}
      {localEdition && windowsFeatures && !serverOnline && stopState !== "stopping" && <>
        <a href="studyapp-start://start" onClick={() => { setStopState("idle"); void refresh(); }}>{text("Start server", "Εκκίνηση server")}</a>
        <button type="button" onClick={() => { setStopState("idle"); void refresh(); }}>{text("Check server", "Έλεγχος server")}</button>
        <p>{text("First-time Start setup: run Configure StudyApp Start.bat. Or start directly using Start StudyApp Local.bat.", "Πρώτη ρύθμιση: εκτέλεσε το Configure StudyApp Start.bat. Ή εκκίνησε απευθείας με Start StudyApp Local.bat.")}</p>
      </>}
      {localEdition && !windowsFeatures && !serverOnline && stopState !== "stopping" && <>
        <button type="button" onClick={() => { setStopState("idle"); void refresh(); }}>{text("Check server", "Έλεγχος server")}</button>
        <p>{text("Run the portable launcher to start the server again.", "Εκτέλεσε ξανά τον φορητό launcher για εκκίνηση του server.")}</p>
      </>}
      {windowsFeatures && serverOnline && <>
        <button type="button" disabled={startSetup === "opening"} onClick={() => void configureStart()}>{text("Configure Start launcher", "Ρύθμιση εκκίνησης Start")}</button>
        {startSetup === "requested" && <p role="status">{text("Confirm in the Windows setup window.", "Επιβεβαίωσε στο παράθυρο ρύθμισης Windows.")}</p>}
        {startSetup === "error" && <p role="alert">{text("Run Configure StudyApp Start.bat instead.", "Εκτέλεσε το Configure StudyApp Start.bat.")}</p>}
      </>}
      {confirmed || stopState === "off" || stopState === "stopping"
        ? <button type="button" disabled={stopBlocked || Boolean(busy) || stopState === "off" || stopState === "stopping"} onClick={stopServer}>{text("Stop server", "Διακοπή server")}</button>
        : !localEdition && <p>{text("To stop the server, save your work and run Stop StudyApp Local Server.bat from the extracted folder.", "Για διακοπή του server, αποθήκευσε την εργασία σου και εκτέλεσε το Stop StudyApp Local Server.bat από τον αποσυμπιεσμένο φάκελο.")}</p>}
      {stopBlocked && <p>{pending
        ? text("Finish or cancel ChatGPT approval first.", "Ολοκλήρωσε ή ακύρωσε πρώτα την έγκριση ChatGPT.")
        : text("Disconnect ChatGPT before stopping the server.", "Αποσύνδεσε το ChatGPT πριν σταματήσεις τον server.")}</p>}
      {stopState === "error" && <p role="alert">{text("The stop could not be confirmed.", "Η διακοπή δεν επιβεβαιώθηκε.")}</p>}
    </>)}
    {localEdition && moodle && disclosure("moodle", "Moodle", serverOnline ? (moodle.session ? text("Connected", "Συνδεδεμένο") : moodle.busy ? text("Connecting…", "Σύνδεση…") : text("Disconnected", "Αποσυνδεδεμένο")) : text("Unavailable", "Μη διαθέσιμο"), Boolean(serverOnline && moodle.session), <MoodleConnectionPanel moodle={moodle} />)}
    {localEdition && providerDisclosure("ollama", "Ollama")}
    {localEdition && providerDisclosure("lm-studio", "LM Studio")}
    {disclosure("chat", chatLabel, chatState, ready, <>
      {localEdition && !windowsFeatures ? <p>{text("ChatGPT sign-in is currently supported only on Windows.", "Η σύνδεση ChatGPT υποστηρίζεται προς το παρόν μόνο στα Windows.")}</p> : localEdition ? <LocalChatGptConnectionControls connection={connection} onRemoved={onRemoved} />
        : <p>{text("Open StudyApp Local to connect ChatGPT.", "Άνοιξε το StudyApp Local για να συνδέσεις το ChatGPT.")}</p>}
      {onOpenChat && <button type="button" onClick={() => { closeConnections(); onOpenChat(); }}>{text("Open Chat", "Άνοιγμα συνομιλίας")}</button>}
      <a href={studyAppPluginUrl} rel="noopener noreferrer" target="_blank">{text("StudyApp plugin in ChatGPT", "StudyApp plugin στο ChatGPT")}</a>
    </>)}
    {localEdition && disclosure("web-search", text("Web search", "Αναζήτηση στον ιστό"), webProvider === "ollama" ? webStatus : `${webSearchProviderNames[webProvider]} · ${webStatus}`, webVerified, <>
      <label>{text("Web search provider", "Πάροχος αναζήτησης ιστού")}
        <select aria-label={text("Web search provider", "Πάροχος αναζήτησης ιστού")} value={webProvider} disabled={webSearchPending}
          onChange={event => {
            const next = event.currentTarget.value as WebSearchProvider;
            if (webSearchProviders.includes(next)) onWebProvider(next);
          }}>
          {webSearchProviders.map(provider => <option key={provider} value={provider}>{webSearchProviderNames[provider]}</option>)}
        </select>
      </label>
      <WorkspaceWebSearchKey key={webProvider} provider={webProvider} ready={webKeyConfigured === true} serverOnline={serverOnline} verified={webVerified} disconnected={webDisconnected} onVerified={verified => { setVerifiedWebProvider(verified ? webProvider : null); if (verified) onWebConnectionChange(webProvider, true); }} onDisconnect={() => { setVerifiedWebProvider(null); onWebConnectionChange(webProvider, false); }} onStatus={onWebKeyStatus} disabled={webSearchPending} visible={expanded && open === "web-search"} />
    </>, <>
      <p>{text(`Ollama and LM Studio share the optional ${webSearchProviderNames[webProvider]} online search service. A configured key alone is not a verified online connection. Use Connect to verify online; Disconnect disables web search without removing the key.`, `Το Ollama και το LM Studio χρησιμοποιούν την προαιρετική διαδικτυακή υπηρεσία αναζήτησης ${webSearchProviderNames[webProvider]}. Το ρυθμισμένο κλειδί δεν σημαίνει επιβεβαιωμένη σύνδεση. Χρησιμοποίησε τη Σύνδεση για διαδικτυακή επαλήθευση· η Αποσύνδεση απενεργοποιεί την αναζήτηση χωρίς αφαίρεση του κλειδιού.`)}</p>
      <p>{text("Use your own provider key. The provider’s terms, usage limits and possible charges apply. There is no automatic switch to another provider.", "Χρησιμοποίησε το δικό σου κλειδί παρόχου. Ισχύουν οι όροι, τα όρια χρήσης και οι πιθανές χρεώσεις του παρόχου. Δεν γίνεται αυτόματη μετάβαση σε άλλον πάροχο.")}</p>
      <p>{text("Manage the key below. Opening this menu does not send a web query or verify a key online.", "Διαχειρίσου το κλειδί παρακάτω. Το άνοιγμα αυτού του μενού δεν στέλνει ερώτημα ούτε επαληθεύει το κλειδί στο διαδίκτυο.")}</p>
    </>)}
    {(!localEdition || directApiSupported) && directApiProviders.map(api => <Fragment key={api}>
      {localEdition && apiSettings ? disclosure(api, directApiProviderNames[api], apiStatus(api),
        Boolean(!apiStopped && apiConfiguration?.[api] && apiVerified[api]), apiSettings(api, verified => setApiVerified(current => ({ ...current, [api]: verified }))))
        : <button className="studyapp-header-pill studyapp-header-api-pill" type="button" disabled
          aria-label={`${directApiProviderNames[api]} · ${text("Windows Local only", "Μόνο Windows Local")}`} aria-description={betaDescription}>
          <span className="studyapp-header-dot" data-tone="neutral" aria-hidden="true" />
          <strong>{directApiProviderNames[api]}<FeatureBetaBadge /><ConnectionCostBadge cost={directApiCosts[api]} /></strong><span className="studyapp-header-state">{text("Windows Local only", "Μόνο Windows Local")}</span>
        </button>}
    </Fragment>)}
    </section>
  </div>;
}
