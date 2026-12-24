import { useEffect, useState } from "react";
import { getChatGptPlanConnection, isStudyAppLocalEdition, WRITER_FOLDER_KEY } from "../../infrastructure/local-companion/localCompanionClient";
import { useLanguage } from "../../i18n/LanguageContext";
import type { LocalWriteFailureInjector } from "../../infrastructure/database/localWriteFailureInjector";
import {
  backgroundToneOptions,
  colorSchemeOptions,
  fontChoiceOptions,
  textSizeOptions,
  uiDensityOptions,
  type AppearanceSettings,
} from "./appearanceSettings";
import { LocalChatHistorySettings } from "./LocalChatHistorySettings";
import { LocalUpdateSettings } from "./LocalUpdateSettings";
import { LocalCleanupSettings } from "./LocalCleanupSettings";
import { useAppearanceSettings } from "./useAppearanceSettings";

const greekOptionCopy: Record<string, { label: string; description: string }> = {
  "color:amber": { label: "Κεχριμπαρί", description: "Ζεστή προεπιλεγμένη απόχρωση." },
  "color:blue": { label: "Μπλε", description: "Ήρεμη κλασική απόχρωση." },
  "color:emerald": { label: "Σμαραγδί", description: "Φρέσκια πράσινη απόχρωση." },
  "color:purple": { label: "Μωβ", description: "Βαθύτερη μωβ απόχρωση." },
  "color:slate": { label: "Γκρι", description: "Ήρεμη ουδέτερη απόχρωση." },
  "background:warm": { label: "Ζεστό κρεμ", description: "Άνετο φόντο για ανάγνωση." },
  "background:paper": { label: "Λευκό χαρτί", description: "Καθαρό λευκό περιβάλλον." },
  "background:sand": { label: "Άμμος", description: "Απαλό μπεζ φόντο." },
  "background:rose": { label: "Απαλό ροζ", description: "Ήρεμο ροζ φόντο." },
  "background:sky": { label: "Ουρανός", description: "Ανοιχτό μπλε φόντο." },
  "font:system": { label: "Γραμματοσειρά συστήματος", description: "Η γραμματοσειρά του συστήματος." },
  "font:serif": { label: "Serif", description: "Στυλ βιβλίου για μεγαλύτερα κείμενα." },
  "font:rounded": { label: "Στρογγυλεμένη", description: "Πιο απαλή γραμματοσειρά." },
  "font:mono": { label: "Monospace", description: "Τεχνική γραμματοσειρά σταθερού πλάτους." },
  "text:compact": { label: "Μικρό", description: "Μικρότερο κείμενο." },
  "text:comfortable": { label: "Άνετο", description: "Ισορροπημένο μέγεθος." },
  "text:large": { label: "Μεγάλο", description: "Μεγαλύτερο κείμενο." },
  "text:extra-large": { label: "Πολύ μεγάλο", description: "Μέγιστη ευκρίνεια." },
  "density:compact": { label: "Συμπαγές", description: "Μικρότερα κενά." },
  "density:comfortable": { label: "Άνετο", description: "Ισορροπημένες αποστάσεις." },
  "density:spacious": { label: "Ευρύχωρο", description: "Περισσότερος χώρος." },
};

interface AppearanceSettingsPageProps {
  failureInjector?: LocalWriteFailureInjector;
}

