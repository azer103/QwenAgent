#!/bin/sh
set -eu
# Never delete ~/.lmstudio, Strata model caches, or other shared model directories.
APP=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd -P)
DATA_HOME=${XDG_DATA_HOME:-"$HOME/.local/share"}
DESKTOP="$DATA_HOME/applications/qwenagent.desktop"
BIN_HOME=${XDG_BIN_HOME:-"$HOME/.local/bin"}
TUI_LAUNCHER="$BIN_HOME/qwenagent-tui"
MODE=${1:-}
if [ -n "$MODE" ] && [ "$MODE" != "--remove-app" ]; then
  echo "Usage: sh uninstall.sh [--remove-app]" >&2; exit 2
fi
if [ -f "$DESKTOP" ]; then rm -f -- "$DESKTOP"; echo "Removed desktop launcher: $DESKTOP"; else echo "No QwenAgent desktop launcher found."; fi
if [ -f "$TUI_LAUNCHER" ]; then rm -f -- "$TUI_LAUNCHER"; echo "Removed TUI launcher: $TUI_LAUNCHER"; fi
if [ "$(uname -s)" = Darwin ] && [ -d "$HOME/Applications/QwenAgent.app" ]; then rm -rf -- "$HOME/Applications/QwenAgent.app"; echo "Removed the macOS application"; fi
if [ "$MODE" != "--remove-app" ]; then
  echo "Application files and data were left untouched."
  echo "Run 'sh uninstall.sh --remove-app' to remove the app files while backing up data."
  exit 0
fi
HOME_REAL=$(CDPATH= cd -- "$HOME" && pwd -P) # APP is resolved, so HOME must be too
case "$APP/" in "$HOME_REAL"/?*/) ;; *) echo "Refusing to remove an app outside HOME: $APP" >&2; exit 1 ;; esac
if [ -d "$APP/.git" ]; then echo "This is a Git source checkout. It was not deleted; remove it yourself after backing up any changes."; exit 0; fi
[ -f "$APP/server.js" ] && [ -f "$APP/install.sh" ] || { echo "Refusing to remove an unrecognized folder: $APP" >&2; exit 1; }
if [ ! -t 0 ]; then echo "Use an interactive terminal to confirm --remove-app." >&2; exit 2; fi
printf 'Remove QwenAgent files from %s? Conversations, settings and skills will be backed up; LM Studio models will stay. [y/N] ' "$APP"
read -r answer
case "$answer" in y|Y|yes|YES) ;; *) echo "Cancelled."; exit 0 ;; esac
STAMP=$(date +%Y%m%d-%H%M%S)
BACKUP="$DATA_HOME/qwenagent-backups/$STAMP"
if [ -d "$APP/data" ]; then mkdir -p "$BACKUP"; mv -- "$APP/data" "$BACKUP/data"; echo "Saved conversations/settings to $BACKUP/data"; fi
if [ -d "$APP/skills" ]; then mkdir -p "$BACKUP"; mv -- "$APP/skills" "$BACKUP/skills"; echo "Saved skills to $BACKUP/skills"; fi
cd "$HOME"
rm -rf -- "$APP"
echo "Removed application files. Shared model caches were not touched."
