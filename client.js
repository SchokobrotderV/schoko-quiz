/* Schoko-Quiz – Verbindung zum Host für Spieler und Anzeige (mit automatischem Neuverbinden) */
(function () {
  "use strict";
  var SQ = window.SQ;

  // o: { code, hallo(): Nachricht, nachricht(d), status(art, info) }
  // status-Arten: "verbinde", "verbunden", "verloren", "nichtGefunden", "blockiert", "vermittler", "fehler"
  SQ.verbindeMitHost = function (o) {
    var peer = null, conn = null, stop = false, warVerbunden = false, versuche = 0, retryT = null, zuletzt = 0, wachT = null;

    function status(art, info) { try { o.status(art, info); } catch (e) { console.error(e); } }

    function start() {
      clearTimeout(retryT);
      if (stop) return;
      if (!SQ.peerDa()) { status("fehler", SQ.t("errPeerFehlt")); return; }
      status("verbinde", versuche);
      if (!peer || peer.destroyed) {
        var p = peer = new Peer(SQ.peerOptionen());
        p.on("open", function () { if (p === peer) oeffne(); });
        p.on("disconnected", function () {
          if (p !== peer || stop) return;
          setTimeout(function () { if (p === peer && !p.destroyed && p.disconnected) { try { p.reconnect(); } catch (e) { } } }, 1500);
        });
        p.on("error", function (err) {
          if (p !== peer || stop) return;
          var typ = err && err.type;
          if (typ === "peer-unavailable") {
            if (!warVerbunden && versuche >= 1 && o.aufgebenWennNichtGefunden) { status("nichtGefunden"); beende(); return; }
            verloren("nichtGefunden");
          } else if (/^(network|server-error|socket-error|socket-closed|disconnected)$/.test(typ)) {
            status("vermittler", SQ.fehlerText(err));
            try { p.destroy(); } catch (e) { }
            peer = null; planeNeu();
          } else if (typ === "browser-incompatible") { status("fehler", SQ.fehlerText(err)); beende(); }
          else { status("fehler", SQ.fehlerText(err)); try { p.destroy(); } catch (e) { } peer = null; planeNeu(); }
        });
      } else if (peer.open) oeffne();
      else if (peer.disconnected) { try { peer.reconnect(); } catch (e) { peer = null; planeNeu(); } }
    }

    function oeffne() {
      if (stop) return;
      if (conn) { conn._alt = true; try { conn.close(); } catch (e) { } }
      var c = conn = peer.connect(SQ.hostPeerId(o.code), { reliable: true });
      var offenT = setTimeout(function () { if (c === conn && !c.open) { c._alt = true; try { c.close(); } catch (e) { } verloren("blockiert"); } }, 15000);
      c.on("open", function () {
        clearTimeout(offenT);
        if (c !== conn) return;
        zuletzt = Date.now();
        try { c.send(o.hallo()); } catch (e) { }
      });
      c.on("data", function (d) {
        if (c !== conn || !d || typeof d !== "object") return;
        zuletzt = Date.now();
        if (d.t === "ping") { try { c.send({ t: "pong", h: d.h }); } catch (e) { } }
        if (d.t === "willkommen") { warVerbunden = true; versuche = 0; status("verbunden"); }
        if (d.t === "hostWeg") { c._alt = true; try { c.close(); } catch (e) { } verloren("hostWeg"); }
        try { o.nachricht(d); } catch (e) { console.error(e); }
      });
      c.on("close", function () { if (c === conn && !c._alt) verloren("weg"); });
      c.on("error", function () { if (c === conn && !c._alt) verloren("weg"); });
      c.on("iceStateChanged", function (st) { if (c === conn && st === "failed") { c._alt = true; try { c.close(); } catch (e) { } verloren("blockiert"); } });
    }

    function verloren(grund) {
      if (stop) return;
      conn = null;
      status(grund === "blockiert" ? "blockiert" : (grund === "nichtGefunden" && !warVerbunden ? "nichtGefunden" : "verloren"), grund);
      planeNeu();
    }
    function planeNeu() {
      clearTimeout(retryT);
      if (stop) return;
      versuche++;
      retryT = setTimeout(start, versuche < 8 ? 2000 : 5000);
    }
    function beende() {
      stop = true; clearTimeout(retryT); clearInterval(wachT);
      if (conn) { conn._alt = true; try { conn.close(); } catch (e) { } }
      var p = peer; peer = null; setTimeout(function () { try { p && p.destroy(); } catch (e) { } }, 300);
    }
    // Wächter: kommt vom Host länger nichts (er schickt alle 2 s ein Ping), gilt die Verbindung als verloren
    wachT = setInterval(function () {
      if (stop || !conn || !conn.open) return;
      if (Date.now() - zuletzt > 8000) { conn._alt = true; try { conn.close(); } catch (e) { } verloren("weg"); }
    }, 1000);

    start();
    return {
      sende: function (msg) { try { if (conn && conn.open) { conn.send(msg); return true; } } catch (e) { } return false; },
      offen: function () { return !!(conn && conn.open); },
      stop: beende,
      jetztNeu: function () { versuche = 0; start(); }
    };
  };
})();
