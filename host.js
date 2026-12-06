/* Schoko-Quiz – Raum leiten (Host). Der Browser des Hosts ist die Instanz, die alles entscheidet:
   er nimmt Buzzer in Ankunftsreihenfolge an, vergibt Punkte und schickt allen den aktuellen Stand. */
(function () {
  "use strict";
  var SQ = window.SQ, h = SQ.h, t = SQ.t;
  var SS_KEY = "sq-host-raum";
  var R = null;            // Raum-Zustand (wird in sessionStorage gesichert, damit ein Neuladen nichts kaputt macht)
  var peer = null, peerWarOffen = false, geschlossen = false;
  var anzeigen = [];       // Verbindungen der Stream-Anzeigen
  var taktTimer = null, mcTimer = null, uhrTimer = null, sendenGeplant = false, zuletztQrFuer = "";
  var timerWahl = [10, 15, 20, 30].indexOf(Number(SQ.ls.get("sq-timer", "15"))) >= 0 ? Number(SQ.ls.get("sq-timer", "15")) : 15;

  SQ.host = { starte: starte, raum: function () { return R; } };

  // ---------- Raum anlegen / fortsetzen ----------
  function neuerRaum(q) {
    return {
      code: "", quizId: q.id, quiz: q, einst: JSON.parse(JSON.stringify(q.einstellungen)),
      phase: "lobby", index: -1, spieler: {}, gebannt: {}, gesperrtRaum: false,
      buzzerFrei: false, runde: 0, buzzes: [], gesperrt: {}, urteil: null,
      mcWahl: {}, mcEnde: null, aufgeloest: false,
      eingaben: {}, eingabeMark: {}, eingabeZu: false, eingabeRichtig: null,  // „Antwort eintippen“
      zeitUm: false, timerDauer: null,                                          // Timer (vom Host gestartet; Ende = mcEnde)
      abzug: 0,                                                                 // Abzug bei falscher Auswahl/Eingabe (Board, beim Auflösen)
      gespielt: {}, waehler: null                                              // Quiz-Board: gespielte Kacheln { nr: { namen } }
    };
  }
  function starte(quizId) {
    if (R && !confirm(t("raumErsetzen"))) return;
    if (R) schliesse(true);
    SQ.ladeQuiz(quizId).then(function (q) {
      q = SQ.saeubereQuiz(q);
      if (!q || !q.fragen.length) { alert(t("keineFragen")); return; }
      R = neuerRaum(q);
      SQ.tonWecken();
      verbinde(null, 0);
    });
  }
  function fortsetzen() {
    var g = SQ.json(SQ.ss.get(SS_KEY, ""), null);
    if (!g || !g.code || !g.quizId) return;
    SQ.ladeQuiz(g.quizId).then(function (q) {
      q = SQ.saeubereQuiz(q);
      if (!q || !q.fragen.length) { SQ.ss.del(SS_KEY); return; }
      R = neuerRaum(q);
      ["code", "einst", "phase", "index", "spieler", "gebannt", "gesperrtRaum", "buzzerFrei", "runde", "buzzes", "gesperrt", "urteil", "mcWahl", "mcEnde", "aufgeloest", "eingaben", "eingabeMark", "eingabeZu", "eingabeRichtig", "abzug", "zeitUm", "timerDauer", "gespielt", "waehler"].forEach(function (k) { if (g[k] !== undefined) R[k] = g[k]; });
      if (R.index >= q.fragen.length) { R.index = q.fragen.length - 1; }
      Object.keys(R.spieler).forEach(function (id) { R.spieler[id].online = false; R.spieler[id].conn = null; R.spieler[id].ping = null; });
      R.buzzes = []; // Zeitstempel aus dem alten Tab sind nicht vergleichbar
      R.runde++;
      verbinde(R.code, 0);
      if (R.mcEnde && !R.aufgeloest) planeMcEnde();
    });
  }
  function speichere() {
    if (!R) return;
    var kopie = {};
    Object.keys(R).forEach(function (k) { if (k !== "quiz") kopie[k] = R[k]; });
    kopie.spieler = {};
    Object.keys(R.spieler).forEach(function (id) { var s = R.spieler[id]; kopie.spieler[id] = { id: s.id, token: s.token, name: s.name, punkte: s.punkte, richtige: s.richtige || 0, beitritt: s.beitritt }; });
    SQ.ss.set(SS_KEY, JSON.stringify(kopie));
  }
  function neuerCode() { return SQ.zufall(5, SQ.CODE_ALPHABET); }

  // ---------- Verbindung zum Vermittler ----------
  function status(text, art) {
    var el = SQ.$("raumStatus");
    el.hidden = !text; el.textContent = text || ""; el.className = "meldung " + (art || "info");
  }
  function verbinde(festerCode, versuch) {
    geschlossen = false;
    zeigeRaumTab();
    if (!SQ.peerDa()) { status(t("errPeerFehlt"), "fehler"); return; }
    R.code = festerCode || neuerCode();
    render();
    status(t("verbindeVermittler"), "info");
    peerWarOffen = false;
    var p = peer = new Peer(SQ.hostPeerId(R.code), SQ.peerOptionen());
    p.on("open", function () {
      if (p !== peer) return;
      peerWarOffen = true; status(null); speichere(); render(); starteTakt();
    });
    p.on("connection", neueVerbindung);
    p.on("disconnected", function () {
      if (p !== peer || geschlossen) return;
      status(t("vermittlerWeg"), "warn");
      setTimeout(function () { if (p === peer && !p.destroyed && p.disconnected) { try { p.reconnect(); } catch (e) { } } }, 2000);
    });
    p.on("error", function (err) {
      if (p !== peer || geschlossen) return;
      var typ = err && err.type;
      if (typ === "unavailable-id") {
        p.destroy();
        if (festerCode) {
          if (versuch < 15) { status(t("raumIdNochBelegt"), "warn"); setTimeout(function () { if (R && !geschlossen) verbinde(festerCode, versuch + 1); }, 2000); }
          else status(t("errIdBelegt"), "fehler");
        } else verbinde(null, 0);
        return;
      }
      if (typ === "peer-unavailable") return;
      if (/^(network|server-error|socket-error|socket-closed|disconnected)$/.test(typ)) {
        status(SQ.fehlerText(err) + " " + t("versucheErneut"), "fehler");
        setTimeout(function () {
          if (p !== peer || geschlossen) return;
          if (peerWarOffen && !p.destroyed) { try { p.reconnect(); } catch (e) { } }
          else { try { p.destroy(); } catch (e) { } verbinde(R.code, 0); }
        }, 3000);
        return;
      }
      status(SQ.fehlerText(err), "fehler");
    });
  }
  function starteTakt() {
    clearInterval(taktTimer);
    var n = 0;
    taktTimer = setInterval(function () {
      if (!R) return;
      n++;
      var jetzt = Date.now();
      if (n % 2 === 0) {
        alleVerbindungen().forEach(function (c) { sende(c, { t: "ping", h: performance.now(), p: c._ping === undefined ? null : c._ping }); });
        Object.keys(R.spieler).forEach(function (id) {
          var s = R.spieler[id];
          if (s.conn && jetzt - (s.conn._zuletzt || 0) > 9000) { try { s.conn.close(); } catch (e) { } verbindungWeg(s.conn); }
        });
      }
      if (R.mcEnde && !R.aufgeloest && jetzt >= R.mcEnde) zeitUm();
    }, 1000);
  }
  function alleVerbindungen() {
    var l = anzeigen.slice();
    Object.keys(R.spieler).forEach(function (id) { if (R.spieler[id].conn) l.push(R.spieler[id].conn); });
    return l;
  }
  function sende(conn, msg) { try { if (conn && conn.open) conn.send(msg); } catch (e) { } }

  function neueVerbindung(conn) {
    conn._zuletzt = Date.now();
    conn.on("data", function (d) { empfange(conn, d); });
    conn.on("close", function () { verbindungWeg(conn); });
    conn.on("error", function () { verbindungWeg(conn); });
    setTimeout(function () { if (!conn._rolle) { try { conn.close(); } catch (e) { } } }, 20000);
  }
  function verbindungWeg(conn) {
    if (conn._weg) return;
    conn._weg = true;
    var i = anzeigen.indexOf(conn); if (i >= 0) anzeigen.splice(i, 1);
    if (R && conn._sid && R.spieler[conn._sid] && R.spieler[conn._sid].conn === conn) {
      R.spieler[conn._sid].conn = null; R.spieler[conn._sid].online = false; aendere();
    } else render();
  }

  function eindeutigerName(name, ausser) {
    var vergeben = {};
    Object.keys(R.spieler).forEach(function (id) { if (id !== ausser) vergeben[R.spieler[id].name.toLowerCase()] = true; });
    if (!vergeben[name.toLowerCase()]) return name;
    for (var n = 2; n < 100; n++) { var v = name.slice(0, 17) + " " + n; if (!vergeben[v.toLowerCase()]) return v; }
    return name.slice(0, 14) + " " + SQ.zufall(4);
  }

  function empfange(conn, d) {
    if (!R || !d || typeof d !== "object") return;
    conn._zuletzt = Date.now();
    var sp = conn._sid ? R.spieler[conn._sid] : null;
    if (sp && sp.conn !== conn) sp = null;
    switch (d.t) {
      case "hallo":
        if (d.rolle === "anzeige") {
          conn._rolle = "anzeige";
          if (anzeigen.indexOf(conn) < 0) anzeigen.push(conn);
          sende(conn, { t: "willkommen", rolle: "anzeige" });
          sende(conn, zustandFuer(conn));
          render();
          return;
        }
        var token = String(d.token || "").slice(0, 40);
        if (token && R.gebannt[token]) { sende(conn, { t: "abgelehnt", grund: "gekickt" }); setTimeout(function () { try { conn.close(); } catch (e) { } }, 500); return; }
        var s = null;
        Object.keys(R.spieler).forEach(function (id) { if (token && R.spieler[id].token === token) s = R.spieler[id]; });
        if (!s) {
          if (R.gesperrtRaum) { sende(conn, { t: "abgelehnt", grund: "gesperrt" }); setTimeout(function () { try { conn.close(); } catch (e) { } }, 500); return; }
          var name = SQ.normName(d.name);
          if (!name) { sende(conn, { t: "abgelehnt", grund: "name" }); return; }
          s = { id: SQ.zufall(6), token: SQ.zufall(24), name: eindeutigerName(name), punkte: 0, richtige: 0, ping: null, beitritt: Date.now() };
          R.spieler[s.id] = s;
        } else if (s.conn && s.conn !== conn) {
          var alt = s.conn; alt._weg = true; sende(alt, { t: "ersetzt" }); setTimeout(function () { try { alt.close(); } catch (e) { } }, 300);
        }
        s.conn = conn; s.online = true; conn._rolle = "spieler"; conn._sid = s.id;
        sende(conn, { t: "willkommen", rolle: "spieler", id: s.id, token: s.token, name: s.name });
        aendere();
        return;
      case "pong":
        if (typeof d.h === "number") {
          var rtt = Math.max(0, Math.round(performance.now() - d.h));
          if (sp) { sp.ping = rtt; planeRender(); }
          conn._ping = rtt;
        }
        return;
      case "buzz": if (sp) buzz(sp, d); return;
      case "antwort": if (sp) mcAntwort(sp, d); return;
      case "eingabe": if (sp) eingabeAntwort(sp, d); return;
      case "tschuess":
        if (sp) { delete R.spieler[sp.id]; delete R.eingaben[sp.id]; delete R.eingabeMark[sp.id]; R.buzzes = R.buzzes.filter(function (b) { return b.id !== sp.id; }); conn._weg = true; aendere(); }
        return;
    }
  }

  // ---------- Spielablauf ----------
  function frage() { return R && R.phase === "frage" && R.index >= 0 ? R.quiz.fragen[R.index] : null; }
  function punkteFuer(f) { return f && f.punkte !== null && f.punkte !== undefined ? Number(f.punkte) : Number(R.einst.plus) || 0; }

  function buzz(sp, d) {
    var f = frage();
    if (R.phase !== "frage" || !f || f.typ !== "buzzer" || R.aufgeloest) return;
    if (d.nr !== R.index || d.runde !== R.runde) return;
    if (!R.buzzerFrei || R.gesperrt[sp.id]) return;
    if (R.buzzes.some(function (b) { return b.id === sp.id; })) return;
    R.buzzes.push({ id: sp.id, t: performance.now(), ping: sp.ping });
    if (R.buzzes.length === 1) { R.urteil = null; SQ.ton.buzz(); }
    aendere();
  }
  function richtig() {
    var f = frage();
    if (!f || f.typ !== "buzzer" || !R.buzzes.length || R.aufgeloest || (R.urteil && R.urteil.richtig)) return;
    var sp = R.spieler[R.buzzes[0].id]; if (!sp) return;
    sp.punkte = runde2(sp.punkte + punkteFuer(f));
    sp.richtige = (sp.richtige || 0) + 1;
    R.urteil = { id: sp.id, name: sp.name, richtig: true, punkte: punkteFuer(f) };
    R.buzzerFrei = false; R.buzzes = []; R.runde++; // Reihe leeren
    SQ.ton.richtig();
    if (R.einst.autoAufloesen) R.aufgeloest = true;
    aendere();
  }
  function falsch() {
    var f = frage();
    if (!f || f.typ !== "buzzer" || !R.buzzes.length || R.aufgeloest || (R.urteil && R.urteil.richtig)) return;
    var sp = R.spieler[R.buzzes[0].id]; if (!sp) return;
    var minus = boardAn() && R.einst.boardAbzug ? Math.abs(punkteFuer(f)) : Math.abs(Number(R.einst.minus) || 0);
    sp.punkte = runde2(sp.punkte - minus);
    R.urteil = { id: sp.id, name: sp.name, richtig: false, punkte: -minus };
    if (R.einst.sperreFalsche) R.gesperrt[sp.id] = true;
    // Reihe: Wer schon gebuzzert hat, kommt in Ankunftsreihenfolge dran (Gesperrte, Gekickte, Getrennte werden übersprungen).
    // Erst wenn niemand mehr wartet, ist der Buzzer wieder für alle Nicht-Gesperrten frei.
    var rest = R.einst.reiheNachFalsch === true ? R.buzzes.slice(1).filter(function (b) {
      var s = R.spieler[b.id]; return s && s.online && !R.gesperrt[b.id];
    }) : [];
    if (rest.length) {
      R.urteil.weiter = R.spieler[rest[0].id].name;
      R.buzzes = rest; // Runde bleibt gleich: Buzzer, die gerade unterwegs sind, reihen sich hinten ein
    } else {
      R.buzzes = []; R.runde++;
    }
    R.buzzerFrei = !R.zeitUm; // nach Zeitablauf bleibt der Buzzer zu
    SQ.ton.falsch();
    aendere();
  }
  function buzzerZuruecksetzen() {
    if (!frage() || frage().typ !== "buzzer") return;
    R.buzzes = []; R.gesperrt = {}; R.urteil = null; R.runde++; R.buzzerFrei = !R.aufgeloest;
    if (R.buzzerFrei) R.zeitUm = false;
    aendere();
  }
  function buzzerUmschalten() {
    if (!frage() || frage().typ !== "buzzer" || R.aufgeloest) return;
    R.buzzerFrei = !R.buzzerFrei; R.runde++;
    if (R.buzzerFrei) { R.buzzes = []; R.zeitUm = false; }
    aendere();
  }
  function mcAntwort(sp, d) {
    var f = frage();
    if (R.phase !== "frage" || !f || f.typ !== "mc" || R.aufgeloest || R.zeitUm || d.nr !== R.index) return;
    if (R.mcEnde && Date.now() > R.mcEnde + 500) return;
    // Wie bei „Antwort eintippen“: die abgegebene Auswahl darf bis zum Ende der Zeit / zum Auflösen geändert werden
    var w = parseInt(d.wahl, 10);
    if (!(w >= 0 && w < f.optionen.length)) return;
    R.mcWahl[sp.id] = w;
    aendere();
  }
  function aufloesen() {
    var f = frage();
    if (!f || R.phase !== "frage" || R.aufgeloest) return;
    if (f.typ === "mc") {
      var pk = punkteFuer(f);
      Object.keys(R.mcWahl).forEach(function (id) {
        var s = R.spieler[id]; if (!s) return;
        if (R.mcWahl[id] === f.richtig) { s.punkte = runde2(s.punkte + pk); s.richtige = (s.richtige || 0) + 1; }
        else if (abzugAlle()) { s.punkte = runde2(s.punkte - Math.abs(pk)); R.abzug = Math.abs(pk); }
      });
      R.mcEnde = null; clearTimeout(mcTimer);
    }
    if (f.typ === "eingabe") {
      // Bestätigen: alle als richtig markierten Antworten bekommen die Punkte
      var pe = punkteFuer(f);
      R.eingabeRichtig = Object.keys(R.eingaben).filter(function (id) { return R.spieler[id] && eingabeIstRichtig(id); });
      R.eingabeRichtig.forEach(function (id) { var s = R.spieler[id]; s.punkte = runde2(s.punkte + pe); s.richtige = (s.richtige || 0) + 1; });
      if (abzugAlle()) Object.keys(R.eingaben).forEach(function (id) {
        var s = R.spieler[id]; if (!s || R.eingabeRichtig.indexOf(id) >= 0) return;
        s.punkte = runde2(s.punkte - Math.abs(pe)); R.abzug = Math.abs(pe);
      });
      R.eingabeZu = true; R.mcEnde = null; clearTimeout(mcTimer);
    }
    R.aufgeloest = true; R.buzzerFrei = false; R.mcEnde = null; clearTimeout(mcTimer);
    aendere();
  }
  // Board: Abzug = Kachelwert auch für falsche Auswahl-/Eintipp-Antworten (wer nichts abgibt, verliert nichts)
  function abzugAlle() { return boardAn() && !!R.einst.boardAbzug && !!R.einst.boardAbzugAlle; }
  // Timer abgelaufen: Auswahl/Eingaben schließen (nicht abgegebene Auswahl zählt nicht), Buzzer sperren.
  // Der Host wertet und löst danach wie gewohnt auf.
  function zeitUm() {
    var f = frage();
    if (!f || R.aufgeloest) return;
    R.mcEnde = null; clearTimeout(mcTimer); R.zeitUm = true;
    if (f.typ === "eingabe") R.eingabeZu = true;
    if (f.typ === "buzzer") R.buzzerFrei = false;
    SQ.ton.zeitUm();
    aendere();
  }
  // Timer vom Host (10–30 s); stoppen = abbrechen und „Zeit abgelaufen“ zurücknehmen
  function timerStart(sek) {
    var f = frage();
    sek = Math.max(1, Math.min(600, parseInt(sek, 10) || 0));
    if (!f || R.phase !== "frage" || R.aufgeloest || !sek) return;
    if (f.typ === "eingabe" && R.eingabeZu && !R.zeitUm) return; // vom Host geschlossen
    if (f.typ === "eingabe") R.eingabeZu = false;
    R.mcEnde = Date.now() + sek * 1000; R.timerDauer = sek; R.zeitUm = false;
    timerWahl = sek; SQ.ls.set("sq-timer", String(sek));
    planeMcEnde();
    aendere();
  }
  function timerStopp() {
    if (!R || (!R.mcEnde && !R.zeitUm)) return;
    var f = frage();
    if (R.zeitUm && f && f.typ === "eingabe" && !R.aufgeloest) R.eingabeZu = false;
    R.mcEnde = null; R.zeitUm = false; R.timerDauer = null; clearTimeout(mcTimer);
    aendere();
  }
  function planeMcEnde() {
    clearTimeout(mcTimer);
    if (R.mcEnde) mcTimer = setTimeout(function () { if (R && R.mcEnde && !R.aufgeloest && Date.now() >= R.mcEnde - 30) zeitUm(); }, Math.max(0, R.mcEnde - Date.now()));
  }

  // ---------- Antwort eintippen ----------
  function eingabeAntwort(sp, d) {
    var f = frage();
    if (R.phase !== "frage" || !f || f.typ !== "eingabe" || R.aufgeloest || R.eingabeZu || d.nr !== R.index) return;
    if (R.mcEnde && Date.now() > R.mcEnde + 500) return;
    var text = String(d.text === undefined || d.text === null ? "" : d.text).replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 200);
    if (text) R.eingaben[sp.id] = text; else delete R.eingaben[sp.id];
    delete R.eingabeMark[sp.id]; // neue Antwort: Markierung des Hosts gilt nicht mehr
    aendere();
  }
  function eingabePasst(id) { var f = frage(); return !!(f && R.eingaben[id] && SQ.antwortPasst(R.eingaben[id], f.antwort)); }
  function eingabeIstRichtig(id) { return R.eingabeMark[id] !== undefined ? !!R.eingabeMark[id] : eingabePasst(id); }
  function eingabeMarkieren(id, richtig) {
    var f = frage();
    if (!f || f.typ !== "eingabe" || R.aufgeloest || !R.eingaben[id]) return;
    R.eingabeMark[id] = !!richtig;
    aendere();
  }
  function eingabeSchliessen() {
    var f = frage();
    if (!f || f.typ !== "eingabe" || R.aufgeloest || R.eingabeZu) return;
    R.eingabeZu = true; R.mcEnde = null; clearTimeout(mcTimer);
    aendere();
  }
  function geheZu(i) {
    if (!R) return;
    if (i < 0) return;
    if (i >= R.quiz.fragen.length) { beenden(); return; }
    var f = R.quiz.fragen[i];
    R.index = i; R.phase = "frage";
    R.buzzes = []; R.gesperrt = {}; R.urteil = null; R.mcWahl = {}; R.aufgeloest = false; R.runde++;
    R.eingaben = {}; R.eingabeMark = {}; R.eingabeZu = false; R.eingabeRichtig = null; R.abzug = 0;
    R.buzzerFrei = f.typ === "buzzer" && !!R.einst.autoFreigabe;
    // Zeitlimit aus der Frage nur, wenn das Quiz es so eingestellt hat; sonst startet der Host den Timer selbst
    var auto = R.einst.zeitAuto && f.typ !== "buzzer" && f.zeit ? f.zeit : null;
    R.mcEnde = auto ? Date.now() + auto * 1000 : null; R.timerDauer = auto; R.zeitUm = false;
    planeMcEnde();
    aendere();
  }
  function beenden() {
    R.phase = "ende"; R.buzzerFrei = false; R.mcEnde = null; clearTimeout(mcTimer);
    aendere();
  }

  // ---------- Quiz-Board ----------
  function boardAn() { return !!(R && R.einst.board); }
  function boardDaten() {
    var kats = [], map = {};
    R.quiz.fragen.forEach(function (f, i) {
      var name = String(f.kategorie || "").trim(), key = "k:" + name.toLowerCase();
      if (!map[key]) { map[key] = { name: name, kacheln: [] }; kats.push(map[key]); }
      var g = R.gespielt[i];
      map[key].kacheln.push({ nr: i, wert: punkteFuer(f), gespielt: !!g, namen: g ? g.namen : [] });
    });
    kats.forEach(function (k) { k.kacheln.sort(function (a, b) { return a.wert - b.wert || a.nr - b.nr; }); });
    return { kategorien: kats, waehler: R.einst.boardWaehler ? R.waehler : null };
  }
  function gewinnerNamen() {
    var f = frage(); if (!f) return [];
    var ids = [];
    if (f.typ === "buzzer") ids = R.urteil && R.urteil.richtig ? [R.urteil.id] : [];
    else if (f.typ === "mc") ids = R.aufgeloest ? Object.keys(R.mcWahl).filter(function (id) { return R.mcWahl[id] === f.richtig; }) : [];
    else ids = R.eingabeRichtig || [];
    return ids.map(function (id) { return R.spieler[id] ? R.spieler[id].name : null; }).filter(Boolean);
  }
  // Zurück zum Board; markieren = Kachel gilt als gespielt (sonst „abgebrochen“, Kachel bleibt offen)
  function zumBoard(markieren) {
    if (!R) return;
    if (R.phase === "frage" && markieren) {
      var namen = gewinnerNamen();
      R.gespielt[R.index] = { namen: namen };
      if (namen.length === 1) R.waehler = namen[0];
    }
    R.phase = "board"; R.buzzes = []; R.buzzerFrei = false; R.mcEnde = null; clearTimeout(mcTimer); R.runde++;
    if (R.quiz.fragen.every(function (f, i) { return R.gespielt[i]; })) { beenden(); return; }
    aendere();
  }
  function kachelKlick(c, kategorie) {
    if (!R || R.phase !== "board") return;
    if (R.gespielt[c.nr]) {
      if (!confirm(t("boardWiederOeffnen", kategorie, c.wert))) return;
      delete R.gespielt[c.nr];
      aendere();
      return;
    }
    geheZu(c.nr);
  }
  function weiterKnopf() {
    if (!R || R.phase === "ende") return;
    if (!boardAn()) { geheZu(R.phase === "lobby" ? 0 : R.index + 1); return; }
    if (R.phase === "lobby") zumBoard(false);
    else if (R.phase === "frage") zumBoard(true);
    else if (R.phase === "board") beenden();
  }
  function zurueckKnopf() {
    if (!R) return;
    if (!boardAn()) { geheZu(R.phase === "ende" ? R.index : R.index - 1); return; }
    if (R.phase === "frage") zumBoard(false);
    else if (R.phase === "ende") { R.phase = "board"; aendere(); }
  }
  function kick(id) {
    var sp = R.spieler[id]; if (!sp) return;
    if (!confirm(t("kickFrage", sp.name))) return;
    R.gebannt[sp.token] = true;
    if (sp.conn) { var c = sp.conn; c._weg = true; sende(c, { t: "gekickt" }); setTimeout(function () { try { c.close(); } catch (e) { } }, 400); }
    delete R.spieler[id]; delete R.mcWahl[id]; delete R.eingaben[id]; delete R.eingabeMark[id];
    R.buzzes = R.buzzes.filter(function (b) { return b.id !== id; });
    aendere();
  }
  function runde2(n) { return Math.round(n * 100) / 100; }
  // Rangliste: erst Punkte, dann Zahl richtig beantworteter Fragen; ist beides gleich, teilen sich die Spieler den
  // besseren Platz und der nächste wird übersprungen (1, 2, 2, 4). Setzt dabei s.platz.
  function rangliste() {
    var l = Object.keys(R.spieler).map(function (id) { return R.spieler[id]; })
      .sort(function (a, b) { return b.punkte - a.punkte || (b.richtige || 0) - (a.richtige || 0) || (a.beitritt || 0) - (b.beitritt || 0); });
    l.forEach(function (s, i) {
      var v = l[i - 1];
      s.platz = v && v.punkte === s.punkte && (v.richtige || 0) === (s.richtige || 0) ? v.platz : i + 1;
    });
    return l;
  }

  // ---------- Stand an alle schicken ----------
  function aendere() { speichere(); planeSenden(); planeRender(); }
  function planeSenden() {
    if (sendenGeplant) return;
    sendenGeplant = true;
    Promise.resolve().then(function () { sendenGeplant = false; if (R) alleVerbindungen().forEach(function (c) { sende(c, zustandFuer(c)); }); });
  }
  function joinUrl() { return SQ.seitenUrl("spielen.html", { raum: R.code }); }
  function oeffentlicheFrage(f) {
    if (!f) return null;
    return { nr: R.index, typ: f.typ, text: f.text, bild: SQ.sichereBildUrl(f.bild), optionen: f.typ === "mc" ? f.optionen.slice() : [], punkte: punkteFuer(f), zeit: f.zeit || null,
      kategorie: boardAn() ? (f.kategorie || t("boardOhneKategorie")) : null };
  }
  function zustandFuer(conn) {
    var f = frage(), erster = R.buzzes[0];
    var z = {
      t: "zustand", raum: R.code, titel: R.quiz.titel, phase: R.phase, nr: R.index, gesamt: R.quiz.fragen.length, joinUrl: joinUrl(),
      buzzerFrei: R.buzzerFrei, buzzerOffen: R.buzzerFrei && !R.buzzes.length, runde: R.runde,
      buzzes: R.buzzes.map(function (b) { var s = R.spieler[b.id]; return { id: b.id, name: s ? s.name : "?", ms: Math.round(b.t - erster.t) }; }),
      gesperrt: Object.keys(R.gesperrt), urteil: R.urteil, aufgeloest: R.aufgeloest,
      loesung: null, mc: null,
      spieler: rangliste().map(function (s) { return { id: s.id, name: s.name, punkte: s.punkte, richtige: s.richtige || 0, platz: s.platz, online: !!s.online }; })
    };
    if (f && R.aufgeloest) {
      z.loesung = { antwort: f.antwort, richtig: f.typ === "mc" ? f.richtig : null, verteilung: f.typ === "mc" ? verteilung(f) : null, abzug: R.abzug || 0 };
      if (f.typ === "eingabe") z.loesung.richtigeNamen = (R.eingabeRichtig || []).map(function (id) { return R.spieler[id] ? R.spieler[id].name : null; }).filter(Boolean);
    }
    z.timer = f && R.mcEnde && !R.aufgeloest ? { restMs: Math.max(0, R.mcEnde - Date.now()), dauer: R.timerDauer } : null;
    z.zeitUm = !!(f && R.zeitUm && !R.aufgeloest);
    if (f && f.typ === "mc") z.mc = { abgegeben: Object.keys(R.mcWahl).length, restMs: R.mcEnde ? Math.max(0, R.mcEnde - Date.now()) : null };
    if (f && f.typ === "eingabe") { z.mc = { abgegeben: Object.keys(R.eingaben).length, restMs: R.mcEnde ? Math.max(0, R.mcEnde - Date.now()) : null }; z.eingabeZu = !!R.eingabeZu; }
    if (boardAn()) z.board = boardDaten();
    var fk = R.phase + ":" + R.index;
    if (conn._frageKey !== fk) { z.frage = R.phase === "frage" ? oeffentlicheFrage(f) : null; conn._frageKey = fk; }
    if (conn._rolle === "spieler" && conn._sid && R.spieler[conn._sid]) {
      var s = R.spieler[conn._sid];
      z.du = { id: s.id, name: s.name, punkte: s.punkte, gesperrt: !!R.gesperrt[s.id], wahl: R.mcWahl[s.id] === undefined ? null : R.mcWahl[s.id],
        eingabe: R.eingaben[s.id] || null, eingabeRichtig: R.aufgeloest && R.eingabeRichtig ? R.eingabeRichtig.indexOf(s.id) >= 0 : null };
    }
    return z;
  }
  function verteilung(f) {
    var v = f.optionen.map(function () { return 0; });
    Object.keys(R.mcWahl).forEach(function (id) { var w = R.mcWahl[id]; if (v[w] !== undefined) v[w]++; });
    return v;
  }

  // ---------- Raum schließen ----------
  function schliesse(still) {
    if (!R) return;
    geschlossen = true;
    alleVerbindungen().forEach(function (c) { sende(c, { t: "ende", grund: "geschlossen" }); });
    var p = peer; peer = null;
    setTimeout(function () { try { p && p.destroy(); } catch (e) { } }, 400);
    clearInterval(taktTimer); clearTimeout(mcTimer);
    anzeigen = []; R = null; zuletztQrFuer = "";
    SQ.ss.del(SS_KEY);
    SQ.$("tabRaumKnopf").hidden = true;
    if (!still) SQ.zeigeTab("quizze");
  }
  window.addEventListener("beforeunload", function (e) {
    if (!R || geschlossen) return;
    alleVerbindungen().forEach(function (c) { sende(c, { t: "hostWeg" }); });
    e.preventDefault(); e.returnValue = "";
  });

  // ---------- Oberfläche ----------
  function zeigeRaumTab() {
    SQ.$("tabRaumKnopf").hidden = false;
    SQ.zeigeTab("raum");
  }
  var renderGeplant = false;
  function planeRender() {
    if (renderGeplant) return;
    renderGeplant = true;
    requestAnimationFrame(function () { renderGeplant = false; render(); });
    setTimeout(function () { if (renderGeplant) { renderGeplant = false; render(); } }, 200); // Hintergrund-Tab: rAF pausiert
  }

  function render() {
    if (!R) return;
    SQ.$("tabRaumCode").textContent = R.code;
    SQ.$("raumCode").textContent = R.code || "–";
    var ju = joinUrl();
    SQ.$("joinLink").value = ju;
    var al = SQ.seitenUrl("anzeige.html", { raum: R.code, transparent: SQ.$("anzeigeTransparent").checked ? "1" : "" });
    SQ.$("anzeigeLink").value = al; SQ.$("anzeigeOeffnen").href = al;
    SQ.$("dateiHinweis").hidden = location.protocol !== "file:";
    if (zuletztQrFuer !== ju) {
      zuletztQrFuer = ju;
      var svg = SQ.qrSvg(ju), qr = SQ.leere(SQ.$("raumQr"));
      if (svg) { qr.innerHTML = svg; qr.firstChild.setAttribute("role", "img"); qr.firstChild.setAttribute("aria-label", t("qrAlt")); }
    }
    // Einstellungen
    setzeWertWennNichtFokus("einstPlus", R.einst.plus);
    setzeWertWennNichtFokus("einstMinus", R.einst.minus);
    // Board: Punkte kommen von der Kachel; die Zahlenfelder nur zeigen, wo sie noch gelten
    var board = boardAn(), alleMitWert = R.quiz.fragen.every(function (f) { return f.punkte !== null && f.punkte !== undefined; });
    SQ.$("einstPlus").hidden = board && alleMitWert;
    SQ.$("einstPlusBoard").hidden = !board;
    SQ.$("einstPlusBoard").textContent = alleMitWert ? t("einstPlusBoard") : t("einstPlusBoardRest");
    SQ.$("einstMinus").hidden = board && !!R.einst.boardAbzug;
    SQ.$("einstMinusBoard").hidden = !(board && R.einst.boardAbzug);
    SQ.$("raumBoardEinst").hidden = !board;
    SQ.$("raumBoardAbzug").checked = !!R.einst.boardAbzug;
    SQ.$("raumBoardAbzugAlle").checked = !!R.einst.boardAbzugAlle;
    SQ.$("raumBoardAbzugAlle").disabled = !R.einst.boardAbzug;
    SQ.$("raumBoardWaehler").checked = !!R.einst.boardWaehler;
    SQ.$("einstSperre").checked = !!R.einst.sperreFalsche;
    SQ.$("einstReihe").checked = R.einst.reiheNachFalsch === true;
    SQ.$("einstFreigabe").checked = !!R.einst.autoFreigabe;
    SQ.$("einstAuto").checked = !!R.einst.autoAufloesen;
    SQ.$("raumGesperrt").checked = !!R.gesperrtRaum;
    SQ.$("hostTon").checked = SQ.tonAn();

    renderFrage(); renderBuzzer(); renderSteuerung(); renderPunkte();
  }
  function setzeWertWennNichtFokus(id, v) { var el = SQ.$(id); if (document.activeElement !== el) el.value = v; }

  function renderFrage() {
    var f = frage(), box = SQ.leere(SQ.$("frageInhalt")), typ = SQ.$("frageTyp");
    typ.textContent = ""; typ.className = "abzeichen";
    if (R.phase === "lobby") {
      SQ.$("frageTitel").textContent = t("lobbyTitel");
      var on = rangliste().filter(function (s) { return s.online; }).length;
      box.appendChild(h("p", { class: "gross-text", text: t("lobbyText", R.quiz.titel, R.quiz.fragen.length) }));
      box.appendChild(h("p", { class: "klein", text: t("lobbyWarte", on) }));
      return;
    }
    if (R.phase === "ende") {
      SQ.$("frageTitel").textContent = t("endeTitel");
      box.appendChild(podium(rangliste()));
      return;
    }
    if (R.phase === "board") {
      SQ.$("frageTitel").textContent = t("boardTitel");
      var b = boardDaten();
      box.appendChild(h("p", { class: "klein", text: t("boardHostText") }));
      if (b.waehler) box.appendChild(h("p", { class: "board-hinweis", text: "👉 " + t("boardWaehlt", b.waehler) }));
      box.appendChild(SQ.boardGitter(b, kachelKlick));
      return;
    }
    SQ.$("frageTitel").textContent = boardAn() ? t("boardFrageKopf", f.kategorie || t("boardOhneKategorie"), punkteFuer(f)) : t("frageVon", R.index + 1, R.quiz.fragen.length);
    typ.textContent = (f.typ === "mc" ? t("typMc") : f.typ === "eingabe" ? t("typEingabe") : t("typBuzzer")) + " · " + t("punkteKurz", punkteFuer(f));
    typ.classList.add(f.typ === "mc" ? "mc" : f.typ === "eingabe" ? "typ-eingabe" : "typ-buzzer");
    box.appendChild(h("p", { class: "frage-text", text: f.text || "–" }));
    if (f.bild) box.appendChild(h("img", { class: "frage-bild", src: f.bild, alt: "" }));
    if (f.typ === "mc") {
      var v = verteilung(f), ges = Object.keys(R.mcWahl).length;
      var ol = h("ol", { class: "mc-host" });
      f.optionen.forEach(function (o, i) {
        ol.appendChild(h("li", { class: "mc-host-opt" + (i === f.richtig ? " richtig" : "") },
          h("span", { class: "option-buchstabe b" + i, text: "ABCDEF"[i] }),
          h("span", { class: "mc-host-text", text: o }),
          i === f.richtig ? h("span", { class: "haken-icon", title: t("richtigeAntwort"), text: "✔" }) : null,
          R.aufgeloest ? h("span", { class: "mc-zahl", text: v[i] + (ges ? " (" + Math.round(v[i] / ges * 100) + " %)" : "") }) : null
        ));
      });
      box.appendChild(ol);
    } else {
      box.appendChild(h("div", { class: "antwort-box" + (SQ.ls.get("sq-verdecken", "0") === "1" ? " verdeckt" : ""), tabindex: "0" },
        h("span", { class: "klein", text: t("antwortNurDu") + " " }), h("strong", { text: f.antwort || "–" })));
      box.appendChild(h("label", { class: "haken klein" }, h("input", { type: "checkbox", checked: SQ.ls.get("sq-verdecken", "0") === "1", onchange: function () { SQ.ls.set("sq-verdecken", this.checked ? "1" : "0"); render(); } }), " ", t("antwortVerdecken")));
    }
    if (R.aufgeloest) box.appendChild(h("p", { class: "aufgeloest-hinweis", text: t("aufgeloestHost") }));
  }
  function podium(liste) {
    var ol = h("ol", { class: "podium" });
    liste.slice(0, 10).forEach(function (s) { ol.appendChild(h("li", { class: "platz" + s.platz }, h("span", { class: "platz-nr", text: s.platz + "." }), h("span", { class: "platz-name", text: s.name }), h("span", { class: "platz-punkte", text: t("punkteKurz", s.punkte) }))); });
    if (!liste.length) ol.appendChild(h("li", { text: t("keineSpieler") }));
    return ol;
  }

  function renderBuzzer() {
    var f = frage(), karte = SQ.$("buzzerKarte"), box = SQ.leere(SQ.$("buzzerInhalt")), st = SQ.$("buzzerStatus");
    karte.hidden = !f || R.phase !== "frage";
    if (karte.hidden) return;
    st.className = "abzeichen";
    if (f.typ === "mc") {
      karte.querySelector("h2").textContent = t("mcTitel");
      var on = rangliste().filter(function (s) { return s.online; }).length, ab = Object.keys(R.mcWahl).length;
      st.textContent = R.aufgeloest ? t("aufgeloest") : (R.zeitUm ? t("zeitAbgelaufen") + " · " : "") + t("abgegeben", ab, on);
      if (!R.aufgeloest && on && ab >= on) st.classList.add("gut");
      if (R.mcEnde && !R.aufgeloest) box.appendChild(h("div", { class: "uhr", id: "hostUhr", text: restText() }));
      box.appendChild(h("p", { class: "klein", text: R.aufgeloest ? t("mcAufgeloestText") : t("mcLaeuftText") }));
      var liste = h("ul", { class: "antwort-liste" });
      rangliste().forEach(function (s) {
        var w = R.mcWahl[s.id];
        liste.appendChild(h("li", { class: w === undefined ? "offen" : "" },
          h("span", { text: s.name }),
          h("span", { class: "klein", text: w === undefined ? "…" : (R.aufgeloest ? "ABCDEF"[w] + (w === f.richtig ? " ✔" : " ✘") : "✓") })));
      });
      box.appendChild(liste);
      return;
    }
    if (f.typ === "eingabe") { renderEingabe(f, box, st); return; }
    karte.querySelector("h2").textContent = t("buzzerTitel");
    var erster = R.buzzes[0];
    if (R.aufgeloest) { st.textContent = t("aufgeloest"); }
    else if (erster) { st.textContent = t("buzzerGedrueckt"); st.classList.add("warn"); }
    else if (R.buzzerFrei) { st.textContent = t("buzzerOffen"); st.classList.add("gut"); }
    else if (R.zeitUm) { st.textContent = t("zeitAbgelaufen"); st.classList.add("warn"); }
    else { st.textContent = t("buzzerZu"); }

    if (R.urteil) {
      box.appendChild(h("div", { class: "urteil " + (R.urteil.richtig ? "gut" : "schlecht") },
        R.urteil.richtig ? t("urteilRichtig", R.urteil.name, R.urteil.punkte)
          : (R.urteil.weiter && erster ? t("urteilFalschWeiter", R.urteil.name, R.urteil.punkte, R.urteil.weiter) : t("urteilFalsch", R.urteil.name, R.urteil.punkte))));
    }
    if (erster) {
      var s0 = R.spieler[erster.id];
      box.appendChild(h("div", { class: "buzz-erster" },
        h("div", { class: "klein", text: R.urteil && R.urteil.weiter ? t("jetztDran") : t("istDran") }),
        h("div", { class: "buzz-name", text: s0 ? s0.name : "?" }),
        h("div", { class: "klein", text: pingText(s0) })));
      if (!(R.urteil && R.urteil.richtig) && !R.aufgeloest) {
        box.appendChild(h("div", { class: "knopf-reihe urteil-knoepfe" },
          h("button", { class: "knopf gross-knopf gut-knopf", type: "button", text: t("btnRichtig"), onclick: richtig }),
          h("button", { class: "knopf gross-knopf schlecht-knopf", type: "button", text: t("btnFalsch"), onclick: falsch })));
      }
      if (R.buzzes.length > 1) {
        var ol = h("ol", { class: "buzz-folge", start: "2" });
        R.buzzes.slice(1).forEach(function (b) {
          var s = R.spieler[b.id];
          ol.appendChild(h("li", null, h("span", { text: s ? s.name : "?" }), h("span", { class: "ms", text: "+" + Math.round(b.t - erster.t) + " ms" }), h("span", { class: "klein", text: pingText(s) })));
        });
        box.appendChild(h("div", { class: "klein feld-label", text: t("danach") }));
        box.appendChild(ol);
        var zweiter = R.buzzes[1], d = zweiter.t - erster.t, s1 = R.spieler[zweiter.id];
        var pd = s0 && s1 && s0.ping !== null && s1.ping !== null ? Math.abs(s0.ping - s1.ping) / 2 : null;
        if (pd !== null && d < pd) box.appendChild(h("p", { class: "hinweis warn", text: t("knappHinweis", Math.round(d), Math.round(pd)) }));
      }
    } else if (!R.aufgeloest) {
      box.appendChild(h("p", { class: "warte-text", text: R.buzzerFrei ? t("warteAufBuzz") : t("buzzerZuText") }));
    }
    var gesp = Object.keys(R.gesperrt).map(function (id) { return R.spieler[id] && R.spieler[id].name; }).filter(Boolean);
    if (gesp.length) box.appendChild(h("p", { class: "klein", text: t("gesperrtListe") + " " + gesp.join(", ") }));
    var reihe = h("div", { class: "knopf-reihe" });
    if (!R.aufgeloest && !erster) reihe.appendChild(h("button", { class: "knopf leise", type: "button", text: R.buzzerFrei ? t("btnBuzzerSperren") : t("btnBuzzerFrei"), onclick: buzzerUmschalten }));
    reihe.appendChild(h("button", { class: "knopf leise", type: "button", text: t("btnBuzzerReset"), onclick: buzzerZuruecksetzen }));
    box.appendChild(reihe);
  }
  function renderEingabe(f, box, st) {
    SQ.$("buzzerKarte").querySelector("h2").textContent = t("eingabeTitel");
    var alle = rangliste(), on = alle.filter(function (s) { return s.online; }).length, ab = Object.keys(R.eingaben).length;
    st.textContent = R.aufgeloest ? t("aufgeloest") : (R.eingabeZu ? t("eingabeZu") + " · " : "") + t("abgegeben", ab, on);
    if (!R.aufgeloest && on && ab >= on) st.classList.add("gut");
    if (R.mcEnde && !R.aufgeloest) box.appendChild(h("div", { class: "uhr", id: "hostUhr", text: restText() }));
    box.appendChild(h("p", { class: "klein", text: R.aufgeloest ? t("eingabeAufgeloestText") : (R.eingabeZu ? t("eingabeZuText") : t("eingabeLaeuftText")) }));
    var liste = h("ul", { class: "eingabe-liste" }), richtigZahl = 0;
    // Wer geantwortet hat zuerst, danach die übrigen
    alle.filter(function (s) { return R.eingaben[s.id]; }).concat(alle.filter(function (s) { return !R.eingaben[s.id]; })).forEach(function (s) {
      var text = R.eingaben[s.id], passt = eingabePasst(s.id);
      var richtig = R.aufgeloest ? !!(R.eingabeRichtig && R.eingabeRichtig.indexOf(s.id) >= 0) : (text ? eingabeIstRichtig(s.id) : false);
      if (richtig) richtigZahl++;
      var knoepfe = null;
      if (text && !R.aufgeloest) {
        knoepfe = h("span", { class: "eingabe-knoepfe" },
          h("button", { class: "mini-knopf eingabe-ja" + (richtig ? " an" : ""), type: "button", text: "✔", title: t("eingabeRichtigMarkieren", s.name), "aria-label": t("eingabeRichtigMarkieren", s.name), "aria-pressed": richtig ? "true" : "false", onclick: function () { eingabeMarkieren(s.id, true); } }),
          h("button", { class: "mini-knopf eingabe-nein" + (!richtig ? " an" : ""), type: "button", text: "✘", title: t("eingabeFalschMarkieren", s.name), "aria-label": t("eingabeFalschMarkieren", s.name), "aria-pressed": !richtig ? "true" : "false", onclick: function () { eingabeMarkieren(s.id, false); } }));
      } else if (text) knoepfe = h("span", { class: "eingabe-ergebnis " + (richtig ? "gut" : "schlecht"), text: richtig ? "✔" : "✘" });
      liste.appendChild(h("li", { class: "eingabe-zeile" + (!text ? " offen" : richtig ? " richtig" : " falsch"), "data-id": s.id },
        h("span", { class: "eingabe-name", text: s.name }),
        h("span", { class: "eingabe-text" + (text ? "" : " klein"), text: text || t("eingabeKeine") }),
        passt ? h("span", { class: "abzeichen gut eingabe-passt", text: t("eingabePasst") }) : null,
        knoepfe));
    });
    box.appendChild(liste);
    if (!R.aufgeloest) {
      var reihe = h("div", { class: "knopf-reihe" });
      if (!R.eingabeZu) reihe.appendChild(h("button", { id: "eingabeSchliessenKnopf", class: "knopf leise", type: "button", text: t("btnEingabeSchliessen"), onclick: eingabeSchliessen }));
      reihe.appendChild(h("button", { id: "eingabeBestaetigenKnopf", class: "knopf gut-knopf", type: "button", text: t("btnEingabeBestaetigen", richtigZahl), onclick: aufloesen }));
      box.appendChild(reihe);
    }
  }
  function pingText(s) { return s && s.ping !== null && s.ping !== undefined ? t("ping", s.ping) : ""; }
  function restText() { return R && R.mcEnde ? Math.ceil(Math.max(0, R.mcEnde - Date.now()) / 1000) + " s" : ""; }

  function renderSteuerung() {
    var f = frage();
    SQ.$("btnZurueck").disabled = boardAn() ? !(R.phase === "frage" || R.phase === "ende") : R.phase === "lobby" || (R.phase === "frage" && R.index <= 0);
    SQ.$("btnAufloesen").disabled = !(R.phase === "frage" && f && !R.aufgeloest);
    var w = SQ.$("btnWeiter");
    w.disabled = R.phase === "ende";
    if (boardAn()) w.textContent = R.phase === "lobby" ? t("btnStart") : R.phase === "frage" ? t("btnZumBoard") : t("btnZumEndstand");
    else w.textContent = R.phase === "lobby" ? t("btnStart") : (R.index >= R.quiz.fragen.length - 1 ? t("btnZumEnde") : t("btnWeiter"));
    SQ.$("btnEnde").disabled = R.phase === "ende";
    // Timer-Leiste: nur während einer offenen Frage
    var tl = SQ.$("timerLeiste"), offen = R.phase === "frage" && f && !R.aufgeloest;
    tl.hidden = !offen;
    if (offen) {
      tl.querySelectorAll("[data-sek]").forEach(function (b) { var s = Number(b.getAttribute("data-sek")); b.classList.toggle("aktiv", !!R.mcEnde && R.timerDauer === s); b.classList.toggle("gewaehlt", s === timerWahl); });
      SQ.$("timerStopp").disabled = !R.mcEnde && !R.zeitUm;
      SQ.$("timerStopp").textContent = R.zeitUm && !R.mcEnde ? t("btnTimerReset") : t("btnTimerStopp");
      SQ.$("timerStand").textContent = R.mcEnde ? restText() : (R.zeitUm ? t("zeitAbgelaufen") : "");
      SQ.$("timerStand").className = "timer-stand" + (R.zeitUm ? " aus" : R.mcEnde ? " laeuft" : "");
    }
  }

  function renderPunkte() {
    var box = SQ.$("punkteListe");
    if (box.contains(document.activeElement) && document.activeElement.tagName === "INPUT") return; // Tippen nicht stören
    SQ.leere(box);
    var liste = rangliste(), on = liste.filter(function (s) { return s.online; }).length;
    SQ.$("spielerZahl").textContent = t("spielerOnline", on, liste.length) + (anzeigen.length ? " · " + t("anzeigenZahl", anzeigen.length) : "");
    if (!liste.length) { box.appendChild(h("p", { class: "leer-text", text: t("keineSpieler") })); return; }
    var erster = R.buzzes[0] && R.buzzes[0].id;
    liste.forEach(function (s, i) {
      box.appendChild(h("div", { class: "punkte-zeile" + (s.online ? "" : " offline") + (s.id === erster ? " dran" : "") },
        h("span", { class: "rang", text: s.platz + "." }),
        h("span", { class: "punkt-status " + (s.online ? "on" : "off"), title: s.online ? t("online") : t("offline") }),
        h("span", { class: "spieler-name" }, h("span", { text: s.name }), h("span", { class: "klein", text: s.online ? (s.ping !== null && s.ping !== undefined ? " " + t("ping", s.ping) : "") : " " + t("offline") }), R.gesperrt[s.id] ? h("span", { class: "klein schlecht", text: " " + t("gesperrtKurz") }) : null),
        h("span", { class: "punkte-steuerung" },
        h("button", { class: "mini-knopf", type: "button", title: "−1", "aria-label": t("punktWeniger", s.name), text: "−", onclick: function () { s.punkte = runde2(s.punkte - 1); aendere(); } }),
        h("input", { class: "zahl-eingabe punkte-eingabe", type: "number", step: "1", value: s.punkte, "aria-label": t("punkteVon", s.name), onchange: function () { var n = Number(this.value); if (isFinite(n)) { s.punkte = runde2(n); aendere(); } this.blur(); } }),
        h("button", { class: "mini-knopf", type: "button", title: "+1", "aria-label": t("punktMehr", s.name), text: "+", onclick: function () { s.punkte = runde2(s.punkte + 1); aendere(); } }),
        h("button", { class: "mini-knopf gefahr-leise", type: "button", title: t("btnKick"), "aria-label": t("kickName", s.name), text: "✕", onclick: function () { kick(s.id); } }))
      ));
    });
  }

  // ---------- Knöpfe & Tasten ----------
  SQ.$("btnWeiter").addEventListener("click", weiterKnopf);
  SQ.$("btnZurueck").addEventListener("click", zurueckKnopf);
  SQ.$("btnAufloesen").addEventListener("click", aufloesen);
  SQ.$("btnEnde").addEventListener("click", function () { if (R && confirm(t("endeFrage"))) beenden(); });
  SQ.$("raumSchliessen").addEventListener("click", function () { if (R && confirm(t("schliessenFrage"))) schliesse(false); });
  SQ.$("joinKopieren").addEventListener("click", function () { SQ.kopiere(SQ.$("joinLink").value, this); });
  SQ.$("anzeigeKopieren").addEventListener("click", function () { SQ.kopiere(SQ.$("anzeigeLink").value, this); });
  SQ.$("anzeigeTransparent").addEventListener("change", render);
  SQ.$("einstPlus").addEventListener("change", function () { var n = Number(this.value); if (R && isFinite(n)) { R.einst.plus = n; aendere(); } });
  SQ.$("einstMinus").addEventListener("change", function () { var n = Number(this.value); if (R && isFinite(n)) { R.einst.minus = Math.abs(n); aendere(); } });
  SQ.$("einstSperre").addEventListener("change", function () { if (R) { R.einst.sperreFalsche = this.checked; aendere(); } });
  SQ.$("einstReihe").addEventListener("change", function () { if (R) { R.einst.reiheNachFalsch = this.checked; aendere(); } });
  SQ.$("einstFreigabe").addEventListener("change", function () { if (R) { R.einst.autoFreigabe = this.checked; aendere(); } });
  SQ.$("einstAuto").addEventListener("change", function () { if (R) { R.einst.autoAufloesen = this.checked; aendere(); } });
  SQ.$("raumBoardAbzug").addEventListener("change", function () { if (R) { R.einst.boardAbzug = this.checked; aendere(); } });
  SQ.$("raumBoardAbzugAlle").addEventListener("change", function () { if (R) { R.einst.boardAbzugAlle = this.checked; aendere(); } });
  SQ.$("raumBoardWaehler").addEventListener("change", function () { if (R) { R.einst.boardWaehler = this.checked; aendere(); } });
  SQ.$("raumGesperrt").addEventListener("change", function () { if (R) { R.gesperrtRaum = this.checked; aendere(); } });
  SQ.$("hostTon").addEventListener("change", function () { SQ.setzeTon(this.checked); });
  document.addEventListener("keydown", function (e) {
    if (!R || !SQ.$("tab-raum").classList.contains("aktiv") || e.ctrlKey || e.metaKey || e.altKey) return;
    var tag = (e.target && e.target.tagName) || "";
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(tag)) return;
    var k = e.key.toLowerCase();
    if (k === "r") richtig(); else if (k === "f") falsch(); else if (k === "a") aufloesen(); else if (k === "b") buzzerZuruecksetzen();
    else if (k === "t") { if (R.mcEnde) timerStopp(); else timerStart(timerWahl); }
    else if (k === "n") weiterKnopf();
    else return;
    e.preventDefault();
  });
  document.querySelectorAll("#timerLeiste [data-sek]").forEach(function (b) { b.addEventListener("click", function () { timerStart(Number(b.getAttribute("data-sek"))); }); });
  SQ.$("timerStopp").addEventListener("click", timerStopp);
  uhrTimer = setInterval(function () { var u = SQ.$("hostUhr"); if (u) u.textContent = restText(); var s = SQ.$("timerStand"); if (s && R && R.mcEnde) s.textContent = restText(); }, 250);
  SQ.beiSprache(function () { if (R) render(); });
  // Im Hintergrund drosselt der Browser das Zeichnen; beim Zurückkommen sofort den aktuellen Stand zeigen
  document.addEventListener("visibilitychange", function () { if (R && !document.hidden) render(); });

  // Testzugriff (nur lesend gedacht, für die lokalen Tests)
  SQ.host._test = { raum: function () { return R; }, richtig: richtig, falsch: falsch, weiter: weiterKnopf, zurueck: zurueckKnopf, aufloesen: aufloesen, reset: buzzerZuruecksetzen,
    eingabeSchliessen: eingabeSchliessen, eingabeMarkieren: eingabeMarkieren, timerStart: timerStart, timerStopp: timerStopp };

  // Nach Neuladen: laufenden Raum automatisch fortsetzen
  if (SQ.ss.get(SS_KEY, "")) fortsetzen();
})();
