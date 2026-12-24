#!/bin/sh
# Foreground server owned by this launch, no PID scanner, sudo or installs.
set -eu
cd -- "$(dirname -- "$0")"
if [ "$(id -u)" -eq 0 ]; then
  printf '%s\n' 'Run StudyApp as your normal desktop user, not root.' >&2
  exit 1
fi
if ! command -v python3 >/dev/null 2>&1 || ! python3 -c 'import sys; sys.exit(sys.version_info < (3,12))'; then
  printf '%s\n' 'StudyApp requires Python 3.12 or newer; install it from your Linux distribution.' >&2
  exit 1
fi
if [ ! -f dist/index.html ] || [ ! -f local-companion/server.py ]; then
  printf '%s\n' 'Extract the entire verified StudyApp archive before starting.' >&2
  exit 1
fi
umask 077
unset STUDYAPP_MANAGED_HOME STUDYAPP_UPDATE_READY PYTHONPATH PYTHONHOME
export PYTHONNOUSERSITE=1 PYTHONDONTWRITEBYTECODE=1
exec python3 local-companion/server.py
