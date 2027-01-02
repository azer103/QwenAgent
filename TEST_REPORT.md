# Test report

Environment: Ubuntu 24.04 container, Node 22.22, 2 threads, 8 GB RAM, no GPU, no package installs.

## Passed
- `node --check` on every JS file, `sh -n` on the shell scripts
- `install/test.mjs`, `install/test-maj.mjs`, `install/test-linux-ui.mjs`
- `node --test install/test-fixes.mjs` (16 tests)
- `sh install.sh --check`
- GUI in headless Chrome: 15 themes apply, every effect toggle, snow clears when off, experimental Liquid Glass theme with built-in and custom wallpaper and blur, settings survive reload, no console errors
- TUI in a real PTY against the real server and a mock engine: render, colours, cursor, resize, quit

## Pre-check results
| Machine | Model | Engine | Result |
|---|---|---|---|
| This container (real) | Qwen3.5 4B Q4_K_M | cpu | ok |
| nvidia 12 GB (simulated) | Qwen4 35B IQ2_S | strata | ok |
| amd RX 6600 (simulated) | Qwen4 35B IQ2_S | strata | ok |
| cpu only (simulated) | Qwen3.5 4B | cpu | ok |
| NVIDIA 4 GB (simulated) | Qwen3.5 4B | cuda | ok, warning |
| no driver (simulated) | Qwen3.5 4B | cpu | ok, warning |
| 4 GB disk (simulated) | Qwen3.5 4B | cpu | blocked |

## Not tested
- Any physical GPU, real inference, Strata, model or engine downloads from the internet
- GUI on a real desktop browser with a GPU; cursor-trail fade and theme import/export by hand
- macOS, Windows, Debian, and the GitHub Actions workflow itself
- `desktop-file-validate` and `shellcheck` (not installed)

## Manual check on a real PC
1. `node install/preflight.mjs`
2. `sh install.sh --check && sh install.sh --yes`
3. `node server.js`, then `curl http://127.0.0.1:7777/api/ping` until `llama` is `ready`
4. `node tui.js`: send a message, switch session while it answers
5. GUI: Appearance Lab, turn Snow and Cursor trail on and off; nothing may stay frozen on screen
