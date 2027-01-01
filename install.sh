#!/bin/sh
# QwenAgent installer for macOS and Linux (Windows: install.ps1). No administrator rights needed.
#   sh install.sh               everything
#   sh install.sh --check       only checks this computer, changes nothing
#   sh install.sh --app-only    the app without an engine and a model
# --model qwen4|ornith|petit chooses the model yourself (36, 5.6 or 2.8 GB). --yes skips the question. Safe to run again: finished steps are reused.
set -eu
main() { # one function, called on the last line: a download that stops half-way runs nothing
APP=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd -P)
# Pasted as one line (curl ... | sh): there is no folder yet, so the app is downloaded into ~/QwenAgent first.
if [ ! -f "$APP/server.js" ] || [ ! -f "$APP/install/materiel.mjs" ]; then
  APP="$HOME/QwenAgent"; if [ ! -f "$APP/server.js" ]; then echo "Downloading QwenAgent into $APP"; mkdir -p "$APP"; curl -fsSL https://github.com/azer103/QwenAgent/archive/refs/heads/main.tar.gz | tar -xz -C "$APP" --strip-components=1; fi
fi
 FEED=https://github.com/Niko1221/Strata/releases/download/v0.2.41
LMS="$HOME/.lmstudio"; OS=$(uname -s); check=; apponly=; yes=${QA_YES:-}; model=${QA_MODEL:-} # for the pasted line, which takes no options
while [ $# -gt 0 ]; do case "$1" in --check) check=1 ;; --app-only) apponly=1 ;; --yes|-y) yes=1 ;; --model) model=${2:?}; shift ;; *) echo "Unknown option: $1"; exit 1 ;; esac; shift; done
step() { printf '\n== %s\n' "$1"; }; ok() { printf '  ok    %s\n' "$1"; }; warn() { printf '  warn  %s\n' "$1"; }; die() { printf '  STOP  %s\n' "$1" >&2; exit 1; }
# one value of the plan that materiel.mjs makes
val() { printf '%s' "$plan" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>process.stdout.write(String(JSON.parse(s)[process.argv[1]]??"")))' "$1"; }

# Quoting: shq for sh scripts, deskv for a desktop-entry value, deskq for one Exec argument (Desktop Entry Specification).
shq() { printf "'"; printf '%s' "$1" | sed "s/'/'\\\\''/g"; printf "'"; }
deskv() { printf '%s' "$1" | sed 's/\\/\\\\/g'; }
deskq() { printf '"'; printf '%s' "$1" | sed -e 's/[\\"`$]/\\&/g' -e 's/\\/\\\\/g' -e 's/%/%%/g'; printf '"'; }

step 'Checking this computer'
command -v curl >/dev/null 2>&1 || die 'curl is missing. Install it and run this again.'
# The app's own copy of Node.js, in data/node, when this computer has none or an old one.
[ ! -x "$APP/data/node/bin/node" ] || PATH="$APP/data/node/bin:$PATH"
if ! node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||a===22&&b>=13?0:1)' 2>/dev/null; then
  echo '  Node.js 22.13 or newer is missing: downloading a copy for QwenAgent only'
  case "$(uname -m)" in x86_64|amd64) a=x64 ;; aarch64|arm64) a=arm64 ;; *) die "No Node.js download for $(uname -m). Install Node.js 22.13 or newer and run this again." ;; esac; [ "$OS" = Darwin ] && o=darwin || o=linux
  n=https://nodejs.org/dist/latest-v24.x; l=$(curl -fsSL $n/SHASUMS256.txt | grep "$o-$a.tar.gz") || die 'Node.js could not be downloaded. Check the connection and run this again.'; f=${l##* }; t=$(mktemp); curl -fL --progress-bar "$n/$f" -o "$t" || { rm -f "$t"; die 'The Node.js download stopped. Run this again.'; }
  [ "$( (sha256sum "$t" 2>/dev/null || shasum -a 256 "$t") | cut -d' ' -f1)" = "${l%% *}" ] || die 'The Node.js download is damaged. Run this again.'
  mkdir -p "$APP/data/node"; tar -xzf "$t" -C "$APP/data/node" --strip-components=1; rm -f "$t"; PATH="$APP/data/node/bin:$PATH"
fi
ok "Node.js $(node --version)"
if [ -z "$apponly" ]; then
  plan=$(node "$APP/install/materiel.mjs" --json --model "$model") || die 'This model does not run on this computer. Run again without --model.'
  free=$(df -Pk "$HOME" | awk 'NR==2 { print int($4 / 1048576) }')
  if [ "$(val modele)" = qwen4 ] && [ $((free + $(val deja))) -lt "$(val disque)" ] && [ -z "$model" ]; then
    warn "$free GB free: Qwen4 35B needs $(val disque) GB while it is being prepared. Taking the 9B model instead."; plan=$(node "$APP/install/materiel.mjs" --json --model ornith)
  fi
  gpu=$(val gpu); if [ -n "$gpu" ]; then ok "$gpu"; else warn 'No graphics card found: the processor will do the work, slowly.'; fi
  [ -z "$(val sansPilote)" ] || warn 'An NVIDIA card is there but its driver does not answer (nvidia-smi). Install the driver to use the card.'
  ok "$(val ram) GB of RAM"; [ $((free + $(val deja))) -ge "$(val disque)" ] || die "$free GB free. $(val nom) needs about $(val disque) GB."
  ok "$free GB free on disk"; ok "model for this computer: $(val nom), $(val go) GB to download"
  [ "$(val modele)" != qwen4 ] || warn 'The author only tested Qwen4 35B on Windows. If it does not start here, a smaller model is installed instead.'
