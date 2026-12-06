# Prüft Texte und Version ohne Server und ohne Internet (Headless-Chrome nur, um texte.js/gemeinsam.js auszuführen):
#   1. Jeder Schlüssel aus t("…") / SQ.t("…") in den JS-Dateien und aus data-i18n, data-i18n-ph, data-i18n-title
#      in den HTML-Seiten steht in texte.js – auf Deutsch UND Englisch (nicht leer).
#   2. t() zeigt nie den rohen Schlüssel: fehlende Sprache -> andere Sprache, ganz fehlend -> Konsolen-Warnung + Ersatztext.
#   3. Alle lokalen Skripte, Stylesheets und Bilder in den HTML-Seiten haben ?v=<Version>, gleich dem <meta name="sq-version">.
# Aufruf: powershell -ExecutionPolicy Bypass -File werkzeuge\test\test-texte.ps1
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'cdp.ps1')
$projekt = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$utf8 = New-Object System.Text.UTF8Encoding($false)
function Read-Datei([string]$Name) { [System.IO.File]::ReadAllText((Join-Path $projekt $Name), $utf8) }

$seiten = @('index.html', 'spielen.html', 'anzeige.html')
$jsDateien = Get-ChildItem -Path $projekt -Filter *.js -File | Where-Object { $_.Name -ne 'texte.js' -and $_.Name -ne 'config.js' }

# ---------- benutzte Schlüssel einsammeln ----------
$benutzt = @{}  # Schlüssel -> Fundstellen
function Add-Key([string]$Key, [string]$Wo) { if (-not $benutzt.ContainsKey($Key)) { $benutzt[$Key] = New-Object System.Collections.ArrayList }; [void]$benutzt[$Key].Add($Wo) }
foreach ($f in $jsDateien) {
  $zeilen = [System.IO.File]::ReadAllLines($f.FullName, $utf8)
  for ($i = 0; $i -lt $zeilen.Length; $i++) {
    # t("x") / SQ.t('x'), auch mehrere pro Zeile; nicht z. B. "set(" oder "obj.t("
    foreach ($m in [regex]::Matches($zeilen[$i], '(?<![\w$.])(?:SQ\.)?t\(\s*(?:"([^"\\]+)"|''([^''\\]+)'')')) {
      $k = if ($m.Groups[1].Success) { $m.Groups[1].Value } else { $m.Groups[2].Value }
      Add-Key $k ("{0}:{1}" -f $f.Name, ($i + 1))
    }
  }
}
# Fehlertexte werden über eine Tabelle gewählt (SQ.fehlerText): alle "errXyz"-Werte mitprüfen
foreach ($m in [regex]::Matches((Read-Datei 'gemeinsam.js'), '"(err[A-Z]\w*)"')) { Add-Key $m.Groups[1].Value 'gemeinsam.js (fehlerText)' }
foreach ($s in $seiten) {
  $html = Read-Datei $s
  foreach ($m in [regex]::Matches($html, 'data-i18n(?:-ph|-title)?="([^"]+)"')) { Add-Key $m.Groups[1].Value $s }
}

