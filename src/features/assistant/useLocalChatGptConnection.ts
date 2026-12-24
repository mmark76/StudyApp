import { useCallback, useEffect, useRef, useState } from "react";
import {
  getChatGptPlanConnection,
  LocalCompanionError,
  prepareChatGptPlanConnection,
  removeChatGptPlanConnection,
  startChatGptPlanConnection,
  type ChatGptPlanConnectionStatus,
} from "../../infrastructure/local-companion/localCompanionClient";

type ConnectionAction = "prepare" | "connect" | "disconnect";

export function useLocalChatGptConnection(enabled: boolean) {
  // Undefined during the initial check, null when the companion is unreachable.
  const [status, setStatus] = useState<ChatGptPlanConnectionStatus | null>();
  const [busy, setBusy] = useState<ConnectionAction | null>(null);
  const [error, setError] = useState<ConnectionAction | null>(null);
  const [setupStarted, setSetupStarted] = useState(false);
  const actionInFlight = useRef(false);
  const readInFlight = useRef<number | null>(null);
  const revision = useRef(0);

  const refresh = useCallback(async () => {
    if (actionInFlight.current || readInFlight.current !== null) return;
    const current = ++revision.current;
    readInFlight.current = current;
    try {
      const result = await getChatGptPlanConnection();
      if (revision.current === current) {
        setStatus(result);
        if (result.preparationRequired === false) setSetupStarted(false);
      }
    } catch {
      if (revision.current === current) setStatus(null);
    } finally {
      if (readInFlight.current === current) readInFlight.current = null;
    }
  }, []);

  useEffect(() => {
    if (!enabled) return;
    void refresh();
    window.addEventListener("focus", refresh);
    const timer = window.setInterval(() => void refresh(), 2000);
    return () => {
      revision.current += 1;
      readInFlight.current = null;
      window.removeEventListener("focus", refresh);
      window.clearInterval(timer);
    };
  }, [enabled, refresh]);

  async function run(action: ConnectionAction): Promise<ChatGptPlanConnectionStatus | undefined> {
    if (!status || status.chatGptSupported === false || actionInFlight.current) return;
    actionInFlight.current = true;
    revision.current += 1;
    setBusy(action);
    setError(null);
    try {
      if (action === "prepare") {
        const result = await prepareChatGptPlanConnection();
        setSetupStarted(result.state === "SETUP_STARTED");
        setStatus(await getChatGptPlanConnection());
      } else {
        const result = action === "connect"
          ? await startChatGptPlanConnection()
          : await removeChatGptPlanConnection();
        setStatus(result);
        return result;
      }
    } catch (cause) {
      if (cause instanceof LocalCompanionError) {
        setError(action);
        if (cause.setupRequired) setStatus({ ...status, preparationRequired: true });
      } else {
        setStatus(null);
      }
    } finally {
      actionInFlight.current = false;
      setBusy(null);
    }
  }

  return { status, busy, error, setupStarted, run, refresh };
}
