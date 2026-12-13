#!/bin/bash
# Stops the mic-light agent and removes its LaunchAgent. The log file is kept.
set -euo pipefail

LABEL=com.vokilam.mic-light
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"

launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
rm -f "$PLIST"
echo "Uninstalled $LABEL (log kept at ~/Library/Logs/mic-light.log)"