fi
if [ -n "$check" ]; then printf '\nThis computer is ready. Run install.sh without --check to install.\n'; exit 0; fi

step 'Shortcut'
mkdir -p "$APP/data"
if [ "$OS" = Darwin ]; then
  B="$HOME/Applications/QwenAgent.app/Contents"; mkdir -p "$B/MacOS"
  printf '#!/bin/sh\ncd %s && exec %s server.js\n' "$(shq "$APP")" "$(shq "$(command -v node)")" > "$B/MacOS/QwenAgent"; chmod +x "$B/MacOS/QwenAgent"
  printf '<?xml version="1.0" encoding="UTF-8"?>\n<plist version="1.0"><dict><key>CFBundleName</key><string>QwenAgent</string><key>CFBundleIdentifier</key><string>io.github.azer103.qwenagent</string><key>CFBundleExecutable</key><string>QwenAgent</string><key>CFBundlePackageType</key><string>APPL</string><key>LSUIElement</key><true/></dict></plist>\n' > "$B/Info.plist"
  ok 'QwenAgent is in the Applications folder of your home'
else
  D="${XDG_DATA_HOME:-$HOME/.local/share}/applications"; mkdir -p "$D"
  printf '[Desktop Entry]\nType=Application\nName=QwenAgent\nExec=%s %s\nPath=%s\nIcon=%s/icon.png\nTerminal=false\nCategories=Development;\n' "$(deskq "$(command -v node)")" "$(deskq "$APP/server.js")" "$(deskv "$APP")" "$(deskv "$APP")" > "$D/qwenagent.desktop"
  ok 'QwenAgent is in the applications menu'
  B="${XDG_BIN_HOME:-$HOME/.local/bin}"; mkdir -p "$B"
  printf '#!/bin/sh\nexec %s %s "$@"\n' "$(shq "$(command -v node)")" "$(shq "$APP/tui.js")" > "$B/qwenagent-tui"; chmod 755 "$B/qwenagent-tui"
  ok "Terminal client: $B/qwenagent-tui"
fi
fini() {
  printf '\nDone. Open QwenAgent, or run:  node "%s/server.js"\n' "$APP"
  if [ "$OS" != Darwin ]; then printf 'Terminal UI: %s/qwenagent-tui (or node "%s/tui.js")\n' "${XDG_BIN_HOME:-$HOME/.local/bin}" "$APP"; else printf 'Terminal UI: node "%s/tui.js"\n' "$APP"; fi
  printf 'In a browser: http://127.0.0.1:7777\n'
  exit 0
}
if [ -n "$apponly" ]; then echo '  Then: Settings > Model, for the address of your model server.'; fini; fi

if [ -z "$yes" ]; then printf '  About %s GB will be downloaded. Continue? (y/n) ' "$(val go)"; read -r r < /dev/tty; case "$r" in [yYoO]*) ;; *) die 'Cancelled. Nothing was downloaded.' ;; esac; fi
if [ "$(val modele)" != qwen4 ]; then
  step "Model: $(val nom) (uncensored) and llama.cpp"
  node "$APP/install/leger.mjs" --model "$(val modele)" || die 'Not finished. Read the message above, then run install.sh again: the download continues where it stopped.'
  fini
fi

step 'Strata engine'
S="${XDG_DATA_HOME:-$HOME/.local/share}/strata/terminal/current/bin/strata"
if [ -x "$S" ]; then ok 'already installed'; else
  t=$(mktemp); curl -fsSL "$FEED/install.sh" -o "$t"; STRATA_FEED=$FEED sh "$t"; rm -f "$t"; [ -x "$S" ] || die 'Strata was not installed. Read the message above.'
fi
step 'Model: Qwen4 35B-A3B (uncensored)'
regl=$(val reglage); b=$(val backend); if [ "$regl" = strata ]; then set -- --kv q4_0 ${b:+--backend "$b"}; elif [ "$regl" = exact ]; then set -- --mtp off --drafting dflash2 --kv int8; else set -- --mtp off --drafting dflash2 --kv q4_0; fi
M="--family qwen4-35b-a3b --model $(val version)"
"$S" launch $M --data-dir "$LMS" --context 64k --vision off --effort off "$@" --parallel 1 --port 8091 --access local --no-tui --yes --feed "$FEED" || {
  warn 'Qwen4 35B did not start on this computer. Installing the 9B model instead, so that the app works. Please report the message above on GitHub.'
  node "$APP/install/leger.mjs" --model ornith || die 'Not finished. Run install.sh --model ornith again: the download continues where it stopped.'
  fini
}
"$S" launch --stop >/dev/null 2>&1 || true
if [ "$regl" != strata ]; then
  step 'DFlash2 drafter'; n=0
  until "$S" drafting fetch --data-dir "$LMS" $M --mode dflash2; do n=$((n + 1)); [ $n -lt 5 ] || die 'The drafter could not be downloaded. Run install.sh again: the download continues where it stopped.'; sleep 5; done
fi
step 'Fast settings'
node "$APP/install/strata-config.mjs" "${XDG_STATE_HOME:-$HOME/.local/state}/strata/launch" "$LMS" "$APP/data" "$regl" || die 'The fast settings were not written.'
fini
}
main "$@"
