# Ende-zu-Ende-Test: Host + 3 Spieler + Anzeige in Headless-Chrome, echte PeerJS-Verbindungen über den öffentlichen Vermittler.
# Voraussetzung: lokaler Server läuft (z. B. werkzeuge\server.ps1 -Port 8765) und Internet ist da.
# Aufruf: powershell -ExecutionPolicy Bypass -File werkzeuge\test\test-ablauf.ps1 [-Basis http://localhost:8765/] [-Bilder] [-BilderReihe <Ordner>]
# -BilderReihe: Screenshots der Einstellung „Nächster in der Reihe“ im Editor und der Host-Ansicht nach „Falsch“ in diesen Ordner
param([string]$Basis = 'http://localhost:8765/', [switch]$Bilder, [string]$BilderReihe = '')
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'cdp.ps1')
$projekt = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$chrome = Start-TestChrome 9333
try {
  # ---------- Host ----------
  $host1 = Open-Tab $Basis 1400 1150
  Check 'Host-Seite lädt ohne Fehler' ((Js $host1 "__fehler.length") -eq 0) (Js $host1 "__fehler.join(' | ')")
  Check 'Fuß zeigt Version (aus <meta name="sq-version">)' ((Js $host1 "document.querySelector('.fuss [data-version]').textContent === 'Version ' + SQ.version && SQ.version !== '?'") -eq $true) (Js $host1 "document.querySelector('.fuss [data-version]').textContent")
  Check 'PeerJS + QR-Bibliothek geladen'((Js $host1 "typeof Peer === 'function' && typeof qrcode === 'function'") -eq $true)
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
  Check 'CSV/JSON: Semikolon, Anführungszeichen, Tab, Excel-ANSI, Vorlage, Sicherung' ($csv -eq '2|1|Was ist "Käse"; lecker?|2|Schoko|Süß?|4|0|1|6') $csv
  $ein = Js $host1 @"
(() => {
  const v = SQ.csvZuFragen(SQ.csvVorlage()).fragen.find(f => f.typ === 'eingabe');
  const r = SQ.csvZuFragen('Typ;Frage;Antwort;A;B;C;D;Richtig;Punkte;Zeit\r\neingabe;Hauptstadt der Schweiz?;Bern;;;;;;2;45\r\nEintippen;Zweite?;Köln;;;;;;;\r\n');
  const rund = SQ.csvZuFragen(SQ.fragenZuCsv(r.fragen)).fragen;
  const q = SQ.neuesQuiz('e'); q.fragen = r.fragen;
  const j = SQ.importJson(SQ.exportJson([q]))[0].fragen;
  const n = [SQ.antwortPasst('  maeuse   SPECK ', 'Mäusespeck'), SQ.antwortPasst('Strasse', 'Straße'), SQ.antwortPasst('Gruesse', 'Grüße'), SQ.antwortPasst('Mausespeck', 'Mäusespeck'), SQ.antwortPasst('', '')];
  return [!!v && v.zeit, r.fragen.length, r.fehler.length, r.fragen.map(f => f.typ + ':' + f.antwort + ':' + f.punkte + ':' + f.zeit).join(','), rund.map(f => f.typ).join(','), j.map(f => f.typ + ':' + f.zeit).join(','), n.join(',')].join('|');
})()
"@
  Check 'Antwort eintippen: CSV-Vorlage, CSV-Import/Export, JSON, Vergleich (ä/ae, ß/ss, Leerzeichen, groß/klein)' ($ein -eq '30|2|0|eingabe:Bern:2:45,eingabe:Köln:null:null|eingabe,eingabe|eingabe:45,eingabe:null|true,true,true,false,false') $ein
  $reihe = Js $host1 @"
(() => {
  const neu = SQ.neuesQuiz('x').einstellungen.reiheNachFalsch;
  const alt = SQ.saeubereQuiz({ titel: 'alt', einstellungen: { plus: 1 }, fragen: [] }).einstellungen.reiheNachFalsch;
  const q = SQ.beispielQuiz(); q.einstellungen.reiheNachFalsch = false;
  const aus = SQ.importJson(SQ.exportJson([q]))[0].einstellungen.reiheNachFalsch;
  const json = SQ.exportJson([q]).includes('"reiheNachFalsch": false');
  return [neu, alt, aus, json].join('|');
})()
"@
  Check 'Einstellung Reihe: Standard an, alte Quizze an, JSON-Export/Import behält „aus“' ($reihe -eq 'true|true|false|true') $reihe
  $neuEinst = Js $host1 @"
(() => {
  const n = SQ.neuesQuiz('x').einstellungen, alt = SQ.saeubereQuiz({ titel: 'alt', einstellungen: { board: true, boardAbzug: true }, fragen: [] }).einstellungen;
  const q = SQ.beispielQuiz(); q.einstellungen.zeitAuto = true; q.einstellungen.boardAbzugAlle = true;
  const j = SQ.importJson(SQ.exportJson([q]))[0].einstellungen;
  return [n.zeitAuto, n.boardAbzugAlle, alt.zeitAuto, alt.boardAbzugAlle, j.zeitAuto, j.boardAbzugAlle].join('|');
})()
"@
  Check 'Einstellungen „Zeitlimit automatisch“ und „Abzug auch bei Auswahl“: Standard aus, JSON behält „an“' ($neuEinst -eq 'false|false|false|false|true|true') $neuEinst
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
  // Antwort eintippen (vor der Bildfrage): Frage 3
  const e = SQ.neueFrage('eingabe'); e.text = 'Wie heißt die weiße, flauschige Süßigkeit aus Schaum?'; e.antwort = 'Mäusespeck'; e.zeit = 60;
  q.fragen.splice(2, 0, e);
  await SQ.speichereQuiz(q);
  return q.id;
})()
"@
  # Editor: Haken „Nächster in der Reihe“ ist da und standardmäßig an
  Js $host1 "SQ.editorOeffne('$quizId'), 1" | Out-Null
  $ok = Wait-Js $host1 "[...document.querySelectorAll('#editor label.haken')].some(l => l.textContent.includes('Nächste in der Reihe') && l.querySelector('input').checked)" 10
  Check 'Editor: Einstellung „Nächster in der Reihe“ sichtbar, standardmäßig an' $ok
  $ok = Wait-Js $host1 "(() => { const k = document.querySelectorAll('.frage-edit')[2]; return k && k.classList.contains('ist-eingabe') && k.querySelector('select').value === 'eingabe' && [...k.querySelectorAll('input')].some(i => i.value === 'Mäusespeck') && [...k.querySelectorAll('.zeile-label')].some(l => l.textContent.includes('Zeitlimit')); })()" 5
  Check 'Editor: Frage 3 als „Antwort eintippen“ mit Antwort und Zeitlimit' $ok
  Check 'Editor: Knopf „+ Antwort-eintippen-Frage“' ((Js $host1 "[...document.querySelectorAll('#editor button')].some(b => b.textContent.includes('Antwort-eintippen'))") -eq $true)
  Check 'Editor: „Zeitlimit automatisch starten“ aus, Zeitlimit-Feld als inaktiv beschriftet' ((Js $host1 "[...document.querySelectorAll('#editor label.haken')].some(l => l.textContent.includes('automatisch starten') && !l.querySelector('input').checked) && [...document.querySelectorAll('#editor .zeile-label.inaktiv')].some(l => l.textContent.includes('inaktiv'))") -eq $true)
  if ($BilderReihe) {
    Js $host1 "(() => { const l = [...document.querySelectorAll('#editor label.haken')].find(l => l.textContent.includes('Nächste in der Reihe')); l.closest('.karte').scrollIntoView({ block: 'center' }); l.style.outline = '3px solid #e8a33d'; l.style.outlineOffset = '4px'; return 1; })()" | Out-Null
    Start-Sleep -Milliseconds 300
    Save-Shot $host1 (Join-Path $BilderReihe 'editor-einstellung-reihe.png')
    Js $host1 "[...document.querySelectorAll('#editor label.haken')].forEach(l => l.style.outline = ''), 1" | Out-Null
  }
  Js $host1 "SQ.host.starte('$quizId'), 1" | Out-Null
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
  # ---------- Timer (nur vom Host): Buzzer-Frage ----------
  function Mc($tab, [int]$Nr) { Js $tab "(() => { document.querySelectorAll('.mc-knopf')[$Nr].click(); document.getElementById('mcAbgeben').click(); return 1; })()" | Out-Null }
  function Wahl-Von([string]$Name) { return Js $host1 "(() => { const R = SQ.host.raum(); const s = Object.values(R.spieler).find(s => s.name === '$Name'); return R.mcWahl[s.id] === undefined ? -1 : R.mcWahl[s.id]; })()" }
  Send-Cdp $host1 'Page.bringToFront' @{} | Out-Null
  Check 'Timer: startet nicht von selbst, Timer-Leiste beim Host' (Wait-Js $host1 "SQ.host.raum().mcEnde === null && !document.getElementById('timerLeiste').hidden && document.querySelectorAll('#timerLeiste [data-sek]').length === 4" 5)
  Js $host1 "document.querySelector('#timerLeiste [data-sek=""10""]').click(), 1" | Out-Null
  Check 'Timer: 10 s laufen groß beim Spieler und auf der Anzeige' ((Wait-Js $sp[1] "!document.getElementById('uhr').hidden && /^(9|10) s$/.test(document.getElementById('uhr').textContent)" 5) -and (Wait-Js $anz "!document.getElementById('anzUhr').hidden && / s$/.test(document.getElementById('anzUhr').textContent)" 5)) (Js $sp[1] "document.getElementById('uhr').textContent")
  Js $host1 "(() => { SQ.host.raum().mcEnde = Date.now() - 1; return 1; })()" | Out-Null   # Ablauf simulieren
  $ok = (Wait-Js $host1 "SQ.host.raum().zeitUm && !SQ.host.raum().buzzerFrei && document.getElementById('buzzerStatus').textContent === 'Zeit abgelaufen'" 5) -and (Wait-Js $sp[0] "document.getElementById('buzzer').disabled && document.getElementById('buzzerText').textContent === 'Zeit abgelaufen' && document.getElementById('uhr').textContent.includes('Zeit abgelaufen')" 5) -and (Wait-Js $anz "document.getElementById('anzUhr').textContent.includes('Zeit abgelaufen')" 5)
  Check 'Timer abgelaufen: Buzzer gesperrt, „Zeit abgelaufen“ bei Host, Spieler und Anzeige' $ok
  Js $sp[2] "document.getElementById('buzzer').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })), 1" | Out-Null
  Start-Sleep -Milliseconds 300
  Check 'Timer abgelaufen: Buzzern geht nicht' ((Js $host1 "SQ.host.raum().buzzes.length") -eq 0)
  Js $host1 "document.getElementById('timerStopp').click(), 1" | Out-Null
  Js $host1 "SQ.host._test.reset()" | Out-Null
  $ok = $true; foreach ($t in $sp) { $ok = $ok -and (Wait-Js $t "!document.getElementById('buzzer').disabled && document.getElementById('uhr').hidden" 10) }
  Check 'Timer zurückgesetzt, Buzzer wieder frei' ($ok -and (Js $host1 "!SQ.host.raum().zeitUm && SQ.host.raum().buzzerFrei") -eq $true)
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

  function Buzz($tab) { Js $tab "document.getElementById('buzzer').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })), 1" | Out-Null }
  function Reihe() { return Js $host1 "(() => { const R = SQ.host.raum(); return R.buzzes.map(b => R.spieler[b.id] ? R.spieler[b.id].name : '?').join(', '); })()" }
  function Buzz-Alle3() {   # Bernd, Anna, Cem in dieser Reihenfolge
    foreach ($i in @(1, 0, 2)) { Wait-Js $sp[$i] "!document.getElementById('buzzer').disabled" 5 | Out-Null; Buzz $sp[$i]; $n = @(1, 0, 2).IndexOf($i) + 1; Wait-Js $host1 "SQ.host.raum().buzzes.length === $n" 5 | Out-Null }
    return Reihe
  }

  # ===== Modus „Nächster in der Reihe“ (Standard: an) =====
  Check 'Raum übernimmt Einstellung Reihe = an' ((Js $host1 "SQ.host.raum().einst.reiheNachFalsch === true && document.getElementById('einstReihe').checked") -eq $true)
  # Falsch -> Bernd gesperrt, Anna (Platz 2) ist jetzt dran, Cem wartet
  Js $host1 "SQ.host._test.falsch()" | Out-Null
  Check 'Reihe: nach Falsch ist Anna dran, Cem wartet' ((Reihe) -eq 'Anna, Çem Ünal') (Reihe)
  Check 'Reihe: Bernd gesperrt' (Wait-Js $sp[1] "document.getElementById('buzzer').classList.contains('gesperrt')" 5)
  Check 'Reihe: Anna sieht „DU BIST DRAN“' (Wait-Js $sp[0] "document.getElementById('buzzer').classList.contains('erster')" 5) (Js $sp[0] "document.getElementById('buzzerText').textContent")
  Check 'Reihe: Cem sieht Platz 2' (Wait-Js $sp[2] "document.getElementById('buzzer').classList.contains('spaet') && /2/.test(document.getElementById('buzzerText').textContent)" 5) (Js $sp[2] "document.getElementById('buzzerText').textContent + ' / ' + document.getElementById('buzzerUnter').textContent")
  Check 'Reihe: Host zeigt Anna mit Richtig/Falsch und Hinweis' (Wait-Js $host1 "document.querySelector('.buzz-erster .buzz-name').textContent === 'Anna' && document.querySelector('.urteil-knoepfe') && document.querySelector('.urteil.schlecht').textContent.includes('jetzt ist Anna dran')" 5) (Js $host1 "document.getElementById('buzzerInhalt').innerText.replace(/\n+/g, ' / ')")
  Check 'Reihe: Anzeige zeigt „Bernd lag falsch“ und Anna' (Wait-Js $anz "document.querySelector('.anz-urteil.schlecht') && document.querySelector('.anz-urteil.schlecht').textContent.includes('Bernd') && document.querySelector('.anz-buzz-erster').textContent.includes('Anna')" 5)
  if ($BilderReihe) { Start-Sleep -Milliseconds 400; Save-Shot $host1 (Join-Path $BilderReihe 'host-reihe-nach-falsch.png'); Save-Shot $anz (Join-Path $BilderReihe 'anzeige-reihe-nach-falsch.png'); Save-Shot $sp[0] (Join-Path $BilderReihe 'spieler-reihe-nach-falsch.png') }
  # Falsch -> Cem ist dran
  Js $host1 "SQ.host._test.falsch()" | Out-Null
  Check 'Reihe: nach 2. Falsch ist Cem dran' ((Reihe) -eq 'Çem Ünal') (Reihe)
  Check 'Reihe: Cem sieht „DU BIST DRAN“' (Wait-Js $sp[2] "document.getElementById('buzzer').classList.contains('erster')" 5)
  # Falsch -> Reihe leer, Buzzer frei, aber alle 3 gesperrt
  Js $host1 "SQ.host._test.falsch()" | Out-Null
  Check 'Reihe leer: Buzzer wieder frei, alle drei gesperrt' ((Js $host1 "(() => { const R = SQ.host.raum(); return R.buzzes.length === 0 && R.buzzerFrei && Object.keys(R.gesperrt).length === 3; })()") -eq $true)
  $ok = $true; foreach ($t in $sp) { $ok = $ok -and (Wait-Js $t "document.getElementById('buzzer').disabled && document.getElementById('buzzer').classList.contains('gesperrt')" 5) }
  Check 'Reihe leer: kein Gesperrter kann buzzern' $ok
  # Buzzer zurücksetzen hebt Sperren auf
  Js $host1 "SQ.host._test.reset()" | Out-Null
  $ok = $true; foreach ($t in $sp) { $ok = $ok -and (Wait-Js $t "!document.getElementById('buzzer').disabled" 5) }
  Check 'Zurücksetzen: Sperren weg, alle können buzzern' $ok
  # Übersprungen wird, wer getrennt ist (hier simuliert: Anna offline)
  $f = Buzz-Alle3
  Check 'Neue Runde: Reihenfolge Bernd, Anna, Cem' ($f -eq 'Bernd, Anna, Çem Ünal') $f
  Js $host1 "(() => { const R = SQ.host.raum(); Object.values(R.spieler).find(s => s.name === 'Anna').online = false; return 1; })()" | Out-Null
  Js $host1 "SQ.host._test.falsch()" | Out-Null
  Check 'Reihe: getrennte Anna wird übersprungen, Cem ist dran' ((Reihe) -eq 'Çem Ünal') (Reihe)
  Js $host1 "(() => { const R = SQ.host.raum(); Object.values(R.spieler).find(s => s.name === 'Anna').online = true; return 1; })()" | Out-Null
  # Richtig leert die Reihe
  Js $host1 "SQ.host._test.reset()" | Out-Null
  $f = Buzz-Alle3
  Js $host1 "(() => { SQ.host.raum().einst.autoAufloesen = false; SQ.host._test.richtig(); SQ.host.raum().einst.autoAufloesen = true; return 1; })()" | Out-Null
  Check 'Richtig leert die Reihe (Bernd +1)' ((Js $host1 "(() => { const R = SQ.host.raum(); return R.buzzes.length === 0 && !R.buzzerFrei && Object.values(R.spieler).find(s => s.name === 'Bernd').punkte === 1; })()") -eq $true) $f
  Js $host1 "(() => { Object.values(SQ.host.raum().spieler).find(s => s.name === 'Bernd').punkte = 0; return 1; })()" | Out-Null
  Js $host1 "SQ.host._test.reset()" | Out-Null

  # ===== Modus aus: nach Falsch ist der Buzzer für alle frei =====
  Js $host1 "document.getElementById('einstReihe').click(), 1" | Out-Null
  Check 'Host-Einstellung Reihe ausgeschaltet' ((Js $host1 "SQ.host.raum().einst.reiheNachFalsch") -eq $false)
  $f = Buzz-Alle3
  Check 'Aus: Reihenfolge Bernd, Anna, Cem' ($f -eq 'Bernd, Anna, Çem Ünal') $f
  Js $host1 "SQ.host._test.falsch()" | Out-Null
  Check 'Aus: nach Falsch Reihe leer, Buzzer frei' ((Js $host1 "(() => { const R = SQ.host.raum(); return R.buzzes.length === 0 && R.buzzerFrei; })()") -eq $true) (Reihe)
  Check 'Aus: Bernd gesperrt' (Wait-Js $sp[1] "document.getElementById('buzzer').classList.contains('gesperrt')" 5)
  Check 'Aus: Anna und Cem können wieder buzzern' ((Wait-Js $sp[0] "!document.getElementById('buzzer').disabled" 5) -and (Wait-Js $sp[2] "!document.getElementById('buzzer').disabled" 5))
  Check 'Aus: Host zeigt „Buzzer wieder frei“' (Wait-Js $host1 "document.querySelector('.urteil.schlecht') && document.querySelector('.urteil.schlecht').textContent.includes('wieder frei')" 5)
  Buzz $sp[0]
  Wait-Js $host1 "SQ.host.raum().buzzes.length === 1" 5 | Out-Null
  Buzz $sp[2]
  Wait-Js $host1 "SQ.host.raum().buzzes.length === 2" 5 | Out-Null
  Check 'Aus: neue Reihenfolge Anna, Cem' ((Reihe) -eq 'Anna, Çem Ünal') (Reihe)
  Js $host1 "document.getElementById('einstReihe').click(), 1" | Out-Null   # wieder an (Standard)
  Js $host1 "SQ.host._test.richtig()" | Out-Null
  Check 'Richtig leert die Reihe (Anna)' ((Js $host1 "SQ.host.raum().buzzes.length") -eq 0)
  Check 'Punkte nach Richtig (Anna 1)' (Wait-Js $sp[0] "document.getElementById('ichPunkte').textContent.startsWith('1 ')" 5) (Js $sp[0] "document.getElementById('ichPunkte').textContent")
  Check 'Antwort nach Auflösung beim Spieler sichtbar' (Wait-Js $sp[2] "document.getElementById('rueckmeldung').textContent.includes('Mars')" 5)
  Check 'Anzeige zeigt „hat recht“' (Wait-Js $anz "document.querySelector('.anz-urteil.gut')" 5)

  # ---------- Frage 2: Multiple Choice ----------
  Js $host1 "SQ.host._test.weiter()" | Out-Null
  $ok = $true; foreach ($t in $sp) { $ok = $ok -and (Wait-Js $t "document.querySelectorAll('.mc-knopf').length === 4" 10) }
  Check 'MC-Frage bei allen Spielern' $ok
  Check 'Timer: Zeitlimit der Frage (20 s) startet nicht automatisch' (((Js $host1 "SQ.host.raum().mcEnde === null && SQ.host.raum().quiz.fragen[SQ.host.raum().index].zeit === 20") -eq $true) -and ((Js $sp[0] "document.getElementById('uhr').hidden") -eq $true))
  Js $host1 "document.querySelector('#timerLeiste [data-sek=""30""]').click(), 1" | Out-Null
  Check 'Timer: Host startet 30 s, läuft beim Spieler' (Wait-Js $sp[0] "!document.getElementById('uhr').hidden && /^(29|30) s$/.test(document.getElementById('uhr').textContent)" 5) (Js $sp[0] "document.getElementById('uhr').textContent")
  # Antippen wählt nur aus, erst „Antwort abgeben“ schickt
  Js $sp[0] "document.querySelectorAll('.mc-knopf')[2].click(), 1" | Out-Null
  Js $sp[0] "document.querySelectorAll('.mc-knopf')[1].click(), 1" | Out-Null
  Start-Sleep -Milliseconds 300
  $ok = ((Js $host1 "Object.keys(SQ.host.raum().mcWahl).length") -eq 0) -and ((Js $sp[0] "document.querySelectorAll('.mc-knopf')[1].classList.contains('ausgewaehlt') && !document.querySelectorAll('.mc-knopf')[2].classList.contains('ausgewaehlt') && !document.getElementById('mcAbgeben').disabled && document.getElementById('mcAbgeben').textContent === 'Antwort abgeben' && document.getElementById('rueckmeldung').textContent.includes('noch nicht abgegeben')") -eq $true)
  Check 'MC: Antippen wählt nur aus (markiert, nichts gesendet, Knopf „Antwort abgeben“)' $ok (Js $sp[0] "document.getElementById('rueckmeldung').textContent")
  if ($Bilder) {
    Send-Cdp $sp[0] 'Page.bringToFront' @{} | Out-Null; Start-Sleep -Milliseconds 300
    Save-Shot $sp[0] (Join-Path $projekt 'screenshot-mc-spieler.png')
    Send-Cdp $host1 'Page.bringToFront' @{} | Out-Null; Js $host1 "document.getElementById('timerLeiste').scrollIntoView({ block: 'center' }), 1" | Out-Null; Start-Sleep -Milliseconds 300
    Save-Shot $host1 (Join-Path $projekt 'screenshot-timer-host.png')
  }
  Js $sp[0] "document.getElementById('mcAbgeben').click(), 1" | Out-Null
  Check 'MC: „Antwort abgeben“ schickt die Auswahl (Anna = B)' (Wait-Js $host1 "(() => { const R = SQ.host.raum(); const s = Object.values(R.spieler).find(s => s.name === 'Anna'); return R.mcWahl[s.id] === 1; })()" 5)
  Check 'MC: Spieler sieht „Antwort B abgegeben“, Knopf erledigt' (Wait-Js $sp[0] "document.getElementById('rueckmeldung').textContent.includes('Antwort B abgegeben') && document.getElementById('mcAbgeben').disabled && document.getElementById('mcAbgeben').textContent.includes('abgegeben') && document.querySelectorAll('.mc-knopf')[1].classList.contains('gewaehlt')" 5) (Js $sp[0] "document.getElementById('rueckmeldung').textContent")
  Mc $sp[1] 1   # richtig
  Mc $sp[2] 0   # erst A (falsch) …
  Check 'Host sieht 3 Antworten' (Wait-Js $host1 "Object.keys(SQ.host.raum().mcWahl).length === 3" 5)
  Mc $sp[2] 3   # … dann umentschieden auf D (auch falsch)
  Check 'MC: Antwort nach Abgabe noch änderbar (Cem A -> D)' (Wait-Js $host1 "(() => { const R = SQ.host.raum(); const s = Object.values(R.spieler).find(s => s.name === 'Çem Ünal'); return R.mcWahl[s.id] === 3; })()" 5) (Wahl-Von 'Çem Ünal')
  # Cem wählt noch B aus, gibt aber nicht ab -> Zeit läuft ab -> zählt nicht
  Js $sp[2] "document.querySelectorAll('.mc-knopf')[1].click(), 1" | Out-Null
  Js $host1 "(() => { SQ.host.raum().mcEnde = Date.now() - 1; return 1; })()" | Out-Null
  Check 'MC: Zeit abgelaufen -> Abgabe geschlossen, noch nicht aufgelöst' (Wait-Js $host1 "SQ.host.raum().zeitUm && !SQ.host.raum().aufgeloest" 5)
  $ok = (Wait-Js $sp[2] "document.querySelectorAll('.mc-knopf')[1].disabled && !document.getElementById('mcAbgeben') && document.getElementById('uhr').textContent.includes('Zeit abgelaufen')" 5) -and ((Wahl-Von 'Çem Ünal') -eq 3)
  Check 'MC: nicht abgegebene Auswahl zählt nicht (Cem bleibt D), Knöpfe gesperrt' $ok (Wahl-Von 'Çem Ünal')
  Js $host1 "SQ.host._test.aufloesen()" | Out-Null
  Start-Sleep -Milliseconds 600
  $punkte = Js $host1 "Object.values(SQ.host.raum().spieler).map(s => s.name + '=' + s.punkte).sort().join(', ')"
  Check 'MC automatisch gewertet' ($punkte -eq 'Anna=2, Bernd=1, Çem Ünal=0') $punkte
  Check 'Spieler 3 sieht „falsch“, richtige Option markiert' (Wait-Js $sp[2] "document.getElementById('rueckmeldung').classList.contains('schlecht') && document.querySelectorAll('.mc-knopf')[1].classList.contains('richtig')" 5)
  Check 'Anzeige zeigt Verteilung' (Wait-Js $anz "document.querySelectorAll('.anz-option-zahl').length === 4 && document.querySelector('.anz-option.richtig')" 5)

  # ---------- Rangliste: Punkte, dann richtige Antworten; Gleichstand teilt den Platz (1, 1, 3) ----------
  function Setze-Punkte([string]$Name, $Wert) { Js $host1 "(() => { const z = [...document.querySelectorAll('.punkte-zeile')].find(z => z.querySelector('.spieler-name span').textContent === '$Name'); const i = z.querySelector('.punkte-eingabe'); i.value = '$Wert'; i.dispatchEvent(new Event('change')); return 1; })()" | Out-Null }
  $plaetzeHost = "[...document.querySelectorAll('.punkte-zeile')].map(z => z.querySelector('.rang').textContent + z.querySelector('.spieler-name span').textContent).join(',')"
  $richtige = Js $host1 "Object.values(SQ.host.raum().spieler).map(s => s.name + '=' + s.richtige).sort().join(', ')"
  # Anna: Frage 1 + MC; Bernd: Frage 1 (Reihe-Test „Richtig“) + MC; Cem: keine
  Check 'Richtige Antworten pro Spieler gezählt (Anna 2, Bernd 2, Cem 0)' ($richtige -eq 'Anna=2, Bernd=2, Çem Ünal=0') $richtige
  Send-Cdp $host1 'Page.bringToFront' @{} | Out-Null
  Js $host1 "(() => { Object.values(SQ.host.raum().spieler).find(s => s.name === 'Bernd').richtige = 1; return 1; })()" | Out-Null
  Setze-Punkte 'Bernd' 2   # Anna 2 Pkt./2 richtig, Bernd 2 Pkt./1 richtig
  Check 'Rang: gleiche Punkte -> mehr richtige Antworten vorn (1. Anna, 2. Bernd, 3. Cem)' (Wait-Js $host1 "$plaetzeHost === '1.Anna,2.Bernd,3.Çem Ünal'" 5) (Js $host1 $plaetzeHost)
  Js $host1 "(() => { Object.values(SQ.host.raum().spieler).find(s => s.name === 'Bernd').richtige = 2; return 1; })()" | Out-Null
  Setze-Punkte 'Çem Ünal' 0   # löst nur das Neuzeichnen/Senden aus
  Check 'Rang: Gleichstand (Punkte und richtige) teilt den Platz, nächster übersprungen (Host 1., 1., 3.)' (Wait-Js $host1 "$plaetzeHost === '1.Anna,1.Bernd,3.Çem Ünal'" 5) (Js $host1 $plaetzeHost)
  Check 'Rang: Spieler sieht geteilten Platz (Bernd „Platz 1“, Liste 1, 1, 3)' (Wait-Js $sp[1] "document.getElementById('ichPunkte').textContent.includes('Platz 1') && [...document.querySelectorAll('#rangKurz li')].map(l => l.value).join(',') === '1,1,3'" 5) (Js $sp[1] "document.getElementById('ichPunkte').textContent + ' | ' + [...document.querySelectorAll('#rangKurz li')].map(l => l.value).join(',')")
  Check 'Rang: Anzeige zeigt 1., 1., 3.' (Wait-Js $anz "[...document.querySelectorAll('#anzRang .rang-nr')].map(e => e.textContent).join(',') === '1.,1.,3.'" 5) (Js $anz "[...document.querySelectorAll('#anzRang .rang-nr')].map(e => e.textContent).join(',')")
  if ($Bilder) { Start-Sleep -Milliseconds 300; Save-Shot $anz (Join-Path $projekt 'screenshot-rang-anzeige.png') }
  Setze-Punkte 'Bernd' 1
  Check 'Rang: zurückgesetzt (1. Anna, 2. Bernd, 3. Cem)' (Wait-Js $host1 "$plaetzeHost === '1.Anna,2.Bernd,3.Çem Ünal'" 5) (Js $host1 $plaetzeHost)

  # ---------- Frage 3: Antwort eintippen ----------
  function Tippe($tab, [string]$Text) { Js $tab "(() => { document.getElementById('eingabeFeld').value = '$Text'; document.getElementById('eingabeForm').requestSubmit(); return 1; })()" | Out-Null }
  function Eingabe-Von([string]$Name) { return Js $host1 "(() => { const R = SQ.host.raum(); const s = Object.values(R.spieler).find(s => s.name === '$Name'); return R.eingaben[s.id] || ''; })()" }
  function Zeile-Host([string]$Name) { return "[...document.querySelectorAll('.eingabe-zeile')].find(z => z.querySelector('.eingabe-name').textContent === '$Name')" }
  Js $host1 "SQ.host._test.weiter()" | Out-Null
  $ok = $true; foreach ($t in $sp) { $ok = $ok -and (Wait-Js $t "!document.getElementById('eingabeBereich').hidden && !document.getElementById('eingabeFeld').disabled && document.getElementById('buzzerBereich').hidden && document.getElementById('mcBereich').hidden" 10) }
  Check 'Eintippen: Textfeld bei allen Spielern' $ok
  Check 'Eintippen: kein automatischer Timer (Frage hat 60 s)' ((Js $host1 "SQ.host.raum().mcEnde === null") -eq $true)
  Send-Cdp $host1 'Page.bringToFront' @{} | Out-Null
  Js $host1 "document.dispatchEvent(new KeyboardEvent('keydown', { key: 't', bubbles: true })), 1" | Out-Null
  Check 'Eintippen: Taste T startet den Timer (zuletzt 30 s), läuft beim Spieler' ((Wait-Js $sp[0] "!document.getElementById('uhr').hidden && /^(29|30) s$/.test(document.getElementById('uhr').textContent)" 5) -and ((Js $host1 "SQ.host.raum().timerDauer") -eq 30)) (Js $sp[0] "document.getElementById('uhr').textContent")
  Check 'Eintippen: Antwort NICHT beim Spieler' ((Js $sp[0] "document.body.innerText.includes('Mäusespeck')") -eq $false)
  Check 'Eintippen: Typ beim Spieler angezeigt' ((Js $sp[0] "document.getElementById('frageNr').textContent.includes('Antwort eintippen')") -eq $true)
  Tippe $sp[0] '  maeuse   SPECK '
  Tippe $sp[1] 'Gummibärchen'
  Tippe $sp[2] 'MÄUSESPECK'
  $ok = Wait-Js $host1 "Object.keys(SQ.host.raum().eingaben).length === 3" 10
  Check 'Eintippen: Host hat 3 Antworten' $ok (Js $host1 "JSON.stringify(SQ.host.raum().eingaben)")
  Check 'Eintippen: Cem „MÄUSESPECK“ passt (vor dem Ändern)' (Wait-Js $host1 "$(Zeile-Host 'Çem Ünal').querySelector('.eingabe-passt')" 5)
  Tippe $sp[2] 'Lakritz'
  Check 'Eintippen: Antwort ändern (Cem jetzt „Lakritz“)' (Wait-Js $host1 "Object.values(SQ.host.raum().spieler).some(s => s.name === 'Çem Ünal' && SQ.host.raum().eingaben[s.id] === 'Lakritz')" 5) (Eingabe-Von 'Çem Ünal')
  Check 'Eintippen: Spieler sieht „Antwort abgegeben“ und „Ändern“' (Wait-Js $sp[0] "document.getElementById('rueckmeldung').textContent.includes('Antwort abgegeben') && document.getElementById('eingabeSenden').textContent === 'Ändern'" 5) (Js $sp[0] "document.getElementById('rueckmeldung').textContent")
  Check 'Eintippen: Anzeige zeigt „3 Antworten“' (Wait-Js $anz "document.querySelector('.anz-abgegeben') && document.querySelector('.anz-abgegeben').textContent.includes('3')" 5)
  Check 'Eintippen: Anzeige zeigt keine Antworten der Spieler' ((Js $anz "/Gummi|Lakritz|maeuse/i.test(document.body.innerText)") -eq $false)
  # Host-Tab nach vorne holen (Hintergrund-Tabs werden vom Browser seltener gezeichnet)
  Send-Cdp $host1 'Page.bringToFront' @{} | Out-Null
  Wait-Js $host1 "$(Zeile-Host 'Çem Ünal').querySelector('.eingabe-text').textContent === 'Lakritz'" 10 | Out-Null
  $vor = Js $host1 "(() => { const f = n => [...document.querySelectorAll('.eingabe-zeile')].find(z => z.querySelector('.eingabe-name').textContent === n); return ['Anna', 'Bernd', 'Çem Ünal'].map(n => { const z = f(n); return n + ':' + (z.querySelector('.eingabe-passt') ? 'passt' : '-') + ':' + (z.querySelector('.eingabe-ja').getAttribute('aria-pressed') === 'true' ? 'R' : 'F'); }).join(','); })()"
  Check 'Eintippen: Host-Hinweis „passt“ und Vorauswahl (Anna richtig, Bernd/Cem falsch)' ($vor -eq 'Anna:passt:R,Bernd:-:F,Çem Ünal:-:F') $vor
  Start-Sleep -Milliseconds 300
  if ($Bilder) { Save-Shot $host1 (Join-Path $projekt 'screenshot-eingabe-host.png'); Save-Shot $sp[0] (Join-Path $projekt 'screenshot-eingabe-spieler.png') }
  # Host markiert Bernd von Hand als richtig
  Js $host1 "$(Zeile-Host 'Bernd').querySelector('.eingabe-ja').click(), 1" | Out-Null
  Check 'Eintippen: Host markiert Bernd als richtig' (Wait-Js $host1 "$(Zeile-Host 'Bernd').querySelector('.eingabe-ja').getAttribute('aria-pressed') === 'true' && document.getElementById('eingabeBestaetigenKnopf').textContent.includes('2 richtig')" 5)
  # Zeit läuft ab (simuliert) -> Antworten geschlossen, aber noch nicht gewertet
  Check 'Eintippen: Knopf „Antworten schließen“ da' ((Js $host1 "!!document.getElementById('eingabeSchliessenKnopf')") -eq $true)
  Js $host1 "(() => { SQ.host.raum().mcEnde = Date.now() - 1; return 1; })()" | Out-Null
  Check 'Eintippen: Zeit um -> Antworten geschlossen, noch nicht aufgelöst' (Wait-Js $host1 "SQ.host.raum().eingabeZu && !SQ.host.raum().aufgeloest && !document.getElementById('eingabeSchliessenKnopf')" 5)
  Check 'Eintippen: Spieler kann nicht mehr tippen' (Wait-Js $sp[2] "document.getElementById('eingabeFeld').disabled && document.getElementById('rueckmeldung').textContent.includes('geschlossen')" 5) (Js $sp[2] "document.getElementById('rueckmeldung').textContent")
  Tippe $sp[2] 'Mäusespeck'
  Start-Sleep -Milliseconds 400
  Check 'Eintippen: späte Antwort wird nicht angenommen' ((Eingabe-Von 'Çem Ünal') -eq 'Lakritz') (Eingabe-Von 'Çem Ünal')
  Check 'Eintippen: Markierung bleibt nach Schließen' ((Js $host1 "$(Zeile-Host 'Bernd').querySelector('.eingabe-ja').getAttribute('aria-pressed')") -eq 'true')
  # Bestätigen -> Punkte
  Js $host1 "document.getElementById('eingabeBestaetigenKnopf').click(), 1" | Out-Null
  Start-Sleep -Milliseconds 400
  $punkte = Js $host1 "Object.values(SQ.host.raum().spieler).map(s => s.name + '=' + s.punkte).sort().join(', ')"
  Check 'Eintippen: Punkte für Anna und Bernd' ($punkte -eq 'Anna=3, Bernd=2, Çem Ünal=0') $punkte
  Check 'Eintippen: Anna sieht „Richtig“ und die Lösung' (Wait-Js $sp[0] "document.getElementById('rueckmeldung').classList.contains('gut') && document.getElementById('rueckmeldung').textContent.includes('Mäusespeck')" 5) (Js $sp[0] "document.getElementById('rueckmeldung').textContent")
  Check 'Eintippen: Cem sieht „falsch“' (Wait-Js $sp[2] "document.getElementById('rueckmeldung').classList.contains('schlecht')" 5)
  Check 'Eintippen: Anzeige zeigt Lösung und wer richtig lag' (Wait-Js $anz "document.getElementById('anzLoesung').textContent.includes('Mäusespeck') && document.querySelector('.anz-eingabe-richtig') && document.querySelector('.anz-eingabe-richtig').textContent.includes('Anna') && document.querySelector('.anz-eingabe-richtig').textContent.includes('Bernd') && !document.querySelector('.anz-eingabe-richtig').textContent.includes('Çem')" 5) (Js $anz "document.getElementById('anzFrage').innerText.replace(/\n+/g, ' / ')")
  Check 'Eintippen: Host zeigt Ergebnis, keine Knöpfe mehr' (Wait-Js $host1 "!document.getElementById('eingabeBestaetigenKnopf') && document.querySelectorAll('.eingabe-zeile.richtig').length === 2" 5)
  if ($Bilder) { Start-Sleep -Milliseconds 400; Save-Shot $anz (Join-Path $projekt 'screenshot-eingabe-anzeige.png') }

  # ---------- Frage 4: Bildfrage (große Nachricht) ----------
  Js $host1 "SQ.host._test.weiter()" | Out-Null
  Check 'Bild kommt beim Spieler an (große Daten-URL)' (Wait-Js $sp[0] "!document.getElementById('frageBild').hidden && document.getElementById('frageBild').src.startsWith('data:image') && document.getElementById('frageBild').naturalWidth > 100" 15)
  Check 'Bild auf der Anzeige' (Wait-Js $anz "!document.getElementById('anzBild').hidden && document.getElementById('anzBild').naturalWidth > 100" 10)

  # ---------- Spieler lädt neu: Name + Punkte bleiben ----------
  $idVorher = Js $host1 "Object.values(SQ.host.raum().spieler).find(s => s.name === 'Anna').id"
  Reload-Tab $sp[0]
  $ok = Wait-Js $host1 "(() => { const s = Object.values(SQ.host.raum().spieler).find(s => s.name === 'Anna'); return s && s.online && s.id === '$idVorher'; })()" 25
  Check 'Spieler-Neuladen: gleiche ID, wieder online' $ok
  Check 'Spieler-Neuladen: Punkte behalten (3)' (Wait-Js $sp[0] "document.getElementById('ichPunkte').textContent.startsWith('3 ')" 10) (Js $sp[0] "document.getElementById('ichPunkte').textContent")
  Check 'Spieler-Neuladen: Bild wieder da' (Wait-Js $sp[0] "!document.getElementById('frageBild').hidden" 10)
  Check 'Nur 3 Spieler (kein Duplikat)' ((Js $host1 "Object.keys(SQ.host.raum().spieler).length") -eq 3)

  # ---------- Kick ----------
  Js $host1 "(() => { const R = SQ.host.raum(); const id = Object.values(R.spieler).find(s => s.name === 'Çem Ünal').id; document.querySelectorAll('.punkte-zeile').forEach(z => { if (z.textContent.includes('Çem')) z.querySelector('.gefahr-leise').click(); }); return id; })()" | Out-Null
  Check 'Gekickter Spieler bekommt Meldung' (Wait-Js $sp[2] "document.getElementById('banner').textContent.includes('entfernt')" 8) (Js $sp[2] "document.getElementById('banner').textContent")
  Check 'Gekickter Spieler ist aus der Liste' ((Js $host1 "Object.keys(SQ.host.raum().spieler).length") -eq 2)

  # ---------- Host lädt neu: Raum läuft weiter ----------
  $richtigeVorher = Js $host1 "Object.values(SQ.host.raum().spieler).map(s => s.name + '=' + s.richtige).sort().join(', ')"
  Reload-Tab $host1
  $ok = Wait-Js $host1 "SQ.host.raum() && SQ.host.raum().code === '$code' && document.getElementById('raumStatus').hidden" 40
  Check 'Host-Neuladen: Raum mit gleichem Code fortgesetzt' $ok (Js $host1 "document.getElementById('raumStatus').textContent")
  $ok = Wait-Js $host1 "Object.values(SQ.host.raum().spieler).filter(s => s.online).length === 2" 45
  Check 'Host-Neuladen: Spieler verbinden sich selbst neu' $ok (Js $host1 "Object.values(SQ.host.raum().spieler).map(s => s.name + '=' + s.punkte + (s.online ? '' : '(off)')).join(', ')")
  Check 'Host-Neuladen: Punkte erhalten' ((Js $host1 "Object.values(SQ.host.raum().spieler).map(s => s.name + '=' + s.punkte).sort().join(', ')") -eq 'Anna=3, Bernd=2')
  $richtigeNach = Js $host1 "Object.values(SQ.host.raum().spieler).map(s => s.name + '=' + s.richtige).sort().join(', ')"
  Check 'Host-Neuladen: richtige Antworten erhalten' ($richtigeNach -eq $richtigeVorher -and $richtigeNach -like 'Anna=*') "$richtigeVorher -> $richtigeNach"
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

  # ---------- Quiz-Board: 2 Kategorien × 3 Werte, alle Fragetypen ----------
  $bj = Js $host1 @"
