import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("StudyApp Local Windows launcher", () => {
  it("accepts only the fixed protocol request and reuses the guarded local-server lifecycle", () => {
    const installLauncher = readFileSync("Enable Launch Button.bat", "utf8");
    const uninstallLauncher = readFileSync("Disable Launch Button.bat", "utf8");
    const installer = readFileSync("local-companion/install-studyapp-local-launcher.ps1", "utf8");
    const uninstaller = readFileSync("local-companion/uninstall-studyapp-local-launcher.ps1", "utf8");
    const handler = readFileSync("local-companion/studyapp-local-protocol.ps1", "utf8");
    const server = readFileSync("local-companion/server.py", "utf8");

    expect(installLauncher).not.toContain("-InstallRoot");
    expect(uninstallLauncher).not.toContain("-InstallRoot");
    expect(installer).toContain('Join-Path $PSScriptRoot ".."');
    expect(uninstaller).toContain('Join-Path $PSScriptRoot ".."');
    expect(installer).not.toContain("Resolve-Path -LiteralPath $InstallRoot");
    expect(uninstaller).not.toContain("Resolve-Path -LiteralPath $InstallRoot");
    expect(installer).toContain("HKCU:\\Software\\Classes\\studyapp-local");
    expect(installer).toContain("StudyAppInstallRoot");
    expect(uninstaller).toContain("registered StudyApp Local Launcher belongs to a different extracted package");
    expect(handler).toContain('$uri.Scheme -ne "studyapp-local"');
    expect(handler).toContain('$uri.Host -notin @("open", "stop", "start", "stop-local")');
    expect(handler).toContain('$uri.UserInfo');
    expect(handler).toContain('$uri.Fragment');
    expect(handler).toContain('"stop-studyapp-local.ps1"');
    expect(handler).toContain("$LASTEXITCODE -ne 0");
    expect(handler).toContain("If another application is using this port, close it and try again.");
    expect(handler).toContain("Καμία άλλη εφαρμογή δεν σταμάτησε.");
    expect(handler).not.toContain("choose a different port");
    expect(handler).toContain('"http://127.0.0.1:8767/#/workspace-beta"');
    expect(handler).toContain('BeginConnect("127.0.0.1", 8767');
    expect(handler).toContain("$stopScript -Port 8767 -QuietIfNotRunning");
    expect(handler).toContain('"stop-verified-studyapp-local.ps1"');
    expect(handler).toContain('MessageBoxResult]::No');
    expect(handler).toContain("StudyApp Local cannot start until it is available.");
    const safeStop = readFileSync("local-companion/stop-verified-studyapp-local.ps1", "utf8");
    expect(safeStop).toContain("Test-VerifiedStudyAppProcess");
    expect(safeStop).toContain("$same.CreationDate -ne $owner.CreationDate");
    expect(safeStop).not.toMatch(/Stop-Process\s+-Name|taskkill/i);
    const stopper = readFileSync("local-companion/stop-studyapp-local.ps1", "utf8");
    expect(stopper).toContain("[switch]$QuietIfNotRunning");
    expect(stopper).toContain("if (-not $QuietIfNotRunning)");
    expect(stopper).toContain("Port $Port is in use by a process that is not StudyApp Local");
    expect(server).toContain("PORT = 8767");
    expect(server).toContain('os.environ.get("STUDYAPP_LOCAL_SUPPRESS_BROWSER") != "1"');
    expect(server).toContain('print("SERVER RUNNING", flush=True)');
    expect(server).toContain('print("This Terminal runs the StudyApp Local server.", flush=True)');
    expect(server).toContain('print("Keep this Terminal running. You can minimize it, but do not close it.", flush=True)');
    expect(server.indexOf('with StudyAppLocalServer((HOST, PORT), Handler) as server')).toBeLessThan(
      server.indexOf('print("SERVER RUNNING", flush=True)'),
    );
  });
});
