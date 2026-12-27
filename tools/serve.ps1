# Serves the built app to this computer only. It has no other job: it reads files
# from one folder, sends nothing anywhere, and never sees your invoice records.
param([string]$Root = (Join-Path $PSScriptRoot '..\dist'), [switch]$NoBrowser, [switch]$AppWindow)
$ErrorActionPreference = 'Stop'
$url = 'http://localhost:5280/'   # Fixed: the browser ties your records to this exact address.

# Records belong to one browser, so this always opens the default browser, in a window of its own where it can.
function Open-App {
  if ($NoBrowser) { return }
  if ($AppWindow) {
    try {
      $choice = (Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\Shell\Associations\UrlAssociations\http\UserChoice').ProgId
      if ($choice -match '^(ChromeHTML|MSEdgeHTM)') {
        $command = (Get-Item "Registry::HKEY_CLASSES_ROOT\$choice\shell\open\command").GetValue('')
        if ($command -match '^"([^"]+\.exe)"') { Start-Process -FilePath $Matches[1] -ArgumentList "--app=$url"; return }
      }
    } catch { }   # Any trouble here: open an ordinary tab instead.
  }
  Start-Process $url
}

if (-not (Test-Path -LiteralPath (Join-Path $Root 'index.html'))) {
  Write-Host 'The built app was not found. Keep this file next to the "dist" folder, or run: npm install, then npm run build'
  exit 1
}
$Root = [IO.Path]::GetFullPath((Resolve-Path -LiteralPath $Root).ProviderPath)
$prefix = $Root.TrimEnd([IO.Path]::DirectorySeparatorChar) + [IO.Path]::DirectorySeparatorChar
$types = @{ '.html' = 'text/html; charset=utf-8'; '.js' = 'text/javascript; charset=utf-8'; '.css' = 'text/css; charset=utf-8'; '.svg' = 'image/svg+xml'; '.png' = 'image/png'; '.webmanifest' = 'application/manifest+json'; '.woff2' = 'font/woff2'; '.txt' = 'text/plain; charset=utf-8' }

$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add($url)
try { $listener.Start() } catch {
  Write-Host 'Address localhost:5280 is already in use. If the app is already running, use the window that is open.'
  Open-App
  if ($AppWindow) { exit 0 }
  exit 1
}
Write-Host "Invoice Follow-Up is running at $url"
Write-Host 'Keep this window open while you use the app. Close it to stop.'
Open-App

while ($listener.IsListening) {
  $context = $listener.GetContext()
  $response = $context.Response
  try {
    $path = [Uri]::UnescapeDataString($context.Request.Url.AbsolutePath).TrimStart('/')
    if ($path -eq '') { $path = 'index.html' }
    $file = [IO.Path]::GetFullPath([IO.Path]::Combine($Root, $path))
    $response.Headers.Add('X-Content-Type-Options', 'nosniff')
    $response.Headers.Add('Content-Security-Policy', "frame-ancestors 'none'")
    $response.Headers.Add('Cache-Control', 'no-cache')
    if ($context.Request.HttpMethod -ne 'GET') { $response.StatusCode = 405 }
    elseif ($file.StartsWith($prefix, [StringComparison]::OrdinalIgnoreCase) -and [IO.File]::Exists($file)) {
      $bytes = [IO.File]::ReadAllBytes($file)
      $type = $types[[IO.Path]::GetExtension($file).ToLowerInvariant()]
      if (-not $type) { $type = 'application/octet-stream' }
      $response.ContentType = $type
      $response.ContentLength64 = $bytes.Length
      $response.OutputStream.Write($bytes, 0, $bytes.Length)
    } else { $response.StatusCode = 404 }
  } catch {
    try { $response.StatusCode = 500 } catch { }
  } finally {
    try { $response.Close() } catch { }
  }
}
