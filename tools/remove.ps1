# Removes the installed app and its shortcuts. Your invoice records stay in the browser.
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'installed.ps1')
Stop-InstalledApp
foreach ($path in $shortcuts) { if (Test-Path -LiteralPath $path) { Remove-Item -LiteralPath $path -Force } }
if (Test-Path -LiteralPath $installFolder) { Remove-Item -LiteralPath $installFolder -Recurse -Force }
Write-Host 'The app and its shortcuts are removed. Your records are still in your browser.'
Write-Host 'To delete those too, use "Delete all local data" in the app''s settings before removing it.'
