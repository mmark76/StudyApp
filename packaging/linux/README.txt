StudyApp Local for Linux (portable)
===================================

1. Verify the archive using its separate SHA-256 file:
   sha256sum -c StudyApp-Local-Linux-vX.Y.Z.tar.gz.sha256
2. Extract into a new directory owned by your normal desktop user.
   Do not overwrite another installation or use sudo.
3. Requires Python 3.12+ and a desktop browser. Open a terminal in the
   extracted StudyApp-Local-Linux directory and run:
   ./Start\ StudyApp\ Local.sh
   Alternatively: sh "Start StudyApp Local.sh"
   The browser opens http://127.0.0.1:8767. Keep this terminal open.
4. Save work and choose Local Server -> Stop server, or close this
   launcher terminal / press Ctrl+C. No process-wide kill is performed.

Local Ollama and LM Studio are optional and installed independently.
Start Ollama with cloud inference disabled (OLLAMA_NO_CLOUD=1), or
start LM Studio's local server with LM Link disconnected. No model or
system dependency is installed automatically by StudyApp.

For optional online Search web using either local model provider, install
the distribution's python3-secretstorage package and use an unlocked
desktop Secret Service keyring (e.g. GNOME Keyring or KWallet with Secret
Service). Paste the key once in API Keys; no key is written to a plaintext
file. If a usable keyring is not available, web search is unavailable.
Only the explicitly approved query is sent to the chosen search service.

Local chat history is on by default unless disabled in Settings, in StudyApp / Chat History under the
chosen data folder. Settings are in XDG_DATA_HOME/MarkellosStudyApp
(default ~/.local/share/MarkellosStudyApp). Study material is not
included in this package; browser data remains in the browser profile.

Direct OpenAI API and ChatGPT account sign-in, the separate Windows Writer installer/launcher,
Windows updater and obsolete Windows file cleanup are not supported by
this initial Linux package. Download and verify newer Linux packages
manually into a fresh directory, preserving your existing personal data.

This is a portable runtime package, not a Linux distribution package or
a privileged installer. Git, Node.js and the development repository are
not needed by the user. It is not signed; verify the SHA-256 against the
officially delivered checksum before running. The app binds loopback only.
