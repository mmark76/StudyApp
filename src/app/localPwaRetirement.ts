import { isStudyAppLocalEdition } from "../infrastructure/local-companion/localCompanionClient";

type LocalWorkerLocation = Pick<Location, "hostname" | "port" | "protocol" | "origin">;

/** Retire only StudyApp's former root service worker, and only on Local.
 *  Never clear storage or reload a page during routine startup.
 */
export async function retireLocalPwaWorker(
  locationValue: LocalWorkerLocation = window.location,
  workers: Pick<ServiceWorkerContainer, "getRegistration"> | undefined = navigator.serviceWorker,
): Promise<void> {
  if (!isStudyAppLocalEdition(locationValue) || !workers) return;
  try {
    const root = new URL("/", locationValue.origin).href;
    const script = new URL("sw.js", root).href;
    const registration = await workers.getRegistration(root);
    if (!registration || registration.scope !== root) return;
    const registered = [registration.active, registration.waiting, registration.installing]
      .filter((worker): worker is ServiceWorker => worker !== null);
    if (registered.length && registered.every(worker => worker.scriptURL === script)) {
      await registration.unregister();
    }
  } catch {
    // No browser storage permission or already retired. The official
    // version check and explicit install remain usable.
  }
}
