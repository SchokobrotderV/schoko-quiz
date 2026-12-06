# Schoko-Quiz – kleiner lokaler Webserver (nur zum Testen, nicht nötig, sobald die Seite online ist).
# Startet auf Port 8080 und ist auch im Heim-WLAN erreichbar, damit Handys mitspielen können.
# Beenden: Fenster schließen oder Strg+C.
param([int]$Port = 8080)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$typen = @{ '.html'='text/html; charset=utf-8'; '.js'='text/javascript; charset=utf-8'; '.css'='text/css; charset=utf-8';
  '.json'='application/json'; '.png'='image/png'; '.jpg'='image/jpeg'; '.jpeg'='image/jpeg'; '.svg'='image/svg+xml';
  '.ico'='image/x-icon'; '.csv'='text/csv; charset=utf-8'; '.txt'='text/plain; charset=utf-8'; '.webp'='image/webp'; '.gif'='image/gif' }

$ip = $null
try {
  $ip = (Get-NetIPConfiguration | Where-Object { $_.IPv4DefaultGateway -ne $null -and $_.NetAdapter.Status -eq 'Up' } |
    Select-Object -First 1).IPv4Address.IPAddress
} catch { }
if (-not $ip) { $ip = 'localhost' }

$listener = New-Object System.Net.Sockets.TcpListener([System.Net.IPAddress]::Any, $Port)
try { $listener.Start() } catch { Write-Host "Port $Port ist belegt. Laeuft der Server schon?" -ForegroundColor Red; Read-Host 'Enter zum Schliessen'; exit 1 }

$url = "http://${ip}:$Port/"
Write-Host ''
Write-Host '  Schoko-Quiz laeuft lokal.' -ForegroundColor Yellow
Write-Host "  Host (dieser PC):  $url"
Write-Host "  Handys im selben WLAN nutzen den Link/QR-Code, den die Seite im Raum zeigt."
Write-Host '  Falls Windows nach der Firewall fragt: "Private Netzwerke" erlauben.'
Write-Host '  Zum Beenden dieses Fenster schliessen.'
Write-Host ''
if (-not $env:SQ_KEIN_BROWSER) { Start-Process $url }

while ($true) {
  $client = $listener.AcceptTcpClient()
  try {
    $stream = $client.GetStream()
    $stream.ReadTimeout = 5000
    $reader = New-Object System.IO.StreamReader($stream)
    $zeile = $reader.ReadLine()
    while ($true) { $h = $reader.ReadLine(); if ($h -eq $null -or $h -eq '') { break } }
    $pfad = '/'
    if ($zeile -match '^(GET|HEAD) (\S+)') { $pfad = $matches[2] }
    $pfad = [System.Uri]::UnescapeDataString(($pfad -split '\?')[0])
    if ($pfad.EndsWith('/')) { $pfad += 'index.html' }
    $datei = [System.IO.Path]::GetFullPath((Join-Path $root ($pfad.TrimStart('/') -replace '/', '\')))
    if ($datei.StartsWith($root) -and (Test-Path $datei -PathType Leaf)) {
      $bytes = [System.IO.File]::ReadAllBytes($datei)
      $typ = $typen[[System.IO.Path]::GetExtension($datei).ToLower()]; if (-not $typ) { $typ = 'application/octet-stream' }
      $kopf = "HTTP/1.1 200 OK`r`nContent-Type: $typ`r`nContent-Length: $($bytes.Length)`r`nCache-Control: no-cache`r`nConnection: close`r`n`r`n"
    } else {
      $bytes = [System.Text.Encoding]::UTF8.GetBytes('Nicht gefunden')
      $kopf = "HTTP/1.1 404 Not Found`r`nContent-Type: text/plain; charset=utf-8`r`nContent-Length: $($bytes.Length)`r`nConnection: close`r`n`r`n"
    }
    $kb = [System.Text.Encoding]::ASCII.GetBytes($kopf)
    $stream.Write($kb, 0, $kb.Length)
    if ($zeile -notmatch '^HEAD') { $stream.Write($bytes, 0, $bytes.Length) }
    $stream.Flush()
  } catch { } finally { $client.Close() }
}
