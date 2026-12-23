import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";

describe("private-to-public Windows release boundary", () => {
  it("verifies runtime-only assets with the same fail-closed verifier as publication", () => {
    const run = spawnSync(process.platform === "win32" ? "python" : "python3", ["scripts/test_public_release_mirror.py"], { encoding: "utf8" });
    expect(run.error, run.error?.message).toBeUndefined();
    expect(run.status, run.stdout + run.stderr).toBe(0);
  });

  it("uses a separate credential, immutable public draft and no source push", () => {
    const text = readFileSync(new URL("../.github/workflows/publish-public-downloads.yml", import.meta.url), "utf8");
    expect(text).toContain("github.repository == 'mmark76/StudyApp'");
    expect(text).toContain("windows-installer");
    expect(text).toContain("secrets.STUDYAPP_PUBLIC_RELEASE_TOKEN");
    expect(text).toContain('repo="mmark76/StudyApp-Releases"');
    expect(text).toContain("verify-public-release.py private");
    expect(text).toContain("verify-public-release.py public-draft");
    expect(text).toContain("verify-public-release.py public-stable");
    expect(text).toContain("--draft --latest=false");
    expect(text).not.toContain("git push");
    expect(text).not.toContain("--generate-notes");
    expect(text).not.toContain("contents: write");
  });
});
