import { isDirectApiProvider, directApiProviders, directApiProviderNames } from "../../infrastructure/local-companion/localCompanionClient";
import { type CSSProperties, type FormEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { useLanguage } from "../../i18n/LanguageContext";
import { providerNames, type LocalStudyTalk, type StudyProvider } from "./useLocalStudyTalk";
import { webSearchProviderNames } from "../../infrastructure/local-companion/localCompanionClient";
import "./workspaceTalkHelp.css";
import { FeatureBetaBadge, useFeatureBetaDescription } from "./FeatureBetaBadge";

export type TalkDestination = "library" | "progress" | "flashcards" | "review" | "quiz" | "add-material";

function normalizeCommand(value: string) {
  return value.trim().toLocaleLowerCase("el").normalize("NFD")
    .replace(/\p{M}/gu, "").replace(/[.!?;;]+$/u, "").replace(/\s+/gu, " ");
}

const commands: readonly [string, TalkDestination][] = [
  ["Show my progress", "progress"], ["Δείξε την πρόοδό μου", "progress"],
  ["Open the Library", "library"], ["Άνοιξε τη Βιβλιοθήκη", "library"],
  ["Open flashcards", "flashcards"], ["Άνοιξε τις κάρτες", "flashcards"],
  ["Open review", "review"], ["Άνοιξε την επανάληψη", "review"],
  ["Open quiz", "quiz"], ["Άνοιξε το κουίζ", "quiz"],
  ["Add material", "add-material"], ["Πρόσθεσε υλικό", "add-material"],
];
const destinations = new Map(commands.map(([command, destination]) => [normalizeCommand(command), destination]));

const minimumHeight = 72;
const maximumHeight = 168;
const resizeStep = 12;

export function WorkspaceTalkBar({ onNavigate, tools, toolsStatus, talk, showAnswers, onAddOllamaModel }: {
  onNavigate: (destination: TalkDestination, trigger: HTMLElement) => void;
  tools?: ReactNode;
  toolsStatus?: string;
  talk?: LocalStudyTalk;
  showAnswers?: () => void;
  onAddOllamaModel?: () => void;
}) {
  const { text } = useLanguage();
  const betaDescription = useFeatureBetaDescription();
  const [command, setCommand] = useState("");
  const [unknown, setUnknown] = useState(false);
  const [height, setHeight] = useState(minimumHeight);
  const [drafts, setDrafts] = useState<Partial<Record<StudyProvider, string>>>({});
  const drag = useRef<{ y: number; height: number } | null>(null);
  const webHelpRef = useRef<HTMLDetailsElement>(null);
  const provider = talk?.providerSelected ? talk.provider : undefined;
  const draft = provider ? drafts[provider] ?? "" : command;
  const chatReady = talk?.chatReady;
  const webQueryTooLong = Boolean(talk?.web && talk.webReady && provider !== "chatgpt" && !isDirectApiProvider(provider) && draft.trim().length > 300);
  useEffect(() => {
    if (!chatReady) setDrafts((value) => ({ ...value, chatgpt: "" }));
  }, [chatReady]);
  useEffect(() => { setDrafts((value) => ({ ...value, chatgpt: "" })); }, [talk?.connectionId]);
  useEffect(() => {
    if (webHelpRef.current) webHelpRef.current.open = false;
  }, [provider, talk?.webProvider, talk?.webReady, talk?.web]);
  useEffect(() => {
    const closeOutside = (event: PointerEvent) => {
      const details = webHelpRef.current;
      if (details?.open && event.target instanceof Node && !details.contains(event.target)) details.open = false;
    };
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, []);


  function setDraft(value: string) {
    if (provider) setDrafts((current) => ({ ...current, [provider]: value }));
    else setCommand(value);
  }

  function restoreDraft(value: string) {
    if (provider) setDrafts((current) => current[provider] ? current : { ...current, [provider]: value });
  }

  function resize(nextHeight: number) {
    setHeight(Math.min(maximumHeight, Math.max(minimumHeight, Math.round(nextHeight))));
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (talk) {
      if (!provider || !draft.trim() || !talk.model || talk.loading || talk.sourceBlocked || talk.pending || webQueryTooLong) return;
      showAnswers?.();
      void talk.ask(draft.trim(), () => setDraft(""), () => restoreDraft(draft));
      return;
    }
    const destination = destinations.get(normalizeCommand(command));
    setUnknown(destination === undefined);
    if (!destination) return;
    const input = event.currentTarget.elements.namedItem("command");
    if (!(input instanceof HTMLTextAreaElement)) return;
    setCommand("");
    onNavigate(destination, input);
  }

  return (
    <div className="workspace-beta-talk-zone" style={{ "--talk-zone-height": `${height}px` } as CSSProperties}>
      <div
        aria-label={text("Resize Talk Bar area", "Αλλαγή ύψους ζώνης Talk Bar")}
        aria-orientation="horizontal"
        aria-valuemax={maximumHeight}
        aria-valuemin={minimumHeight}
        aria-valuenow={height}
        className="workspace-beta-talk-resizer"
        onKeyDown={(event) => {
          const sizes: Record<string, number> = {
            ArrowUp: height + resizeStep, ArrowDown: height - resizeStep, Home: minimumHeight, End: maximumHeight,
          };
          if (!Object.hasOwn(sizes, event.key)) return;
          event.preventDefault();
          resize(sizes[event.key]);
        }}
        onPointerDown={(event) => {
          if (event.button !== 0 || !event.isPrimary) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          drag.current = { y: event.clientY, height };
        }}
        onPointerMove={(event) => {
          if (!drag.current || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
          resize(drag.current.height + drag.current.y - event.clientY);
        }}
        onLostPointerCapture={() => { drag.current = null; }}
        role="separator"
        tabIndex={0}
      />
      <div className={talk ? "workspace-beta-talk-controls studyapp-talk-controls" : "workspace-beta-talk-controls"}>
        {!talk && <img alt="" className="workspace-beta-talk-avatar" height={28} src="/study-assistant-avatar.svg" width={28} />}
        <form aria-labelledby="workspace-talk-bar-label" className="workspace-beta-talk-bar" data-pending={talk?.pending ? "true" : undefined} onSubmit={submit}>
          <label className="workspace-beta-talk-label" htmlFor="workspace-talk-command" id="workspace-talk-bar-label">Talk Bar</label>
          <div className={talk ? "studyapp-talk-composer-row" : undefined}>
            {talk && <img alt="" className="workspace-beta-talk-avatar" height={28} src="/study-assistant-avatar.svg" width={28} />}
          <div className="workspace-beta-talk-input">
            <textarea
              aria-describedby="workspace-talk-hint"
              id="workspace-talk-command"
              maxLength={talk ? ((provider === "chatgpt" || isDirectApiProvider(provider)) ? 12000 : 4000) : 120}
              name="command"
              ref={talk?.composer}
              onChange={(event) => { setDraft(event.target.value); setUnknown(false); }}
              onKeyDown={(event) => {
                if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
                event.preventDefault();
                event.currentTarget.form?.requestSubmit();
              }}
              placeholder={talk ? text("Ask StudyApp AI…", "Ρώτησε το StudyApp AI…") : text("Type a StudyApp command", "Γράψε μια εντολή StudyApp")}
              required
              rows={1}
              value={draft}
            />
            {talk && <select className="workspace-beta-talk-provider" aria-label={text("AI provider", "Πάροχος AI")} aria-description={isDirectApiProvider(provider) ? betaDescription : undefined} value={provider ?? ""} onChange={(event) => {
              const next = event.currentTarget.value;
              if (next === "") {
                talk.select(null);
                return;
              }
              if (next === "ollama" || next === "chatgpt" || isDirectApiProvider(next) || next === "lm-studio") {
                if (!provider && command) { setDrafts(current => ({ ...current, [next]: command })); setCommand(""); }
                talk.select(next);
                showAnswers?.();
              }
            }}>
              <option value="">{text("Choose AI provider", "Επίλεξε πάροχο AI")}</option>
              <option value="ollama">Ollama</option>
              <option value="lm-studio">LM Studio</option>
              <option value="chatgpt" disabled={!talk.chatReady}>{talk.chatReady ? "ChatGPT" : text("ChatGPT · Connect first", "ChatGPT · Χρειάζεται σύνδεση")}</option>
              {talk.directApiSupported && directApiProviders.map(api => <option key={api} value={api} disabled={!talk.apiConfiguration[api] || !talk.apiModelLists[api].length}>{directApiProviderNames[api]} · BETA</option>)}
            </select>}
            <button aria-label={provider ? text(`Send to ${providerNames[provider]}`, `Αποστολή: ${providerNames[provider]}`) : talk ? text("Send message", "Αποστολή μηνύματος") : text("Run command", "Εκτέλεση εντολής")}
              disabled={Boolean(talk && (!provider || !draft.trim() || !talk.model || talk.pending || talk.loading || talk.sourceBlocked || webQueryTooLong))} type="submit">
              <svg aria-hidden="true" fill="none" height={talk ? 24 : 16} stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={talk ? 2 : 1.8} viewBox="0 0 24 24" width={talk ? 24 : 16}>
                <path d="M5 12h14m-6-6 6 6-6 6" />
              </svg>
            </button>
          </div>
          </div>
          {talk && <div className="studyapp-talk-models">
            <label>{text("Model", "Μοντέλο")}
              <select aria-label={text("Model", "Μοντέλο")} value={talk.model} disabled={Boolean(!provider || talk.pending || talk.loading)} onChange={(event) => talk.setModel(event.currentTarget.value)}>
                <option value="">{talk.loading ? text("Loading…", "Φόρτωση…") : text("Choose model", "Επίλεξε μοντέλο")}</option>
                {talk.models.map((model) => <option key={model.slug} value={model.slug}>{model.displayName}</option>)}
              </select>
            </label>
            <button className="button secondary" type="button" disabled={Boolean(!provider || talk.loading || talk.pending)} onClick={talk.refreshModels}>{text("Refresh models", "Ανανέωση μοντέλων")}</button>
            {provider === "ollama" && onAddOllamaModel && <button className="button secondary" type="button" aria-controls="studyapp-header-ollama" onClick={onAddOllamaModel}>{text("Add Model", "Προσθήκη μοντέλου")}</button>}
            {provider && provider !== "chatgpt" && !isDirectApiProvider(provider) && <label className="studyapp-talk-web-toggle" title={talk.webDisconnected ? text("Connect Web search in Connections.", "Σύνδεσε την αναζήτηση ιστού στις Συνδέσεις.") : !talk.webReady ? text(`Configure your ${webSearchProviderNames[talk.webProvider]} web-search key in Connections.`, `Ρύθμισε το κλειδί αναζήτησης ${webSearchProviderNames[talk.webProvider]} στις Συνδέσεις.`) : undefined}>
              <input type="checkbox" aria-description={betaDescription} aria-describedby={!talk.webReady ? "studyapp-web-key-required" : undefined}
                disabled={!talk.webReady || Boolean(talk.pending)} checked={talk.web && talk.webReady}
                onChange={(event) => talk.setWeb(event.currentTarget.checked)} />
              {text("Search web", "Αναζήτηση στον ιστό")}<FeatureBetaBadge />
            </label>}
            {provider && provider !== "chatgpt" && !isDirectApiProvider(provider) && (talk.web || !talk.webReady) && <details className="studyapp-talk-web-information" ref={webHelpRef} onKeyDown={(event) => {
              if (event.key !== "Escape" || !event.currentTarget.open) return;
              event.preventDefault();
              event.stopPropagation();
              event.currentTarget.open = false;
              event.currentTarget.querySelector("summary")?.focus();
            }}>
              <summary aria-label={text("Web search information", "Πληροφορίες αναζήτησης στον ιστό")}>
                <span>{talk.webReady ? webSearchProviderNames[talk.webProvider] : talk.webDisconnected ? text("Disconnected", "Αποσυνδεδεμένο") : text("Key required", "Απαιτείται κλειδί")}</span>
                <span aria-hidden="true">ⓘ</span>
              </summary>
              <div className="studyapp-talk-web-information-panel" role="note">
                <strong>{text("Web search", "Αναζήτηση στον ιστό")} · {webSearchProviderNames[talk.webProvider]}</strong>
                <p>{talk.webDisconnected ? text("Connect again in Connections → Web search. Your key is retained.", "Συνδέσου ξανά στις Συνδέσεις → Αναζήτηση στον ιστό. Το κλειδί διατηρείται.") : !talk.webReady ? text("Manage your API key in Connections → Web search.", "Διαχειρίσου το κλειδί API στις Συνδέσεις → Αναζήτηση στον ιστό.") : text("Your Talk Bar message (up to 300 characters) becomes the online search query only after you confirm. Files and conversation history are not shared with the search service. The selected model stays local.", "Το μήνυμα της Talk Bar (έως 300 χαρακτήρες) γίνεται το διαδικτυακό ερώτημα αναζήτησης μόνο αφού το επιβεβαιώσεις. Τα αρχεία και το ιστορικό συνομιλίας δεν κοινοποιούνται στην υπηρεσία αναζήτησης. Το επιλεγμένο μοντέλο παραμένει τοπικό.")}</p>
              </div>
            </details>}
            {provider === "chatgpt" && talk.chatContextAvailable && <label title={text("Include recent questions and answers from this chat, only after you agree.", "Συμπερίληψη πρόσφατων ερωτήσεων και απαντήσεων από αυτή τη συνομιλία, μόνο με τη συγκατάθεσή σου.")}>
              <input type="checkbox" checked={talk.chatContextSelected} disabled={Boolean(talk.pending)}
                onChange={(event) => talk.changeChatContext(event.target.checked)} />
              {text("Use recent conversation", "Χρήση πρόσφατης συνομιλίας")}
            </label>}
            {talk.pending && <button className="button secondary" type="button" onClick={() => {
              restoreDraft(talk.pending);
              talk.cancel();
            }}>{text("Cancel request", "Ακύρωση αιτήματος")}</button>}
          </div>}
          {talk && provider && provider !== "chatgpt" && !isDirectApiProvider(provider) && !talk.webReady && <small id="studyapp-web-key-required" hidden>
            {talk.webDisconnected ? text("Connect again in Connections → Web search.", "Συνδέσου ξανά στις Συνδέσεις → Αναζήτηση στον ιστό.") : text(`Search web requires ${talk.webProvider === "ollama" || talk.webProvider === "exa" ? "an" : "a"} ${webSearchProviderNames[talk.webProvider]} API key. Configure it in Connections → Web search.`, `Η αναζήτηση στον ιστό απαιτεί κλειδί API ${webSearchProviderNames[talk.webProvider]}. Ρύθμισέ το στις Συνδέσεις → Αναζήτηση στον ιστό.`)}
          </small>}
          {talk && provider && provider !== "chatgpt" && !isDirectApiProvider(provider) && talk.web && talk.webReady && (webQueryTooLong || (!talk.model && !talk.loading)) && <small className="studyapp-talk-web-key-hint studyapp-talk-web-help">
            {webQueryTooLong && <strong role="alert">{text("Shorten your search query to 300 characters.", "Μείωσε το ερώτημα αναζήτησης στους 300 χαρακτήρες.")}</strong>}
            {!talk.model && !talk.loading && <strong> {text("Choose a local model before searching.", "Επίλεξε τοπικό μοντέλο πριν την αναζήτηση.")}</strong>}
          </small>}
          <p className={`workspace-beta-talk-label workspace-beta-talk-hint${talk?.model ? " studyapp-talk-hint-model-ready" : ""}`} id="workspace-talk-hint">
            {talk ? (!provider ? text("Choose an AI provider first.", "Επίλεξε πρώτα πάροχο AI.") : talk.model ? text("Enter sends the message.", "Το Enter στέλνει το μήνυμα.") : text("Choose a model to send a message.", "Επίλεξε μοντέλο για να στείλεις μήνυμα.")) : text(
              "Local commands: Open the Library, Show my progress, Open flashcards, Open review, Open quiz, Add material.",
              "Τοπικές εντολές: Άνοιξε τη Βιβλιοθήκη, Δείξε την πρόοδό μου, Άνοιξε τις κάρτες, Άνοιξε την επανάληψη, Άνοιξε το κουίζ, Πρόσθεσε υλικό.",
            )}
          </p>
          {talk?.error && <p role="alert">{talk.error}</p>}
          {unknown ? <p role="status">{text(
            "Unknown command. Try “Open the Library” or “Show my progress”.",
            "Άγνωστη εντολή. Δοκίμασε «Άνοιξε τη Βιβλιοθήκη» ή «Δείξε την πρόοδό μου».",
          )}</p> : null}
        </form>
        {tools}
        {toolsStatus ? <p className="workspace-beta-talk-tools-status" role="status">{toolsStatus}</p> : null}
      </div>
    </div>
  );
}
