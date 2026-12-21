import { describe, expect, it } from "vitest";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { renderDownloadPage, stageDownloadPage } from "../scripts/stage-pages-download.mjs";

const tag = "v1.7.1";
const name = `StudyApp-Local-Windows-Stable-${tag}.zip`;
const browser_download_url = `https://github.com/mmark76/StudyApp/releases/download/${tag}/${name}`;
const release = { tag_name: tag, draft: false, prerelease: false, assets: [{ name, browser_download_url, size: 1024 }] };
const template = await readFile(new URL("../ops/pages-download.html", import.meta.url), "utf8");

describe("StudyApp download-only site", () => {
  it("uses the verified stable Windows download, not the source archive", () => {
    const html = renderDownloadPage(template, release);
    expect(html).toContain(`href="${browser_download_url}"`);
    expect(html).toContain(`/blob/main/README.md`);
    expect(html).toContain(`/blob/${tag}/local-companion/README.md`);
    expect(html.match(/class="download"/gu)).toHaveLength(1);
    expect(html).not.toMatch(/__STUDYAPP_|<script|workspace-beta|manifest\.webmanifest/iu);
  });

  it.each([
    { ...release, tag_name: 'v1.7.1"broken' },
    { ...release, prerelease: true },
    { ...release, draft: true },
    { ...release, assets: [] },
    { ...release, assets: [{ name, browser_download_url: "https://example.com/other.zip", size: 1024 }] },
  ])("rejects malformed or unavailable downloads", (invalidRelease) => {
    expect(() => renderDownloadPage(template, invalidRelease)).toThrow();
  });

  it("stages only the landing, fallback and retired Web worker", async () => {
    const dir = await mkdtemp(join(tmpdir(), "studyapp-pages-"));
    const output = join(dir, "pages");
    try {
      await stageDownloadPage(release, output);
      expect((await readdir(output)).sort()).toEqual(["404.html", "index.html", "sw.js"]);
      expect(await readFile(join(output, "404.html"), "utf8")).toBe(await readFile(join(output, "index.html"), "utf8"));
      expect(await readFile(join(output, "sw.js"), "utf8")).toContain("self.registration.unregister()");
      await expect(stageDownloadPage(release, output)).rejects.toThrow();
    } finally { await rm(dir, { recursive: true, force: true }); }
  });
});
