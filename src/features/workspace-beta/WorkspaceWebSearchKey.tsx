import { useEffect, useRef, useState, type FormEvent } from "react";
import { useLanguage } from "../../i18n/LanguageContext";
import { checkWebSearchConnection, WEB_SEARCH_CHECK_QUERY, getWebKeyStatus, MAX_OLLAMA_WEB_KEY_LENGTH, removeWebKey, saveWebKey, webSearchProviderNames,
  type OllamaWebKeyStatus, type WebSearchProvider, type WebSearchCheckResult } from "../../infrastructure/local-companion/localCompanionClient";

const providerLinks = {
  ollama: { keys: "https://ollama.com/settings/keys", pricing: "https://ollama.com/pricing", env: "OLLAMA_API_KEY" },
  tavily: { keys: "https://app.tavily.com/", pricing: "https://www.tavily.com/pricing", env: "TAVILY_API_KEY" },
  exa: { keys: "https://dashboard.exa.ai/", pricing: "https://exa.ai/pricing/", env: "EXA_API_KEY" },
  brave: { keys: "https://api-dashboard.search.brave.com/", pricing: "https://api-dashboard.search.brave.com/documentation/pricing", env: "BRAVE_SEARCH_API_KEY" },
} as const;

export function WorkspaceWebSearchKey({ provider, ready, serverOnline, verified, disconnected, onVerified, onDisconnect, onStatus, visible = true, disabled = false }: {
  provider: WebSearchProvider;
  ready: boolean;
  serverOnline: boolean;
  verified: boolean;
  disconnected: boolean;
  onVerified: (verified: boolean) => void;
  onDisconnect: () => void;
  visible?: boolean;
  disabled?: boolean;
  onStatus: (provider: WebSearchProvider, configured: boolean, resetSearch?: boolean) => void;
}) {
  const { text } = useLanguage();
  const name = webSearchProviderNames[provider];
  const links = providerLinks[provider];
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<OllamaWebKeyStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(false);
  const [checkResult, setCheckResult] = useState<WebSearchCheckResult | null>(null);
  const checkRequest = useRef<AbortController | null>(null);
  const [notice, setNotice] = useState<"saved" | "removed" | "unavailable" | "error" | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const settingsButton = useRef<HTMLButtonElement>(null);
  const mounted = useRef(false);
  const revision = useRef(0);
  const working = useRef(false);

  useEffect(() => {
    mounted.current = true;
    const controller = new AbortController();
    const currentRevision = revision.current;
    // Local status only; never verifies the key with the web service.
    void getWebKeyStatus(provider, controller.signal).then(result => {
      if (!controller.signal.aborted && currentRevision === revision.current) {
        setStatus(result);
        onStatus(provider, result.configured);
      }
    }).catch(() => { /* An older companion can still report readiness with its model list. */ });
    return () => { mounted.current = false; controller.abort(); };
  }, [onStatus, provider]);

  useEffect(() => {
    if (!visible) {
      // A closed Connections menu never keeps an unsaved credential in a
      // hidden password field. The local status snapshot is retained.
      if (input.current) input.current.value = "";
      setOpen(false);
    }
  }, [visible]);

  useEffect(() => {
    if (!serverOnline || !ready) {
      checkRequest.current?.abort();
      checkRequest.current = null;
      setChecking(false);
      setCheckResult(null);
    }
    return () => { checkRequest.current?.abort(); checkRequest.current = null; };
  }, [provider, serverOnline, ready]);

  async function verify() {
    if (!serverOnline || !ready || disabled || working.current || checkRequest.current) return;
    if (!window.confirm(text(
      `Send one test query (“${WEB_SEARCH_CHECK_QUERY}”) to ${name} to verify the configured key? This may consume one search or credits. No files or history are sent.`,
      `Να σταλεί ένα δοκιμαστικό ερώτημα («${WEB_SEARCH_CHECK_QUERY}») στο ${name} για επαλήθευση του κλειδιού; Μπορεί να καταναλώσει μία αναζήτηση ή πιστώσεις. Δεν αποστέλλονται αρχεία ή ιστορικό.`,
    ))) return;
    const controller = new AbortController();
    checkRequest.current = controller;
    setChecking(true);
    setCheckResult(null);
    onVerified(false);
    try {
      const result = await checkWebSearchConnection(provider, controller.signal);
      if (checkRequest.current !== controller || controller.signal.aborted) return;
      setCheckResult(result);
      onVerified(result.verified);
    } catch {
      if (checkRequest.current === controller && !controller.signal.aborted) setCheckResult({ verified: false, reason: "unavailable" });
    } finally {
      if (checkRequest.current === controller) { checkRequest.current = null; setChecking(false); }
    }
  }

  function disconnect() {
    if (!verified || disabled || busy || checking) return;
    setCheckResult(null);
    onDisconnect();
  }

  async function change(action: "save" | "remove", event?: FormEvent) {
    event?.preventDefault();
    if (working.current || disabled) return;
    if (action === "remove" && !window.confirm(text(
      `Remove the saved ${name} API key from this computer? If an environment key is set, it will be used instead. This does not revoke the key at ${name}.`,
      `Να αφαιρεθεί το αποθηκευμένο κλειδί ${name} από αυτόν τον υπολογιστή; Αν έχει οριστεί κλειδί στο περιβάλλον, θα χρησιμοποιηθεί εκείνο. Δεν γίνεται ανάκληση του κλειδιού στο ${name}.`,
    ))) return;
    // No controlled React state, storage, hidden form value, or output of the
    // raw key. Clear the password input before awaiting the local request.
    const key = input.current?.value.trim() ?? "";
    if (input.current) input.current.value = "";
    if (action === "save" && !key) { setNotice("error"); return; }
    checkRequest.current?.abort(); checkRequest.current = null;
    setChecking(false); setCheckResult(null); onVerified(false);
    working.current = true;
    revision.current += 1;
    setBusy(true);
    setNotice(null);
    try {
      const result = action === "save" ? await saveWebKey(provider, key) : await removeWebKey(provider);
      if (!mounted.current) return;
      setStatus(result);
      onStatus(provider, result.configured, true);
      const saved = action === "save" && result.configured && result.stored;
      setNotice(action === "save" ? (saved ? "saved" : "unavailable") : "removed");
      if (saved) {
        setOpen(false);
        settingsButton.current?.focus();
      }
    } catch {
      if (mounted.current) setNotice("error");
    } finally {
      working.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  return <div className="studyapp-talk-web-key">
    <div className="studyapp-talk-web-key-actions">
      <button className="button secondary" type="button" disabled={!serverOnline || !ready || disabled || busy || checking}
        onClick={() => verified ? disconnect() : void verify()}>{checking ? text("Connecting…", "Σύνδεση…") : verified ? text("Disconnect", "Αποσύνδεση") : text("Connect", "Σύνδεση")}</button>
      <button className="workspace-beta-nav-link" type="button" aria-expanded={open} ref={settingsButton} disabled={disabled}
        onClick={() => { setOpen(!open); setNotice(null); }}>
        {open ? text("Close key settings", "Κλείσιμο ρυθμίσεων κλειδιού")
          : text("API Keys", "Κλειδιά API")}
      </button>
      {(!ready || open) && <a href={links.keys} target="_blank" rel="noopener noreferrer">
        {text(`Set up ${name} Web Search`, `Ρύθμιση αναζήτησης ιστού ${name}`)}
      </a>}
      <a href={links.pricing} target="_blank" rel="noopener noreferrer">{text(`${name} pricing`, `Τιμές ${name}`)}</a>
    </div>
    {open && <form className="studyapp-talk-web-key-form" onSubmit={(event) => void change("save", event)} autoComplete="off">
      <small>{text(`One ${name} web-search key works with both Ollama and LM Studio.`, `Ένα κλειδί αναζήτησης ${name} λειτουργεί με Ollama και LM Studio.`)}</small>
      <small>{text(`The key is protected for your desktop user and stays on this computer until used to search the web with ${name}’s online service.`,
        `Το κλειδί προστατεύεται για τον χρήστη αυτού του υπολογιστή και παραμένει στον υπολογιστή μέχρι να χρησιμοποιηθεί για αναζήτηση στη διαδικτυακή υπηρεσία ${name}.`)}</small>
      {status?.stored && !status.configured && <small role="status">{text("The saved key is unavailable. Replace or remove it.", "Το αποθηκευμένο κλειδί δεν είναι διαθέσιμο. Αντικατάστησε ή αφαίρεσέ το.")}</small>}
      {status?.stored && status.configured && <small>{text("Saved key active. Paste a new key to replace it.", "Το αποθηκευμένο κλειδί είναι ενεργό. Επικόλλησε νέο κλειδί για αντικατάσταση.")}</small>}
      {!status?.stored && status?.environment && <small>{text("Environment key active. Saving here overrides it.", "Ενεργό κλειδί περιβάλλοντος. Η αποθήκευση εδώ έχει προτεραιότητα.")}</small>}
      <label>{text(`${name} web-search API key`, `Κλειδί API αναζήτησης ${name}`)}
        <input ref={input} type="password" autoComplete="off" autoCapitalize="none" spellCheck={false}
          maxLength={MAX_OLLAMA_WEB_KEY_LENGTH} disabled={disabled || busy || status?.canStore === false} />
      </label>
      <div className="studyapp-talk-web-key-actions">
        <button className="button secondary" type="submit" disabled={disabled || busy || status?.canStore === false}>
          {text("Save key", "Αποθήκευση κλειδιού")}
        </button>
        {status?.stored && <button className="button secondary" type="button" disabled={disabled || busy || status.canStore === false}
          onClick={() => void change("remove")}>{text("Remove saved key", "Αφαίρεση αποθηκευμένου κλειδιού")}</button>}
      </div>
      {status?.canStore === false && <small>{text("Saving the key requires an available desktop keyring (Windows DPAPI, Linux Secret Service or macOS Keychain).", "Η αποθήκευση απαιτεί διαθέσιμο keyring (Windows DPAPI, Linux Secret Service ή macOS Keychain).")}</small>}
      <small>{text(`A saved key takes precedence over ${links.env}. Removing it restores the Environment key if one exists.`,
        `Το αποθηκευμένο κλειδί έχει προτεραιότητα έναντι του ${links.env}. Η αφαίρεσή του επαναφέρει το κλειδί περιβάλλοντος, αν υπάρχει.`)}</small>
    </form>}
    {checkResult && <small className="studyapp-connection-result" data-tone={checkResult.verified ? "on" : "error"} role={checkResult.verified ? "status" : "alert"}>{checkResult.verified
      ? text("Connection verified by a test search.", "Η σύνδεση επιβεβαιώθηκε με δοκιμαστική αναζήτηση.")
      : ({
        "key-required": text("A usable API key is required.", "Απαιτείται έγκυρο κλειδί API."),
        auth: text("Access denied. Check key and permissions.", "Η πρόσβαση απορρίφθηκε. Έλεγξε το κλειδί και τα δικαιώματα."),
        payment: text("Account access or payment required.", "Απαιτείται πρόσβαση λογαριασμού ή πληρωμή."),
        limit: text("Request or account limit reached.", "Το όριο αιτημάτων ή λογαριασμού εξαντλήθηκε."),
        timeout: text("The search timed out.", "Η αναζήτηση υπερέβη το χρονικό όριο."),
        network: text("Could not reach the search service.", "Δεν ήταν δυνατή η σύνδεση στην υπηρεσία αναζήτησης."),
        invalid: text("Invalid search service response.", "Μη έγκυρη απάντηση της υπηρεσίας αναζήτησης."),
        rejected: text("The search request was rejected.", "Το αίτημα αναζήτησης απορρίφθηκε."),
        unavailable: text("Could not verify the connection. Try again.", "Δεν επιβεβαιώθηκε η σύνδεση. Δοκίμασε ξανά."),
      }[checkResult.reason]) + (checkResult.httpStatus ? ` (HTTP ${checkResult.httpStatus})` : "")}</small>}
    {disconnected && !checking && !checkResult && <small role="status">{text("Disconnected. Your key is retained; connect again to enable web search.", "Αποσυνδέθηκε. Το κλειδί διατηρείται· συνδέσου ξανά για ενεργοποίηση της αναζήτησης.")}</small>}
    {!open && !notice && status?.stored && status.configured && <small>{text("Saved key active.", "Το αποθηκευμένο κλειδί είναι ενεργό.")}</small>}
    {notice && <small role="status">{notice === "saved"
      ? text("Key saved locally. Search web is available; no online request was made.", "Το κλειδί αποθηκεύτηκε τοπικά. Η αναζήτηση ιστού είναι διαθέσιμη· δεν έγινε διαδικτυακό αίτημα.")
      : notice === "removed" ? text("Saved key removed.", "Το αποθηκευμένο κλειδί αφαιρέθηκε.")
      : notice === "unavailable" ? text("The saved key could not be opened.", "Το αποθηκευμένο κλειδί δεν μπόρεσε να ανοιχτεί.")
      : text("Could not save or remove the local key. Try again.", "Δεν ήταν δυνατή η αποθήκευση ή αφαίρεση του τοπικού κλειδιού. Δοκίμασε ξανά.")}</small>}
  </div>;
}
