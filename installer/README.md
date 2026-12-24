# Verified Windows first-install Setup

The installer is a small, unsigned, Windows .NET Framework executable using
the same normal Setup pattern as Writer & Translator. It embeds the **exact
versioned Windows ZIP** and the ZIP's SHA-256. It does not contain a full Git
checkout, developer dependencies, test code, source maps or credential state.
The portable ZIP contains the built browser assets, explicit Python/PowerShell
runtime allowlist, runtime README, batch launchers (including Easy Start) and release metadata.
Compiled JavaScript and Python runtime code are necessarily inspectable; this
is a distribution boundary, not a way to make running code secret.

## User flow

- Download the matching EXE and SHA-256 from the authorized GitHub release
  while signed in; compare the SHA-256 before opening the EXE. The repository
  is private; an unauthenticated download or in-app update may fail.
- Run the EXE and click Install. The default destination uses Windows' actual
  Documents known folder, then creates StudyApp/App. A different existing
  parent may be chosen. No elevation, registry edits, background setup or
  dependency installation is performed by the EXE itself.
- Python 3.10+ for Windows is needed. Opening the desktop shortcut (or the
  same Start StudyApp Local.bat) automatically checks installed Python first
  and, only if missing, offers the official Python 3.12 Windows Package Manager
  package. If declined, unavailable or unsuccessful, it gives manual guidance.
  The launcher reuses or creates its own local environment; no pip install is
  required for the basic application. On first start it separately offers
  optional Ollama and the qwen2.5:0.5b starter (~398 MB) with individual
  approval dialogs. It uses a temporary cloud-disabled StudyApp-owned local
  server for the optional model download and does not change external Ollama.
  Skipping optional AI never blocks StudyApp; Easy Start StudyApp.bat allows
  deliberate retry later. LM Studio remains optional and separate. Neither
  Node.js nor Git is needed by users.
- Setup creates **StudyApp** on the current Windows user's Desktop, pointing to
  the existing installed start batch file. Open that shortcut to start StudyApp,
  or explicitly opt in to starting it after installation. If the shortcut is
  missing, choose the installation's parent in Setup and use **Create / repair shortcut
  for existing StudyApp** without reinstalling. For an
  existing managed update, obtain the verified Setup EXE matching the **active
  version** and select that button. It verifies the active Easy Start files
  against its embedded reviewed payload and recognizes exact standard legacy
  launcher bytes before adding the verified **StudyApp Start.bat** and
  **Easy Start StudyApp.bat** to the original App folder, only if missing.
  The recognized desktop shortcut points to the stable App-root launcher,
  which chooses the active version's Easy Start helper and managed server.
  Existing files with different bytes are refused, never overwritten.
  The original Start StudyApp Local.bat remains untouched (it may be executing).
  A later rollback without the Easy Start helper still permits core startup.
  Unrecognized or customized launchers and unrelated shortcuts are not changed.
  Ordinary Update does not silently alter desktop shortcuts or replace the
  original running BAT. Keep the guarded stop file.
- Setup refuses an existing App folder, even if it is incomplete. It does not
  upgrade, overwrite or uninstall it. A new stage is extracted only from the
  embedded verified archive and moved into place without overwriting existing
  data. Sibling data / chat history and browser storage are untouched. For
  upgrades keep the existing update path, or obtain an approved portable
  package privately and retain the prior folder while checking the new version.
  Manually retire only an old application folder after stopping it and backing
  up your data. The installer does not remove any user files.

## Maintainer verification

`Build-Installer.ps1` validates the exact checked-out Git source and the input
ZIP's matching version and SHA-256. The Windows Framework C# compiler builds a
non-elevated executable embedding the already-staged ZIP, and creates a
version-matched EXE checksum file. This is not a code signature. Windows may
show an unsigned-app or SmartScreen warning; never bypass security warnings
for an installer obtained from an unverified source.

`Verify-Installer.ps1` runs the compiled EXE in verification mode, constructs
both language versions of the normal UI, installs into a temporary directory
with a space in its name, checks every installed file byte-for-byte, verifies
release metadata, verifies the actual Windows desktop shortcut target and working directory in a
fixture Desktop, recovery without reinstalling, collision preservation, refusal
 to replace existing App and preservation
of sibling history/data. It tests blocked junction paths, traversal, case
duplicates and incomplete archives. No browser, local AI or ChatGPT account
is contacted by these tests. Interaction with a real user's Windows setup
screen and installed Python/AI providers still needs a real Windows smoke test.

The private CI job stores only the verified EXE and digest as restricted
workflow artifacts. The manual release workflow independently packages the
reviewed main SHA, verifies the EXE embedding the exact release ZIP on Windows,
then verifies all six assets' SHA-256 and sizes in a draft before publishing
the release. It never publishes an installer for a failed or incomplete job.
No public download link, token distribution or new remote updater is provided.
The portable ZIP remains an alternative.
