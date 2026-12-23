import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("StudyApp Local release package", () => {
  it("keeps local packaging in the verified CI and release paths", () => {
    const packageScript = readFileSync("scripts/prepare-studyapp-local-package.mjs", "utf8");
    const ciWorkflow = readFileSync(".github/workflows/ci.yml", "utf8");
    const releaseWorkflow = readFileSync(".github/workflows/release.yml", "utf8");

    // The package now copies explicit runtime files instead of recursively
    // copying the companion directory with a small blacklist. Runtime tests
    // exercise actual output and the CI additionally asserts these exclusions.
    expect(packageScript).toContain("for (const file of requiredCompanionFiles)");
    expect(packageScript).not.toContain('await cp(join(root, "local-companion"),');
    expect(ciWorkflow).toContain("node --test scripts/windows-local-package-check.cjs");
    expect(ciWorkflow).toContain('test ! -e "$RUNNER_TEMP/StudyApp-Local-Windows/local-companion/.chatgpt-plan-venv"');
    expect(packageScript).toContain("Start StudyApp Local.bat");
    expect(packageScript).toContain("Stop StudyApp Local Server.bat");
    expect(packageScript).not.toContain("Enable Launch Button.bat");
    expect(packageScript).not.toContain("Disable Launch Button.bat");
    expect(packageScript).not.toContain("protocol_launcher=");
    expect(packageScript).toContain("studyapp-local-protocol.ps1");
    expect(packageScript).not.toContain("Start-StudyApp-Local.bat");
    expect(ciWorkflow).toContain('test ! -e "$RUNNER_TEMP/StudyApp-Local-Windows/local-companion/Start-StudyApp-Local.bat"');
    expect(ciWorkflow).toContain("Verify StudyApp Local package");
    expect(ciWorkflow).toContain('test ! -e "$RUNNER_TEMP/StudyApp-Local-Windows/Enable Launch Button.bat"');
    expect(ciWorkflow).toContain('test ! -e "$RUNNER_TEMP/StudyApp-Local-Windows/Disable Launch Button.bat"');
    expect(releaseWorkflow).toContain("StudyApp-Local-Windows-Stable-v$RELEASE_VERSION.zip");
    expect(ciWorkflow).toContain("Verify Windows first-install EXE");
    expect(releaseWorkflow).toContain("Verify-Installer.ps1");
    expect(releaseWorkflow).toContain("StudyApp-Local-Windows-Setup-$tag.exe");
  });
});
