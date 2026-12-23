import { findStudyAppLocalWindowsZip, latestStudyAppReleaseApi } from "../../shared/components/StudyAppReleaseZipLinks";

type UpdateResult = { kind: "current" } | { kind: "available"; tag: string; url: string };

export function resolveLocalUpdate(release: unknown, installedTag: string): UpdateResult {
  const zip = findStudyAppLocalWindowsZip(release);
  // The updater installs only a stable Windows ZIP paired with its exact checksum.
  const metadata = release as { assets?: unknown; draft?: unknown; prerelease?: unknown } | null;
  const stableName = zip && `StudyApp-Local-Windows-Stable-${zip.tag}.zip`;
  if (!zip || !stableName || metadata?.draft !== false || metadata?.prerelease !== false || !zip.url.endsWith(`/${stableName}`) || !Array.isArray(metadata?.assets)
    || !metadata.assets.some((asset: unknown) => {
      if (!asset || typeof asset !== "object") return false;
      const fields = asset as Record<string, unknown>;
      return fields.name === `${stableName}.sha256` && fields.browser_download_url === `${zip.url}.sha256`;
    })) throw new Error("Official Windows ZIP checksum is unavailable");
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
