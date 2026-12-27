# Copies the app into your own Windows account and adds shortcuts. Needs no administrator rights,
# downloads nothing, and does not touch your invoice records, which stay in your browser.
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'installed.ps1')
$source = Split-Path -Parent $PSScriptRoot

if (-not (Test-Path -LiteralPath (Join-Path $source 'dist\index.html'))) {
  Write-Host 'The built app was not found. Unzip the whole folder first, then try again.'
  exit 1
}
Stop-InstalledApp
if (Test-AppRunning) {
  Write-Host 'The app is still running from another folder. Close its black window, then run this again.'
  exit 1
}

New-Item -ItemType Directory -Force -Path $installFolder | Out-Null
foreach ($part in 'dist', 'tools') {
  $target = Join-Path $installFolder $part
  if (Test-Path -LiteralPath $target) { Remove-Item -LiteralPath $target -Recurse -Force }
  Copy-Item -LiteralPath (Join-Path $source $part) -Destination $target -Recurse
}

$powershell = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
$server = Join-Path $installFolder 'tools\serve.ps1'
$shell = New-Object -ComObject WScript.Shell
foreach ($path in $shortcuts) {
  $shortcut = $shell.CreateShortcut($path)
  $shortcut.TargetPath = $powershell
  $shortcut.Arguments = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$server`" -AppWindow"
  $shortcut.WorkingDirectory = $installFolder
  $shortcut.IconLocation = Join-Path $installFolder 'tools\app.ico'
  $shortcut.WindowStyle = 7
  $shortcut.Description = 'Keep track of invoices on this computer'
  $shortcut.Save()
}

Write-Host 'Installed. Open "Invoice Follow-Up" from the Start menu or the desktop. You can delete the unzipped folder.'
Write-Host 'Your records are where they were, in your default browser.'
