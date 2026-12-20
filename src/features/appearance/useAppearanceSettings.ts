import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import {
  injectLocalWriteFailure,
  type LocalWriteFailureInjector,
} from "../../infrastructure/database/localWriteFailureInjector";
import { studyDatabase } from "../../infrastructure/database/studyDatabase";
import {
  APPEARANCE_SETTINGS_KEY,
  applyAppearanceSettings,
  parseAppearanceOverrides,
  parseAppearanceSettings,
  type AppearanceSettings,
} from "./appearanceSettings";

export type AppearanceSaveStatus = "idle" | "saving" | "saved" | "error";

type AppearanceOverrides = Partial<AppearanceSettings>;

interface AppearanceChange {
  reset: boolean;
  overrides: AppearanceOverrides;
}

function getActiveTheme() {
  return document.documentElement.dataset.workspaceTheme === "dark" ? "dark" : "light";
}

function subscribeToTheme(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-workspace-theme"] });
  return () => observer.disconnect();
}

function mergeChange(previous: AppearanceOverrides, change: AppearanceChange): AppearanceOverrides {
  return { ...(change.reset ? {} : previous), ...change.overrides };
}

export function useAppearanceSettings(
  failureInjector?: LocalWriteFailureInjector,
) {
  const setting = useLiveQuery(
    async () =>
      (await studyDatabase.settings.get(APPEARANCE_SETTINGS_KEY)) ?? null,
    [],
  );
  const theme = useSyncExternalStore(subscribeToTheme, getActiveTheme);
  const persistedOverrides = useMemo(
    () => parseAppearanceOverrides(setting?.value),
    [setting?.value],
  );
  const [draftOverrides, setDraftOverrides] = useState<AppearanceOverrides | null>(null);
  const [saveStatus, setSaveStatus] =
    useState<AppearanceSaveStatus>("idle");
  const writePendingRef = useRef(false);
  const failedChange = useRef<AppearanceChange | null>(null);
  const settings = useMemo(
    () => parseAppearanceSettings(draftOverrides ?? persistedOverrides, theme),
    [draftOverrides, persistedOverrides, theme],
  );

  useEffect(() => {
    applyAppearanceSettings(settings);
  }, [settings]);

  useEffect(() => {
    if (draftOverrides && saveStatus === "saved"
      && Object.keys(draftOverrides).length === Object.keys(persistedOverrides).length
      && Object.entries(draftOverrides).every(([key, value]) => persistedOverrides[key as keyof AppearanceSettings] === value)) {
      setDraftOverrides(null);
    }
  }, [draftOverrides, persistedOverrides, saveStatus]);

  async function commitAppearanceSettings(change: AppearanceChange): Promise<boolean> {
    if (writePendingRef.current) return false;

    writePendingRef.current = true;
    setDraftOverrides(mergeChange(persistedOverrides, change));
    setSaveStatus("saving");

    try {
      await injectLocalWriteFailure(failureInjector, "appearance");
      const saved = await studyDatabase.transaction("rw", studyDatabase.settings, async () => {
        const previous = await studyDatabase.settings.get(APPEARANCE_SETTINGS_KEY);
        const value = mergeChange(parseAppearanceOverrides(previous?.value), change);
        if (Object.keys(value).length) {
          await studyDatabase.settings.put({ key: APPEARANCE_SETTINGS_KEY, value });
        } else {
          await studyDatabase.settings.delete(APPEARANCE_SETTINGS_KEY);
        }
        return value;
      });
      failedChange.current = null;
      setDraftOverrides(saved);
      setSaveStatus("saved");
      return true;
    } catch {
      failedChange.current = change;
      setSaveStatus("error");
      return false;
    } finally {
      writePendingRef.current = false;
    }
  }

  async function updateAppearanceSettings(nextSettings: AppearanceOverrides): Promise<boolean> {
    const failed = failedChange.current;
    return commitAppearanceSettings({
      reset: failed?.reset ?? false,
      overrides: { ...failed?.overrides, ...nextSettings },
    });
  }

  async function resetAppearanceSettings(): Promise<boolean> {
    return commitAppearanceSettings({ reset: true, overrides: {} });
  }

  async function retryAppearanceSettings(): Promise<boolean> {
    return failedChange.current ? commitAppearanceSettings(failedChange.current) : false;
  }

  return {
    isLoading: setting === undefined,
    isSaving: saveStatus === "saving",
    resetAppearanceSettings,
    retryAppearanceSettings,
    saveStatus,
    settings,
    updateAppearanceSettings,
  };
}