export function AppearanceSettingsPage({
  failureInjector,
}: AppearanceSettingsPageProps = {}) {
  const { language, text } = useLanguage();
  const localEdition = isStudyAppLocalEdition();
  const [windowsFeatures, setWindowsFeatures] = useState<boolean | null>(null);
  useEffect(() => {
    if (!localEdition) return;
    let active = true;
    void getChatGptPlanConnection().then(status => {
      if (active) setWindowsFeatures(status.desktopPlatform === undefined || status.desktopPlatform === "windows");
    }).catch(() => { if (active) setWindowsFeatures(true); }); // Older Windows companions remain compatible.
    return () => { active = false; };
  }, [localEdition]);
  const [writerFolder, setWriterFolder] = useState(() => {
    try { return localStorage.getItem(WRITER_FOLDER_KEY) ?? ""; } catch { return ""; }
  });
  const [writerFolderSaveStatus, setWriterFolderSaveStatus] = useState<"" | "saved" | "error">("");
  function saveWriterFolder() {
    try { localStorage.setItem(WRITER_FOLDER_KEY, writerFolder.trim()); setWriterFolderSaveStatus("saved"); }
    catch { setWriterFolderSaveStatus("error"); }
  }
  const {
    isLoading,
    isSaving,
    retryAppearanceSettings,
    saveStatus,
    settings,
    updateAppearanceSettings,
    resetAppearanceSettings,
  } = useAppearanceSettings(failureInjector);

  function update<K extends keyof AppearanceSettings>(key: K, value: AppearanceSettings[K]) {
    void updateAppearanceSettings({ [key]: value } as Partial<AppearanceSettings>);
  }

  function optionLabel(group: string, option: { value: string; label: string }): string {
    return language === "el" ? greekOptionCopy[`${group}:${option.value}`]?.label ?? option.label : option.label;
  }

  function optionDescription(group: string, option: { value: string; description: string }): string {
    return language === "el"
      ? greekOptionCopy[`${group}:${option.value}`]?.description ?? option.description
      : option.description;
  }

  return (
    <div className="stack-lg appearance-settings">
      <header className="page-heading">
        <p className="eyebrow">{text("Display", "Εμφάνιση")}</p>
        <h2>{text("Settings", "Ρυθμίσεις")}</h2>
        <p>{text("Adjust colours, font, text size and spacing.", "Ρύθμισε χρώματα, γραμματοσειρά, μέγεθος και αποστάσεις.")}</p>
      </header>

      {localEdition && windowsFeatures === true ? <LocalUpdateSettings /> : null}
      {localEdition && windowsFeatures === false && <section className="content-panel appearance-settings-section"><h3>{text("Updates", "Ενημερώσεις")}</h3><p>{text("Install a verified newer package for your operating system manually. In-app updates and obsolete Windows file cleanup are not supported here yet.", "Εγκατέστησε χειροκίνητα νεότερο επαληθευμένο πακέτο για το λειτουργικό σου σύστημα. Η ενημέρωση εντός εφαρμογής και ο καθαρισμός αρχείων Windows δεν υποστηρίζονται ακόμη.")}</p></section>}
      {localEdition && windowsFeatures === true ? <LocalCleanupSettings /> : null}
      {localEdition ? <LocalChatHistorySettings /> : null}
      {localEdition && windowsFeatures === true ? <section className="content-panel appearance-settings-section">
        <h3>{text("Writer & Translator folder", "Φάκελος Writer & Translator")}</h3>
        <div className="field-label appearance-settings-row">
          <label htmlFor="appearance-writer-folder">{text("Application folder", "Φάκελος εφαρμογής")}</label>
          <div className="appearance-writer-controls">
            <input aria-describedby="appearance-writer-help" id="appearance-writer-folder" value={writerFolder} onChange={(event) => { setWriterFolder(event.target.value); setWriterFolderSaveStatus(""); }} />
            <button className="button secondary" type="button" onClick={saveWriterFolder}>{text("Save folder", "Αποθήκευση φακέλου")}</button>
            {writerFolderSaveStatus ? <p role="status">{writerFolderSaveStatus === "saved" ? text("Folder saved on this device.", "Ο φάκελος αποθηκεύτηκε σε αυτή τη συσκευή.") : text("The folder could not be saved. Try again.", "Ο φάκελος δεν αποθηκεύτηκε. Δοκίμασε ξανά.")}</p> : null}
          </div>
          <p className="field-help" id="appearance-writer-help">{text("Enter the absolute path to the separate Writer folder containing Start Local Writer.bat. Only choose software you trust.", "Πληκτρολόγησε την πλήρη διαδρομή του ξεχωριστού φακέλου Writer που περιέχει το Start Local Writer.bat. Επίλεξε μόνο λογισμικό που εμπιστεύεσαι.")}</p>
        </div>
      </section> : null}
      <section className="content-panel appearance-settings-section">
        <div className="appearance-settings-grid">
          <div className="field-label appearance-settings-row">
            <label htmlFor="appearance-color">{text("Accent colour", "Χρώμα έμφασης")}</label>
            <select id="appearance-color" aria-describedby="appearance-color-help" disabled={isLoading || isSaving} value={settings.colorScheme} onChange={(event) => update("colorScheme", event.target.value as AppearanceSettings["colorScheme"])}>
              {colorSchemeOptions.map((option) => <option key={option.value} value={option.value}>{optionLabel("color", option)}</option>)}
            </select>
            <span className="field-help" id="appearance-color-help">{optionDescription("color", colorSchemeOptions.find((option) => option.value === settings.colorScheme) ?? colorSchemeOptions[0])}</span>
          </div>

          <div className="field-label appearance-settings-row">
            <label htmlFor="appearance-background">{text("Background colour", "Χρώμα φόντου")}</label>
            <select id="appearance-background" aria-describedby="appearance-background-help" disabled={isLoading || isSaving} value={settings.backgroundTone} onChange={(event) => update("backgroundTone", event.target.value as AppearanceSettings["backgroundTone"])}>
              {backgroundToneOptions.map((option) => <option key={option.value} value={option.value}>{optionLabel("background", option)}</option>)}
            </select>
            <span className="field-help" id="appearance-background-help">{optionDescription("background", backgroundToneOptions.find((option) => option.value === settings.backgroundTone) ?? backgroundToneOptions[0])}</span>
          </div>

          <div className="field-label appearance-settings-row">
            <label htmlFor="appearance-font">{text("Font", "Γραμματοσειρά")}</label>
            <select id="appearance-font" aria-describedby="appearance-font-help" disabled={isLoading || isSaving} value={settings.fontChoice} onChange={(event) => update("fontChoice", event.target.value as AppearanceSettings["fontChoice"])}>
              {fontChoiceOptions.map((option) => <option key={option.value} value={option.value}>{optionLabel("font", option)}</option>)}
            </select>
            <span className="field-help" id="appearance-font-help">{optionDescription("font", fontChoiceOptions.find((option) => option.value === settings.fontChoice) ?? fontChoiceOptions[0])}</span>
          </div>

          <div className="field-label appearance-settings-row">
            <label htmlFor="appearance-text">{text("Text size", "Μέγεθος κειμένου")}</label>
            <select id="appearance-text" aria-describedby="appearance-text-help" disabled={isLoading || isSaving} value={settings.textSize} onChange={(event) => update("textSize", event.target.value as AppearanceSettings["textSize"])}>
              {textSizeOptions.map((option) => <option key={option.value} value={option.value}>{optionLabel("text", option)}</option>)}
            </select>
            <span className="field-help" id="appearance-text-help">{optionDescription("text", textSizeOptions.find((option) => option.value === settings.textSize) ?? textSizeOptions[0])}</span>
          </div>

          <div className="field-label appearance-settings-row">
            <label htmlFor="appearance-density">{text("Spacing", "Αποστάσεις")}</label>
            <select id="appearance-density" aria-describedby="appearance-density-help" disabled={isLoading || isSaving} value={settings.uiDensity} onChange={(event) => update("uiDensity", event.target.value as AppearanceSettings["uiDensity"])}>
              {uiDensityOptions.map((option) => <option key={option.value} value={option.value}>{optionLabel("density", option)}</option>)}
            </select>
            <span className="field-help" id="appearance-density-help">{optionDescription("density", uiDensityOptions.find((option) => option.value === settings.uiDensity) ?? uiDensityOptions[0])}</span>
          </div>
        </div>

        <div className="button-row appearance-actions">
          <button className="button secondary" disabled={isLoading || isSaving} type="button" onClick={() => void resetAppearanceSettings()}>
            {text("Reset appearance", "Επαναφορά εμφάνισης")}
          </button>
          {saveStatus === "error" ? (
            <button
              className="button primary"
              disabled={isSaving}
              onClick={() => void retryAppearanceSettings()}
              type="button"
            >
              {text("Retry saving", "Νέα προσπάθεια αποθήκευσης")}
            </button>
          ) : null}
        </div>
        <p className="inline-message" role="status" aria-live="polite">
          {isLoading
            ? text("Loading settings…", "Φόρτωση ρυθμίσεων…")
            : saveStatus === "saving"
              ? text("Saving changes…", "Αποθήκευση αλλαγών…")
              : saveStatus === "error"
                ? text(
                    "Changes could not be saved. Your latest selection is still shown. Try again.",
                    "Οι αλλαγές δεν μπόρεσαν να αποθηκευτούν. Η τελευταία επιλογή σου παραμένει ορατή. Δοκίμασε ξανά.",
                  )
                : saveStatus === "saved"
                  ? text(
                      "Changes saved on this device.",
                      "Οι αλλαγές αποθηκεύτηκαν σε αυτή τη συσκευή.",
                    )
                  : text(
                      "Settings are stored locally on this device.",
                      "Οι ρυθμίσεις αποθηκεύονται τοπικά σε αυτή τη συσκευή.",
                    )}
        </p>
      </section>
    </div>
  );
}
