import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("StudyApp Local release package", () => {
  it("keeps local packaging in the verified CI and release paths", () => {
    const packageScript = readFileSync("scripts/prepare-studyapp-local-package.mjs", "utf8");

    // The package now copies explicit runtime files instead of recursively
    // copying the companion directory with a small blacklist. Runtime tests
    // exercise actual output and the CI additionally asserts these exclusions.
    expect(packageScript).toContain("for (const file of requiredCompanionFiles)");
    expect(packageScript).not.toContain('await cp(join(root, "local-companion"),');
    expect(packageScript).toContain("Start StudyApp Local.bat");
    expect(packageScript).toContain("Stop StudyApp Local Server.bat");
    expect(packageScript).not.toContain("Enable Launch Button.bat");
    expect(packageScript).not.toContain("Disable Launch Button.bat");
    expect(packageScript).not.toContain("protocol_launcher=");
    expect(packageScript).toContain("studyapp-local-protocol.ps1");
    expect(packageScript).not.toContain("Start-StudyApp-Local.bat");
  });
});
