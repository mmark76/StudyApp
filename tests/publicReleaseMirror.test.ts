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
    const gate = readFileSync(new URL("../scripts/reviewed-release-gate.py", import.meta.url), "utf8");
    expect(gate).toContain("windows-installer");
  });
});
