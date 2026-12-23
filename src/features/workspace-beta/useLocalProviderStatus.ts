import { useEffect, useRef, useState } from "react";
import { getLocalModels, type LocalRunner } from "../../infrastructure/local-companion/localCompanionClient";

type ProviderStatus = { state: "checking" | "unavailable" | "available" | "empty"; modelCount: number };
const initial: Record<LocalRunner, ProviderStatus> = {
  ollama: { state: "checking", modelCount: 0 },
  "lm-studio": { state: "checking", modelCount: 0 },
};
const unavailable: Record<LocalRunner, ProviderStatus> = {
  ollama: { state: "unavailable", modelCount: 0 },
  "lm-studio": { state: "unavailable", modelCount: 0 },
};
const providers: LocalRunner[] = ["ollama", "lm-studio"];

/** Model discovery only. Never starts a runner, loads a model or submits study data. */
export function useLocalProviderStatus(enabled: boolean) {
  const [statuses, setStatuses] = useState(initial);
  const [checking, setChecking] = useState(false);
  const refresh = useRef<() => void>(() => {});
  useEffect(() => {
    if (!enabled) {
      setStatuses(initial);
      setChecking(false);
      return;
    }
    let inFlight: AbortController | null = null;
    const check = () => {
      if (inFlight || document.visibilityState === "hidden") return;
      const controller = new AbortController();
      inFlight = controller;
      setChecking(true);
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)]);
      void Promise.all(providers.map(async (provider) => {
        let next: ProviderStatus;
        try {
          const { models } = await getLocalModels(provider, signal);
          next = { state: models.length ? "available" : "empty", modelCount: models.length };
        } catch {
          next = { state: "unavailable", modelCount: 0 };
        }
        if (!controller.signal.aborted) setStatuses((current) => ({ ...current, [provider]: next }));
      })).finally(() => {
        if (!controller.signal.aborted) {
          inFlight = null;
          setChecking(false);
        }
      });
    };
    refresh.current = check;
    check();
    const timer = window.setInterval(check, 20_000);
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", check);
    return () => {
      inFlight?.abort();
      refresh.current = () => {};
      window.clearInterval(timer);
      window.removeEventListener("focus", check);
      document.removeEventListener("visibilitychange", check);
    };
  }, [enabled]);
  return { statuses: enabled ? statuses : unavailable, checking: enabled && checking,
    refresh: () => refresh.current() };
}
