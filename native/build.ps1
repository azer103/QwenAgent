# Compile QwenAgent.exe avec le compilateur C# livré avec Windows (aucun SDK à installer).
# Les DLL WebView2 (paquet NuGet Microsoft.Web.WebView2, signé Microsoft) doivent être à côté de l'exe.
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$csc = Get-ChildItem "$env:WINDIR\Microsoft.NET\Framework64" -Recurse -Filter csc.exe | Sort-Object FullName | Select-Object -Last 1 -ExpandProperty FullName
& $csc /nologo /target:winexe /platform:x64 /optimize+ /out:"$root\QwenAgent.exe" /win32icon:"$root\icon.ico" `
  /r:System.Windows.Forms.dll /r:System.Drawing.dll `
  /r:"$root\Microsoft.Web.WebView2.Core.dll" /r:"$root\Microsoft.Web.WebView2.WinForms.dll" `
  "$PSScriptRoot\QwenAgent.cs"
if ($LASTEXITCODE) { throw "échec de la compilation" }
"OK : $root\QwenAgent.exe"
