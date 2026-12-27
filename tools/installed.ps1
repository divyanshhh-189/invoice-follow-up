# Shared by install.ps1 and remove.ps1.
$installFolder = Join-Path $env:LOCALAPPDATA 'Programs\InvoiceFollowUp'
$shortcuts = @(
  (Join-Path ([Environment]::GetFolderPath('Programs')) 'Invoice Follow-Up.lnk'),
  (Join-Path ([Environment]::GetFolderPath('Desktop')) 'Invoice Follow-Up.lnk')
)

# Stops only the copy that runs from the install folder.
function Stop-InstalledApp {
  $server = Join-Path $installFolder 'tools\serve.ps1'
  Get-CimInstance Win32_Process -Filter "Name = 'powershell.exe'" |
    Where-Object { $_.CommandLine -and $_.CommandLine.Contains($server) } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
  Start-Sleep -Milliseconds 500
}

function Test-AppRunning {
  $client = New-Object System.Net.Sockets.TcpClient
  try { $client.Connect('localhost', 5280); return $true } catch { return $false } finally { $client.Dispose() }
}