(() => {
  const q = SQ.neuesQuiz('b'); Object.assign(q.einstellungen, { board: true, boardAbzug: true, boardWaehler: false });
  const f = SQ.neueFrage('buzzer'); f.text = 'x'; f.kategorie = '  Brot  und   Butter '; f.punkte = 300; q.fragen = [f];
  const j = SQ.importJson(SQ.exportJson([q]))[0];
  const alt = SQ.saeubereQuiz({ titel: 'alt', fragen: [{ typ: 'buzzer', text: 'y' }] });
  const c = SQ.csvZuFragen(SQ.fragenZuCsv(j.fragen)).fragen[0];
  const v = SQ.csvZuFragen(SQ.csvVorlage()).fragen.map(x => x.kategorie).join(',');
  return [j.einstellungen.board, j.einstellungen.boardAbzug, j.einstellungen.boardWaehler, j.fragen[0].kategorie, alt.einstellungen.board, alt.fragen[0].kategorie === '', c.kategorie + ':' + c.punkte, v].join('|');
})()
"@
  Check 'Board: JSON/CSV behalten Einstellung, Kategorie und Punktwert; alte Quizze ohne Board; Vorlage mit Kategorien' ($bj -eq 'true|true|false|Brot und Butter|false|true|Brot und Butter:300|Erdkunde,Natur,Natur,Erdkunde') $bj
  $boardId = Js $host1 @"
