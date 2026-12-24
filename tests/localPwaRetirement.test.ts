import { describe, expect, it, vi } from "vitest";
import { retireLocalPwaWorker } from "../src/app/localPwaRetirement";

const local = { hostname: "127.0.0.1", port: "8767", protocol: "http:", origin: "http://127.0.0.1:8767" };
function registration(scope = local.origin + "/", script = local.origin + "/sw.js") {
  const unregister = vi.fn(async () => true);
  const object = { scope, active: { scriptURL: script }, waiting: null, installing: null, unregister };
  const getRegistration = vi.fn(async () => object as unknown as ServiceWorkerRegistration);
  return { unregister, workers: { getRegistration } };
}

describe("Local PWA retirement", () => {
  it("unregisters only the old StudyApp root worker", async () => {
    const { unregister, workers } = registration();
    await retireLocalPwaWorker(local, workers);
    expect(workers.getRegistration).toHaveBeenCalledWith(local.origin + "/");
    expect(unregister).toHaveBeenCalledOnce();
  });
  it("keeps the web worker and unrelated registrations untouched", async () => {
    const { unregister, workers } = registration();
    await retireLocalPwaWorker({ hostname: "studyapp.example", port: "", protocol: "https:", origin: "https://studyapp.example" }, workers);
    expect(workers.getRegistration).not.toHaveBeenCalled();
    const unrelated = registration(local.origin + "/", local.origin + "/custom-worker.js");
    await retireLocalPwaWorker(local, unrelated.workers);
    expect(unrelated.unregister).not.toHaveBeenCalled();
    const otherScope = registration(local.origin + "/other/");
    await retireLocalPwaWorker(local, otherScope.workers);
    expect(otherScope.unregister).not.toHaveBeenCalled();
    expect(unregister).not.toHaveBeenCalled();
  });
  it("keeps the official updater usable when service workers are blocked", async () => {
    const workers = { getRegistration: vi.fn(async () => { throw new Error("blocked"); }) };
    await expect(retireLocalPwaWorker(local, workers)).resolves.toBeUndefined();
  });
});
