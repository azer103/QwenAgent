<div align="center">

<img src="icon.png" width="96" alt="">

# QwenAgent

**Qwen4 35B on your own computer, at about 120 tokens/s with an 8 GB graphics card. Free, private, uncensored.**

![Windows, macOS, Linux](https://img.shields.io/badge/Windows%20%7C%20macOS%20%7C%20Linux-7aa2f7?style=flat-square)
![NVIDIA, AMD, Intel, Apple](https://img.shields.io/badge/NVIDIA%20%7C%20AMD%20%7C%20Intel%20%7C%20Apple-7aa2f7?style=flat-square)
![No npm packages](https://img.shields.io/badge/npm%20packages-0-7aa2f7?style=flat-square)
[![MIT license](https://img.shields.io/badge/license-MIT-7aa2f7?style=flat-square)](LICENSE)

[Install](#install) · [Will it run on mine?](#will-it-run-on-my-computer) · [Speed](#speed) · [Questions](#questions) · [Problems](#problems) · [Français](README.fr.md)

<img src="docs/screenshot.png" width="900" alt="QwenAgent adds a booking button to a bakery site and tests it in the built-in browser">

</div>

QwenAgent reads and edits your files, runs commands, tests the web pages it writes, and remembers what it learned. The model runs on your machine: no account, no API key, no bill. The app is in English, or in French if your computer is.

## Check your computer first

`node install/preflight.mjs` prints the OS, CPU, RAM, graphics card, driver and free disk, the model that fits and any blocker. It installs nothing. `--profile amd` (or `nvidia`, `cpu`, `lowvram`, `nodriver`, `lowdisk`) shows the answer for a simulated machine.

## What it does

- **Works in a folder:** reads, writes, edits, searches, runs PowerShell, and asks before it touches anything unless you tell it not to.
- **Checks its own work:** opens the page it just wrote in a real browser and reads the JavaScript errors.
- **Everything in one window:** next to the conversation, a browser that takes over your Firefox sign-ins, bookmarks and history (never your saved passwords), terminals, the project's files, what changed, and the tasks. The agent can use the browser and read your terminal.
- **Lets you go back:** it keeps each file as it was before a request, and one click returns there. Plan mode, sub-agents, scheduled tasks, slash commands and hooks are there too.
- **Keeps going:** 64k tokens of context, summarized automatically when it fills up.
- **Takes the model you want:** Settings > Add a model searches Hugging Face, recommends the version that suits your card and installs it. One button also finds the models already on your disk (Ollama, LM Studio, Jan…), without copying them. Each one gets its own settings: conversation length, memory, acceleration.
- **Extends:** MCP connectors, skills (a folder with a `SKILL.md`), and lessons it saves for next time.
- **Follows you:** the same interface on your phone, browser and terminal included, on the same Wi-Fi.
- **Stays light:** one Node.js server with no npm packages, and a small native window. The model unloads after 10 idle minutes.

## Linux Liquid Glass edition

The Linux-first edition keeps the original QwenAgent agent, model profiles, tools and session store. The desktop appearance layer and terminal client are separate front ends to the same `server.js` backend. No npm packages are required.

- **Appearance Lab:** 15 themes (Midnight, OLED, Dracula, Nord, Tokyo Night, Catppuccin Mocha, Gruvbox, Everforest, Rosé Pine, Cyberpunk, Matrix, AMOLED Glass, Arctic Glass, Sunset and Minimal), live accent/background/panel/text colors, custom theme JSON import/export, glass blur and transparency controls.
- **Effects:** independently toggleable snow, rain, floating particles, aurora, animated gradients, glass reflections, pointer glow, cursor trails, ambient lighting, stars, scanlines, typing animation and transitions. Low, Balanced and Ultra presets are starting points, not locks. Reduced Motion is respected.
- **Command palette:** `Ctrl+Shift+P` in the desktop interface.
- **System monitor:** CPU and RAM, plus GPU utilization/VRAM when NVIDIA `nvidia-smi` or Linux DRM sysfs exposes it.
- **Terminal client:** streaming agent replies, Markdown/code coloring, sessions, conversation search, model selection, tool/permission prompts, mouse support, resizing and keyboard navigation. It talks to the same API and agent loop as the desktop UI.

Install it from a clone:

```sh
git clone https://github.com/azer103/QwenAgent.git
cd QwenAgent
sh install.sh --check
sh install.sh --yes
```

Open the desktop launcher, or start the terminal UI with `qwenagent-tui` (when `~/.local/bin` is on `PATH`) or `node tui.js`. To run only the app without installing a model, use `sh install.sh --app-only --yes` and configure an OpenAI-compatible endpoint in Settings. The terminal client starts the local backend automatically when it is not already running.

`sh uninstall.sh` removes the desktop and terminal launchers only. `sh uninstall.sh --remove-app` asks for confirmation, backs up `data/` under `~/.local/share/qwenagent-backups/`, then removes the application files. Shared model caches are left alone; Git source checkouts are never deleted by the script.

## Install

| | Download | Then |
|---|---|---|
| **Windows** | [QwenAgent-Setup.exe](https://github.com/azer103/QwenAgent/releases/latest/download/QwenAgent-Setup.exe) | Double-click. If a blue window says Windows protected your PC: **More info**, then **Run anyway**. |
| **Mac** | [QwenAgent-Mac.dmg](https://github.com/azer103/QwenAgent/releases/latest/download/QwenAgent-Mac.dmg) | Open it and double-click **Install QwenAgent**. If macOS blocks it: **System Settings > Privacy & Security > Open Anyway**. |
| **Linux** | [QwenAgent-Linux.sh](https://github.com/azer103/QwenAgent/releases/latest/download/QwenAgent-Linux.sh) | In a terminal: `sh QwenAgent-Linux.sh` |

These warnings appear because the files are not signed (a certificate costs money every year). GitHub builds them from the code of this repository and tries them on a new machine before they are published.

### Or paste one line

It does the same thing, without those warnings.

**Windows.** Open PowerShell (Windows key, type `powershell`, Enter), paste this line and press Enter:

```powershell
irm https://raw.githubusercontent.com/azer103/QwenAgent/main/install.ps1 | iex
```

**Mac and Linux.** In a terminal:

```sh
curl -fsSL https://raw.githubusercontent.com/azer103/QwenAgent/main/install.sh | sh
```

That's all. The installer looks at your graphics card and memory, tells you which model it will take, and asks before it downloads. The app goes into the `QwenAgent` folder of your user, with a shortcut. No administrator rights. If it stops, start it again: finished steps are kept.

**To choose the folder (Windows):** [download the ZIP](https://github.com/azer103/QwenAgent/archive/refs/heads/main.zip), unzip it into a folder you will keep, then double-click `Install.cmd`.

<details><summary><b>With an AI agent</b> (Claude Code, Codex, Cursor…)</summary>

```text
Install QwenAgent on this computer from https://github.com/azer103/QwenAgent
First read AGENTS.md in that repository and follow it. Run the check before anything else,
tell me what it says, and ask me before downloading the model.
```

</details>

### Updates

The app tells you when a new version is out. One click installs it; your conversations, your settings and the model stay.

**Installed before January 1, 2027?** Your version cannot tell you yet. Paste this line once in PowerShell, and the next ones will come by themselves:

```powershell
irm https://raw.githubusercontent.com/azer103/QwenAgent/main/install/maj.mjs -OutFile "$env:TEMP\maj.mjs"; node "$env:TEMP\maj.mjs"
```

## Will it run on my computer?

The installer takes Qwen4 35B wherever it can run, and a smaller model elsewhere.

| Your computer | Model | Speed | Tested by the author |
|---|---|---|---|
| NVIDIA RTX with 8 GB or more, 16 GB of RAM | **Qwen4 35B** | about 120 tokens/s with 8 GB | yes, on an RTX 3070 Ti Laptop |
| NVIDIA RTX with 6 GB, 16 GB of RAM | **Qwen4 35B** | about 25 | on the same card, limited to 6 GB |
| NVIDIA RTX with 16 GB or more | **Qwen4 35B**, more precise build | not measured | no |
| AMD Radeon RX 6600 to 6900, 7600 to 7900, 9060 and 9070 | **Qwen4 35B** | 120 to 130 [measured by Strata](https://github.com/Niko1221/Strata/blob/v0.2.41/docs/AMD_HIP.md) on a 16 GB RX 6800 XT | no |
| Intel Arc B-series, NVIDIA GTX 10 | **Qwen4 35B** | not measured | no |
| Mac M1 or newer, 24 GB or more, macOS 15 | **Qwen4 35B**, more precise build | not measured | no |
| 6 GB card without enough RAM, 16 GB Mac | Ornith 1.5 9B | 35 with 6 GB, 54 with 8 GB | limited card, with Vulkan |
| 4 GB card | Qwen3.5 4B | about 50 | limited card, with Vulkan |
| No graphics card | Qwen3.5 4B | about 12 | yes, on a Core i5-12500H |

"No" means that the engine lists this hardware, but nobody has confirmed QwenAgent on it yet. If Qwen4 35B does not start, the installer switches to the 9B model by itself.

Qwen4 35B needs 60 GB free on an SSD (36 to download), the 9B needs 9 GB and the 4B 6 GB. To choose yourself: `install.ps1 -Model qwen4`, `ornith` or `petit` (`install.sh --model` on Mac and Linux).

On Mac and Linux the app opens in your browser. The built-in browser and the photo sorter only exist on Windows.

## Speed

<img src="docs/speed.svg" width="800" alt="Average speed 56 to 120 tokens per second, long French prose 73 to 104">

"Before" is the same engine and the same model without these settings. Code goes faster than prose: a 2,500-token HTML file came out at 152 tok/s. The speed also moves with free graphics memory and with topic changes:

- A fresh install made with `install.ps1` averaged 103 to 106 tok/s on a short three-prompt test.
- Switching between code and French at every message, with about 1 GB of the card used by other programs, gave 79 tok/s, against 44 before.

**What changes everything: free memory.** Same PC, same model, same test:

| Situation | Code | Prose |
|---|---|---|
| Card and memory free | 130 to 170 | 104 |
| Browser, Discord, Steam and animated wallpaper open (2.2 GB of the card taken, 3 GB of RAM free) | 81 | 41 |
| Card limited to 6 GB, same programs open | 25 | 25 |

To get close to 120: close games, animated wallpapers and browsers, plug the laptop in, keep the model on an SSD. 32 GB of RAM helps small cards a lot, because the experts that do not fit on the card wait in RAM instead of on the disk.

**Measure your computer** (QwenAgent open, one minute, nothing is sent):

```powershell
node install/vitesse.mjs
```

Post the line it prints in the [speed results issue](https://github.com/azer103/QwenAgent/issues/1): it helps people who have the same card.

The model has 10,240 experts and only about a third of them fit in 8 GB. Three things make up for that:

1. **A drafter guesses several words ahead** (DFlash2) and the model checks them in one pass.
2. **Experts move to the card in the background,** instead of pausing every pass. This alone went from 86 to 134 tok/s on three test prompts.
3. **The model prefers experts already on the card,** and skips the least important missing ones.

The third is an approximation, so quality was measured too:

| | Before | Now |
|---|---|---|
| Code, math and tool checks, app settings | 21/26 | 21/26 |
| Same checks, temperature 0 | 24/26 | 22/26 |
| French spelling errors per 1,000 words | 6.1 | 6.5 |
| Replies stuck in a loop | 0 of 12 | 0 of 60 |

This is a small test: it would not show a small loss. With both setups, this 2-bit model sometimes drops a Chinese character into French text; with the fast settings, one reply right after a coding task ended in Chinese. Very long agent sessions were not tested, and Strata warns that this kind of setting can cause repetition there. To turn the approximation off, set `STRATA_ROUTE_PRIOR` and `STRATA_ROUTE_TAIL_SKIP` to `"0"` in the `strata.json` next to the model. French prose then runs at about 71 tok/s.

## Questions

**I have an AMD card, is it worse?** It should work, without one of the three accelerators: the DFlash2 drafter only exists for NVIDIA RTX, so Strata uses another one (MTP). Strata measured 120 to 130 tokens/s on an RX 6800 XT and 121 to 128 on an RX 7900 XTX, with builds close to this model. Expect less with 8 GB. I have no AMD card: tell me what you get.

**And an AMD Ryzen processor?** No problem at all, the graphics card is what counts.

**I have 8 GB of RAM.** Qwen4 35B needs 16. The installer will take the 9B or the 4B model.

**I have a big card (16, 24, 32 GB).** You get a more precise build of the model, without the approximation described above.

**Does my data go anywhere?** No. The model runs on your machine. The app goes online when the agent searches or opens a page, and reads one small file on GitHub to know if there is an update (Settings > App to turn it off).

**Does it work offline?** Yes, once installed.

**Is it as good as ChatGPT or Claude?** No. It is a 35-billion-parameter model compressed to 2.75 bits. It writes pages, scripts and small games, fixes code and explains things; it is wrong more often on big projects and on facts.

**Is it really free?** Yes. The app is under the MIT license and the model under Apache-2.0. You pay for electricity.

**How do I change the language?** Settings > General > Language.

**Can I use it from my phone?** Yes, on the same Wi-Fi: Settings > iPhone gives a link, which also opens in an Android browser.

## Good to know

- **The model is uncensored** ("abliterated"): it refuses very little. What you do with it is on you.
- **An agent runs real commands.** Keep the permission mode on "ask" until you trust it with a folder.
- **The phone link contains your key.** Phone access is off by default. It uses plain HTTP, so turn it on only on a network you trust, and don't share the link.
- Conversations and settings stay in `data/`, which Git ignores.

## Use another model

- Any `.gguf` in `~/.lmstudio/models` shows up in the model menu. These run on llama.cpp: `node install/leger.mjs --model ornith` installs it and sets up the app.
- To use a server you already have, install with `-AppOnly`. Then in **Settings > Model**, untick **Run the model on this PC** and enter its OpenAI-compatible address.

## Problems

| What you see | What to do |
|---|---|
| The install line or `QwenAgent-Setup.exe` is refused | Download the ZIP and double-click `Install.cmd`. |
| Windows says "unknown publisher" | The app is not signed: the installer builds it on your PC from the code of this repository. |
| The model does not start | Read `data/app.log` and `data/strata.log`. Close games and other programs that use the card. |
| It is slower than expected | Browsers, Discord and animated wallpapers take graphics memory. Close them, then restart the model. |
| A download stops moving | Press Ctrl+C and run the installer again. It continues where it stopped. |
| Port 8080 is taken | Change the address in **Settings > Model**, for example `http://127.0.0.1:8085`. |
| Replies repeat themselves | Turn off the approximation, see [Speed](#speed). |
| Remove everything | Delete this folder, `%LOCALAPPDATA%\Strata`, `~/.lmstudio/dflash2`, and `qwen4-35b-a3b*` in `~/.lmstudio/models` and `~/.lmstudio/packs`. |

The Qwen4 35B install was run from zero on the PC described above. At each change, the app and the small model are installed and tried automatically on Windows, macOS and Linux. If yours fails, open an [issue](https://github.com/azer103/QwenAgent/issues) with the last lines on screen.

## Credits

[Strata](https://github.com/Niko1221/Strata) is the engine that makes this possible. Model by Qwen, uncensored build by [SC117](https://huggingface.co/SC117), drafter by [RadixArk](https://huggingface.co/RadixArk/Qwen4-35B-A3B-Dflash2). Licenses: [THIRD_PARTY.md](THIRD_PARTY.md).

QwenAgent is an independent project under the [MIT license](LICENSE), not affiliated with Qwen or Alibaba.
