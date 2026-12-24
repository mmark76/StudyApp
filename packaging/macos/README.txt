StudyApp Local for macOS
========================

This is a portable application bundle, not a Windows installer.
The Apple Silicon and Intel packages use the same portable source/runtime;
the accompanying CI jobs qualify the native architecture separately.

Requirements
- macOS with a supported local Python 3.12 or newer. The first packages
  are tested on macOS 15 (Apple Silicon and Intel); earlier macOS versions
  are not qualified by these CI checks.
- Install Python separately from python.org or your trusted package manager.
  StudyApp does not install Python, Ollama or LM Studio automatically.
- If you want local AI, install/start Ollama or LM Studio separately and
  download a model appropriate for the computer. Manual study tools do not
  require a running model.

Open StudyApp
1. Keep the ZIP and its matching .sha256 file together and verify the checksum:
   shasum -a 256 -c <the ZIP filename>.sha256
2. Extract the ZIP. Keep the entire StudyApp.app intact. Move it to
   Applications or a folder you own if desired, then open StudyApp.app.
3. The application opens the browser at http://127.0.0.1:8767.
   Select an available local provider/model in StudyApp.
4. Use StudyApp's Stop local server action or close its browser tab.
   The server owns only its own process and ends when the session expires.
   For a terminal launch, run StudyApp.app/Contents/MacOS/StudyApp;
   Ctrl+C stops only that invocation.

The initial package is unsigned and has not been notarized by Apple.
Gatekeeper may block downloaded apps. This is a reviewed development
artifact, not a signed public installer. Do not remove quarantine or bypass
Gatekeeper. A signed/notarized distribution requires a Developer ID signing
and notarization process.

Security and limitations
- Local inference is optional. No automatic transfer to a cloud AI service.
- Web search, if enabled explicitly, uses a separate HTTPS search
  service and only the approved query plus authorization credential. A saved
  web-search key lives in the current user's macOS Keychain, not in this bundle.
  Unlock your login Keychain if access is denied. No plaintext fallback.
- Direct OpenAI API, ChatGPT sign-in, Writer for Windows, and Windows-only managed updates/
  legacy cleanup are unavailable in this initial macOS package. Local tools,
  conversation and optional history remain available as qualified by CI.
- To update the portable bundle, stop StudyApp, replace it with a new verified
  archive of the same official release, and retain your own study data. No
  automatic update or uninstallation of user data is attempted.
