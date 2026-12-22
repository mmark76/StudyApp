import { findStudyAppLocalWindowsZip, latestStudyAppReleaseApi } from "../../shared/components/StudyAppReleaseZipLinks";

type UpdateResult = { kind: "current" } | { kind: "available"; tag: string; url: string };

export function resolveLocalUpdate(release: unknown, installedTag: string): UpdateResult {
  const zip = findStudyAppLocalWindowsZip(release);
  const parse = (tag: string) => {
    if (!/^v(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/.test(tag)) return null;
    const parts = tag.slice(1).split(".").map(Number);
    return parts.every(Number.isSafeInteger) ? parts : null;
  };
  const installed = parse(installedTag);
  const latest = zip && parse(zip.tag);
  if (!zip || !latest || !installed) throw new Error("Cannot determine the stable Windows version");
  const firstDifference = latest.findIndex((part, index) => part !== installed[index]);
  if (firstDifference === -1 || latest[firstDifference] < installed[firstDifference]) return { kind: "current" };
  return { kind: "available", ...zip };
}

export async function checkLocalUpdate(installedTag: string, signal: AbortSignal): Promise<UpdateResult> {
  const response = await fetch(latestStudyAppReleaseApi, {
    signal,
    credentials: "omit",
    redirect: "error",
    referrerPolicy: "no-referrer",
    cache: "no-cache",
    headers: { Accept: "application/vnd.github+json" },
  });
  if (!response.ok) throw new Error("Could not check the official release");
  return resolveLocalUpdate(await response.json(), installedTag);
}

export async function installLocalUpdate(tag: string, signal: AbortSignal): Promise<void> {
  const response = await fetch("/api/local-update/install", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ tag }),
    signal: AbortSignal.any([signal, AbortSignal.timeout(150000)]),
  });
  if (!response.ok || (await response.json()).ok !== true) throw new Error("Update could not be installed");
  const deadline = Date.now() + 55000;
  while (!signal.aborted && Date.now() < deadline) {
    await new Promise(resolve => window.setTimeout(resolve, 750));
    const status = await fetch("/api/local-update/version", {
      cache: "no-store",
      signal: AbortSignal.any([signal, AbortSignal.timeout(2500)]),
    }).then(r => r.json()).catch(() => null);
    if (status?.tag === tag) return;
  }
  throw new Error("Updated version was not confirmed");
}
