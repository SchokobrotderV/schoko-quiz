# Schoko-Quiz

Ein Quiz mit Buzzer von SchokobrotderV – für den Stream und für Runden mit Freunden.
Alles läuft im Browser. Es gibt keinen eigenen Server: Die Mitspieler verbinden sich direkt mit dem Browser des Hosts
(WebRTC über [PeerJS](https://peerjs.com/) 1.5.5 und dessen kostenlosen öffentlichen Vermittlungsserver).

![Host](screenshot-host.png)

| Spieler (Handy) | Anzeige für den Stream |
| --- | --- |
| ![Spieler](screenshot-spieler.png) | ![Anzeige](screenshot-anzeige.png) |

„Antwort eintippen“: Host-Ansicht, Spieler, Anzeige nach dem Bestätigen

| Host | Spieler | Anzeige |
| --- | --- | --- |
| ![Host](screenshot-eingabe-host.png) | ![Spieler](screenshot-eingabe-spieler.png) | ![Anzeige](screenshot-eingabe-anzeige.png) |

Quiz-Board: Host-Ansicht, Anzeige (1920 × 1080) und Spieler-Handy

| Host | Anzeige | Spieler |
| --- | --- | --- |
| ![Board Host](screenshot-board-host.png) | ![Board Anzeige](screenshot-board-anzeige.png) | ![Board Spieler](screenshot-board-spieler.png) |

Timer vom Host, Multiple Choice mit „Antwort abgeben“, geteilte Plätze, Board-Einstellungen im Raum

| Host: Timer | Spieler: Auswahl | Anzeige: Platz 1, 1, 3 | Host: Board-Einstellungen |
| --- | --- | --- | --- |
| ![Timer](screenshot-timer-host.png) | ![Auswahl](screenshot-mc-spieler.png) | ![Rang](screenshot-rang-anzeige.png) | ![Board-Einstellungen](screenshot-board-einstellungen.png) |

## Die drei Seiten

| Datei | Für wen | Was |
| --- | --- | --- |
| `index.html` | Host (du) | Quizze anlegen/bearbeiten, CSV/JSON importieren, Raum starten und moderieren |
| `spielen.html?raum=CODE` | Mitspieler | Name eingeben, großer Buzzer (auch Leertaste), Multiple Choice auswählen und abgeben |
| `anzeige.html?raum=CODE&transparent=1` | OBS-Browserquelle | Frage, wer gebuzzert hat, Punktestand; in der Lobby großer QR-Code |

Optionen für die Anzeige: `transparent=1` (durchsichtiger Hintergrund), `punkte=0` (ohne Punktestand),
`qr=0` (ohne QR-Code in der Lobby), `ton=0` (ohne Ton). In OBS: Browserquelle, 1920 × 1080.

## Ausprobieren

**Am einfachsten: `start-lokal.cmd` doppelklicken.** Das startet einen kleinen Webserver auf diesem PC
(Port 8080) und öffnet den Browser. Weil die Adresse dann die WLAN-Adresse des PCs enthält
(z. B. `http://192.168.178.25:8080/`), funktionieren Link und QR-Code auch auf Handys im selben WLAN.
Fragt Windows nach der Firewall, „Private Netzwerke“ erlauben. Zum Beenden das schwarze Fenster schließen.

Ablauf:
1. „Beispiel-Quiz anlegen“ → „Raum starten“.
2. Weitere Tabs öffnen: den Spieler-Link 2–3 Mal (jeder Tab ist ein eigener Spieler) und den Anzeige-Link.
   Oder mit dem Handy den QR-Code scannen.
3. „Quiz starten“, buzzern, im Host-Tab „Richtig“/„Falsch“ klicken (oder Tasten R/F/N/A/B, T = Timer).

Nur `index.html` per Doppelklick öffnen (file://) geht auch, dann können aber nur Tabs auf demselben PC mitspielen,
keine Handys – die Seite zeigt dazu einen Hinweis. Richtig rund wird es, sobald die Seite online ist (GitHub Pages).

## Fragen hochladen

- **Editor** im Browser: Buzzer-Fragen (freie Antwort, du entscheidest) und Multiple Choice (2–6 Antworten,
  automatische Wertung beim Auflösen; Antippen wählt nur aus, erst „Antwort abgeben“ zählt, bis zum Schluss änderbar),
  **Antwort eintippen** (alle tippen ihre Antwort am Handy/PC ein und
  können sie bis zum Schluss ändern; du siehst alle Antworten mit Hinweis „passt“ – Groß/klein, Leerzeichen und
  ä/ae, ö/oe, ü/ue, ß/ss sind egal –, markierst richtig/falsch und bestätigst),
  Punkte pro Frage, Bild per Link oder Upload (wird automatisch auf höchstens ca. 340 KB verkleinert).
- **CSV aus Excel**: Vorlage herunterladen, ausfüllen, speichern. Semikolon oder Tab als Trennzeichen,
  UTF-8 oder normales Excel-CSV (Umlaute gehen in beiden Fällen). Spalten:
  `Typ; Frage; Antwort; A; B; C; D; Richtig; Punkte; Zeit; Bild; Kategorie` (Typ = `buzzer`, `mc` oder `eingabe` für „Antwort eintippen“, Richtig = A–D).
  Zeilen mit Fehlern werden übersprungen und mit Zeilennummer angezeigt.
- **JSON-Sicherung**: alle Quizze inkl. hochgeladener Bilder als Datei sichern und wieder einlesen.
- **Quiz-Board** (Einstellung pro Quiz): Jede Frage bekommt eine Kategorie und einen Punktwert. Statt der Reihe nach
  zeigen Host, Anzeige und die Handys der Spieler (nur ansehen) ein Board – Kategorien als Spalten, Punktwerte aufsteigend. Der Host klickt eine Kachel,
  die Frage läuft wie gewohnt (alle Fragetypen), eine richtige Antwort bringt den Punktwert der Kachel.
  Optional: „Abzug bei falscher Buzzer-Antwort = Punktwert der Kachel“, dazu „Abzug auch bei Auswahl- und
  Eintipp-Fragen“ (wer eine falsche Antwort abgibt, verliert den Kachelwert; wer nichts abgibt, verliert nichts) und der
  Hinweis „Wer richtig antwortet, wählt die nächste Kachel“. Diese Optionen lassen sich auch im laufenden Raum unter
  „Einstellungen“ umschalten; dort steht bei „Punkte für richtig“ dann „Punktwert der Kachel“ statt einer Zahl.
  Gespielte Kacheln werden grau mit den Namen der Gewinner, per Klick lassen sie sich wieder
  öffnen; sind alle gespielt, kommt der Endstand. In der CSV gibt es dafür die Spalte `Kategorie` (Punktwert = `Punkte`).
- **Timer:** Kein Timer startet von selbst. Während einer Frage startet der Host einen Countdown (10, 15, 20 oder
  30 s, Taste T = zuletzt gewählte Dauer bzw. Stopp). Er läuft groß auf den Handys und der Anzeige, am Ende gibt es
  einen Ton. Dann ist die Abgabe bei Multiple Choice und „Antwort eintippen“ geschlossen (nur abgegebene Antworten
  zählen) und der Buzzer gesperrt („Zeit abgelaufen“); gewertet und aufgelöst wird wie gewohnt vom Host.
  „Stopp“ bricht ab bzw. setzt „Zeit abgelaufen“ zurück. Das Zeitlimit einer Frage (Spalte `Zeit`) startet nur, wenn
  im Quiz „Zeitlimit aus der Frage automatisch starten“ an ist (Standard: aus).
- **Rangliste:** erst Punkte, dann Zahl der richtig beantworteten Fragen. Ist beides gleich, teilen sich Spieler den
  Platz und der nächste wird übersprungen (1, 1, 3). Gilt für Host, Handys und Anzeige; die richtigen Antworten
  bleiben wie die Punkte beim Neuladen erhalten.

Quizze werden im Browser des Hosts gespeichert (IndexedDB, notfalls localStorage). Sie sind weg, wenn man die
Browserdaten löscht – deshalb ab und zu „Alle sichern“.

## Wie es technisch funktioniert

- Der Host-Browser ist die einzige Instanz, die entscheidet. Er meldet sich beim PeerJS-Vermittler unter
  `schokoquiz-v1-<code>` an; Spieler verbinden sich über den Code direkt mit ihm.
- **Fairness:** Der Host nimmt Buzzer in der Reihenfolge an, in der sie bei ihm ankommen, und zeigt die Abstände in ms.
  Jeder Spieler hat eine gemessene Ping-Zeit; wenn zwei Buzzer knapper auseinanderliegen als der Ping-Unterschied,
  zeigt die Host-Ansicht einen Hinweis „Knapp“.
- **Reihe nach „Falsch“** (Einstellung pro Quiz, Standard an): Wer nach dem Ersten gebuzzert hat, kommt der Reihe nach
  dran (Gesperrte, Rausgeworfene und Getrennte werden übersprungen). Erst wenn niemand mehr wartet, ist der Buzzer
  wieder für alle frei. Ist die Einstellung aus, wird der Buzzer nach „Falsch“ sofort für alle freigegeben.
  „Richtig“, nächste Frage und „Buzzer zurücksetzen“ leeren die Reihe.
- **Die Antwort** wird erst beim Auflösen an Spieler und Anzeige geschickt, vorher steht sie nirgends in deren Browser.
- **Neu laden:** Spieler bekommen einen Token (nur in der Sitzung des Tabs gespeichert) und behalten nach einem
  Neuladen Namen und Punkte. Lädt der Host neu, läuft der Raum mit gleichem Code weiter und alle verbinden sich
  von selbst neu. Schließt der Host den Tab, sehen alle eine klare Meldung und es wird weiter versucht.
- **Datenschutz:** Gespeichert werden nur die Namen, und nur für die Dauer des Raums (sessionStorage im Host-Tab).
- Verbindungseinstellungen (STUN-Server, eigener Vermittler, TURN) stehen in `config.js`.

## Grenzen und offene Punkte

- **Strenge Netze:** Manche Firmen-/Schul-/Hotel-WLANs oder Mobilfunknetze blockieren Peer-to-Peer. Dann erscheint
  eine Meldung mit dem Tipp, das Netz zu wechseln. Abhilfe wäre ein **TURN-Server** (offener Punkt: braucht einen
  Anbieter bzw. Zugangsdaten, z. B. einen kostenlosen Kontingent-Tarif; Eintrag dann in `config.js`).
- Der **öffentliche PeerJS-Vermittler** ist kostenlos, aber ohne Garantie. Fällt er aus, können keine neuen Spieler
  beitreten (bestehende Verbindungen laufen weiter). Später ließe sich ein eigener Vermittler eintragen.
- Der Host-Tab muss während des Quiz offen bleiben (darf im Hintergrund sein).
- Getestet mit Host + 3 Spielern + Anzeige in einem Browser auf einem PC. Viele Spieler (≫ 30) und echte Handys in
  verschiedenen Netzen sind noch nicht getestet.
- PeerJS und die QR-Bibliothek kommen von CDNs (jsdelivr, cdnjs, Version fest, mit Prüfsumme).

## Version und Browser-Cache

GitHub Pages lässt Browser Dateien 10 Minuten zwischenspeichern. Damit nach einem Update nie alte und neue Dateien
gemischt werden, hängt hinter jeder lokalen Skript-, Stylesheet- und Bild-Adresse in `index.html`, `spielen.html` und
`anzeige.html` eine Version (`texte.js?v=2026-12-06`). Neue Version = neue Adressen = der Browser lädt alles frisch.
Die Version steht außerdem in `<meta name="sq-version">` und unten auf der Host- und Spielerseite („Version 2026-12-06“),
so sieht man, welchen Stand ein Browser hat.

**Vor jedem Release** (nach den Änderungen, vor dem Commit):

```
powershell -ExecutionPolicy Bypass -File werkzeuge\version.ps1
```

Das setzt überall das heutige Datum (zweites Release am selben Tag: `2026-12-06-2` usw.).
Mit `-Commit` wird es Datum + kurzer Commit-Hash, mit `-Version 1.4` eine eigene Bezeichnung.
Neue Skripte oder Bilder in den HTML-Seiten bekommen die Version beim nächsten Aufruf automatisch.

Fehlt trotzdem einmal ein Text (z. B. alte `texte.js`), zeigt die Seite nie den rohen Schlüssel: Es kommt der Text der
anderen Sprache, sonst ein lesbarer Ersatz und eine Warnung in der Browser-Konsole.

## Tests

`werkzeuge\test\test-texte.ps1` (ohne Server und Internet) prüft, dass jeder Text aus `t("…")` und `data-i18n…` in
`texte.js` auf Deutsch und Englisch steht, dass `t()` bei fehlenden Texten richtig ausweicht und dass alle Seiten
dieselbe `?v=`-Version tragen:
`powershell -ExecutionPolicy Bypass -File werkzeuge\test\test-texte.ps1`


`werkzeuge\test\test-ablauf.ps1` startet Headless-Chrome mit Host, 3 Spielern und Anzeige (echte Verbindungen über
den Vermittler) und prüft Beitreten, Buzzer-Reihenfolge, Richtig/Falsch/Sperre, die Reihe nach „Falsch“ (an und aus), Multiple Choice, Antwort eintippen, Quiz-Board (mit Abzug und Raum-Einstellungen), Timer, „Antwort abgeben“, Rangliste mit Gleichstand, Bildfrage,
Neuladen von Spieler und Host, Rauswerfen, Raum schließen, falschen Code sowie CSV/JSON-Import.
Vorher den Server starten: `powershell -File werkzeuge\server.ps1 -Port 8765`, dann
`powershell -ExecutionPolicy Bypass -File werkzeuge\test\test-ablauf.ps1 [-Bilder]` (`-Bilder` erzeugt die Screenshots).
