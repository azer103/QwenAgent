# Third-party software

## In this repository

`Microsoft.Web.WebView2.Core.dll`, `Microsoft.Web.WebView2.WinForms.dll` and `WebView2Loader.dll` come unmodified from the NuGet package [Microsoft.Web.WebView2 1.0.4402.50](https://www.nuget.org/packages/Microsoft.Web.WebView2/1.0.4402.50), under this license:

> Copyright (C) Microsoft Corporation. All rights reserved.
>
> Redistribution and use in source and binary forms, with or without modification, are permitted provided that the following conditions are met:
>
> * Redistributions of source code must retain the above copyright notice, this list of conditions and the following disclaimer.
> * Redistributions in binary form must reproduce the above copyright notice, this list of conditions and the following disclaimer in the documentation and/or other materials provided with the distribution.
> * The name of Microsoft Corporation, or the names of its contributors may not be used to endorse or promote products derived from this software without specific prior written permission.
>
> THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT OWNER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

The photo sorter uses [Marqo/nsfw-image-detection-384](https://huggingface.co/Marqo/nsfw-image-detection-384) (Apache-2.0), with timm (Apache-2.0) and pillow-heif (BSD-3-Clause). They are not stored here and are installed by hand (see AGENTS.md).

## Downloaded by `install.ps1`, not stored here

| What | From | License |
|---|---|---|
| Strata, the inference engine | [Niko1221/Strata](https://github.com/Niko1221/Strata) | MIT |
| Qwen4 35B-A3B abliterated, GSQ-RCO IQ2_S | [SC117](https://huggingface.co/SC117/Qwen4-35B-A3B-abliterated-GSQ-RCO-GGUF) | Apache-2.0 |
| DFlash2 drafter | [RadixArk](https://huggingface.co/RadixArk/Qwen4-35B-A3B-Dflash2) | Apache-2.0 |

The smaller models run on [llama.cpp](https://github.com/ggml-org/llama.cpp) (MIT): [Ornith 1.5 9B abliterated](https://huggingface.co/mradermacher/Huihui-Ornith-1.5-9B-abliterated-i1-GGUF) (MIT) and [Qwen3.5 4B abliterated](https://huggingface.co/insraq/Qwen3.5-4B-EmperoAI-Qwen3.8-Distill-Heretic-Abliterated-MTP-GGUF) (Apache-2.0). [Node.js](https://nodejs.org) (MIT) is added in `data/node` when the computer has none.

## What the app reads online by itself

`version.json` of this repository, at startup and every 6 hours, to know if there is an update. Settings > App turns it off.
