# Schoko-Quiz – Version setzen (vor jedem Release ausführen, dann committen).
# Schreibt die Version in index.html, spielen.html und anzeige.html:
#   - <meta name="sq-version" content="…">  (daraus liest die Seite die Version, z. B. für den Fuß „Version …“)
#   - ?v=… hinter jeder lokalen Skript-, Stylesheet- und Bild-Adresse (Cache-Busting: neue Version = neue Adressen,
#     der Browser kann keine alten Dateien mit neuen mischen)
# Aufruf:
#   powershell -ExecutionPolicy Bypass -File werkzeuge\version.ps1            -> heutiges Datum, z. B. 2026-12-06
#                                                                              (zweites Release am selben Tag: 2026-12-06-2 usw.)
#   powershell -ExecutionPolicy Bypass -File werkzeuge\version.ps1 -Commit    -> Datum + kurzer Commit-Hash, z. B. 2026-12-06-eed097b
#   powershell -ExecutionPolicy Bypass -File werkzeuge\version.ps1 -Version 1.4
param([string]$Version = '', [switch]$Commit)
$ErrorActionPreference = 'Stop'
$projekt = Split-Path -Parent $PSScriptRoot
$dateien = @('index.html', 'spielen.html', 'anzeige.html') | ForEach-Object { Join-Path $projekt $_ }
$utf8 = New-Object System.Text.UTF8Encoding($false)

$alt = ''
$m = [regex]::Match([System.IO.File]::ReadAllText($dateien[0], $utf8), '<meta name="sq-version" content="([^"]*)">')
if ($m.Success) { $alt = $m.Groups[1].Value }

if (-not $Version) {
  $heute = Get-Date -Format 'yyyy-MM-dd'
  if ($Commit) {
    $git = Get-Command git -ErrorAction SilentlyContinue
    $gitPfad = if ($git) { $git.Source } else { 'C:\Program Files\Git\cmd\git.exe' }
    $hash = (& $gitPfad -C $projekt rev-parse --short HEAD).Trim()
    if (-not $hash) { throw 'Kein Commit-Hash gefunden' }
    $Version = "$heute-$hash"
  } elseif ($alt -eq $heute -or $alt -like "$heute-*") {
    # schon ein Release heute -> hochzählen, damit sich die Adressen trotzdem ändern
    $n = 2
    if ($alt -match "^$heute-(\d+)$") { $n = [int]$Matches[1] + 1 }
    $Version = "$heute-$n"
  } else { $Version = $heute }
}
if ($Version -notmatch '^[A-Za-z0-9._-]+$') { throw "Ungültige Version: $Version (erlaubt: Buchstaben, Ziffern, . _ -)" }

foreach ($d in $dateien) {
  $text = [System.IO.File]::ReadAllText($d, $utf8)
  $neu = [regex]::Replace($text, '<meta name="sq-version" content="[^"]*">', "<meta name=`"sq-version`" content=`"$Version`">")
  # lokale Adressen (nicht http/https) auf .js/.css/.png/.jpg: ?v=… setzen oder ersetzen
  $neu = [regex]::Replace($neu, '((?:src|href)="(?!https?:|//)[^"?#]+\.(?:js|css|png|jpg|jpeg|svg|webp))(?:\?v=[^"]*)?"', "`$1?v=$Version`"")
  $neu = [regex]::Replace($neu, '(data-version>)Version [^<]*<', "`${1}Version $Version<")
  if (-not $neu.Contains("<meta name=`"sq-version`" content=`"$Version`">")) { throw "Kein <meta name=`"sq-version`"> in $d" }
  if ($neu -ne $text) { [System.IO.File]::WriteAllText($d, $neu, $utf8) }
  Write-Host ("{0,-14} Version {1}" -f (Split-Path -Leaf $d), $Version)
}
Write-Host "Version: $alt -> $Version. Jetzt committen und pushen."
