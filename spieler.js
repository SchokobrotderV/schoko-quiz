/* Schoko-Quiz – Spieler-Seite: beitreten, buzzern, Multiple Choice */
(function () {
  "use strict";
  var SQ = window.SQ, h = SQ.h, t = SQ.t, $ = SQ.$;
  var params = new URLSearchParams(location.search);
  var code = SQ.normCode(params.get("raum") || params.get("code") || "");
  var name = "", token = "", meineId = "";
  var verb = null, z = null, frage = null, verbunden = false;
  var gedruecktRunde = null, mcDeadline = null, mcFrageNr = null, ping = null;
  var vorher = { erster: null, urteil: null, aufgeloest: false, zeitUm: undefined }; // zeitUm undefined = noch kein Stand

  function tokenKey() { return "sq-spieler-" + code; }
  function merke() { SQ.ss.set(tokenKey(), JSON.stringify({ name: name, token: token })); }

  // ---------- Beitreten ----------
  $("codeEingabe").value = code;
  var gemerkt = code ? SQ.json(SQ.ss.get(tokenKey(), ""), null) : null;
  if (gemerkt && gemerkt.name) $("nameEingabe").value = gemerkt.name;
  (code ? $("nameEingabe") : $("codeEingabe")).focus();

  $("beitretenForm").addEventListener("submit", function (e) {
    e.preventDefault();
    var c = SQ.normCode($("codeEingabe").value), n = SQ.normName($("nameEingabe").value);
    $("beitretenFehler").textContent = "";
    if (c.length < 4) { $("beitretenFehler").textContent = t("errCode"); return; }
    if (!n) { $("beitretenFehler").textContent = t("errName"); return; }
    if (c !== code) { code = c; gemerkt = SQ.json(SQ.ss.get(tokenKey(), ""), null); }
    name = n;
    token = gemerkt && gemerkt.token ? gemerkt.token : "";
    if (gemerkt && gemerkt.name !== n) token = ""; // anderer Name = neuer Spieler
    SQ.tonWecken();
    try { history.replaceState(null, "", SQ.seitenUrl("spielen.html", { raum: code })); } catch (e2) { }
    starte();
  });

  function starte() {
    $("beitreten").hidden = true; $("spiel").hidden = false;
    $("ichName").textContent = name;
    verb = SQ.verbindeMitHost({
      code: code,
      aufgebenWennNichtGefunden: true,
      hallo: function () { return { t: "hallo", rolle: "spieler", name: name, token: token }; },
      nachricht: nachricht,
      status: verbindungsStatus
    });
    render();
  }
  function zurueckZumFormular(fehler) {
    if (verb) verb.stop(); verb = null; verbunden = false; z = null; frage = null;
    $("spiel").hidden = true; $("beitreten").hidden = false; banner(null);
    $("beitretenFehler").textContent = fehler || "";
  }
  function endgueltig(text) {
    if (verb) verb.stop(); verb = null; verbunden = false;
    banner(text, "fehler");
    render();
  }

  function banner(text, art) {
    var b = $("banner"); b.hidden = !text; b.textContent = text || ""; b.className = "meldung " + (art || "info");
  }
  function verbindungsStatus(art, info) {
    if (art === "verbunden") { verbunden = true; banner(null); }
    else {
      verbunden = false;
      if (art === "verbinde") { if (!z) banner(t("verbindeMitRaum", code), "info"); }
      else if (art === "nichtGefunden") { if (z) banner(t("hostWegNeu"), "warn"); else zurueckZumFormular(t("errRaumNichtGefunden")); }
      else if (art === "verloren") banner(info === "hostWeg" ? t("hostWegNeu") : t("verbindungWeg"), "warn");
      else if (art === "blockiert") banner(t("errIce"), "fehler");
      else if (art === "vermittler") banner(info + " " + t("versucheErneut"), "fehler");
      else if (art === "fehler") banner(info, "fehler");
    }
    renderVerbindung();
  }

  function nachricht(d) {
    switch (d.t) {
      case "willkommen":
        meineId = d.id; token = d.token; name = d.name; merke();
        $("ichName").textContent = name;
        break;
      case "ping": if (typeof d.p === "number") { ping = d.p; renderVerbindung(); } break;
      case "abgelehnt":
        if (d.grund === "name") zurueckZumFormular(t("errName"));
        else if (d.grund === "gesperrt") { zurueckZumFormular(t("errRaumGesperrt")); }
        else { SQ.ss.del(tokenKey()); endgueltig(t("gekickt")); }
        break;
      case "gekickt": SQ.ss.del(tokenKey()); endgueltig(t("gekickt")); break;
      case "ersetzt": endgueltig(t("ersetzt")); break;
      case "ende": endgueltig(t("raumGeschlossen")); break;
      case "zustand": neuerZustand(d); break;
    }
  }

  function neuerZustand(d) {
    if (d.frage !== undefined) {
      if (!frage || !d.frage || frage.nr !== d.frage.nr) $("eingabeFeld").value = ""; // neue Frage: Eingabefeld leeren
      frage = d.frage;
      gedruecktRunde = null;
    }
    z = d;
    // Timer (vom Host gestartet, für alle Fragetypen); ältere Hosts schicken nur mc.restMs
    var rest = d.timer ? d.timer.restMs : (d.mc ? d.mc.restMs : null);
    mcDeadline = rest !== null && rest !== undefined ? performance.now() + rest : null;
    // Ereignisse für Ton/Vibration
    var erster = d.buzzes && d.buzzes[0] ? d.buzzes[0].id + ":" + d.runde : null;
    if (erster && erster !== vorher.erster) {
      if (d.buzzes[0].id === meineId) { SQ.vibriere([80, 40, 160]); SQ.ton.buzz(); }
      else SQ.vibriere(40);
    }
    var urteil = d.urteil ? JSON.stringify(d.urteil) + d.runde : null;
    if (urteil && urteil !== vorher.urteil && d.urteil.id === meineId) { if (d.urteil.richtig) SQ.ton.richtig(); else SQ.ton.falsch(); }
    if (d.aufgeloest && !vorher.aufgeloest && frage && frage.typ === "mc" && d.du && d.du.wahl !== null && d.loesung) {
      if (d.du.wahl === d.loesung.richtig) { SQ.ton.richtig(); SQ.vibriere(120); } else SQ.ton.falsch();
    }
    if (d.aufgeloest && !vorher.aufgeloest && frage && frage.typ === "eingabe" && d.du && d.du.eingabe) {
      if (d.du.eingabeRichtig) { SQ.ton.richtig(); SQ.vibriere(120); } else SQ.ton.falsch();
    }
    var zeitUm = d.zeitUm ? d.nr + ":" + d.runde : null;
    if (zeitUm && zeitUm !== vorher.zeitUm && vorher.zeitUm !== undefined) { SQ.ton.zeitUm(); SQ.vibriere([60, 60, 60]); }
    vorher = { erster: erster, urteil: urteil, aufgeloest: d.aufgeloest, zeitUm: zeitUm };
    render();
  }

  // ---------- Buzzer ----------
  function kannBuzzern() {
    if (!z || !verbunden || z.phase !== "frage" || !frage || frage.typ !== "buzzer" || z.aufgeloest) return false;
    if (!z.buzzerFrei || (z.du && z.du.gesperrt)) return false;
    if (z.buzzes.some(function (b) { return b.id === meineId; })) return false;
    return gedruecktRunde !== z.runde;
  }
  function drueckeBuzzer() {
    if (!kannBuzzern()) return;
    if (verb.sende({ t: "buzz", nr: z.nr, runde: z.runde })) {
      gedruecktRunde = z.runde;
      SQ.vibriere(60);
      render();
    }
  }
  $("buzzer").addEventListener("pointerdown", function (e) { e.preventDefault(); SQ.tonWecken(); drueckeBuzzer(); });
  $("buzzer").addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); drueckeBuzzer(); } });
  document.addEventListener("keydown", function (e) {
    if (e.code !== "Space" && e.key !== " ") return;
    var tag = (e.target && e.target.tagName) || "";
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(tag)) return;
    e.preventDefault();
    if (!e.repeat) drueckeBuzzer();
  });

  // Multiple Choice: Antippen wählt nur aus (markiert), „Antwort abgeben“ schickt die Auswahl an den Host.
  // Bis die Zeit um ist oder aufgelöst wird, darf man umwählen und neu abgeben (wie bei „Antwort eintippen“).
  // Eine Auswahl, die nicht abgegeben wurde, zählt nicht.
  var mcAuswahl = { key: "", wahl: null };
  function mcKey() { return z ? z.nr + ":" + z.runde : ""; }
  function kannMcWaehlen() { return !!(z && frage && frage.typ === "mc" && z.phase === "frage" && !z.aufgeloest && !z.zeitUm && !(mcDeadline && performance.now() > mcDeadline)); }
  function aktuelleAuswahl() {
    if (mcAuswahl.key === mcKey() && mcAuswahl.wahl !== null) return mcAuswahl.wahl;
    var w = z && z.du ? z.du.wahl : null;
    return w === undefined ? null : w;
  }
  function waehle(i) {
    if (!kannMcWaehlen()) return;
    mcAuswahl = { key: mcKey(), wahl: i };
    SQ.vibriere(15); SQ.ton.klick();
    render();
  }
  function mcAbgeben() {
    if (!kannMcWaehlen()) return;
    var w = aktuelleAuswahl(), ab = z.du ? z.du.wahl : null;
    if (w === null || w === ab) return;
    if (verb.sende({ t: "antwort", nr: z.nr, wahl: w })) {
      SQ.vibriere(40);
      z.du = z.du || {}; z.du.wahl = w; mcFrageNr = z.nr; // sofort zeigen, der Host bestätigt
      render();
    }
  }

  // ---------- Antwort eintippen ----------
  function kannEintippen() {
    return !!(z && verbunden && z.phase === "frage" && frage && frage.typ === "eingabe" && !z.aufgeloest && !z.eingabeZu && !(mcDeadline && performance.now() > mcDeadline));
  }
  $("eingabeForm").addEventListener("submit", function (e) {
    e.preventDefault();
    if (!kannEintippen()) return;
    var text = $("eingabeFeld").value.trim().slice(0, 200);
    if (!text) { $("eingabeFeld").focus(); return; }
    if (verb.sende({ t: "eingabe", nr: z.nr, text: text })) {
      SQ.vibriere(40); SQ.ton.klick();
      z.du = z.du || {}; z.du.eingabe = text; // sofort zeigen, der Host bestätigt
      $("eingabeFeld").value = text;
      render();
    }
  });
  function renderEingabe(an) {
    $("eingabeBereich").hidden = !an;
    if (!an) return;
    var ich = z.du || {}, feld = $("eingabeFeld"), geht = kannEintippen();
    // nach Neuladen die schon abgegebene Antwort wieder ins Feld (nie beim Tippen überschreiben)
    if (ich.eingabe && !feld.value && document.activeElement !== feld) feld.value = ich.eingabe;
    feld.disabled = !geht;
    $("eingabeSenden").disabled = !geht;
    $("eingabeSenden").textContent = ich.eingabe ? t("btnEingabeAendern") : t("btnEingabeSenden");
  }

  // ---------- Anzeige ----------
  function renderVerbindung() {
    var v = $("verbindung");
    v.className = "verbindung " + (verbunden ? "on" : "off");
    v.textContent = verbunden ? (ping !== null ? t("ping", ping) : t("online")) : t("offline");
  }
  function render() {
    renderVerbindung();
    if (!z) {
      $("frageNr").textContent = ""; $("frageText").textContent = t("verbindeMitRaum", code);
      $("frageBild").hidden = true; $("buzzerBereich").hidden = true; $("mcBereich").hidden = true; $("eingabeBereich").hidden = true; $("rueckmeldung").hidden = true; $("uhr").hidden = true; renderBoard(null);
      return;
    }
    var ich = z.du || {};
    var rang = z.spieler.find(function (s) { return s.id === meineId; });
    $("ichPunkte").textContent = t("punkteKurz", ich.punkte !== undefined ? ich.punkte : 0) + (rang ? " · " + t("platzKurz", rang.platz || (z.spieler.indexOf(rang) + 1)) : "");

    // Frage
    var istFrage = z.phase === "frage" && frage;
    $("frageNr").textContent = istFrage ? (frage.kategorie ? t("boardFrageKopf", frage.kategorie, frage.punkte) : t("frageVon", z.nr + 1, z.gesamt)) + " · " + (frage.typ === "mc" ? t("typMc") : frage.typ === "eingabe" ? t("typEingabe") : t("typBuzzer")) : (z.titel || "");
    if (z.phase === "lobby") $("frageText").textContent = t("lobbySpieler");
    else if (z.phase === "ende") $("frageText").textContent = t("endeSpieler");
    else if (z.phase === "board") $("frageText").textContent = t("boardSpieler");
    else $("frageText").textContent = frage ? frage.text : "";
    var bild = istFrage && frage.bild ? SQ.sichereBildUrl(frage.bild) : "";
    $("frageBild").hidden = !bild; if (bild && $("frageBild").getAttribute("src") !== bild) $("frageBild").src = bild;
    $("uhr").hidden = !(istFrage && (mcDeadline || z.zeitUm) && !z.aufgeloest);
    $("uhr").classList.toggle("aus", !!z.zeitUm);
    renderUhr();

    renderBoard(z.phase === "board" && z.board ? z.board : null);
    renderBuzzer(istFrage && frage.typ === "buzzer");
    renderMc(istFrage && frage.typ === "mc");
    renderEingabe(istFrage && frage.typ === "eingabe");
    renderRueckmeldung(istFrage);
    renderRang();
  }
  // Quiz-Board nur ansehen (gleicher Zeichner wie Host und Anzeige, ohne Klick); nur neu aufbauen, wenn sich etwas ändert
  var boardKey = "";
  function renderBoard(board) {
    var box = $("spielerBoard");
    box.hidden = !board;
    if (!board) { boardKey = ""; return; }
    var key = JSON.stringify([board, SQ.sprache]);
    if (key === boardKey) return;
    boardKey = key;
    SQ.leere(box);
    box.setAttribute("aria-label", t("boardTitel"));
    if (board.waehler) box.appendChild(h("p", { class: "board-hinweis", text: "👉 " + t("boardWaehlt", board.waehler) }));
    box.appendChild(SQ.boardGitter(board, null));
  }
  function renderUhr() {
    var u = $("uhr"); if (u.hidden) return;
    if (z && z.zeitUm) { u.textContent = "⏰ " + t("zeitAbgelaufen"); return; }
    if (!mcDeadline) return;
    var s = Math.ceil(Math.max(0, mcDeadline - performance.now()) / 1000);
    u.textContent = s + " s"; u.classList.toggle("knapp", s <= 5);
  }
  setInterval(renderUhr, 250);

  function renderBuzzer(an) {
    $("buzzerBereich").hidden = !an;
    if (!an) return;
    var b = $("buzzer"), txt = "BUZZ!", unter = "", zustand = "bereit";
    var pos = z.buzzes.findIndex(function (x) { return x.id === meineId; });
    var ich = z.du || {};
    if (z.aufgeloest) { zustand = "aus"; txt = t("bzAufgeloest"); }
    else if (pos === 0) { zustand = "erster"; txt = t("bzDuDran"); unter = t("bzDuDranUnter"); }
    else if (pos > 0) { zustand = "spaet"; txt = t("bzPlatz", pos + 1); unter = "+" + z.buzzes[pos].ms + " ms · " + t("bzIstDran", z.buzzes[0].name); }
    else if (ich.gesperrt) { zustand = "gesperrt"; txt = t("bzGesperrt"); unter = t("bzGesperrtUnter"); }
    else if (z.zeitUm && !z.buzzerFrei) { zustand = "aus"; txt = t("bzZeitUm"); }
    else if (gedruecktRunde === z.runde) { zustand = "gedrueckt"; txt = t("bzGedrueckt"); }
    else if (z.buzzerFrei && z.buzzes.length) { zustand = "andere"; txt = t("bzIstDran", z.buzzes[0].name); unter = t("bzTrotzdem"); }
    else if (z.buzzerFrei) { zustand = "bereit"; txt = "BUZZ!"; unter = verbunden ? "" : t("offline"); }
    else { zustand = "aus"; txt = t("bzWarte"); unter = t("bzWarteUnter"); }
    b.className = "buzzer " + zustand;
    b.disabled = !kannBuzzern();
    b.setAttribute("aria-disabled", b.disabled ? "true" : "false");
    $("buzzerText").textContent = txt; $("buzzerUnter").textContent = unter;
  }

  function renderMc(an) {
    var box = $("mcBereich");
    box.hidden = !an;
    if (!an) return;
    var ich = z.du || {}, wahl = ich.wahl !== null && ich.wahl !== undefined ? ich.wahl : null;
    var geht = kannMcWaehlen(), auswahl = geht ? aktuelleAuswahl() : null;
    SQ.leere(box);
    frage.optionen.forEach(function (o, i) {
      var kl = "mc-knopf b" + i;
      if (wahl === i) kl += " gewaehlt";
      if (auswahl === i && auswahl !== wahl) kl += " ausgewaehlt";
      if (z.aufgeloest && z.loesung) { if (i === z.loesung.richtig) kl += " richtig"; else if (wahl === i) kl += " falsch"; }
      box.appendChild(h("button", { type: "button", class: kl, disabled: !geht, "aria-pressed": auswahl === i ? "true" : "false", onclick: function () { waehle(i); } },
        h("span", { class: "option-buchstabe b" + i, text: "ABCDEF"[i] }), h("span", { class: "mc-text", text: o }),
        wahl === i && !z.aufgeloest ? h("span", { class: "mc-haken", text: "✓" }) : null,
        z.aufgeloest && z.loesung && z.loesung.verteilung ? h("span", { class: "mc-zahl", text: z.loesung.verteilung[i] }) : null));
    });
    if (geht) {
      var offen = auswahl !== null && auswahl !== wahl;
      box.appendChild(h("button", { type: "button", id: "mcAbgeben", class: "knopf gross-knopf voll mc-abgeben" + (offen ? " offen" : ""), disabled: !offen, onclick: mcAbgeben,
        text: offen ? (wahl === null ? t("btnMcAbgeben") : t("btnMcAendern")) : (wahl === null ? t("btnMcAbgeben") : t("btnMcAbgegeben")) }));
    }
  }

  function renderRueckmeldung(istFrage) {
    var r = $("rueckmeldung"), text = "", art = "";
    if (istFrage) {
      var u = z.urteil, ich = z.du || {};
      if (frage.typ === "buzzer" && u) {
        if (u.id === meineId) { text = u.richtig ? t("rmRichtig", u.punkte) : t("rmFalsch", u.punkte); art = u.richtig ? "gut" : "schlecht"; }
        else { text = u.richtig ? t("rmAndererRichtig", u.name) : t("rmAndererFalsch", u.name); }
      }
      if (frage.typ === "buzzer" && z.zeitUm && !z.aufgeloest) { text = (text ? text + " · " : "") + t("zeitAbgelaufen"); if (!art) art = "warn"; }
      if (frage.typ === "mc") {
        if (z.aufgeloest && z.loesung) {
          if (ich.wahl === null || ich.wahl === undefined) text = t("rmKeineAntwort");
          else if (ich.wahl === z.loesung.richtig) { text = t("rmRichtig", frage.punkte); art = "gut"; }
          else { text = z.loesung.abzug ? t("rmFalschAbzug", -z.loesung.abzug) : t("rmMcFalsch"); art = "schlecht"; }
        } else if (z.zeitUm || (mcDeadline && performance.now() > mcDeadline)) text = (ich.wahl !== null && ich.wahl !== undefined ? t("rmAbgegeben") : t("rmZeitUm"));
        else {
          var aw = aktuelleAuswahl();
          if (aw !== null && aw !== ich.wahl) { text = t("rmMcAuswahl", "ABCDEF"[aw]); art = "warn"; }
          else if (ich.wahl !== null && ich.wahl !== undefined) text = t("rmMcAbgegeben", "ABCDEF"[ich.wahl]);
        }
      }
      if (frage.typ === "eingabe") {
        if (z.aufgeloest && z.loesung) {
          if (!ich.eingabe) text = t("rmKeineAntwort");
          else if (ich.eingabeRichtig) { text = t("rmRichtig", frage.punkte) + " · " + t("rmEingabeDeine", ich.eingabe); art = "gut"; }
          else { text = (z.loesung.abzug ? t("rmFalschAbzug", -z.loesung.abzug) : t("rmMcFalsch")) + " · " + t("rmEingabeDeine", ich.eingabe); art = "schlecht"; }
        } else if (z.eingabeZu || (mcDeadline && performance.now() > mcDeadline)) text = (ich.eingabe ? t("rmEingabeDeine", ich.eingabe) + " · " : "") + t("rmEingabeZu");
        else if (ich.eingabe) text = t("rmEingabeAbgegeben", ich.eingabe);
      }
      if (z.aufgeloest && z.loesung && z.loesung.antwort) text += (text ? " · " : "") + t("rmAntwortWar", z.loesung.antwort);
    }
    r.hidden = !text; r.textContent = text; r.className = "rueckmeldung " + art;
  }

  function renderRang() {
    var ol = SQ.leere($("rangKurz"));
    var liste = z.spieler, eigen = liste.findIndex(function (s) { return s.id === meineId; });
    var zeige = z.phase === "ende" ? liste.slice(0, 20) : liste.slice(0, 5);
    zeige.forEach(function (s, i) { ol.appendChild(zeile(s, i)); });
    if (eigen >= zeige.length) ol.appendChild(zeile(liste[eigen], eigen));
    if (!liste.length) ol.appendChild(h("li", { class: "leer-text", text: t("keineSpieler") }));
    function zeile(s, i) {
      // gleicher Platz bei gleichen Punkten und gleich vielen richtigen Antworten (1, 2, 2, 4)
      return h("li", { class: (s.id === meineId ? "ich" : "") + (s.online ? "" : " offline"), value: String(s.platz || i + 1) },
        h("span", { class: "rang-name", text: s.name }), h("span", { class: "rang-punkte", text: s.punkte }));
    }
  }

  $("verlassen").addEventListener("click", function () {
    if (!confirm(t("verlassenFrage"))) return;
    if (verb) verb.sende({ t: "tschuess" });
    SQ.ss.del(tokenKey());
    setTimeout(function () { zurueckZumFormular(""); }, 200);
  });

  // Ton-Schalter
  function tonKnopf() { var b = $("tonKnopf"); b.textContent = SQ.tonAn() ? "🔊" : "🔇"; b.classList.toggle("aktiv", SQ.tonAn()); }
  $("tonKnopf").addEventListener("click", function () { SQ.setzeTon(!SQ.tonAn()); tonKnopf(); });
  tonKnopf();
  SQ.beiSprache(function () { if (!$("spiel").hidden) render(); });

  // Neu geladen? Dann mit gespeichertem Token direkt wieder rein (Name und Punkte bleiben)
  if (code && gemerkt && gemerkt.token && gemerkt.name) {
    name = gemerkt.name; token = gemerkt.token;
    starte();
  }
})();
