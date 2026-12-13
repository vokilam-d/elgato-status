#!/bin/bash
# Installs the mic-light agent as a LaunchAgent: starts at login, restarts if it crashes.
# Re-run after moving the repo or changing/upgrading node (e.g. a new nvm version).
set -euo pipefail

LABEL=com.vokilam.mic-light
AGENT_DIR="$(cd "$(dirname "$0")" && pwd)"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
LOG="$HOME/Library/Logs/mic-light.log"

# launchd doesn't read your shell profile, so resolve node's absolute path now.
NODE="$(command -v node || true)"
if [ -z "$NODE" ]; then
  echo "node not found on PATH" >&2
  exit 1
fi
NODE="$(cd "$(dirname "$NODE")" && pwd)/$(basename "$NODE")"

if [ ! -d "$AGENT_DIR/../node_modules/koffi" ] || [ ! -d "$AGENT_DIR/../node_modules/serialport" ]; then
  echo "Dependencies missing: run 'npm install' in $(dirname "$AGENT_DIR") first" >&2
  exit 1
fi

mkdir -p "$HOME/Library/LaunchAgents" "$HOME/Library/Logs"
sed -e "s#__NODE__#$NODE#g" -e "s#__AGENT_DIR__#$AGENT_DIR#g" -e "s#__LOG__#$LOG#g" \
  "$AGENT_DIR/$LABEL.plist.template" > "$PLIST"
plutil -lint "$PLIST" >/dev/null

# Replace any running copy, then load and start it. bootout returns before the old copy has
# fully stopped, and bootstrapping too early fails with "Bootstrap failed: 5", so wait for it.
launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
for _ in $(seq 1 50); do
  launchctl print "gui/$(id -u)/$LABEL" >/dev/null 2>&1 || break
  sleep 0.1
done
launchctl bootstrap "gui/$(id -u)" "$PLIST"

echo "Installed $LABEL"
echo "  node:  $NODE"
echo "  agent: $AGENT_DIR/agent.js"
echo "  log:   $LOG   (tail -f it to watch)"
