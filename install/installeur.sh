#!/bin/sh
# Installs QwenAgent, always the newest version. Published as QwenAgent-Linux.sh and inside QwenAgent-Mac.dmg.
set -eu
t=$(mktemp); trap 'rm -f "$t"' EXIT
curl -fsSL https://raw.githubusercontent.com/azer103/QwenAgent/main/install.sh -o "$t" || { echo 'The download failed. Check the connection, then open this file again.'; exit 1; }
sh "$t"
