import { describe, expect, it } from "vitest";
import { resolveLocalUpdate } from "../src/features/appearance/localUpdates";

function release(tag = "v1.10.0") {
  const name = `StudyApp-Local-Windows-Stable-${tag}.zip`;
  return { tag_name: tag, prerelease: false, draft: false, assets: [{
    name, browser_download_url: `https://github.com/mmark76/StudyApp-Releases/releases/download/${tag}/${name}`,
  }, { name: `${name}.sha256`, browser_download_url: `https://github.com/mmark76/StudyApp-Releases/releases/download/${tag}/${name}.sha256` }] };
}

describe("StudyApp Local update checks", () => {
  it("offers only a newer version, comparing numbers rather than strings", () => {
    expect(resolveLocalUpdate(release(), "v1.9.9")).toMatchObject({ kind: "available", tag: "v1.10.0" });
    expect(resolveLocalUpdate(release(), "v1.10.0")).toEqual({ kind: "current" });
    expect(resolveLocalUpdate(release(), "v2.0.0")).toEqual({ kind: "current" });
  });

  it("does not offer drafts, previews, source archives or unofficial downloads", () => {
    const data = release();
    for (const metadata of [
      { ...data, draft: true }, { ...data, prerelease: true }, release("v1.2.0-beta"),
      { ...data, assets: [] }, { ...data, assets: [data.assets[0]] },
      { ...data, assets: [data.assets[0], { ...data.assets[1], browser_download_url: data.assets[1].browser_download_url.replace("StudyApp-Releases", "StudyApp") }] }, { ...data, assets: [{ ...data.assets[0], browser_download_url: "https://example.com/file.zip" }] },
    ]) expect(() => resolveLocalUpdate(metadata, "v1.7.2")).toThrow();
    expect(() => resolveLocalUpdate(data, "unknown")).toThrow();
  });
});
