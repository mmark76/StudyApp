import { useEffect, useRef, useState } from "react";
import { useLanguage } from "../../i18n/LanguageContext";
import { checkLocalUpdate, installLocalUpdate } from "./localUpdates";
import { retireLocalPwaWorker } from "../../app/localPwaRetirement";

export function LocalUpdateSettings() {
  const { text } = useLanguage();
  const installedTag = __APP_BUILD_ID__.split("_")[0];
  const pending = useRef<AbortController | null>(null);
  const [state, setState] = useState<"checking" | "ready" | "current" | "error" | "installing" | "installError">("checking");
  const [updateTag, setUpdateTag] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 10000);
    let active = true;
    void checkLocalUpdate(installedTag, controller.signal).then(result => {
      if (!active) return;
      if (result.kind === "available") setUpdateTag(result.tag);
      setState(result.kind === "available" ? "ready" : "current");
    }).catch(() => { if (active) setState("error"); }).finally(() => window.clearTimeout(timeout));
    return () => { active = false; controller.abort(); window.clearTimeout(timeout); };
  }, [installedTag]);

  async function install() {
    if (pending.current || !updateTag) return;
    const controller = new AbortController();
    pending.current = controller;
    setState("installing");
    try {
      await installLocalUpdate(updateTag, controller.signal);
      await retireLocalPwaWorker();
      window.top?.location.reload();
    } catch {
      setState("installError");
    } finally {
      pending.current = null;
    }
  }

  return (
    <section className="content-panel appearance-settings-section" aria-labelledby="local-update-heading">
      <h3 id="local-update-heading">{text("Updates", "Ενημερώσεις")}</h3>
      <p>{text("Installed version:", "Εγκατεστημένη έκδοση:")} {installedTag}</p>
      {(state === "ready" || state === "installing" || state === "installError") ? (
        <button className="button primary" disabled={state === "installing"} type="button" onClick={() => void install()}>
          {text("Update", "Ενημέρωση")} ({updateTag})
        </button>
      ) : null}
      <p className="inline-message" role="status">
        {state === "checking" ? text("Checking for updates…", "Έλεγχος για ενημερώσεις…")
          : state === "ready" ? text("Save any work before updating. StudyApp will restart.", "Αποθήκευσε ό,τι δουλεύεις πριν την ενημέρωση. Το StudyApp θα επανεκκινηθεί.")
          : state === "current" ? text("No newer Windows version is available.", "Δεν υπάρχει νεότερη έκδοση για Windows.")
          : state === "error" ? text("Could not check for updates. Reopen Settings to retry.", "Ο έλεγχος δεν ολοκληρώθηκε. Άνοιξε ξανά τις Ρυθμίσεις για νέα προσπάθεια.")
          : state === "installing" ? text("Installing and restarting StudyApp…", "Γίνεται εγκατάσταση και επανεκκίνηση του StudyApp…")
          : text("The update could not be completed. Finish any pending sign-in and try again.", "Η ενημέρωση δεν ολοκληρώθηκε. Ολοκλήρωσε τυχόν εκκρεμή σύνδεση και δοκίμασε ξανά.")}
      </p>
    </section>
  );
}
