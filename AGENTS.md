# Guide for AI agents

## Install QwenAgent for a user

Windows 10/11, macOS or Linux. Run everything from the repository folder, without administrator rights. On Mac and Linux, `install.sh` takes the same steps: `sh install.sh --check`, then `sh install.sh --yes`.

1. Clone into a folder the user will keep. The app runs from there, so do not use a temporary folder.
2. Check the PC. This only adds a private copy of Node.js in `data/node` if there is none:
   `powershell -NoProfile -ExecutionPolicy Bypass -File install.ps1 -Check`
   Exit code 0 means ready. It names the model chosen for this computer (`install/materiel.mjs`). On `STOP`, fix that one thing and run it again. Report every `warn` to the user.
3. Ask the user before going on: give the size of the download that the check printed (36 GB for Qwen4 35B, with 60 GB free), and say that the model is uncensored.
4. After they say yes, run this in the background, because it lasts as long as the download:
   `powershell -NoProfile -ExecutionPolicy Bypass -File install.ps1 -Yes`
   If it fails, read its last lines, fix the cause and run the same command again. Finished steps are kept. If a download shows no progress for several minutes, stop the installer and run it again.
5. Verify:
   - start `QwenAgent.exe` (Mac and Linux: `node server.js`)
   - poll `http://127.0.0.1:7777/api/ping` until `llama` is `ready`; if it is `error`, the reason is in the `error` field
   - send one request to `http://127.0.0.1:8080/v1/chat/completions` (OpenAI format, model `qwen36`)
6. Tell the user what was installed, where, and the speed you saw.

Do not close the user's programs to free graphics memory, and do not turn on phone access. Suggest it and let them do it. Never print or share `data/settings.json`: it holds the phone key.

## Update QwenAgent for a user

`node install/maj.mjs` from the app's folder. It closes the app, replaces its files, builds the window again and reopens it. `data/` and the model are not touched. In a Git clone it only moves forward (`--ff-only`), and stops if the user changed the same files.

## Settings

- `strata.json`, next to the model file, holds the engine arguments. The app copies it to `data/strata.json` at each start, so edit the one next to the model.
- `install/strata-config.mjs` writes it. The values were measured on 8 GB of VRAM and 16 GB of RAM.
- Never set `STRATA_ROUTE_TAIL_SKIP` to `1`: it is faster but sent a reply into an endless repetition.
- For exact routing set `STRATA_ROUTE_PRIOR` and `STRATA_ROUTE_TAIL_SKIP` to `0`.

## Work on the code

| File | Role |
|---|---|
| `server.js` | everything on the server: engine start, agent loop, tools, MCP, phone access, the read-only `/api/metrics` route |
| `metrics.js` | optional CPU/RAM/GPU telemetry (NVIDIA CLI or Linux DRM sysfs); never required for the agent to run |
| `appearance.js`, `appearance.css` | independent Liquid Glass theme/effects layer, saved under `settings.appearance`; it is a progressive enhancement over the original UI |
| `tui.js` | Node terminal client using the same `/api/session`, `/api/chat`, `/api/stream` and `/api/permission` routes; no agent implementation lives here |
| `uninstall.sh` | Linux launcher removal; application deletion is opt-in and backs up `data/` first |
| `index.html`, `qwen.css`, `qwen.js`, `panneaux.js` | the interface: the page, its look, the conversation with its settings, then the panels (browser, terminal, files, changes, tasks). The same page serves the PC window, a plain browser and the iPhone |
| `commun.js` | shared helpers: WebSocket, PowerShell, which commands only read (`LECTURE`), which buttons always ask (`GRAVE`) |
| `terminal.js`, `native/Terminal.cs` | the terminal: `Terminal.exe` runs a shell in ConPTY; `terminal.js` turns its output into a screen, in the page and in Node, so that the agent and a page that arrives late see it too |
| `modeles.js` | models the user adds: Hugging Face search and download, finding GGUF files on the disk (`data/modeles.json`), and the engine settings computed for each of them |
| `atelier.js` | terminals, background commands, files, diffs, restore points (`data/points`), Git, hooks (`data/crochets.json`), scheduled tasks |
| `navigateur.js`, `native/Navigateur.cs` | the built-in browser: tabs, history, what is taken from Firefox, what the agent does in it, its pictures for the iPhone. `Navigateur.cs` holds the WebView2 pages and obeys over a local WebSocket, inside the window or in a program without a window |
| `photos.html`, `photos.js`, `native/photos.py` | `/photos`, PC only: finds nude photos in a folder (iCloud for Windows), shows them blurred, sends the ticked ones to the recycle bin, with a Live Photo's video. Runs on the processor. Needs `pip install --no-deps timm pillow-heif==1.1.1` and the model of THIRD_PARTY.md in `data/photos/model.safetensors`. Test with neutral pictures in a copy, never on the user's |
| `native/QwenAgent.cs` | the window (WebView2), C# 5, built by `native/build.ps1` with QwenAgent closed |
| `install.ps1`, `Install.cmd`, `install.sh` | installers. Pasted as one line, they first download the app into `~/QwenAgent` |
| `install/materiel.mjs`, `install/leger.mjs` | which model for which computer (`choisit`, its cases in `install/machines.json`); the small models with llama.cpp |
| `install/maj.mjs`, `version.json` | the update: the app reads `version.json` on GitHub and offers it when the number is higher |
| `langue.js`, `en.json` | English: the code stays in French, its sentences are replaced when a file is loaded or served |
| `install/vitesse.mjs` | measures the speed of the running model, for the table in the README |
| `skills/<name>/SKILL.md` | instructions the agent loads when a task matches |

