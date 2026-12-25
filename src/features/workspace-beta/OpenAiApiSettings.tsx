import { ConnectionHelp, ConnectionCostDetail, directApiCosts } from "./ConnectionCostBadge";
import { useRef, useState } from "react";
import { useLanguage } from "../../i18n/LanguageContext";
import { directApiRequest, directApiProviderMetadata, type DirectApiProvider, type ChatGptPlanModel } from "../../infrastructure/local-companion/localCompanionClient";

export function OpenAiApiSettings({ provider = "openai-api", configured, onStatus, onModels, onVerified }: {
  provider?: DirectApiProvider;
  configured: boolean | null;
  onStatus: (configured: boolean) => void;
  onModels: (models: ChatGptPlanModel[]) => void;
  onVerified: (verified: boolean) => void;
}) {
  const { text } = useLanguage();
  const metadata = directApiProviderMetadata[provider];
  const name = metadata.label;
  const catalogOnly = metadata.discovery === "catalog";
  const runpod = provider === "runpod-api";
  const endpoint = useRef<HTMLInputElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const busy = useRef(false);
  const active = useRef<AbortController | null>(null);
  const [pending, setPending] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState(false);

  async function act(action: "save" | "remove" | "models") {
    if (busy.current) return;
    if (action === "save" && runpod && !window.confirm(text(
      "Save your own existing RunPod Serverless vLLM endpoint ID and its restricted key? StudyApp does not create endpoints or Pods. No online request is made now.",
      "Να αποθηκευτούν το ID του δικού σου υφιστάμενου endpoint RunPod Serverless vLLM και το περιορισμένο κλειδί του; Το StudyApp δεν δημιουργεί endpoints ή Pods. Δεν γίνεται τώρα διαδικτυακό αίτημα."))) return;
    if (action === "remove" && !window.confirm(runpod ? text("Remove the RunPod endpoint ID and key saved on this computer? This does not stop or delete your cloud endpoint.", "Να αφαιρεθούν το ID του RunPod endpoint και το κλειδί από αυτόν τον υπολογιστή; Δεν διακόπτεται ούτε διαγράφεται το endpoint στο cloud.") : text("Remove the API key saved on this computer?", "Να αφαιρεθεί το κλειδί API από αυτόν τον υπολογιστή;"))) return;
    if (action === "models" && !window.confirm(runpod ? text(
      "Check your saved RunPod endpoint and load its model list? This sends no study material but may wake Serverless workers and incur charges. It does not test inference.",
      "Να ελεγχθεί το αποθηκευμένο RunPod endpoint και να ληφθούν τα μοντέλα του; Δεν αποστέλλεται υλικό μελέτης, αλλά μπορεί να ενεργοποιηθούν Serverless workers και να υπάρξουν χρεώσεις. Δεν δοκιμάζεται η παραγωγή απάντησης. Η ακύρωση μπορεί να μην τερματίσει το ήδη υποβληθέν αίτημα.") : catalogOnly
      ? text(`Load the supported text model catalog for ${name}? This does not verify your key online or send study content.`,
          `Να φορτωθεί ο κατάλογος υποστηριζόμενων μοντέλων κειμένου για το ${name}; Δεν επαληθεύεται διαδικτυακά το κλειδί και δεν αποστέλλεται υλικό μελέτης.`)
      : text(
          `Check the configured key and list models from ${name}? No study content is sent.`,
          `Να ελεγχθεί το αποθηκευμένο κλειδί και να ληφθεί η λίστα μοντέλων από το ${name}; Δεν στέλνεται υλικό μελέτης.`))) return;
    onVerified(false);
    if (runpod && action === "models") onModels([]);
    const controller = new AbortController();
    active.current = controller;
    busy.current = true;
    setPending(true); setError(false); setStatus("");
    try {
      if (action === "models") {
        const response = await directApiRequest<{ models: ChatGptPlanModel[]; verified?: boolean }>(provider, "models", { confirmProviderCheck: true }, controller.signal);
        if (!Array.isArray(response.models) || response.models.some(item =>
          !item || typeof item.slug !== "string" || !item.slug || typeof item.displayName !== "string" || !item.displayName)) {
          throw new Error(text("The model list is invalid.", "Η λίστα μοντέλων είναι μη έγκυρη."));
        }
        // Older direct adapters return only models after an authenticated list.
        // The new catalog-only adapters never claim that a saved key was verified.
        const legacyList = provider === "openai-api" || provider === "claude-api" || provider === "gemini-api";
        const verified = !catalogOnly && (response.verified === true || (legacyList && response.verified === undefined))
          && response.models.length > 0;
        onModels(response.models);
        onVerified(verified);
        setStatus(response.models.length ? (catalogOnly
          ? text(`Supported models loaded. Select ${name} in the Talk Bar. Key not verified; the provider checks access on your first approved request.`,
              `Τα υποστηριζόμενα μοντέλα φορτώθηκαν. Επίλεξε ${name} στην Talk Bar. Το κλειδί δεν έχει επαληθευτεί· ο πάροχος θα ελέγξει την πρόσβαση στο πρώτο εγκεκριμένο αίτημα.`)
          : runpod ? text("Endpoint model list loaded. Select RunPod API and a chat-capable model. Inference has not been tested.", "Φορτώθηκε η λίστα μοντέλων του endpoint. Επίλεξε RunPod API και μοντέλο συνομιλίας. Η παραγωγή απάντησης δεν έχει δοκιμαστεί.")
          : text(`Models loaded. Select ${name} in the Talk Bar.`, `Τα μοντέλα φορτώθηκαν. Επίλεξε ${name} στην Talk Bar.`))
          : text("No supported text models are available to this key.", "Δεν υπάρχουν υποστηριζόμενα μοντέλα κειμένου για αυτό το κλειδί."));
      } else {
        const key = field.current?.value.trim();
        if (field.current) field.current.value = "";
        const endpointId = endpoint.current?.value.trim();
        if (endpoint.current) endpoint.current.value = "";
        const body = action === "save" ? (runpod ? { key, endpointId, confirmOwnEndpoint: true } : { key }) : {};
        const response = await directApiRequest<{ configured: boolean }>(provider, action, body, controller.signal);
        onModels([]);
        onStatus(response.configured);
        setStatus(runpod ? (response.configured ? text("Endpoint ID and key saved locally.", "Το ID του endpoint και το κλειδί αποθηκεύτηκαν τοπικά.") : text("Endpoint ID and key removed locally.", "Το ID του endpoint και το κλειδί αφαιρέθηκαν τοπικά.")) : (response.configured ? text("Key saved on this computer.", "Το κλειδί αποθηκεύτηκε σε αυτόν τον υπολογιστή.")
          : text("Key removed from this computer.", "Το κλειδί αφαιρέθηκε από αυτόν τον υπολογιστή.")));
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
    <ConnectionHelp><ConnectionCostDetail cost={directApiCosts[provider]} provider={provider} />
    <small>{provider === "openai-api" ? text("Uses your own API key. API usage is billed separately from ChatGPT Plus. The key stays protected on this Windows account.",
      "Χρησιμοποιεί δικό σου κλειδί API. Η χρήση χρεώνεται ξεχωριστά από το ChatGPT Plus. Το κλειδί φυλάσσεται προστατευμένο σε αυτόν τον λογαριασμό Windows.") : text(`Use your own ${name} key. Provider charges and terms apply. The key stays protected on this Windows account.`, `Χρησιμοποίησε δικό σου κλειδί ${name}. Ισχύουν οι χρεώσεις και όροι του παρόχου. Το κλειδί φυλάσσεται προστατευμένο σε αυτόν τον λογαριασμό Windows.`)}</small>
    {provider === "claude-api" && <small>{text("Use a workspace-scoped developer API key.", "Χρησιμοποίησε κλειδί API για συγκεκριμένο χώρο εργασίας.")}</small>}
    {provider === "qwen-api" && <small>{text("Use a standard Model Studio API key for the Singapore region (DashScope international endpoint).", "Χρησιμοποίησε κανονικό κλειδί API Model Studio για την περιοχή Σιγκαπούρης (διεθνές endpoint DashScope).")}</small>}
    {runpod && <small>{text("Use only your own existing Serverless vLLM endpoint and an API key restricted to that endpoint. Checks and requests can wake billable workers; cancelling or removing this connection does not stop cloud resources. No Pods or shared Model APIs are managed here.", "Χρησιμοποίησε μόνο δικό σου υφιστάμενο Serverless vLLM endpoint και κλειδί API με πρόσβαση μόνο σε αυτό. Έλεγχοι και αιτήματα μπορεί να ενεργοποιήσουν χρεώσιμους workers· η ακύρωση ή αφαίρεση της σύνδεσης δεν διακόπτει πόρους cloud. Δεν γίνεται διαχείριση Pods ή κοινόχρηστων Model APIs.")}</small>}
    {runpod && <div className="studyapp-talk-web-key-actions"><a href="https://docs.runpod.io/serverless/vllm/openai-compatibility" target="_blank" rel="noopener noreferrer">{text("Set up your own endpoint", "Ρύθμιση δικού σου endpoint")}</a></div>}
    {provider === "glm-api" && <small>{text("Use a standard Z.ai API key, not the dedicated Coding Plan endpoint.", "Χρησιμοποίησε κανονικό κλειδί API Z.ai, όχι το ειδικό endpoint του Coding Plan.")}</small>}
    </ConnectionHelp>
    <div className="studyapp-talk-web-key-actions"><a href={metadata.keys} target="_blank" rel="noopener noreferrer">{text("Manage API keys", "Διαχείριση κλειδιών API")}</a>
      <a href={metadata.pricing} target="_blank" rel="noopener noreferrer">{text("API pricing", "Χρεώσεις API")}</a></div>
    <form className="studyapp-talk-web-key-form" onSubmit={(event) => { event.preventDefault(); void act("save"); }} autoComplete="off">
      {runpod && <label>{text("Existing Serverless endpoint ID", "ID υφιστάμενου Serverless endpoint")} <input ref={endpoint} type="text" required autoComplete="off" autoCapitalize="none" spellCheck={false} disabled={pending} minLength={8} maxLength={32} pattern="[a-z0-9]{8,32}" /></label>}
      <label>{text(`${name} key`, `Κλειδί ${name}`)} <input ref={field} type="password" autoComplete="new-password" autoCapitalize="none" spellCheck={false} disabled={pending} maxLength={4096} /></label>
      <div className="studyapp-talk-web-key-actions">
        <button className="button secondary" data-api-action="save" type="submit" disabled={pending}>{runpod ? text("Save endpoint & key", "Αποθήκευση endpoint και κλειδιού") : text("Save API key", "Αποθήκευση κλειδιού API")}</button>
        <button className="button secondary" data-api-action="remove" type="button" disabled={pending || !configured} onClick={() => void act("remove")}>{runpod ? text("Remove endpoint & key", "Αφαίρεση endpoint και κλειδιού") : text("Remove API key", "Αφαίρεση κλειδιού API")}</button>
        <button className="button secondary" data-api-action="models" type="button" disabled={pending || !configured} onClick={() => void act("models")}>{runpod ? text("Check endpoint and load models", "Έλεγχος endpoint και φόρτωση μοντέλων") : catalogOnly ? text("Load supported models", "Φόρτωση υποστηριζόμενων μοντέλων") : text("Check key and load models", "Έλεγχος κλειδιού και φόρτωση μοντέλων")}</button>
        {pending && <button className="button secondary" type="button" onClick={() => active.current?.abort()}>{text("Cancel", "Ακύρωση")}</button>}
      </div>
    </form>
    {status && <small className="studyapp-connection-result" data-tone={error ? "error" : "neutral"} role={error ? "alert" : "status"}>{status}</small>}
  </div>;
}
