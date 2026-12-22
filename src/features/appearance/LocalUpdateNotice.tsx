import { useLanguage } from "../../i18n/LanguageContext";
import { resolveLocalUpdate } from "./localUpdates";

export function LocalUpdateNotice({ metadata, onOpenSettings }: {
  metadata: unknown;
  onOpenSettings: (target: HTMLElement) => void;
}) {
  const { text } = useLanguage();
  let tag: string | null = null;
  try {
    const update = resolveLocalUpdate(metadata, __APP_BUILD_ID__.split("_")[0]);
    if (update.kind === "available") tag = update.tag;
  } catch { /* No trustworthy newer release: leave the notice hidden. */ }

  const label = tag ? text(`Update available · ${tag}`, `Διαθέσιμη ενημέρωση · ${tag}`) : "";
  return <>
    <span className="workspace-beta-update-announcement" role="status" aria-live="polite">{label}</span>
    {tag && <button className="workspace-beta-update-notice" type="button"
      title={text("Open Settings to review and install the update", "Άνοιξε τις Ρυθμίσεις για έλεγχο και εγκατάσταση")}
      onClick={(event) => onOpenSettings(event.currentTarget)}>{label}</button>}
  </>;
}
