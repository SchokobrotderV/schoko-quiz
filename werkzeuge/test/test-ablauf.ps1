# Ende-zu-Ende-Test: Host + 3 Spieler + Anzeige in Headless-Chrome, echte PeerJS-Verbindungen über den öffentlichen Vermittler.
# Voraussetzung: lokaler Server läuft (z. B. werkzeuge\server.ps1 -Port 8765) und Internet ist da.
# Aufruf: powershell -ExecutionPolicy Bypass -File werkzeuge\test\test-ablauf.ps1 [-Basis http://localhost:8765/] [-Bilder]
param([string]$Basis = 'http://localhost:8765/', [switch]$Bilder)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'cdp.ps1')
$projekt = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$chrome = Start-TestChrome 9333
try {
  # ---------- Host ----------
  $host1 = Open-Tab $Basis 1400 1150
  Check 'Host-Seite lädt ohne Fehler' ((Js $host1 "__fehler.length") -eq 0) (Js $host1 "__fehler.join(' | ')")
  Check 'PeerJS + QR-Bibliothek geladen' ((Js $host1 "typeof Peer === 'function' && typeof qrcode === 'function'") -eq $true)
  # ---------- CSV / JSON ----------
  $csv = Js $host1 @"
(() => {
  const r1 = SQ.csvZuFragen('Typ;Frage;Antwort;A;B;C;D;Richtig\r\nbuzzer;"Was ist ""Käse""; lecker?";Gouda;;;;;\r\nmc;Größte Zahl?;;1;2;3;;C\r\nmc;Kaputt;;1;;;;A\r\n');
  const r2 = SQ.csvZuFragen('Frage\tAntwort\nWie heißt du?\tSchoko\n');
  const bytes = new Uint8Array([0x46,0x72,0x61,0x67,0x65,0x3b,0x41,0x6e,0x74,0x77,0x6f,0x72,0x74,0x0a,0x53,0xfc,0xdf,0x3f,0x3b,0x6a,0x61,0x0a]);
  const r3 = SQ.csvZuFragen(SQ.dekodiereText(bytes.buffer));
  const rund = SQ.csvZuFragen(SQ.csvVorlage());
  const j = SQ.importJson(SQ.exportJson([SQ.beispielQuiz()]));
  return [r1.fragen.length, r1.fehler.length, r1.fragen[0].text, r1.fragen[1].richtig, r2.fragen[0].antwort, r3.fragen[0].text, rund.fragen.length, rund.fehler.length, j.length, j[0].fragen.length].join('|');
})()
"@
  Check 'CSV/JSON: Semikolon, Anführungszeichen, Tab, Excel-ANSI, Vorlage, Sicherung' ($csv -eq '2|1|Was ist "Käse"; lecker?|2|Schoko|Süß?|3|0|1|5') $csv
  $quizId = Js $host1 @"
(async () => {
  const q = SQ.beispielQuiz();
  // Bildfrage mit hochgeladenem (verkleinertem) Bild, um große Nachrichten zu testen
  const c = document.createElement('canvas'); c.width = 1600; c.height = 1200; const g = c.getContext('2d');
  for (let i = 0; i < 4000; i++) { g.fillStyle = 'hsl(' + (i * 37 % 360) + ',70%,50%)'; g.fillRect(Math.random() * 1600, Math.random() * 1200, 40, 40); }
  g.fillStyle = '#d8392f'; g.fillRect(500, 350, 600, 500);
  const blob = await new Promise(r => c.toBlob(r, 'image/png'));
  const f = SQ.neueFrage('mc'); f.text = 'Welche Farbe hat das große Quadrat?'; f.optionen = ['Rot', 'Blau', 'Grün']; f.richtig = 0;
  f.bild = await SQ.bildZuDatenUrl(new File([blob], 'bild.png', { type: 'image/png' }));
  window.__bildKB = Math.round(f.bild.length / 1024);
  q.fragen.splice(2, 0, f);
  await SQ.speichereQuiz(q);
  SQ.host.starte(q.id);
  return q.id;
})()
"@
  Check 'Bild verkleinert und unter Limit' ((Js $host1 "__bildKB") -le 342) ("$(Js $host1 '__bildKB') KB")
  $ok = Wait-Js $host1 "SQ.host.raum() && SQ.host.raum().code && document.getElementById('raumStatus').hidden" 30
  $code = Js $host1 "SQ.host.raum().code"
  Check 'Raum gestartet, beim Vermittler angemeldet' $ok "Code $code; Status: $(Js $host1 "document.getElementById('raumStatus').textContent")"
  Check 'QR-Code angezeigt' ((Js $host1 "!!document.querySelector('#raumQr svg')") -eq $true)
  Check 'Speicher: IndexedDB' ((Js $host1 "SQ.speicherModus()") -eq 'idb') (Js $host1 "SQ.speicherModus()")

  # ---------- Anzeige ----------
  $anz = Open-Tab ($Basis + "anzeige.html?raum=$code&transparent=1") 1280 720
  # Transparenter Hintergrund: für Screenshots einen „Spiel-Hintergrund“ dahinter simulieren
  Send-Cdp $anz "Emulation.setDefaultBackgroundColorOverride" @{ color = @{ r = 46; g = 74; b = 98; a = 1 } } | Out-Null
  # ---------- Spieler ----------
  $namen = @('Anna', 'Bernd', 'Çem Ünal')
  $sp = @()
  foreach ($n in $namen) {
    $t = Open-Tab ($Basis + "spielen.html?raum=$code") 375 812 -Handy
    Js $t "(() => { document.getElementById('nameEingabe').value = '$n'; document.getElementById('beitretenForm').requestSubmit(); return 1; })()" | Out-Null
    $sp += $t
  }
  $ok = Wait-Js $host1 "Object.values(SQ.host.raum().spieler).filter(s => s.online).length === 3" 40
  Check '3 Spieler verbunden' $ok (Js $host1 "Object.values(SQ.host.raum().spieler).map(s => s.name + (s.online ? '' : '(off)')).join(', ')")
  Check 'Umlaute im Namen korrekt' ((Js $host1 "Object.values(SQ.host.raum().spieler).some(s => s.name === 'Çem Ünal')") -eq $true)
  $ok = Wait-Js $anz "document.querySelector('.anz-lobby-inhalt') && document.querySelector('.anz-spieler').textContent.includes('Bernd')" 20
  Check 'Anzeige verbunden (Lobby mit Spielern + QR)' $ok
  if ($Bilder) { Start-Sleep -Milliseconds 400; Save-Shot $anz (Join-Path $projekt 'werkzeuge\test\anzeige-lobby.png') }

  # ---------- Frage 1: Buzzer ----------
  Js $host1 "SQ.host._test.weiter()" | Out-Null
  $ok = $true; foreach ($t in $sp) { $ok = $ok -and (Wait-Js $t "!document.getElementById('buzzer').disabled" 10) }
  Check 'Frage 1 bei allen Spielern, Buzzer frei' $ok
  Check 'Antwort NICHT beim Spieler' ((Js $sp[0] "document.body.innerText.includes('Mars')") -eq $false)
  # Bernd buzzert per Touch zuerst, Anna per Leertaste, Cem danach
  Js $sp[1] "document.getElementById('buzzer').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })), 1" | Out-Null
  Start-Sleep -Milliseconds 120
  Send-Cdp $sp[0] 'Input.dispatchKeyEvent' @{ type = 'keyDown'; key = ' '; code = 'Space'; windowsVirtualKeyCode = 32 } | Out-Null
  Send-Cdp $sp[0] 'Input.dispatchKeyEvent' @{ type = 'keyUp'; key = ' '; code = 'Space'; windowsVirtualKeyCode = 32 } | Out-Null
  Start-Sleep -Milliseconds 120
  Js $sp[2] "document.getElementById('buzzer').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })), 1" | Out-Null
  $ok = Wait-Js $host1 "SQ.host.raum().buzzes.length === 3" 10
  $folge = Js $host1 "(() => { const R = SQ.host.raum(); return R.buzzes.map(b => R.spieler[b.id].name + ' +' + Math.round(b.t - R.buzzes[0].t) + 'ms').join(', '); })()"
  Check 'Buzz-Reihenfolge Bernd, Anna, Cem' ($ok -and $folge -match '^Bernd \+0ms, Anna \+\d+ms, Çem Ünal \+\d+ms$') $folge
  Check 'Spieler 2 sieht „DU BIST DRAN“' (Wait-Js $sp[1] "document.getElementById('buzzer').classList.contains('erster')" 5)
  Check 'Spieler 1 sieht Platz 2 mit ms' (Wait-Js $sp[0] "/2/.test(document.getElementById('buzzerText').textContent) && /ms/.test(document.getElementById('buzzerUnter').textContent)" 5) (Js $sp[0] "document.getElementById('buzzerText').textContent + ' / ' + document.getElementById('buzzerUnter').textContent")
  Check 'Anzeige zeigt Buzz-Gewinner' (Wait-Js $anz "document.querySelector('.anz-buzz-erster') && document.querySelector('.anz-buzz-erster').textContent.includes('Bernd')" 5)
  Start-Sleep -Milliseconds 2500   # damit Pings gemessen sind
  if ($Bilder) {
    Save-Shot $host1 (Join-Path $projekt 'screenshot-host.png')
    Save-Shot $sp[1] (Join-Path $projekt 'screenshot-spieler.png')
    Save-Shot $anz (Join-Path $projekt 'screenshot-anzeige.png')
  }
  # Doppelt buzzern wird ignoriert
  Js $sp[1] "document.getElementById('buzzer').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })), 1" | Out-Null
  Start-Sleep -Milliseconds 300
  Check 'Doppelter Buzz ignoriert' ((Js $host1 "SQ.host.raum().buzzes.length") -eq 3)

  # Falsch -> Bernd gesperrt, Buzzer wieder frei
  Js $host1 "SQ.host._test.falsch()" | Out-Null
  Check 'Nach Falsch: Bernd gesperrt' (Wait-Js $sp[1] "document.getElementById('buzzer').classList.contains('gesperrt')" 5)
  Check 'Nach Falsch: Anna kann wieder buzzern' (Wait-Js $sp[0] "!document.getElementById('buzzer').disabled" 5)
  Js $sp[0] "document.getElementById('buzzer').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })), 1" | Out-Null
  Wait-Js $host1 "SQ.host.raum().buzzes.length === 1" 5 | Out-Null
  Js $host1 "SQ.host._test.richtig()" | Out-Null
  Check 'Punkte nach Richtig (Anna 1)' (Wait-Js $sp[0] "document.getElementById('ichPunkte').textContent.startsWith('1 ')" 5) (Js $sp[0] "document.getElementById('ichPunkte').textContent")
  Check 'Antwort nach Auflösung beim Spieler sichtbar' (Wait-Js $sp[2] "document.getElementById('rueckmeldung').textContent.includes('Mars')" 5)
  Check 'Anzeige zeigt „hat recht“' (Wait-Js $anz "document.querySelector('.anz-urteil.gut')" 5)

  # ---------- Frage 2: Multiple Choice ----------
  Js $host1 "SQ.host._test.weiter()" | Out-Null
  $ok = $true; foreach ($t in $sp) { $ok = $ok -and (Wait-Js $t "document.querySelectorAll('.mc-knopf').length === 4" 10) }
  Check 'MC-Frage bei allen Spielern' $ok
  Check 'Zeitlimit läuft beim Spieler' (Wait-Js $sp[0] "!document.getElementById('uhr').hidden && /\d+ s/.test(document.getElementById('uhr').textContent)" 5)
  Js $sp[0] "document.querySelectorAll('.mc-knopf')[1].click(), 1" | Out-Null   # richtig (1440)
  Js $sp[1] "document.querySelectorAll('.mc-knopf')[1].click(), 1" | Out-Null   # richtig
  Js $sp[2] "document.querySelectorAll('.mc-knopf')[3].click(), 1" | Out-Null   # falsch
  Check 'Host sieht 3 Antworten' (Wait-Js $host1 "Object.keys(SQ.host.raum().mcWahl).length === 3" 5)
  Check 'Spieler kann Antwort nicht ändern' ((Js $sp[2] "document.querySelectorAll('.mc-knopf')[1].disabled") -eq $true)
  Js $host1 "SQ.host._test.aufloesen()" | Out-Null
  Start-Sleep -Milliseconds 600
  $punkte = Js $host1 "Object.values(SQ.host.raum().spieler).map(s => s.name + '=' + s.punkte).sort().join(', ')"
  Check 'MC automatisch gewertet' ($punkte -eq 'Anna=2, Bernd=1, Çem Ünal=0') $punkte
  Check 'Spieler 3 sieht „falsch“, richtige Option markiert' (Wait-Js $sp[2] "document.getElementById('rueckmeldung').classList.contains('schlecht') && document.querySelectorAll('.mc-knopf')[1].classList.contains('richtig')" 5)
  Check 'Anzeige zeigt Verteilung' (Wait-Js $anz "document.querySelectorAll('.anz-option-zahl').length === 4 && document.querySelector('.anz-option.richtig')" 5)

  # ---------- Frage 3: Bildfrage (große Nachricht) ----------
  Js $host1 "SQ.host._test.weiter()" | Out-Null
  Check 'Bild kommt beim Spieler an (große Daten-URL)' (Wait-Js $sp[0] "!document.getElementById('frageBild').hidden && document.getElementById('frageBild').src.startsWith('data:image') && document.getElementById('frageBild').naturalWidth > 100" 15)
  Check 'Bild auf der Anzeige' (Wait-Js $anz "!document.getElementById('anzBild').hidden && document.getElementById('anzBild').naturalWidth > 100" 10)

  # ---------- Spieler lädt neu: Name + Punkte bleiben ----------
  $idVorher = Js $host1 "Object.values(SQ.host.raum().spieler).find(s => s.name === 'Anna').id"
  Reload-Tab $sp[0]
  $ok = Wait-Js $host1 "(() => { const s = Object.values(SQ.host.raum().spieler).find(s => s.name === 'Anna'); return s && s.online && s.id === '$idVorher'; })()" 25
  Check 'Spieler-Neuladen: gleiche ID, wieder online' $ok
  Check 'Spieler-Neuladen: Punkte behalten (2)' (Wait-Js $sp[0] "document.getElementById('ichPunkte').textContent.startsWith('2 ')" 10) (Js $sp[0] "document.getElementById('ichPunkte').textContent")
  Check 'Spieler-Neuladen: Bild wieder da' (Wait-Js $sp[0] "!document.getElementById('frageBild').hidden" 10)
  Check 'Nur 3 Spieler (kein Duplikat)' ((Js $host1 "Object.keys(SQ.host.raum().spieler).length") -eq 3)

  # ---------- Kick ----------
  Js $host1 "(() => { const R = SQ.host.raum(); const id = Object.values(R.spieler).find(s => s.name === 'Çem Ünal').id; document.querySelectorAll('.punkte-zeile').forEach(z => { if (z.textContent.includes('Çem')) z.querySelector('.gefahr-leise').click(); }); return id; })()" | Out-Null
  Check 'Gekickter Spieler bekommt Meldung' (Wait-Js $sp[2] "document.getElementById('banner').textContent.includes('entfernt')" 8) (Js $sp[2] "document.getElementById('banner').textContent")
  Check 'Gekickter Spieler ist aus der Liste' ((Js $host1 "Object.keys(SQ.host.raum().spieler).length") -eq 2)

  # ---------- Host lädt neu: Raum läuft weiter ----------
  Reload-Tab $host1
  $ok = Wait-Js $host1 "SQ.host.raum() && SQ.host.raum().code === '$code' && document.getElementById('raumStatus').hidden" 40
  Check 'Host-Neuladen: Raum mit gleichem Code fortgesetzt' $ok (Js $host1 "document.getElementById('raumStatus').textContent")
  $ok = Wait-Js $host1 "Object.values(SQ.host.raum().spieler).filter(s => s.online).length === 2" 45
  Check 'Host-Neuladen: Spieler verbinden sich selbst neu' $ok (Js $host1 "Object.values(SQ.host.raum().spieler).map(s => s.name + '=' + s.punkte + (s.online ? '' : '(off)')).join(', ')")
  Check 'Host-Neuladen: Punkte erhalten' ((Js $host1 "Object.values(SQ.host.raum().spieler).map(s => s.name + '=' + s.punkte).sort().join(', ')") -eq 'Anna=2, Bernd=1')
  Check 'Host-Neuladen: Anzeige wieder verbunden' (Wait-Js $anz "document.getElementById('anzStatus').hidden && !document.getElementById('anzFrage').hidden" 30)

  # ---------- Ende + Raum schließen ----------
  Js $host1 "document.getElementById('btnEnde').click(), 1" | Out-Null
  Check 'Endstand bei Spieler' (Wait-Js $sp[1] "document.getElementById('frageText').textContent.includes('vorbei')" 5)
  Check 'Endstand auf Anzeige' (Wait-Js $anz "!document.getElementById('anzEnde').hidden && document.querySelector('.anz-podium .platz1').textContent.includes('Anna')" 5)
  if ($Bilder) { Save-Shot $anz (Join-Path $projekt 'werkzeuge\test\anzeige-ende.png') }
  Js $host1 "document.getElementById('raumSchliessen').click(), 1" | Out-Null
  Check 'Raum geschlossen: klare Meldung beim Spieler' (Wait-Js $sp[1] "document.getElementById('banner').textContent.includes('geschlossen')" 8)

  # ---------- Fehlerfall: falscher Code ----------
  $falsch = Open-Tab ($Basis + "spielen.html?raum=ZZZZZ") 375 812 -Handy
  Js $falsch "(() => { document.getElementById('nameEingabe').value = 'Test'; document.getElementById('beitretenForm').requestSubmit(); return 1; })()" | Out-Null
  Check 'Falscher Code: „Raum nicht gefunden“' (Wait-Js $falsch "document.getElementById('beitretenFehler').textContent.includes('nicht gefunden')" 25) (Js $falsch "document.getElementById('beitretenFehler').textContent + ' | ' + document.getElementById('banner').textContent")

  foreach ($t in @($host1, $anz) + $sp) { $f = Js $t "__fehler.join(' | ')"; Check 'keine JS-Fehler' (-not $f) $f }
} finally {
  try { Stop-Process -Id $chrome.Id -Force } catch { }
  Get-Process chrome -ErrorAction SilentlyContinue | Where-Object { $_.Path -like '*Chrome*' } | Out-Null
}
Write-Host ''
Write-Host "ERGEBNIS: $script:okZahl OK, $script:fehlerZahl Fehler"