- No npm packages. Existing comments and interface text are in French; the new Appearance Lab controls and TUI help are English for this initial Linux edition.
- `.gitignore` ignores everything not listed in it. Add a line there for each new top-level file.
- Checks: `node --check server.js`, `node --check tui.js`, `node --check appearance.js`, `node --check metrics.js`, `node install/test.mjs`, `node install/test-maj.mjs`, `node install/test-modeles.mjs` and `node install/test-linux-ui.mjs`. Also `node --test install/test-fixes.mjs` (regressions with mock engines and simulated hardware). GitHub runs them on Windows, macOS and Linux, and installs the small model there; a Debian job runs the mock tests on Node 22 and 24.
- `node install/preflight.mjs` (`--json`, `--profile nvidia|amd|cpu|lowvram|nodriver|lowdisk`) says what this computer has, which model fits and what blocks. It changes nothing.
- The downloads of the release page (`native/Setup.cs`, `install/installeur.sh`) only fetch and start the installer, so they always install what is on `main`. `.github/workflows/release.yml` builds them, runs them and adds them to the latest release.
- Publish a version: change `version`, `fr` and `en` in `version.json` in the same push. Without a higher number, nobody is told.
- New or changed French text on screen: add it to `en.json` (`textes`: the whole sentence between quotes, tags or `${}`; `brut`: a piece of code, when one word alone is ambiguous). No straight quote or backtick in the English text. `test-maj.mjs` fails when a sentence of `en.json` is no longer in the code, but not when one is missing.
- Appearance settings: `appearance.js` stores theme/effect choices in `settings.appearance` via the existing `/api/settings` merge endpoint. Do not write to localStorage or create a second settings file. CSS effects must degrade to solid, readable panels and obey `prefers-reduced-motion`.
- Added models: `ajoute(f)` in `server.js` says which ones get computed settings (`modeles.args`, `modeles.ctxDe`); the three of `LABELS` and everything with a `strata.json` keep their measured ones. The conversation length is the longest that stays in the card, so use `ctxDe()`, never `settings.ctx`. `ngram-mod` is always on (+11 % when a file is rewritten, no loss elsewhere), `draft-mtp` when the file holds that head (87 to 176 tokens/s on a rewrite). When the engine refuses to start, it is tried once more without them.
- Searching the disk: only folder names and the header of model files are read, in this process, with no helper program, so that antivirus software has nothing to object to. Keep it that way. Never open a file without blocks: it is still in OneDrive and opening it downloads it. A model found on the disk is never deleted, only one the app downloaded.
- Someone who has Qwen4 35B only has Strata, which reads no other model: the first added model installs llama.cpp (`install/leger.mjs --moteur`).
- TUI: `node tui.js` starts/uses the local server and consumes the exact same session/event APIs; do not copy the agent loop into it. Keyboard input must be tested in a real PTY.
- Interface: below 760 px the panels become full pages with a bar at the bottom. Look at both sizes after a change, and type in it with a real keyboard: a comment in the middle of a line once turned every letter into a shortcut, and no script saw it.
- First word: `litAvant` (`/api/avance`, sent by the page at the first letters typed) starts the model and makes it read everything before the user's sentence. An answer then starts 0.2 s after sending, instead of 3 to 8 s, or 25 s with the model asleep. It must build the same prompt and tools as `runAgent`.
- The iPhone app calls `refresh()` in the page when it comes back to the front: keep that name.
- Browser, in the window: the real page lies over the interface. A menu shows through a hole cut in the page (`trous`), a dialog over a photo of it (`navPlace`). WebView2's own dialogs are off and go through `boites`. A click in the page never reaches the interface, which only loses the keyboard: menus close on that.
- Browser, elsewhere: the page comes as pictures. The engine refuses a second `Page.startScreencast` while one runs, and on a site wider than the phone every position must be divided by `pageScaleFactor`. iOS opens its keyboard only during the touch itself, so the server says as soon as the finger lands whether a text field is under it (`champ`).
- Browser and agent: it never opens QwenAgent's own addresses (`permise`), a button of `GRAVE` always asks, and reading a private site (`PRIVE`) marks the conversation `sess.tiers`, like mail. It answers only the dialogs its own click caused.
- Firefox: only copies are read, and saved passwords never are. Never print a cookie, a page of the history or a site name, in a log or while testing: count them. Test on neutral sites.
- Terminal: a view first receives the screen at its current size, then sends its own; the other way round cuts the text on the iPhone.
- `GRAVE` (delete, send, buy) always asks, and once a conversation has read a private page (`sess.tiers`) every action needs the user's approval, even with permissions on `auto`. The models are uncensored and pages can carry instructions: keep it that way.
- The window draws its title bar in the page. `SetBoundsCore` is ignored during `WM_WINDOWPOSCHANGED`, or the window grows by 30 pixels at each restore.
