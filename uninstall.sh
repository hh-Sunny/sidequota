#!/bin/bash
# SideQuota uninstaller for a git checkout: runs `sidequota uninstall`, which stops the background
# process (verified by its command line), restores the Dock and removes the launcher.
#   ./uninstall.sh            keep settings and log
#   ./uninstall.sh --purge    also delete ~/.sidequota, logs and files of older versions
# Codex itself and ~/.codex are never touched. This folder is not deleted.
# Exit codes: 0 ok; 2 Node.js missing or older than 22; 3 not macOS; other values: see output.
# The last line is machine-readable: UNINSTALL_RESULT=<ok|need_node|unsupported_os|error>
set -u
DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$HOME" || exit 1

if [ "$(uname)" != "Darwin" ]; then
  echo "✗ macOS only / 仅支持 macOS"
  echo "UNINSTALL_RESULT=unsupported_os"
  exit 3
fi

find_node() {
  for c in "$(command -v node 2>/dev/null)" /opt/homebrew/bin/node /usr/local/bin/node; do
    if [ -n "$c" ] && [ -x "$c" ] && "$c" -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 22 ? 0 : 1)' >/dev/null 2>&1; then
      echo "$c"
      return 0
    fi
  done
  return 1
}

if ! NODE="$(find_node)"; then
  echo "✗ Node.js 22 or newer is required to uninstall / 卸载需要 Node.js 22 或更高版本"
  if command -v brew >/dev/null 2>&1; then echo "  brew install node"; else echo "  https://nodejs.org/"; fi
  echo "UNINSTALL_RESULT=need_node"
  exit 2
fi

exec "$NODE" "$DIR/bin/sidequota.js" uninstall "$@"