(async () => {
  const q = SQ.neuesQuiz('Board-Test');
  Object.assign(q.einstellungen, { board: true, boardAbzug: true, boardWaehler: true });
  const neu = (typ, kat, wert, text, antwort, extra) => { const f = SQ.neueFrage(typ); f.kategorie = kat; f.punkte = wert; f.text = text; f.antwort = antwort; return Object.assign(f, extra || {}); };
  // absichtlich durcheinander: das Board sortiert nach Punktwert
  q.fragen = [
    neu('buzzer', 'Brot', 300, 'Wie heißt Brot mit Schokolade drauf?', 'Schokobrot'),
    neu('buzzer', 'Schokolade', 100, 'Woraus wird Schokolade gemacht?', 'Kakao'),
    neu('buzzer', 'Brot', 100, 'Was braucht Hefeteig zum Aufgehen?', 'Zeit und Wärme'),
    neu('mc', 'Schokolade', 200, 'Welche Schokolade ist am hellsten?', 'Weiße', { optionen: ['Weiße', 'Zartbitter', 'Vollmilch'], richtig: 0 }),
    neu('buzzer', 'Brot', 200, 'Wie heißt das Innere eines Brotes?', 'Krume'),
    neu('eingabe', 'Schokolade', 300, 'Wie heißt die süße Haselnusscreme in Pralinen?', 'Nougat')
  ];
  await SQ.speichereQuiz(q); return q.id;
})()
"@
  Js $host1 "SQ.zeigeTab('quizze'), SQ.editorOeffne('$boardId'), 1" | Out-Null
  $ok = Wait-Js $host1 "document.querySelectorAll('#editor .kategorie-eingabe').length === 6 && [...document.querySelectorAll('#editor label.haken')].some(l => l.textContent.includes('Quiz-Board') && l.querySelector('input').checked) && [...document.querySelectorAll('#editor label.haken')].some(l => l.textContent.includes('Punktwert der Kachel') && l.querySelector('input').checked)" 10
  Check 'Board: Editor zeigt Board-Einstellungen und 6 Kategorie-Felder' $ok
  if ($Bilder) {
    Js $host1 "(() => { document.querySelector('.board-einstellungen').closest('.karte').scrollIntoView({ block: 'start' }); return 1; })()" | Out-Null
    Start-Sleep -Milliseconds 300; Save-Shot $host1 (Join-Path $projekt 'screenshot-board-editor.png')
  }
  Js $host1 "SQ.host.starte('$boardId'), 1" | Out-Null
  $ok = Wait-Js $host1 "SQ.host.raum() && SQ.host.raum().quiz.titel === 'Board-Test' && SQ.host.raum().code && document.getElementById('raumStatus').hidden" 30
  $code2 = Js $host1 "SQ.host.raum().code"
  Check 'Board: Raum gestartet' $ok $code2
  $banz = Open-Tab ($Basis + "anzeige.html?raum=$code2") 1920 1080
  $bsp = @()
  foreach ($n in $namen) {
    $t = Open-Tab ($Basis + "spielen.html?raum=$code2") 375 812 -Handy
    Js $t "(() => { document.getElementById('nameEingabe').value = '$n'; document.getElementById('beitretenForm').requestSubmit(); return 1; })()" | Out-Null
    $bsp += $t
  }
  Check 'Board: 3 Spieler verbunden' (Wait-Js $host1 "Object.values(SQ.host.raum().spieler).filter(s => s.online).length === 3" 40)
  function Punkte-Board() { return Js $host1 "Object.values(SQ.host.raum().spieler).map(s => s.name + '=' + s.punkte).sort().join(', ')" }
  function Kachel([int]$Nr) { Js $host1 "document.querySelector('#frageInhalt .board-kachel[data-nr=""$Nr""]').click(), 1" | Out-Null }
  Send-Cdp $host1 'Page.bringToFront' @{} | Out-Null
  Js $host1 "SQ.host._test.weiter()" | Out-Null
  Wait-Js $host1 "document.querySelectorAll('#frageInhalt .board-kachel').length === 6" 5 | Out-Null
  $raster = Js $host1 "[...document.querySelectorAll('#frageInhalt .board-kopf')].map(e => e.textContent).join(',') + '|' + [...document.querySelectorAll('#frageInhalt .board-kachel')].map(e => e.getAttribute('data-nr') + ':' + e.querySelector('.board-wert').textContent).join(',')"
  Check 'Board: Host zeigt 2 Kategorien als Spalten, Werte aufsteigend' ((Wait-Js $host1 "SQ.host.raum().phase === 'board'" 5) -and $raster -eq 'Brot,Schokolade|2:100,1:100,4:200,3:200,0:300,5:300') $raster
  Check 'Board: Anzeige zeigt das Board' (Wait-Js $banz "!document.getElementById('anzBoard').hidden && document.querySelectorAll('#anzBoard .board-kachel').length === 6 && document.getElementById('anzNr').textContent === 'Quiz-Board'" 10)
  Check 'Board: Spieler sehen „Host wählt“' (Wait-Js $bsp[0] "document.getElementById('frageText').textContent.includes('Board')" 10)
  $ok = $true; foreach ($t in $bsp) { $ok = $ok -and (Wait-Js $t "!document.getElementById('spielerBoard').hidden && document.querySelectorAll('#spielerBoard .board-kachel').length === 6 && document.querySelectorAll('#spielerBoard .board-kopf').length === 2" 10) }
  $sraster = Js $bsp[0] "[...document.querySelectorAll('#spielerBoard .board-kopf')].map(e => e.textContent).join(',') + '|' + [...document.querySelectorAll('#spielerBoard .board-kachel')].map(e => e.getAttribute('data-nr') + ':' + e.querySelector('.board-wert').textContent).join(',')"
  Check 'Board: alle Spieler sehen das Board (2 Kategorien, Werte aufsteigend)' ($ok -and $sraster -eq 'Brot,Schokolade|2:100,1:100,4:200,3:200,0:300,5:300') $sraster
  Check 'Board: Spieler-Board nur ansehen (keine Knöpfe, kein Hinweis ohne Wähler)' ((Js $bsp[0] "document.querySelectorAll('#spielerBoard button').length === 0 && !document.querySelector('#spielerBoard .board-hinweis')") -eq $true)
  $sb = Js $bsp[0] "document.documentElement.scrollWidth + '/' + document.querySelector('#spielerBoard .board').scrollWidth + '/' + document.querySelector('#spielerBoard .board-huelle').clientWidth"
  Check 'Board: Spieler-Board passt auf 375 px' ([int]($sb.Split('/')[0]) -le 375 -and [int]($sb.Split('/')[1]) -le [int]($sb.Split('/')[2])) $sb
  $sb6 = Js $bsp[0] "(() => { const kats = ['Brot','Schokolade','Erdkunde','Natur','Musik','Sonstiges mit langem Namen'].map((n, i) => ({ name: n, kacheln: [100, 200, 300].map((w, j) => ({ nr: i * 3 + j, wert: w, gespielt: j === 0, namen: j === 0 ? ['Çem Ünal'] : [] })) })); const g = SQ.boardGitter({ kategorien: kats }, null); document.getElementById('spielerBoard').appendChild(g); const r = document.documentElement.scrollWidth + '/' + g.clientWidth + '/' + g.scrollWidth; g.remove(); return r; })()"
  Check 'Board: 6 Kategorien auf 375 px – Seite ohne Querscrollen, Board scrollt in sich' ([int]($sb6.Split('/')[0]) -le 375) $sb6
  # Buzzer-Kachel Brot 200: Bernd falsch (Abzug = 200), Anna richtig (+200)
  Kachel 4
  Check 'Board: Kachel öffnet Frage (Brot – 200)' (Wait-Js $bsp[1] "document.getElementById('frageNr').textContent.includes('Brot – 200') && !document.getElementById('buzzer').disabled" 10) (Js $bsp[1] "document.getElementById('frageNr').textContent")
  Check 'Board: Anzeige zeigt Kategorie und Wert' (Wait-Js $banz "document.getElementById('anzNr').textContent === 'Brot – 200' && document.getElementById('anzFrageText').textContent.includes('Krume') === false" 5) (Js $banz "document.getElementById('anzNr').textContent")
  Check 'Board: Kachel offen -> Spieler sehen die Frage statt des Boards' (Wait-Js $bsp[0] "document.getElementById('spielerBoard').hidden && !document.getElementById('buzzerBereich').hidden" 5)
  Buzz $bsp[1]; Wait-Js $host1 "SQ.host.raum().buzzes.length === 1" 5 | Out-Null
  Js $host1 "SQ.host._test.falsch()" | Out-Null
  Wait-Js $bsp[0] "!document.getElementById('buzzer').disabled" 5 | Out-Null
  Buzz $bsp[0]; Wait-Js $host1 "SQ.host.raum().buzzes.length === 1" 5 | Out-Null
  Js $host1 "SQ.host._test.richtig()" | Out-Null
  $p = Punkte-Board
  Check 'Board: Punktwert der Kachel zählt, Abzug = Kachelwert' ($p -eq 'Anna=200, Bernd=-200, Çem Ünal=0') $p
  Js $host1 "SQ.host._test.weiter()" | Out-Null
  Check 'Board: zurück zum Board, Kachel gespielt mit Namen' (Wait-Js $host1 "SQ.host.raum().phase === 'board' && document.querySelector('#frageInhalt .board-kachel[data-nr=""4""]').classList.contains('gespielt') && document.querySelector('#frageInhalt .board-kachel[data-nr=""4""]').textContent.includes('Anna')" 5)
  Check 'Board: Anzeige: Kachel grau, „Anna wählt die nächste Kachel“' (Wait-Js $banz "document.querySelector('#anzBoard .board-kachel[data-nr=""4""]').classList.contains('gespielt') && document.querySelector('.anz-board-hinweis').textContent.includes('Anna wählt')" 5)
  Check 'Board: Spieler: Kachel grau mit Namen, „Anna wählt die nächste Kachel“' (Wait-Js $bsp[2] "!document.getElementById('spielerBoard').hidden && document.querySelector('#spielerBoard .board-kachel[data-nr=""4""]').classList.contains('gespielt') && document.querySelector('#spielerBoard .board-kachel[data-nr=""4""] .board-namen').textContent === 'Anna' && document.querySelector('#spielerBoard .board-hinweis').textContent.includes('Anna wählt')" 5)
  # Raum-Einstellungen beim Board: Kachelwert statt Zahlen, Board-Optionen im Spiel änderbar
  Send-Cdp $host1 'Page.bringToFront' @{} | Out-Null
  Check 'Board: Raum-Einstellungen zeigen Board-Optionen (Abzug = Kachelwert an, auch bei Auswahl/Eintippen aus)' (Wait-Js $host1 "!document.getElementById('raumBoardEinst').hidden && document.getElementById('raumBoardAbzug').checked && !document.getElementById('raumBoardAbzugAlle').checked && !document.getElementById('raumBoardAbzugAlle').disabled && document.getElementById('raumBoardWaehler').checked" 5)
  Check 'Board: Punkte- und Abzug-Feld zeigen „Punktwert der Kachel“ statt einer Zahl' (Wait-Js $host1 "document.getElementById('einstPlus').hidden && !document.getElementById('einstPlusBoard').hidden && document.getElementById('einstPlusBoard').textContent.includes('Punktwert der Kachel') && document.getElementById('einstMinus').hidden && !document.getElementById('einstMinusBoard').hidden" 5)
  Js $host1 "document.getElementById('raumBoardAbzug').click(), 1" | Out-Null
  Check 'Board: Abzug aus -> normales Abzug-Feld, Option „auch bei Auswahl“ gesperrt' (Wait-Js $host1 "!SQ.host.raum().einst.boardAbzug && !document.getElementById('einstMinus').hidden && document.getElementById('raumBoardAbzugAlle').disabled" 5)
  Js $host1 "document.getElementById('raumBoardAbzug').click(), 1" | Out-Null
  Wait-Js $host1 "!document.getElementById('raumBoardAbzugAlle').disabled" 5 | Out-Null
  Js $host1 "document.getElementById('raumBoardAbzugAlle').click(), 1" | Out-Null
  Check 'Board: im Spiel eingeschaltet: Abzug auch bei Auswahl- und Eintipp-Fragen' (Wait-Js $host1 "SQ.host.raum().einst.boardAbzug && SQ.host.raum().einst.boardAbzugAlle" 5)
  if ($Bilder) { Js $host1 "document.getElementById('raumBoardEinst').closest('.karte').scrollIntoView({ block: 'center' }), 1" | Out-Null; Start-Sleep -Milliseconds 300; Save-Shot $host1 (Join-Path $projekt 'screenshot-board-einstellungen.png') }
  # Multiple Choice Schokolade 200: Anna und Cem richtig, Bernd falsch (-200 durch „Abzug auch bei Auswahl“)
  Kachel 3
  $ok = $true; foreach ($t in $bsp) { $ok = $ok -and (Wait-Js $t "document.querySelectorAll('.mc-knopf').length === 3" 10) }
  Check 'Board: MC-Kachel bei allen Spielern' $ok
  Mc $bsp[0] 0
  Mc $bsp[1] 1
  Mc $bsp[2] 0
  Wait-Js $host1 "Object.keys(SQ.host.raum().mcWahl).length === 3" 5 | Out-Null
  Js $host1 "SQ.host._test.aufloesen()" | Out-Null
  Check 'Board: Bernd sieht „Leider falsch (-200)“' (Wait-Js $bsp[1] "document.getElementById('rueckmeldung').textContent.includes('(-200)')" 5) (Js $bsp[1] "document.getElementById('rueckmeldung').textContent")
  Js $host1 "SQ.host._test.weiter()" | Out-Null
  $p = Punkte-Board
  Check 'Board: MC mit Kachelwert (Anna 400, Cem 200) und Abzug für Bernd (-400)' ($p -eq 'Anna=400, Bernd=-400, Çem Ünal=200') $p
  Check 'Board: MC-Kachel zeigt beide Gewinner' (Wait-Js $host1 "document.querySelector('#frageInhalt .board-kachel[data-nr=""3""] .board-namen').textContent === 'Anna, Çem Ünal'" 5)
  Start-Sleep -Milliseconds 500
  if ($Bilder) {
    Save-Shot $host1 (Join-Path $projekt 'screenshot-board-host.png')
    Wait-Js $banz "document.querySelectorAll('#anzBoard .board-kachel.gespielt').length === 2" 5 | Out-Null
    Save-Shot $banz (Join-Path $projekt 'screenshot-board-anzeige.png')
    Wait-Js $bsp[0] "document.querySelectorAll('#spielerBoard .board-kachel.gespielt').length === 2" 5 | Out-Null
    Send-Cdp $bsp[0] 'Page.bringToFront' @{} | Out-Null; Js $bsp[0] "document.getElementById('spielerBoard').scrollIntoView({ block: 'center' }), 1" | Out-Null; Start-Sleep -Milliseconds 300
    Save-Shot $bsp[0] (Join-Path $projekt 'screenshot-board-spieler.png'); Send-Cdp $host1 'Page.bringToFront' @{} | Out-Null
  }
  # Host auf Handybreite: keine waagrechte Seiten-Scrollbar, Board scrollt in sich
  Send-Cdp $host1 'Emulation.setDeviceMetricsOverride' @{ width = 375; height = 812; deviceScaleFactor = 2; mobile = $true } | Out-Null
  Start-Sleep -Milliseconds 400
  $breite = Js $host1 "document.documentElement.scrollWidth + '/' + document.querySelector('#frageInhalt .board-huelle').clientWidth + '/' + document.querySelector('#frageInhalt .board').scrollWidth"
  Check 'Board: passt auf 375 px (Seite ohne Querscrollen)' ([int]($breite.Split('/')[0]) -le 375) $breite
  if ($Bilder) { Js $host1 "document.getElementById('frageInhalt').scrollIntoView({ block: 'start' }), 1" | Out-Null; Start-Sleep -Milliseconds 300; Save-Shot $host1 (Join-Path $projekt 'screenshot-board-handy.png') }
  Send-Cdp $host1 'Emulation.setDeviceMetricsOverride' @{ width = 1400; height = 1150; deviceScaleFactor = 1; mobile = $false } | Out-Null
  # Kachel wieder öffnen
  Kachel 4
  Check 'Board: gespielte Kachel wieder geöffnet' (Wait-Js $host1 "!SQ.host.raum().gespielt[4] && !document.querySelector('#frageInhalt .board-kachel[data-nr=""4""]').classList.contains('gespielt')" 5)
  # Antwort eintippen Schokolade 300: Cem richtig (+300), wählt dann
  Kachel 5
  Wait-Js $bsp[2] "!document.getElementById('eingabeFeld').disabled" 10 | Out-Null
  Tippe $bsp[2] 'nougat'
  Tippe $bsp[1] 'Marzipan'
  Wait-Js $host1 "Object.keys(SQ.host.raum().eingaben).length === 2" 5 | Out-Null
  Js $host1 "SQ.host._test.aufloesen()" | Out-Null
  Check 'Board: Eintippen falsch -> Bernd sieht „(-300)“' (Wait-Js $bsp[1] "document.getElementById('rueckmeldung').textContent.includes('(-300)')" 5) (Js $bsp[1] "document.getElementById('rueckmeldung').textContent")
  Js $host1 "SQ.host._test.weiter()" | Out-Null
  $p = Punkte-Board
  Check 'Board: Antwort eintippen mit Kachelwert (Cem 500), Abzug für Bernd (-700), Anna ohne Antwort ohne Abzug' ($p -eq 'Anna=400, Bernd=-700, Çem Ünal=500') $p
  Check 'Board: Hinweis „Çem Ünal wählt“ auf Anzeige und Handy' ((Wait-Js $banz "document.querySelector('.anz-board-hinweis').textContent.includes('Çem Ünal wählt')" 5) -and (Wait-Js $bsp[0] "document.querySelector('#spielerBoard .board-hinweis').textContent.includes('Çem Ünal wählt')" 5))
  # Rest ohne Antworten durchklicken -> nach der letzten Kachel Endstand
  foreach ($nr in @(0, 1, 2)) { Kachel $nr; Wait-Js $host1 "SQ.host.raum().phase === 'frage'" 5 | Out-Null; Js $host1 "SQ.host._test.weiter()" | Out-Null; Wait-Js $host1 "SQ.host.raum().phase === 'board'" 5 | Out-Null }
  Check 'Board: noch eine Kachel offen, noch kein Endstand' ((Js $host1 "SQ.host.raum().phase") -eq 'board')
  Kachel 4; Wait-Js $host1 "SQ.host.raum().phase === 'frage'" 5 | Out-Null; Js $host1 "SQ.host._test.weiter()" | Out-Null
  Check 'Board: alle Kacheln gespielt -> Endstand' (Wait-Js $host1 "SQ.host.raum().phase === 'ende'" 5)
  Check 'Board: Endstand auf Anzeige (Cem vorn)' (Wait-Js $banz "!document.getElementById('anzEnde').hidden && document.querySelector('.anz-podium .platz1').textContent.includes('Çem')" 5)
  Js $host1 "document.getElementById('raumSchliessen').click(), 1" | Out-Null

  foreach ($t in @($host1, $anz, $banz) + $sp + $bsp) { $f = Js $t "__fehler.join(' | ')"; Check 'keine JS-Fehler' (-not $f) $f }
} finally {
  try { Stop-Process -Id $chrome.Id -Force } catch { }
  Get-Process chrome -ErrorAction SilentlyContinue | Where-Object { $_.Path -like '*Chrome*' } | Out-Null
}
Write-Host ''
Write-Host "ERGEBNIS: $script:okZahl OK, $script:fehlerZahl Fehler"
