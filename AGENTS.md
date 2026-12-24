# Guide for AI agents

## Install QwenAgent for a user

Windows 10/11 with an NVIDIA card. Run everything from the repository folder, without administrator rights.

1. Clone into a folder the user will keep. The app runs from there, so do not use a temporary folder.
2. Check the PC. This changes nothing:
   `powershell -NoProfile -ExecutionPolicy Bypass -File install.ps1 -Check`
   Exit code 0 means ready. On `STOP`, fix that one thing and run it again. Node.js: `winget install OpenJS.NodeJS.LTS`, then a new terminal. Report every `warn` to the user.
3. Ask the user before going on: about 36 GB are downloaded, 60 GB must be free, and the model is uncensored.
4. After they say yes, run this in the background, because it lasts as long as the download:
   `powershell -NoProfile -ExecutionPolicy Bypass -File install.ps1 -Yes`
   If it fails, read its last lines, fix the cause and run the same command again. Finished steps are kept. If a download shows no progress for several minutes, stop the installer and run it again.
5. Verify:
   - start `QwenAgent.exe`
   - poll `http://127.0.0.1:7777/api/ping` until `llama` is `ready`; if it is `error`, the reason is in the `error` field
   - send one request to `http://127.0.0.1:8080/v1/chat/completions` (OpenAI format, model `qwen36`)
6. Tell the user what was installed, where, and the speed you saw.

Do not close the user's programs to free graphics memory, and do not turn on phone access. Suggest it and let them do it. Never print or share `data/settings.json`: it holds the phone key.

## Settings

- `strata.json`, next to the model file, holds the engine arguments. The app copies it to `data/strata.json` at each start, so edit the one next to the model.
- `install/strata-config.mjs` writes it. The values were measured on 8 GB of VRAM and 16 GB of RAM.
- Never set `STRATA_ROUTE_TAIL_SKIP` to `1`: it is faster but sent a reply into an endless repetition.
- For exact routing set `STRATA_ROUTE_PRIOR` and `STRATA_ROUTE_TAIL_SKIP` to `0`.

## Work on the code

| File | Role |
|---|---|
| `server.js` | everything on the server: engine start, agent loop, tools, MCP, phone access |
| `index.html` | the whole interface |
| `native/QwenAgent.cs` | the window (WebView2), C# 5, built by `native/build.ps1` |
| `install.ps1`, `install/` | installer |
| `skills/<name>/SKILL.md` | instructions the agent loads when a task matches |

- No npm packages. Comments and interface text are in French.
- `.gitignore` ignores everything not listed in it. Add a line there for each new top-level file.
- Checks: `node --check server.js` and `node install/test.mjs`.
