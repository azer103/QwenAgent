# QwenAgent installer for Windows 10/11 (Mac and Linux: install.sh). No administrator rights needed.
# It looks at the graphics card and the memory, and takes the biggest model that runs well on them: see install/materiel.mjs.
#   powershell -ExecutionPolicy Bypass -File install.ps1            everything
#   powershell -ExecutionPolicy Bypass -File install.ps1 -Check     only checks this PC, changes nothing
#   powershell -ExecutionPolicy Bypass -File install.ps1 -AppOnly   the app without the engine and the model
# -Model qwen4, ornith or petit chooses the model yourself (36, 5.6 or 2.8 GB).
# -Yes skips the question before the download. Safe to run again: finished steps are reused.
param([switch]$Check, [switch]$AppOnly, [switch]$Yes, [ValidateSet('', 'qwen4', 'ornith', 'petit')][string]$Model = '')
$ErrorActionPreference = 'Stop'
# Pasted as one line (irm .../install.ps1 | iex): there is no folder yet, so the app is downloaded into the user's own folder first.
if (-not $PSScriptRoot) {
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
    $app = Join-Path $HOME 'QwenAgent'
    if (-not (Test-Path "$app\server.js")) {
        Write-Host "Downloading QwenAgent into $app"
        $ProgressPreference = 'SilentlyContinue'; $zip = Join-Path $env:TEMP 'qwenagent.zip'; $tmp = Join-Path $env:TEMP 'qwenagent-zip'
        Invoke-WebRequest -UseBasicParsing 'https://github.com/azer103/QwenAgent/archive/refs/heads/main.zip' -OutFile $zip
        if (Test-Path $tmp) { Remove-Item -Recurse -Force $tmp }
        Expand-Archive $zip $tmp; New-Item -ItemType Directory -Force $app | Out-Null
        Copy-Item "$tmp\QwenAgent-main\*" $app -Recurse -Force; Remove-Item -Recurse -Force $zip, $tmp
    }
    & powershell -NoProfile -ExecutionPolicy Bypass -File "$app\install.ps1"
    return
}
# The pasted line takes no options: these two variables do it. QA_YES=1 is -Yes, QA_MODEL is -Model.
if ($env:QA_YES) { $Yes = $true }
if ($env:QA_MODEL) { $Model = $env:QA_MODEL }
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
# The app's own copy of Node.js, in data\node, when this PC has none or an old one. Nothing else on the PC sees it.
$ownNode = Join-Path $PSScriptRoot 'data\node'
if (Test-Path "$ownNode\node.exe") { $env:PATH = "$ownNode;$env:PATH" }
function Get-NodeVersion { if (Get-Command node -ErrorAction SilentlyContinue) { [version]((& node --version) -replace '^v') } else { [version]'0.0' } }
if ((Get-NodeVersion) -lt [version]'22.13') {
    Write-Host '  Node.js 22.13 or newer is missing: downloading a copy for QwenAgent only (35 MB)'
    $ProgressPreference = 'SilentlyContinue'; $dist = 'https://nodejs.org/dist/latest-v24.x'
    $line = ((Invoke-WebRequest -UseBasicParsing "$dist/SHASUMS256.txt").Content -split "`n") | Where-Object { $_ -match 'win-x64\.zip' } | Select-Object -First 1
    $sum, $file = $line.Trim() -split '\s+'; $zip = Join-Path $env:TEMP $file; $tmp = Join-Path $env:TEMP 'qwenagent-node'
    Invoke-WebRequest -UseBasicParsing "$dist/$file" -OutFile $zip
    if ((Get-FileHash $zip -Algorithm SHA256).Hash -ne $sum) { Die 'The Node.js download is damaged. Run this again.' }
    if (Test-Path $tmp) { Remove-Item -Recurse -Force $tmp }
    Expand-Archive $zip $tmp; New-Item -ItemType Directory -Force $ownNode | Out-Null
    Copy-Item (Join-Path $tmp ($file -replace '\.zip$') | Join-Path -ChildPath '*') $ownNode -Recurse -Force; Remove-Item -Recurse -Force $zip, $tmp
    $env:PATH = "$ownNode;$env:PATH"
}
Ok "Node.js $(Get-NodeVersion)"
if (-not $AppOnly) {
    $plan = & node (Join-Path $PSScriptRoot 'install\materiel.mjs') --json --model $Model
    if ($LASTEXITCODE) { Die 'This model does not run on this computer. Run again without -Model.' }
    $plan = $plan | ConvertFrom-Json
    if ($plan.gpu) { Ok "$($plan.gpu)$(if ($plan.vram) { ", $($plan.vram) GB" })" } else { Warn 'No graphics card found: the processor will do the work, slowly.' }
    Ok "$($plan.ram) GB of RAM"
    $free = [math]::Round((Get-PSDrive (Split-Path $lms -Qualifier).TrimEnd(':')).Free / 1GB)
    if ($plan.modele -eq 'qwen4' -and $free + $plan.deja -lt $plan.disque -and -not $Model) {
        Warn "$free GB free: Qwen4 35B needs $($plan.disque) GB while it is being prepared. Taking the 9B model instead."
        $plan = & node (Join-Path $PSScriptRoot 'install\materiel.mjs') --json --model ornith | ConvertFrom-Json
    }
    if ($free + $plan.deja -lt $plan.disque) { Die "$free GB free. $($plan.nom) needs about $($plan.disque) GB." }
    Ok "$free GB free on disk"
    Ok "model for this computer: $($plan.nom), $($plan.go) GB to download"
    if ($plan.modele -eq 'qwen4' -and -not $plan.teste) { Warn 'This kind of card was not tested by the author. If Qwen4 35B does not start, a smaller model is installed instead.' }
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
if (-not $Yes -and (Read-Host "  About $($plan.go) GB will be downloaded. Continue? (y/n)") -notmatch '^[yYoO]') { Die 'Cancelled. Nothing was downloaded.' }

if ($plan.modele -ne 'qwen4') {
    Step "Model: $($plan.nom) (uncensored) and llama.cpp"
    & node (Join-Path $PSScriptRoot 'install\leger.mjs') --model $plan.modele
    if ($LASTEXITCODE) { Die 'Not finished. Read the message above, then run install.ps1 again: the download continues where it stopped.' }
    Write-Host "`nDone. Open QwenAgent from the desktop." -ForegroundColor Green
    exit 0
}
$fast = $plan.reglage -ne 'strata'    # only NVIDIA RTX has the DFlash2 drafter: Strata uses its own elsewhere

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
$env:PYTHONUTF8 = '1'
# The drafter comes through curl and IPv4 first: where IPv6 to Hugging Face is broken, Strata's own download crawls for hours.
# Strata checks the SHA-256 of these files before using them, and downloads them itself if curl fails.
$drafter = Join-Path $lms 'dflash2'
if ($fast -and -not (Get-ChildItem $drafter -Filter 'qwen4-35b-a3b-dflash2*.pack' -ErrorAction SilentlyContinue)) {
    $src = Join-Path $drafter 'src-qwen4'
    New-Item -ItemType Directory -Force $src | Out-Null
    foreach ($f in 'config.json', 'model.safetensors') {
        if (Test-Path "$src\$f") { continue }
        & curl.exe -4 -L --fail --progress-bar --retry 5 --retry-all-errors -C - -o "$src\$f.curl" "https://huggingface.co/RadixArk/Qwen4-35B-A3B-Dflash2/resolve/e2d573467f835d61d460885e34eb2b0fdd52f187/$f"
        if (-not $LASTEXITCODE) { Move-Item "$src\$f.curl" "$src\$f" }
    }
}
$extra = if ($fast) { '--mtp', 'off', '--drafting', 'dflash2' } elseif ($plan.backend) { '--backend', $plan.backend } else { @() }
& $strata launch --family qwen4-35b-a3b --model $plan.version --data-dir $lms --context 64k --vision off --effort off `
    --kv $(if ($plan.reglage -eq 'exact') { 'int8' } else { 'q4_0' }) @extra --parallel 1 --port 8091 --access local --no-tui --yes --feed $feed
if ($LASTEXITCODE) {
    if ($plan.teste) { Die 'Strata could not start the model. Read the message above, then run install.ps1 again: the download continues where it stopped. Or take the smaller model: install.ps1 -Model ornith' }
    Warn 'Qwen4 35B did not start on this card. Installing the 9B model instead, so that the app works. Please report the message above on GitHub.'
    & node (Join-Path $PSScriptRoot 'install\leger.mjs') --model ornith
    if ($LASTEXITCODE) { Die 'Not finished. Run install.ps1 -Model ornith again: the download continues where it stopped.' }
    Write-Host "`nDone. Open QwenAgent from the desktop." -ForegroundColor Green
    exit 0
}
& $strata launch --stop | Out-Null

if ($fast) {
Step 'DFlash2 drafter'
# Strata starts without the drafter when the network drops, so it is asked for again here. Nothing happens when it is already there.
foreach ($try in 1..5) {
    & $strata drafting fetch --data-dir $lms --family qwen4-35b-a3b --model $plan.version --mode dflash2
    if (-not $LASTEXITCODE) { break }
    Start-Sleep 5
}
if ($LASTEXITCODE) { Die 'The drafter could not be downloaded. Run install.ps1 again: the download continues where it stopped.' }
}

Step 'Fast settings'
& node (Join-Path $PSScriptRoot 'install\strata-config.mjs') (Join-Path $strataHome 'launch') $lms (Join-Path $PSScriptRoot 'data') $plan.reglage
if ($LASTEXITCODE) { Die 'The fast settings were not written.' }

Write-Host "`nDone. Open QwenAgent from the desktop. The first start takes about 20 seconds." -ForegroundColor Green
