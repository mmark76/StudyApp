import { describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";

describe("reviewed automatic release and manual recovery", () => {
  it("runs the actual gate CLI against eligible and skipped workflow data", () => {
    const run = spawnSync(process.platform === "win32" ? "python" : "python3", ["scripts/test_reviewed_release_gate.py"], { encoding: "utf8" });
    expect(run.error, run.error?.message).toBeUndefined();
    expect(run.status, run.stdout + run.stderr).toBe(0);
  });

});