$chrome = Start-TestChrome 9334
try {
  $tab = Open-Tab 'about:blank' 800 600
  # texte.js und gemeinsam.js so laden, wie die Seiten es tun (mit Version im <meta>)
  $vorbereitung = "document.head.insertAdjacentHTML('beforeend', '<meta name=""sq-version"" content=""test-1"">'); window.__warnungen = []; console.warn = function (m) { __warnungen.push(String(m)); };"
  foreach ($src in @($vorbereitung, (Read-Datei 'texte.js'), (Read-Datei 'gemeinsam.js'))) {
    $r = Send-Cdp $tab 'Runtime.evaluate' @{ expression = $src; returnByValue = $true }
    if ($r.result.exceptionDetails) { throw ("Laden fehlgeschlagen: " + $r.result.exceptionDetails.exception.description) }
  }
  $texte = Js $tab "JSON.stringify(Object.keys(SQ.TEXTE).map(k => [k, typeof SQ.TEXTE[k][0] === 'string' && SQ.TEXTE[k][0].trim() !== '', typeof SQ.TEXTE[k][1] === 'string' && SQ.TEXTE[k][1].trim() !== '']))" | ConvertFrom-Json
  $vorhanden = @{}
  foreach ($e in $texte) { $vorhanden[$e[0]] = @($e[1], $e[2]) }

  # ---------- 1. Schlüssel vollständig ----------
  $fehltDe = @(); $fehltEn = @()
  foreach ($k in ($benutzt.Keys | Sort-Object)) {
    $wo = ($benutzt[$k] | Select-Object -First 3) -join ', '
    if (-not $vorhanden.ContainsKey($k) -or -not $vorhanden[$k][0]) { $fehltDe += "$k ($wo)" }
    if (-not $vorhanden.ContainsKey($k) -or -not $vorhanden[$k][1]) { $fehltEn += "$k ($wo)" }
  }
  Check ("Schlüssel gefunden: {0} benutzt, {1} in texte.js" -f $benutzt.Count, $vorhanden.Count) ($benutzt.Count -gt 100 -and $vorhanden.Count -gt 100)
  Check 'Bekannte Schlüssel werden erkannt (einstReihe, einstBoard, fussText, versionHinweis)' ((@('einstReihe', 'einstBoard', 'fussText', 'versionHinweis') | ForEach-Object { $benutzt.ContainsKey($_) } | Where-Object { -not $_ } | Measure-Object).Count -eq 0)
  Check 'Alle benutzten Schlüssel haben einen deutschen Text' ($fehltDe.Count -eq 0) ($fehltDe -join '; ')
  Check 'Alle benutzten Schlüssel haben einen englischen Text' ($fehltEn.Count -eq 0) ($fehltEn -join '; ')
  $unvollstaendig = @($texte | Where-Object { -not $_[1] -or -not $_[2] } | ForEach-Object { $_[0] })
  Check 'texte.js: jeder Eintrag hat Deutsch und Englisch' ($unvollstaendig.Count -eq 0) ($unvollstaendig -join ', ')

  # ---------- 2. t() ohne rohe Schlüssel ----------
  $r = Js $tab @"
(() => {
  SQ.TEXTE.__nurDe = ['Nur Deutsch {0}']; SQ.TEXTE.__nurEn = ['', 'English only'];
  SQ.sprache = 'en'; const a = SQ.t('__nurDe', 7);
  SQ.sprache = 'de'; const b = SQ.t('__nurEn');
  const c = SQ.t('einstGibtEsNicht'); SQ.t('einstGibtEsNicht');
  SQ.sprache = 'en'; const d = SQ.t('einstReihe');
  delete SQ.TEXTE.einstReihe; const e = SQ.t('einstReihe');
  return JSON.stringify([a, b, c, __warnungen.length, __warnungen[0] || '', d, e, SQ.version]);
})()
"@ | ConvertFrom-Json
  Check 't(): fehlt Englisch -> Deutsch (mit Platzhalter)' ($r[0] -eq 'Nur Deutsch 7') $r[0]
  Check 't(): fehlt Deutsch -> Englisch' ($r[1] -eq 'English only') $r[1]
  Check 't(): ganz fehlend -> lesbarer Ersatz statt Schlüssel' ($r[2] -eq 'Gibt Es Nicht') $r[2]
  Check 't(): ganz fehlend -> eine Konsolen-Warnung pro Schlüssel (mit Schlüssel und Version)' ($r[3] -eq 2 -and $r[4] -like '*einstGibtEsNicht*test-1*') ("{0} Warnungen: {1}" -f $r[3], $r[4])
  Check 't(): einstReihe normal, und ohne Eintrag nicht roh' ($r[5] -like '*queue*' -and $r[6] -ne 'einstReihe' -and $r[6]) ("{0} / {1}" -f $r[5], $r[6])
  Check 'SQ.version aus <meta name="sq-version">' ($r[7] -eq 'test-1') $r[7]
} finally {
  try { Stop-Process -Id $chrome.Id -Force } catch { }
}

# ---------- 3. Cache-Busting / Version ----------
$versionen = @{}
foreach ($s in $seiten) {
  $html = Read-Datei $s
  $m = [regex]::Match($html, '<meta name="sq-version" content="([^"]+)">')
  Check "${s}: <meta name=""sq-version""> vorhanden" $m.Success
  if (-not $m.Success) { continue }
  $v = $m.Groups[1].Value; $versionen[$v] = $true
  $falsch = @()
  foreach ($r in [regex]::Matches($html, '(?:src|href)="([^"]+)"')) {
    $url = $r.Groups[1].Value
    if ($url -match '^(https?:|//|#|mailto:)' ) { continue }
    if ($url -notmatch '\.(js|css|png|jpg|jpeg|svg|webp)(\?|$)') { continue }
    if ($url -notmatch ('\?v=' + [regex]::Escape($v) + '$')) { $falsch += $url }
  }
  Check "${s}: alle lokalen Skripte/Styles/Bilder mit ?v=$v" ($falsch.Count -eq 0) ($falsch -join ', ')
  $fuss = [regex]::Match($html, 'data-version>([^<]*)<')
  if ($fuss.Success) { Check "${s}: Versionshinweis im Fuß passt" ($fuss.Groups[1].Value -eq "Version $v") $fuss.Groups[1].Value }
}
Check 'Alle Seiten haben dieselbe Version' ($versionen.Count -eq 1) (($versionen.Keys) -join ', ')

Write-Host ''
Write-Host "ERGEBNIS: $script:okZahl OK, $script:fehlerZahl Fehler"
if ($script:fehlerZahl -gt 0) { exit 1 }
