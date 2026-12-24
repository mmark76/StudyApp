import { useRef, useState } from "react";
import { useLanguage } from "../../i18n/LanguageContext";
import { directApiRequest, directApiProviderNames, type DirectApiProvider, type ChatGptPlanModel } from "../../infrastructure/local-companion/localCompanionClient";

export function OpenAiApiSettings({ provider = "openai-api", configured, onStatus, onModels, onVerified }: {
  provider?: DirectApiProvider;
  configured: boolean | null;
  onStatus: (configured: boolean) => void;
  onModels: (models: ChatGptPlanModel[]) => void;
  onVerified: (verified: boolean) => void;
}) {
  const { text } = useLanguage();
  const name = directApiProviderNames[provider];
  const links = provider === "claude-api" ? { keys: "https://platform.claude.com/settings/keys", pricing: "https://platform.claude.com/docs/en/about-claude/pricing" } : provider === "gemini-api" ? { keys: "https://aistudio.google.com/apikey", pricing: "https://ai.google.dev/gemini-api/docs/pricing" } : { keys: "https://platform.openai.com/api-keys", pricing: "https://openai.com/api/pricing/" };
  const field = useRef<HTMLInputElement>(null);
  const busy = useRef(false);
  const active = useRef<AbortController | null>(null);
  const [pending, setPending] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState(false);

  async function act(action: "save" | "remove" | "models") {
    if (busy.current) return;
    if (action === "remove" && !window.confirm(text("Remove the API key saved on this computer?", "Να αφαιρεθεί το κλειδί API από αυτόν τον υπολογιστή;"))) return;
    if (action === "models" && !window.confirm(text(
      `Check the configured key and list models from ${name}? No study content is sent.`,
      `Να ελεγχθεί το αποθηκευμένο κλειδί και να ληφθεί η λίστα μοντέλων από το ${name}; Δεν στέλνεται υλικό μελέτης.`))) return;
    onVerified(false);
    const controller = new AbortController();
    active.current = controller;
    busy.current = true;
    setPending(true); setError(false); setStatus("");
    try {
      if (action === "models") {
        const response = await directApiRequest<{ models: ChatGptPlanModel[] }>(provider, "models", { confirmProviderCheck: true }, controller.signal);
        onModels(response.models);
        onVerified(response.models.length > 0);
        setStatus(response.models.length ? text(`Models loaded. Select ${name} in the Talk Bar.`, `Τα μοντέλα φορτώθηκαν. Επίλεξε ${name} στην Talk Bar.`)
          : text("No supported text models are available to this key.", "Δεν υπάρχουν υποστηριζόμενα μοντέλα κειμένου για αυτό το κλειδί."));
      } else {
        const key = field.current?.value.trim();
        if (field.current) field.current.value = "";
        const response = await directApiRequest<{ configured: boolean }>(provider, action, action === "save" ? { key } : {}, controller.signal);
        onModels([]);
        onStatus(response.configured);
        setStatus(response.configured ? text("Key saved on this computer.", "Το κλειδί αποθηκεύτηκε σε αυτόν τον υπολογιστή.")
          : text("Key removed from this computer.", "Το κλειδί αφαιρέθηκε από αυτόν τον υπολογιστή."));
      }
    } catch (failure) {
      if (!controller.signal.aborted) {
        if (action === "models") onModels([]);
        setError(true);
        setStatus(failure instanceof Error ? failure.message : text(`${name} setup failed.`, `Η ρύθμιση του ${name} απέτυχε.`));
      }
    } finally { active.current = null; busy.current = false; setPending(false); }
  }

  return <div className="studyapp-talk-web-key">
    <small>{provider === "openai-api" ? text("Uses your own API key. API usage is billed separately from ChatGPT Plus. The key stays protected on this Windows account.",
      "Χρησιμοποιεί δικό σου κλειδί API. Η χρήση χρεώνεται ξεχωριστά από το ChatGPT Plus. Το κλειδί φυλάσσεται προστατευμένο σε αυτόν τον λογαριασμό Windows.") : text(`Use your own ${name} key. Provider charges and terms apply. The key stays protected on this Windows account.`, `Χρησιμοποίησε δικό σου κλειδί ${name}. Ισχύουν οι χρεώσεις και όροι του παρόχου. Το κλειδί φυλάσσεται προστατευμένο σε αυτόν τον λογαριασμό Windows.`)}</small>
    {provider === "claude-api" && <small>{text("Use a workspace-scoped developer API key.", "Χρησιμοποίησε κλειδί API για συγκεκριμένο χώρο εργασίας.")}</small>}
    <div className="studyapp-talk-web-key-actions"><a href={links.keys} target="_blank" rel="noopener noreferrer">{text("Manage API keys", "Διαχείριση κλειδιών API")}</a>
      <a href={links.pricing} target="_blank" rel="noopener noreferrer">{text("API pricing", "Χρεώσεις API")}</a></div>
    <form className="studyapp-talk-web-key-form" onSubmit={(event) => { event.preventDefault(); void act("save"); }} autoComplete="off">
      <label>{text(`${name} key`, `Κλειδί ${name}`)} <input ref={field} type="password" autoComplete="new-password" autoCapitalize="none" spellCheck={false} disabled={pending} maxLength={4096} /></label>
      <div className="studyapp-talk-web-key-actions">
        <button className="button secondary" type="submit" disabled={pending}>{text("Save API key", "Αποθήκευση κλειδιού API")}</button>
        <button className="button secondary" type="button" disabled={pending || !configured} onClick={() => void act("remove")}>{text("Remove API key", "Αφαίρεση κλειδιού API")}</button>
        <button className="button secondary" type="button" disabled={pending || !configured} onClick={() => void act("models")}>{text("Check key and load models", "Έλεγχος κλειδιού και φόρτωση μοντέλων")}</button>
        {pending && <button className="button secondary" type="button" onClick={() => active.current?.abort()}>{text("Cancel", "Ακύρωση")}</button>}
      </div>
    </form>
    {status && <small role={error ? "alert" : "status"}>{status}</small>}
  </div>;
}
