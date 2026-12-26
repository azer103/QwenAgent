<div align="center">

<img src="icon.png" width="96" alt="">

# QwenAgent

**A 35B coding agent that runs on your own PC, at about 120 tokens/s on an 8 GB graphics card.**

![Windows 10 and 11](https://img.shields.io/badge/Windows-10%20%7C%2011-7aa2f7?style=flat-square)
![NVIDIA 8 GB](https://img.shields.io/badge/NVIDIA-8%20GB%20VRAM-7aa2f7?style=flat-square)
![No npm packages](https://img.shields.io/badge/npm%20packages-0-7aa2f7?style=flat-square)
[![MIT license](https://img.shields.io/badge/license-MIT-7aa2f7?style=flat-square)](LICENSE)

[Install](#install) · [Install with an AI agent](#install-with-an-ai-agent) · [Speed](#speed) · [Problems](#problems) · [Français](README.fr.md)

<img src="docs/screenshot.png" width="900" alt="QwenAgent adds a booking button to a bakery site and tests it in the built-in browser">

</div>

QwenAgent reads and edits your files, runs commands, tests the web pages it writes, and remembers what it learned. The model runs on your machine: no account, no API key, no bill. The interface is in French for now.

## What it does

- **Works in a folder:** reads, writes, edits, searches, runs PowerShell, and asks before it touches anything unless you tell it not to.
- **Checks its own work:** opens the page it just wrote in a real browser and reads the JavaScript errors.
- **Everything in one window:** next to the conversation, a browser that takes over your Firefox sign-ins, bookmarks and history (never your saved passwords), terminals, the project's files, what changed, and the tasks. The agent can use the browser and read your terminal.
- **Lets you go back:** it keeps each file as it was before a request, and one click returns there. Plan mode, sub-agents, scheduled tasks, slash commands and hooks are there too.
- **Keeps going:** 64k tokens of context, summarized automatically when it fills up.
- **Extends:** MCP connectors, skills (a folder with a `SKILL.md`), and lessons it saves for next time.
- **Follows you:** the same interface on your phone, browser and terminal included, on the same Wi-Fi.
- **Stays light:** one Node.js server with no npm packages, and a small native window. The model unloads after 10 idle minutes.

## Install

| You need | Tested with |
|---|---|
| Windows 10 or 11 | Windows 11 |
| NVIDIA card, 8 GB or more | RTX 3070 Ti Laptop, 8 GB |
| 16 GB of RAM | 16 GB DDR5 |
| 60 GB free, on an SSD | NVMe SSD |
| [Node.js](https://nodejs.org) 22.13 or newer | Node.js 26 |

**1.** Get the code, or use **Code > Download ZIP** and unzip it.

```powershell
git clone https://github.com/azer103/QwenAgent.git
```

**2.** Open a terminal in the folder and check your PC. This changes nothing.

```powershell
powershell -ExecutionPolicy Bypass -File install.ps1 -Check
```

**3.** Install. It asks before downloading about 36 GB.

```powershell
powershell -ExecutionPolicy Bypass -File install.ps1
```

**4.** Open **QwenAgent** from the desktop.

The installer builds the window from source, installs the [Strata](https://github.com/Niko1221/Strata) engine, downloads the model and its drafter from Hugging Face, and writes the fast settings. It needs no administrator rights. If it stops, run it again: finished steps are kept.

## Install with an AI agent

Paste this into Claude Code, Codex, Cursor or any agent that can run commands on your PC:

```text
Install QwenAgent on this PC from https://github.com/azer103/QwenAgent
Read AGENTS.md in that repository first and follow it. Run the check before anything else,
tell me what it says, and ask me before the 36 GB download.
```

## Speed

<img src="docs/speed.svg" width="800" alt="Average speed 56 to 120 tokens per second, long French prose 73 to 104">

"Before" is the same engine and the same model without these settings. Code goes faster than prose: a 2,500-token HTML file came out at 152 tok/s. The speed also moves with free graphics memory and with topic changes:

- A fresh install made with `install.ps1` averaged 103 to 106 tok/s on a short three-prompt test.
- Switching between code and French at every message, with about 1 GB of the card used by other programs, gave 79 tok/s, against 44 before.

Another PC will give other numbers.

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

## Good to know

- **The model is uncensored** ("abliterated"): it refuses very little. What you do with it is on you.
- **An agent runs real commands.** Keep the permission mode on "ask" until you trust it with a folder.
- **The phone link contains your key.** Phone access is off by default. It uses plain HTTP, so turn it on only on a network you trust, and don't share the link.
- Conversations and settings stay in `data/`, which Git ignores.

## Use another model

- Any `.gguf` in `~/.lmstudio/models` shows up in the model menu. These run on llama.cpp: set `serverDir` and `cudaVendorDir` in `data/settings.json` to your LM Studio copies.
- To use a server you already have, install with `-AppOnly`. Then in **Réglages > Moteur**, untick **Lancer le modèle local** and enter its OpenAI-compatible address.

## Problems

| What you see | What to do |
|---|---|
| The model does not start | Read `data/app.log` and `data/strata.log`. Close games and other programs that use the card. |
| It is slower than expected | Browsers, Discord and animated wallpapers take graphics memory. Close them, then restart the model. |
| A download stops moving | Press Ctrl+C and run `install.ps1` again. It continues where it stopped. |
| Port 8080 is taken | Change the address in **Réglages > Moteur**, for example `http://127.0.0.1:8085`. |
| Replies repeat themselves | Turn off the approximation, see [Speed](#speed). |
| Remove everything | Delete this folder, `%LOCALAPPDATA%\Strata`, `~/.lmstudio/dflash2`, and `qwen4-35b-a3b*` in `~/.lmstudio/models` and `~/.lmstudio/packs`. |

The full install was run from zero in an empty user folder on the PC described above, not yet on another one. If yours fails, open an issue with the last lines on screen.

## Credits

[Strata](https://github.com/Niko1221/Strata) is the engine that makes this possible. Model by Qwen, uncensored build by [SC117](https://huggingface.co/SC117), drafter by [RadixArk](https://huggingface.co/RadixArk/Qwen4-35B-A3B-Dflash2). Licenses: [THIRD_PARTY.md](THIRD_PARTY.md).

QwenAgent is an independent project under the [MIT license](LICENSE), not affiliated with Qwen or Alibaba.
