#!/bin/bash
# Run a Python script with this machine's Python 3, passing args, stdin and the exit code through.
# Tries every python3 and python on PATH, then py -3 (the Windows launcher), and uses the first that really runs
# Python 3. A quick probe skips the Microsoft Store stub (it answers `command -v` but cannot run code), a py with no
# Python 3 behind it and a Python 2. On a Mac, /usr/bin/python3 is skipped unless the command line tools are
# installed, so the run never raises the install dialog. Same approach as clawyer-superengine's hooks/run-py.sh.
# No working Python: exit 127 with one plain line on stderr.
# usage: bash "${CLAUDE_PLUGIN_ROOT}/scripts/run-py.sh" <script.py> [args...]
s="$1"; shift
args=("$@")
try() { "$@" -c 'import sys; sys.exit(sys.version_info[0] != 3)' </dev/null >/dev/null 2>&1 && exec "$@" "$s" "${args[@]}"; }
for c in python3 python; do
  while IFS= read -r -u 3 p; do
    [ "$p" = /usr/bin/python3 ] && [ "$(uname -s)" = Darwin ] && ! xcode-select -p >/dev/null 2>&1 && continue
    try "$p"
  done 3< <(type -ap "$c" 2>/dev/null)
done
p="$(command -v py 2>/dev/null)" && try "$p" -3
echo "No working Python 3 was found on this computer (tried python3, python and py -3)." >&2
exit 127
