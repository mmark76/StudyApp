import { useEffect, useRef, useState, type FormEvent } from "react";
import { useLanguage } from "../../i18n/LanguageContext";
import { getWebKeyStatus, MAX_OLLAMA_WEB_KEY_LENGTH, removeWebKey, saveWebKey, webSearchProviderNames,
  type OllamaWebKeyStatus, type WebSearchProvider } from "../../infrastructure/local-companion/localCompanionClient";

const providerLinks = {
  ollama: { keys: "https://ollama.com/settings/keys", pricing: "https://ollama.com/pricing", env: "OLLAMA_API_KEY" },
  tavily: { keys: "https://app.tavily.com/", pricing: "https://www.tavily.com/pricing", env: "TAVILY_API_KEY" },
  exa: { keys: "https://dashboard.exa.ai/", pricing: "https://exa.ai/pricing/", env: "EXA_API_KEY" },
  brave: { keys: "https://api-dashboard.search.brave.com/", pricing: "https://api-dashboard.search.brave.com/documentation/pricing", env: "BRAVE_SEARCH_API_KEY" },
} as const;

export function WorkspaceWebSearchKey({ provider, ready, onStatus, visible = true, disabled = false }: {
  provider: WebSearchProvider;
  ready: boolean;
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

  async function change(action: "save" | "remove", event?: FormEvent) {
    event?.preventDefault();
    if (working.current || disabled) return;
    if (action === "remove" && !window.confirm(text(
      `Remove the saved ${name} API key from this computer? If a Windows environment key is set, it will be used instead. This does not revoke the key at ${name}.`,
      `Να αφαιρεθεί το αποθηκευμένο κλειδί ${name} από αυτόν τον υπολογιστή; Αν έχει οριστεί κλειδί στο περιβάλλον Windows, θα χρησιμοποιηθεί εκείνο. Δεν γίνεται ανάκληση του κλειδιού στο ${name}.`,
    ))) return;
    // No controlled React state, storage, hidden form value, or output of the
    // raw key. Clear the password input before awaiting the local request.
    const key = input.current?.value.trim() ?? "";
    if (input.current) input.current.value = "";
    if (action === "save" && !key) { setNotice("error"); return; }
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
      <small>{text(`The key is protected for your Windows user and stays on this computer until used to search the web with ${name}’s online service.`,
        `Το κλειδί προστατεύεται για τον χρήστη Windows και παραμένει στον υπολογιστή μέχρι να χρησιμοποιηθεί για αναζήτηση στη διαδικτυακή υπηρεσία ${name}.`)}</small>
      {status?.stored && !status.configured && <small role="status">{text("The saved key is unavailable. Replace or remove it.", "Το αποθηκευμένο κλειδί δεν είναι διαθέσιμο. Αντικατάστησε ή αφαίρεσέ το.")}</small>}
      {status?.stored && status.configured && <small>{text("Saved key active. Paste a new key to replace it.", "Το αποθηκευμένο κλειδί είναι ενεργό. Επικόλλησε νέο κλειδί για αντικατάσταση.")}</small>}
      {!status?.stored && status?.environment && <small>{text("Windows environment key active. Saving here overrides it.", "Ενεργό κλειδί περιβάλλοντος Windows. Η αποθήκευση εδώ έχει προτεραιότητα.")}</small>}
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
      {status?.canStore === false && <small>{text("Saving the key requires Windows Local.", "Η αποθήκευση απαιτεί το Windows Local.")}</small>}
      <small>{text(`A saved key takes precedence over ${links.env}. Removing it restores the Windows environment key if one exists.`,
        `Το αποθηκευμένο κλειδί έχει προτεραιότητα έναντι του ${links.env}. Η αφαίρεσή του επαναφέρει το κλειδί περιβάλλοντος Windows, αν υπάρχει.`)}</small>
    </form>}
    {!open && !notice && status?.stored && status.configured && <small>{text("Saved key active.", "Το αποθηκευμένο κλειδί είναι ενεργό.")}</small>}
    {notice && <small role="status">{notice === "saved"
      ? text("Key saved locally. Search web is available; no online request was made.", "Το κλειδί αποθηκεύτηκε τοπικά. Η αναζήτηση ιστού είναι διαθέσιμη· δεν έγινε διαδικτυακό αίτημα.")
      : notice === "removed" ? text("Saved key removed.", "Το αποθηκευμένο κλειδί αφαιρέθηκε.")
      : notice === "unavailable" ? text("The saved key could not be opened.", "Το αποθηκευμένο κλειδί δεν μπόρεσε να ανοιχτεί.")
      : text("Could not save or remove the local key. Try again.", "Δεν ήταν δυνατή η αποθήκευση ή αφαίρεση του τοπικού κλειδιού. Δοκίμασε ξανά.")}</small>}
  </div>;
}
