import { afterEach, describe, expect, it, vi } from "vitest";
import { startLocalBrowserSession } from "../src/infrastructure/local-companion/browserSession";

vi.mock("../src/infrastructure/local-companion/localCompanionClient", () => ({
  isStudyAppLocalEdition: () => true,
}));

describe("Local browser document lifecycle", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("uses document identifiers and only a non-persisted pagehide to leave", () => {
    const listeners = new Map<string, (event: { persisted: boolean }) => void>();
    const tabId = "11111111-1111-4111-8111-111111111111";
    const fakeWindow = {
      top: null as unknown,
      addEventListener: (name: string, fn: (event: { persisted: boolean }) => void) => listeners.set(name, fn),
      setInterval: vi.fn(),
    };
    fakeWindow.top = fakeWindow;
    const fetch = vi.fn(async (_url: string, _options: RequestInit) => ({ ok: true }));
    vi.stubGlobal("window", fakeWindow);
    vi.stubGlobal("crypto", { randomUUID: () => tabId });
    vi.stubGlobal("navigator", {});
    vi.stubGlobal("fetch", fetch);

    startLocalBrowserSession();
    const bodies = () => fetch.mock.calls.map(([, options]) => JSON.parse(String(options.body)));
    expect(bodies()).toEqual([{ state: "active", tabId }]);
    expect(fakeWindow.setInterval).not.toHaveBeenCalled();
    expect(listeners.has("visibilitychange")).toBe(false);
    listeners.get("pagehide")?.({ persisted: true });
    expect(bodies()).toHaveLength(1);
    listeners.get("pageshow")?.({ persisted: true });
    listeners.get("pagehide")?.({ persisted: false });
    expect(bodies()).toEqual([
      { state: "active", tabId },
      { state: "active", tabId },
      { state: "leave", tabId },
    ]);
  });
});
