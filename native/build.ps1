# Compile QwenAgent.exe avec le compilateur C# livré avec Windows (aucun SDK à installer).
# Les DLL WebView2 (paquet NuGet Microsoft.Web.WebView2, signé Microsoft) doivent être à côté de l'exe.
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$csc = Get-ChildItem "$env:WINDIR\Microsoft.NET\Framework64" -Recurse -Filter csc.exe | Sort-Object FullName | Select-Object -Last 1 -ExpandProperty FullName
& $csc /nologo /target:winexe /platform:x64 /optimize+ /out:"$root\QwenAgent.exe" /win32icon:"$root\icon.ico" `
  /r:System.Windows.Forms.dll /r:System.Drawing.dll /r:System.Web.Extensions.dll `
  /r:"$root\Microsoft.Web.WebView2.Core.dll" /r:"$root\Microsoft.Web.WebView2.WinForms.dll" `
  "$PSScriptRoot\QwenAgent.cs" "$PSScriptRoot\Navigateur.cs"
if ($LASTEXITCODE) { throw "échec de la compilation" }
# Terminal.exe : le terminal intégré (ConPTY).
& $csc /nologo /target:exe /platform:x64 /optimize+ /out:"$root\Terminal.exe" /win32icon:"$root\icon.ico" "$PSScriptRoot\Terminal.cs"
if ($LASTEXITCODE) { throw "échec de la compilation de Terminal" }
"OK : $root\QwenAgent.exe et Terminal.exe"
