#!/bin/bash
# SideQuota installer for a git checkout: finds Node.js 22+ and runs `sidequota install`.
# Every option is passed through unchanged, for example:
#   ./install.sh                 interactive: asks before changing the Dock (Enter = yes)
#   ./install.sh --dock          replace the Codex icon in the Dock with the launcher
#   ./install.sh --no-dock       never touch the Dock
#   ./install.sh --relaunch      reopen Codex through the launcher 15 seconds later
#   ./install.sh --app Codex     choose the app by name
# Without a terminal (e.g. run by an AI assistant) the Dock is changed only with --dock.
# The runtime is copied to ~/.sidequota/runtime, so this folder may be moved or deleted later.
# Exit codes: 0 ok; 2 Node.js missing or older than 22; 3 not macOS; other values: see output.
# The last line is machine-readable: INSTALL_RESULT=<ok|need_node|unsupported_os|no_app|cancelled|error>
set -u
DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$HOME" || exit 1

if [ "$(uname)" != "Darwin" ]; then
  echo "✗ macOS only / 仅支持 macOS"
  echo "INSTALL_RESULT=unsupported_os"
  exit 3
fi

# PATH first, then the Homebrew locations of both chip types; version checked for each.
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
  echo "✗ Node.js 22 or newer is required / 需要 Node.js 22 或更高版本"
  if command -v brew >/dev/null 2>&1; then echo "  brew install node"; else echo "  https://nodejs.org/"; fi
  echo "INSTALL_RESULT=need_node"
  exit 2
fi

exec "$NODE" "$DIR/bin/sidequota.js" install "$@"
