/* Schoko-Quiz – Anzeige für den Stream (OBS-Browserquelle) */
(function () {
  "use strict";
  var SQ = window.SQ, h = SQ.h, t = SQ.t, $ = SQ.$;
  var p = new URLSearchParams(location.search);
  var code = SQ.normCode(p.get("raum") || "");
  var transparent = p.get("transparent") === "1";
  var zeigePunkte = p.get("punkte") !== "0";
  var tonErlaubt = p.get("ton") !== "0";
  var vorherZeitUm = undefined; // undefined = noch kein Stand (beim ersten Stand keinen Ton)
  var z = null, frage = null, verbunden = false, deadline = null, vorherErster = null, vorherUrteil = null, qrFuer = "", buzzKey = "";

  if (transparent) document.documentElement.classList.add("transparent");

  if (!code) {
    $("einrichten").hidden = false;
    $("einrichtenForm").addEventListener("submit", function (e) {
      e.preventDefault();
      var c = SQ.normCode($("anzCode").value); if (c.length < 4) return;
      location.href = SQ.seitenUrl("anzeige.html", { raum: c, transparent: $("anzTransparent").checked ? "1" : "", punkte: $("anzPunkteHaken").checked ? "" : "0", ton: $("anzTon").checked ? "" : "0" });
    });
    return;
  }

  $("buehne").hidden = false;
  $("anzPunkte").hidden = !zeigePunkte;
  status(t("anzWarte", code));

  SQ.verbindeMitHost({
    code: code,
    hallo: function () { return { t: "hallo", rolle: "anzeige" }; },
    nachricht: function (d) {
      if (d.t === "zustand") neu(d);
      else if (d.t === "ende") { z = null; frage = null; status(t("raumGeschlossen")); render(); }
    },
    status: function (art, info) {
      verbunden = art === "verbunden";
      if (verbunden) { status(null); render(); return; }
      if (art === "blockiert") status(t("errIce"));
      else if (art === "vermittler" || art === "fehler") status(info);
      else if (art === "verloren" || art === "nichtGefunden") status(z ? t("anzVerbindungWeg") : t("anzWarte", code));
    }
  });

  function status(text) { var s = $("anzStatus"); s.hidden = !text; s.textContent = text || ""; }
  function ton(f) { if (tonErlaubt) f(); }

  function neu(d) {
    if (d.frage !== undefined) frage = d.frage;
    z = d;
    var rest = d.timer ? d.timer.restMs : (d.mc ? d.mc.restMs : null);
    deadline = rest !== null && rest !== undefined ? performance.now() + rest : null;
    var zu = d.zeitUm ? d.nr + ":" + d.runde : null;
    if (zu && zu !== vorherZeitUm && vorherZeitUm !== undefined) ton(SQ.ton.zeitUm);
    vorherZeitUm = zu;
    var erster = d.buzzes[0] ? d.buzzes[0].id + ":" + d.runde : null;
    if (erster && erster !== vorherErster) ton(SQ.ton.buzz);
    vorherErster = erster;
    var u = d.urteil ? JSON.stringify(d.urteil) + d.runde : null;
    if (u && u !== vorherUrteil) ton(d.urteil.richtig ? SQ.ton.richtig : SQ.ton.falsch);
    vorherUrteil = u;
    render();
  }

  function render() {
    var leer = !z;
    $("anzTitel").textContent = z ? z.titel : "";
    $("anzNr").textContent = z && z.phase === "frage" && frage ? (frage.kategorie ? t("boardFrageKopf", frage.kategorie, frage.punkte) : t("frageVon", z.nr + 1, z.gesamt))
      : z && z.phase === "board" ? t("boardTitel") : "";
    $("anzMitmachen").textContent = t("anzMitmachen", code);
    $("anzLobby").hidden = leer || z.phase !== "lobby";
    $("anzBoard").hidden = leer || z.phase !== "board" || !z.board;
    if (!leer && z.phase === "board" && z.board) renderBoard(); else boardKey = "";
    $("anzFrage").hidden = leer || z.phase !== "frage" || !frage;
    $("anzEnde").hidden = leer || z.phase !== "ende";
    $("anzPunkte").hidden = leer || !zeigePunkte;
    if (leer || z.phase !== "frage" || !frage) { $("anzBuzz").hidden = true; buzzKey = ""; }
    if (leer) return;
    if (z.phase === "lobby") renderLobby();
    if (z.phase === "frage" && frage) renderFrage();
    if (z.phase === "ende") renderEnde();
    renderRang();
  }

  var boardKey = "";
  function renderBoard() {
    var key = JSON.stringify([z.board, SQ.sprache]);
    if (key === boardKey) return; // nur neu aufbauen, wenn sich etwas geändert hat
    boardKey = key;
    var box = SQ.leere($("anzBoard"));
    if (z.board.waehler) box.appendChild(h("div", { class: "anz-board-hinweis", text: "👉 " + t("boardWaehlt", z.board.waehler) }));
    box.appendChild(SQ.boardGitter(z.board, null));
  }

  function renderLobby() {
    var box = $("anzLobby");
    if (qrFuer !== z.joinUrl + z.spieler.length + SQ.sprache) {
      qrFuer = z.joinUrl + z.spieler.length + SQ.sprache;
      SQ.leere(box);
      var svg = p.get("qr") === "0" ? null : SQ.qrSvg(z.joinUrl);
      box.appendChild(h("div", { class: "anz-lobby-inhalt" },
        svg ? h("div", { class: "qr anz-qr", html: svg }) : null,
        h("div", null,
          h("div", { class: "anz-gross", text: t("anzJetztMitmachen") }),
          h("div", { class: "anz-code", text: z.raum }),
          h("div", { class: "anz-url", text: z.joinUrl }),
          h("div", { class: "anz-spieler", text: z.spieler.length ? z.spieler.map(function (s) { return s.name; }).join(" · ") : t("anzNochNiemand") })
        )));
    }
  }

  function renderFrage() {
    $("anzFrageText").textContent = frage.text;
    var bild = SQ.sichereBildUrl(frage.bild);
    $("anzBild").hidden = !bild; if (bild && $("anzBild").getAttribute("src") !== bild) $("anzBild").src = bild;
    var opt = SQ.leere($("anzOptionen"));
    if (frage.typ === "mc") {
      var l = z.loesung, ges = l && l.verteilung ? l.verteilung.reduce(function (a, b) { return a + b; }, 0) : 0;
      frage.optionen.forEach(function (o, i) {
        var richtig = l && i === l.richtig;
        opt.appendChild(h("div", { class: "anz-option b" + i + (l ? (richtig ? " richtig" : " daneben") : "") },
          h("span", { class: "option-buchstabe b" + i, text: "ABCDEF"[i] }), h("span", { class: "anz-option-text", text: o }),
          l && l.verteilung ? h("span", { class: "anz-option-zahl", text: l.verteilung[i] + (ges ? " · " + Math.round(l.verteilung[i] / ges * 100) + " %" : "") }) : null));
      });
      if (!z.aufgeloest && z.mc) opt.appendChild(h("div", { class: "anz-abgegeben", text: t("anzAbgegeben", z.mc.abgegeben) }));
    }
    if (frage.typ === "eingabe") {
      if (!z.aufgeloest && z.mc) opt.appendChild(h("div", { class: "anz-abgegeben", text: t("anzAbgegeben", z.mc.abgegeben) }));
      // nach dem Bestätigen: richtige Antwort (unten in anzLoesung) und wer sie hatte
      if (z.aufgeloest && z.loesung && z.loesung.richtigeNamen) {
        var n = z.loesung.richtigeNamen;
        opt.appendChild(n.length ? h("div", { class: "anz-eingabe-richtig", text: t("anzEingabeRichtig", n.join(", ")) }) : h("div", { class: "anz-eingabe-niemand", text: t("anzEingabeNiemand") }));
      }
    }
    $("anzUhr").hidden = !((deadline || z.zeitUm) && !z.aufgeloest);
    $("anzUhr").classList.toggle("aus", !!z.zeitUm);
    uhr();
    var los = $("anzLoesung");
    los.hidden = !(z.aufgeloest && z.loesung && z.loesung.antwort);
    if (!los.hidden) los.textContent = t("rmAntwortWar", z.loesung.antwort);

    // Buzzer
    var b = $("anzBuzz");
    var key = JSON.stringify([frage.nr, frage.typ, z.buzzes, z.urteil, z.buzzerOffen, z.aufgeloest, SQ.sprache]);
    if (key === buzzKey) return; // nichts Neues: nicht neu aufbauen, sonst startet die Animation erneut
    buzzKey = key; b.hidden = true;
    if (frage.typ === "buzzer" && (z.buzzes.length || z.urteil)) {
      b.hidden = false; SQ.leere(b);
      if (z.urteil && (!z.buzzes.length || z.urteil.richtig || z.urteil.weiter)) {
        b.appendChild(h("div", { class: "anz-urteil " + (z.urteil.richtig ? "gut" : "schlecht") }, z.urteil.richtig ? t("anzRichtig", z.urteil.name) : t("anzFalsch", z.urteil.name)));
      }
      if (z.buzzes.length && !(z.urteil && z.urteil.richtig)) {
        b.appendChild(h("div", { class: "anz-buzz-erster" }, h("span", { class: "anz-glocke", text: "🔔" }), h("span", { text: z.buzzes[0].name })));
        if (z.buzzes.length > 1) {
          var ol = h("ol", { class: "anz-buzz-folge", start: "2" });
          z.buzzes.slice(1, 6).forEach(function (x) { ol.appendChild(h("li", null, h("span", { text: x.name }), h("span", { class: "ms", text: "+" + x.ms + " ms" }))); });
          b.appendChild(ol);
        }
      }
    } else if (frage.typ === "buzzer" && z.buzzerOffen && !z.aufgeloest) {
      b.hidden = false; SQ.leere(b);
      b.appendChild(h("div", { class: "anz-buzz-offen", text: t("anzBuzzerOffen") }));
    }
  }
  function uhr() {
    var u = $("anzUhr"); if (u.hidden) return;
    if (z && z.zeitUm) { u.textContent = "⏰ " + t("zeitAbgelaufen"); return; }
    if (!deadline) return;
    var s = Math.ceil(Math.max(0, deadline - performance.now()) / 1000);
    u.textContent = s + " s"; u.classList.toggle("knapp", s <= 5);
  }
  setInterval(uhr, 250);

  function renderEnde() {
    var box = SQ.leere($("anzEnde"));
    box.appendChild(h("div", { class: "anz-gross", text: t("endeTitel") }));
    var ol = h("ol", { class: "podium anz-podium" });
    z.spieler.slice(0, 5).forEach(function (s, i) { var p = s.platz || i + 1; ol.appendChild(h("li", { class: "platz" + p }, h("span", { class: "platz-nr", text: p + "." }), h("span", { class: "platz-name", text: s.name }), h("span", { class: "platz-punkte", text: t("punkteKurz", s.punkte) }))); });
    box.appendChild(ol);
  }

  function renderRang() {
    var ol = SQ.leere($("anzRang"));
    var dran = z.buzzes[0] && !(z.urteil && z.urteil.richtig) ? z.buzzes[0].id : null;
    z.spieler.slice(0, 10).forEach(function (s, i) {
      ol.appendChild(h("li", { class: (s.id === dran ? "dran" : "") + (s.online ? "" : " offline") },
        h("span", { class: "rang-nr", text: (s.platz || i + 1) + "." }), h("span", { class: "rang-name", text: s.name }), h("span", { class: "rang-punkte", text: s.punkte })));
    });
    if (!z.spieler.length) ol.appendChild(h("li", { class: "leer-text", text: t("anzNochNiemand") }));
  }
  SQ.beiSprache(function () { qrFuer = ""; render(); });
})();
