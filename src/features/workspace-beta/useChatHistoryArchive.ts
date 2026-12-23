import { useEffect, useState } from "react";
import { CHAT_HISTORY_SETTINGS_EVENT, getChatHistorySettings, readChatHistory,
  type ChatHistoryProvider, type SavedChatPair } from "../../infrastructure/local-companion/localCompanionClient";

type Archive = { scope: string; generation: string; turns: SavedChatPair[] };

/** Read the explicitly enabled local archive only. Never submits history to an AI. */
export function useChatHistoryArchive(enabled: boolean, provider: ChatHistoryProvider, connectionId?: string | null) {
  const scope = provider === "chatgpt" ? provider + ":" + (connectionId ?? "") : provider;
  const [revision, setRevision] = useState(0);
  const [archive, setArchive] = useState<Archive | null>(null);

  useEffect(() => {
    if (!enabled) return;
    const onSettingsChange = (event: StorageEvent) => {
      if (event.key !== CHAT_HISTORY_SETTINGS_EVENT) return;
      setArchive(null);
      setRevision((value) => value + 1);
    };
    window.addEventListener("storage", onSettingsChange);
    return () => window.removeEventListener("storage", onSettingsChange);
  }, [enabled]);

  useEffect(() => {
    if (!enabled || (provider === "chatgpt" && !connectionId)) return;
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)]);
    void (async () => {
      const settings = await getChatHistorySettings(signal);
      if (!settings.enabled || controller.signal.aborted) return;
      const saved = await readChatHistory(provider, connectionId, signal);
      if (!controller.signal.aborted && saved.generation === settings.generation) {
        setArchive({ scope, generation: saved.generation, turns: saved.turns });
      }
    })().catch(() => { /* Old or unavailable companions leave the in-memory chat unchanged. */ });
    return () => controller.abort();
  }, [enabled, provider, connectionId, scope, revision]);

  return enabled && archive?.scope === scope ? archive : null;
}
