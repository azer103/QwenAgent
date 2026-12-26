# QwenAgent installer (Windows 10/11, NVIDIA card). No administrator rights needed.
#   powershell -ExecutionPolicy Bypass -File install.ps1            everything
#   powershell -ExecutionPolicy Bypass -File install.ps1 -Check     only checks this PC, changes nothing
#   powershell -ExecutionPolicy Bypass -File install.ps1 -AppOnly   the app without the engine and the model
# -Yes skips the question before the 36 GB download. Safe to run again: finished steps are reused.
param([switch]$Check, [switch]$AppOnly, [switch]$Yes)
$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
# The Strata release all the speeds in the README were measured with.
$feed = 'https://github.com/Niko1221/Strata/releases/download/v0.2.41'
$lms = Join-Path $HOME '.lmstudio'          # the app lists the models of this folder (LM Studio's own, shared with it)
$strataHome = Join-Path $env:LOCALAPPDATA 'Strata'

function Step($t) { Write-Host "`n== $t" -ForegroundColor Cyan }
function Ok($t) { Write-Host "  ok    $t" -ForegroundColor Green }
function Warn($t) { Write-Host "  warn  $t" -ForegroundColor Yellow }
function Die($t) { Write-Host "  STOP  $t" -ForegroundColor Red; exit 1 }

Step 'Checking this PC'
$node = Get-Command node -ErrorAction SilentlyContinue
if (-not $node) { Die 'Node.js is missing. Install it with:  winget install OpenJS.NodeJS.LTS  then open a new terminal and run this again.' }
$nodeVersion = (& node --version).TrimStart('v')
if ([version]$nodeVersion -lt [version]'22.13') { Die "Node.js $nodeVersion is too old: version 22.13 or newer is needed (winget upgrade OpenJS.NodeJS.LTS)." }
Ok "Node.js $nodeVersion"
if (-not $AppOnly) {
    $smi = Get-Command nvidia-smi -ErrorAction SilentlyContinue
    if (-not $smi) { Die 'No NVIDIA card found (nvidia-smi is missing). Use -AppOnly and connect the app to any OpenAI-compatible server.' }
    $name, $mib = ((& nvidia-smi --query-gpu=name,memory.total --format=csv,noheader,nounits) | Select-Object -First 1) -split ',\s*'
    if ([int]$mib -lt 7900) { Warn "$name has $mib MiB of memory. 8 GB is the smallest size this was tested on." } else { Ok "$name, $mib MiB" }
    $ram = [math]::Round((Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory / 1GB)
    if ($ram -lt 15) { Warn "$ram GB of RAM. 16 GB is the smallest size this was tested on." } else { Ok "$ram GB of RAM" }
    $installed = Get-ChildItem (Join-Path $lms 'models\qwen4-35b-a3b') -Recurse -Filter 'trunk40-*.gguf' -ErrorAction SilentlyContinue
    $free = [math]::Round((Get-PSDrive (Split-Path $lms -Qualifier).TrimEnd(':')).Free / 1GB)
    if (-not $installed -and $free -lt 60) { Die "$free GB free. The model needs about 60 GB while it is being prepared." }
    Ok "$free GB free on disk"
}
if ($Check) { Write-Host "`nThis PC is ready. Run install.ps1 without -Check to install."; exit 0 }

Step 'Building QwenAgent.exe'
Get-ChildItem $PSScriptRoot -File | Unblock-File    # Windows blocks the DLLs of a downloaded ZIP
& (Join-Path $PSScriptRoot 'native\build.ps1')
$desktop = [Environment]::GetFolderPath('Desktop')
$link = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path $desktop 'QwenAgent.lnk'))
$link.TargetPath = Join-Path $PSScriptRoot 'QwenAgent.exe'
$link.WorkingDirectory = $PSScriptRoot
$link.Save()
Ok "shortcut on the desktop"
if ($AppOnly) { Write-Host "`nDone. Open QwenAgent, then Settings > model server address."; exit 0 }

Step 'Strata engine'
$strata = Join-Path $strataHome 'terminal\current\bin\strata.cmd'
if (Test-Path $strata) { Ok 'already installed' }
else {
    $env:STRATA_FEED = $feed; $env:STRATA_NO_PATH = '1'
    $script = Join-Path $env:TEMP 'strata-install.ps1'
    Invoke-WebRequest -UseBasicParsing "$feed/install.ps1" -OutFile $script    # it checks the SHA-256 and signature of what it installs
    & powershell -NoProfile -ExecutionPolicy Bypass -File $script
    if (-not (Test-Path $strata)) { Die 'Strata was not installed. Read the message above.' }
}

Step 'Model: Qwen4 35B-A3B (uncensored) and its DFlash2 drafter'
if (-not $Yes -and (Read-Host '  About 36 GB will be downloaded from Hugging Face. Continue? (y/n)') -notmatch '^[yYoO]') { Die 'Cancelled. Nothing was downloaded.' }
$env:PYTHONUTF8 = '1'
# The drafter comes through curl and IPv4 first: where IPv6 to Hugging Face is broken, Strata's own download crawls for hours.
# Strata checks the SHA-256 of these files before using them, and downloads them itself if curl fails.
$drafter = Join-Path $lms 'dflash2'
if (-not (Get-ChildItem $drafter -Filter 'qwen4-35b-a3b-dflash2*.pack' -ErrorAction SilentlyContinue)) {
    $src = Join-Path $drafter 'src-qwen4'
    New-Item -ItemType Directory -Force $src | Out-Null
    foreach ($f in 'config.json', 'model.safetensors') {
        if (Test-Path "$src\$f") { continue }
        & curl.exe -4 -L --fail --progress-bar --retry 5 --retry-all-errors -C - -o "$src\$f.curl" "https://huggingface.co/RadixArk/Qwen4-35B-A3B-Dflash2/resolve/e2d573467f835d61d460885e34eb2b0fdd52f187/$f"
        if (-not $LASTEXITCODE) { Move-Item "$src\$f.curl" "$src\$f" }
    }
}
& $strata launch --family qwen4-35b-a3b --model GSQ-RCO-IQ2_S-abliterated --data-dir $lms --context 64k --kv q4_0 --vision off --effort off `
    --mtp off --drafting dflash2 --parallel 1 --port 8091 --access local --no-tui --yes --feed $feed
if ($LASTEXITCODE) { Die 'Strata could not start the model. Read the message above, then run install.ps1 again: the download continues where it stopped.' }
& $strata launch --stop | Out-Null

Step 'DFlash2 drafter'
# Strata starts without the drafter when the network drops, so it is asked for again here. Nothing happens when it is already there.
foreach ($try in 1..5) {
    & $strata drafting fetch --data-dir $lms --family qwen4-35b-a3b --model GSQ-RCO-IQ2_S-abliterated --mode dflash2
    if (-not $LASTEXITCODE) { break }
    Start-Sleep 5
}
if ($LASTEXITCODE) { Die 'The drafter could not be downloaded. Run install.ps1 again: the download continues where it stopped.' }

Step 'Fast settings'
& node (Join-Path $PSScriptRoot 'install\strata-config.mjs') (Join-Path $strataHome 'launch') $lms (Join-Path $PSScriptRoot 'data')
if ($LASTEXITCODE) { Die 'The fast settings were not written.' }

Write-Host "`nDone. Open QwenAgent from the desktop. The first start takes about 20 seconds." -ForegroundColor Green
