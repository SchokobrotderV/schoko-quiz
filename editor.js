/* Schoko-Quiz – Quiz-Liste und Editor (Host-Seite) */
(function () {
  "use strict";
  var SQ = window.SQ, h = SQ.h, t = SQ.t;
  var aktuell = null;      // Quiz im Editor
  var speicherTimer = null;

  // ---------- Tabs ----------
  SQ.zeigeTab = function (name) {
    document.querySelectorAll(".tab").forEach(function (b) { b.classList.toggle("aktiv", b.getAttribute("data-tab") === name); b.setAttribute("aria-selected", b.getAttribute("data-tab") === name); });
    document.querySelectorAll(".tabseite").forEach(function (s) { s.classList.toggle("aktiv", s.id === "tab-" + name); });
    if (name === "quizze") zeigeListe();
    if (name === "editor") zeichneEditor();
    window.scrollTo(0, 0);
  };
  document.querySelectorAll(".tab").forEach(function (b) { b.addEventListener("click", function () { SQ.zeigeTab(b.getAttribute("data-tab")); }); });

  function meldung(text, art) {
    var m = SQ.$("importMeldung");
    m.hidden = !text; m.className = "meldung " + (art || "");
    SQ.leere(m);
    if (Array.isArray(text)) { m.appendChild(h("strong", { text: text[0] })); if (text.length > 1) m.appendChild(h("ul", null, text.slice(1).map(function (x) { return h("li", { text: x }); }))); }
    else if (text) m.textContent = text;
  }

  // ---------- Liste ----------
  function zeigeListe() {
    SQ.alleQuizze().then(function (liste) {
      var box = SQ.leere(SQ.$("quizListe"));
      if (!liste.length) box.appendChild(h("p", { class: "leer-text", text: t("keineQuizze") }));
      liste.forEach(function (q) {
        var mc = q.fragen.filter(function (f) { return f.typ === "mc"; }).length;
        var ein = q.fragen.filter(function (f) { return f.typ === "eingabe"; }).length;
        box.appendChild(h("div", { class: "quiz-zeile" },
          h("div", { class: "quiz-zeile-text" },
            h("div", { class: "quiz-titel", text: q.titel || t("ohneTitel") }),
            h("div", { class: "klein", text: t("anzahlFragen", q.fragen.length, q.fragen.length - mc - ein, mc).replace(/\)$/, (ein ? t("anzahlEingabe", ein) : "") + ")") + " · " + t("geaendert") + " " + datum(q.geaendert) })
          ),
          h("div", { class: "knopf-reihe ohne-abstand" },
            h("button", { class: "knopf", type: "button", text: t("btnRaumStarten"), disabled: !q.fragen.length, title: q.fragen.length ? "" : t("keineFragen"), onclick: function () { SQ.host.starte(q.id); } }),
            h("button", { class: "knopf leise", type: "button", text: t("btnBearbeiten"), onclick: function () { oeffne(q.id); } }),
            h("button", { class: "knopf leise", type: "button", text: t("btnExport"), onclick: function () { exportiere([q]); } }),
            h("button", { class: "knopf leise", type: "button", text: t("btnDuplizieren"), onclick: function () {
              var k = SQ.saeubereQuiz(JSON.parse(JSON.stringify(q))); k.id = SQ.neuesQuiz().id; k.titel = q.titel + " " + t("kopieSuffix");
              SQ.speichereQuiz(k).then(zeigeListe);
            } }),
            h("button", { class: "knopf leise gefahr-leise", type: "button", text: t("btnLoeschen"), onclick: function () {
              if (!confirm(t("frageLoeschenQuiz", q.titel))) return;
              SQ.loescheQuiz(q.id).then(function () { if (aktuell && aktuell.id === q.id) aktuell = null; zeigeListe(); });
            } })
          )
        ));
      });
      var mod = SQ.speicherModus(), hin = SQ.$("speicherHinweis");
      hin.textContent = mod === "idb" ? t("speicherIdb") : mod === "ls" ? t("speicherLs") : t("speicherMem");
      hin.classList.toggle("warn", mod === "mem");
    });
  }
  function datum(iso) { try { return new Date(iso).toLocaleString(SQ.sprache === "en" ? "en-GB" : "de-DE", { dateStyle: "short", timeStyle: "short" }); } catch (e) { return ""; } }
  function exportiere(quizze) {
    var name = quizze.length === 1 ? "schoko-quiz-" + dateiName(quizze[0].titel) + ".json" : "schoko-quiz-sicherung-" + new Date().toISOString().slice(0, 10) + ".json";
    SQ.download(name, SQ.exportJson(quizze), "application/json");
  }
  function dateiName(s) { return String(s || "quiz").toLowerCase().replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "quiz"; }

  SQ.$("neuesQuiz").addEventListener("click", function () {
    var q = SQ.neuesQuiz(); q.fragen.push(SQ.neueFrage("buzzer"));
    SQ.speichereQuiz(q).then(function () { oeffne(q.id); });
  });
  SQ.$("beispielQuiz").addEventListener("click", function () { var q = SQ.beispielQuiz(); SQ.speichereQuiz(q).then(zeigeListe); });
  SQ.$("csvVorlage").addEventListener("click", function () { SQ.download(t("vorlageDatei"), SQ.csvVorlage(), "text/csv;charset=utf-8"); });
  SQ.$("jsonExportAlle").addEventListener("click", function () { SQ.alleQuizze().then(function (l) { if (!l.length) return meldung(t("keineQuizze"), "warn"); exportiere(l); }); });

  var csvZiel = null; // null = neues Quiz, sonst Quiz-ID zum Anhängen
  SQ.$("csvImport").addEventListener("click", function () { csvZiel = null; SQ.$("csvDatei").click(); });
  SQ.$("jsonImport").addEventListener("click", function () { SQ.$("jsonDatei").click(); });
  SQ.$("csvDatei").addEventListener("change", function () {
    var datei = this.files[0]; this.value = ""; if (!datei) return;
    datei.arrayBuffer().then(function (buf) {
      var erg = SQ.csvZuFragen(SQ.dekodiereText(buf));
      if (!erg.fragen.length) { zeigeImportFehler([t("csvNichtsGefunden")].concat(erg.fehler)); return; }
      var p;
      if (csvZiel && aktuell && aktuell.id === csvZiel) {
        aktuell.fragen = aktuell.fragen.concat(erg.fragen);
        p = SQ.speichereQuiz(aktuell).then(function () { zeichneEditor(); return aktuell; });
      } else {
        var q = SQ.neuesQuiz(datei.name.replace(/\.(csv|tsv|txt)$/i, "")); q.fragen = erg.fragen;
        p = SQ.speichereQuiz(q).then(function () { zeigeListe(); return q; });
      }
      p.then(function () {
        zeigeImportFehler([t("csvImportiert", erg.fragen.length)].concat(erg.fehler.length ? [t("csvUebersprungen", erg.fehler.length)].concat(erg.fehler) : []), erg.fehler.length ? "warn" : "ok");
      }, function (e) { zeigeImportFehler([t("errSpeichern") + " " + (e && e.message || "")]); });
    });
  });
  function zeigeImportFehler(zeilen, art) {
    if (SQ.$("tab-editor").classList.contains("aktiv")) { var m = SQ.$("editorMeldung"); if (m) { m.hidden = false; m.className = "meldung " + (art || "fehler"); SQ.leere(m); m.appendChild(h("strong", { text: zeilen[0] })); if (zeilen.length > 1) m.appendChild(h("ul", null, zeilen.slice(1).map(function (x) { return h("li", { text: x }); }))); return; } }
    meldung(zeilen, art || "fehler");
  }
  SQ.$("jsonDatei").addEventListener("change", function () {
    var datei = this.files[0]; this.value = ""; if (!datei) return;
    datei.text().then(function (txt) {
      var liste;
      try { liste = SQ.importJson(txt); } catch (e) { meldung(t("errJson") + " " + e.message, "fehler"); return; }
      SQ.alleQuizze().then(function (vorhanden) {
        var ids = {}; vorhanden.forEach(function (q) { ids[q.id] = true; });
        return Promise.all(liste.map(function (q) { if (ids[q.id]) q.id = SQ.neuesQuiz().id; return SQ.speichereQuiz(q); }));
      }).then(function () { meldung(t("jsonImportiert", liste.length), "ok"); zeigeListe(); }, function (e) { meldung(t("errSpeichern") + " " + (e && e.message || ""), "fehler"); });
    });
  });

  // ---------- Editor ----------
  function oeffne(id) {
    SQ.ladeQuiz(id).then(function (q) { if (!q) return; aktuell = SQ.saeubereQuiz(q); aktuell.id = q.id; aktuell.erstellt = q.erstellt; SQ.zeigeTab("editor"); });
  }
  SQ.editorOeffne = oeffne;

  function speichereSpaeter() {
    var st = SQ.$("speicherStatus"); if (st) st.textContent = t("speichert");
    clearTimeout(speicherTimer);
    speicherTimer = setTimeout(speichereJetzt, 400);
  }
  function speichereJetzt() {
    clearTimeout(speicherTimer);
    if (!aktuell) return Promise.resolve();
    return SQ.speichereQuiz(aktuell).then(function () {
      var st = SQ.$("speicherStatus"); if (st) st.textContent = t("gespeichert");
    }, function (e) {
      var st = SQ.$("speicherStatus"); if (st) { st.textContent = t("errSpeichern") + " " + (e && e.message || ""); st.classList.add("schlecht"); }
    });
  }
  window.addEventListener("beforeunload", function () { if (speicherTimer) speichereJetzt(); });

  function zeichneEditor() {
    var box = SQ.leere(SQ.$("editor"));
    if (!aktuell) {
      box.appendChild(h("div", { class: "karte" }, h("p", { text: t("editorLeer") }), h("button", { class: "knopf", type: "button", text: t("zurListe"), onclick: function () { SQ.zeigeTab("quizze"); } })));
      return;
    }
    var q = aktuell, e = q.einstellungen;
    box.appendChild(h("div", { class: "karte" },
      h("div", { class: "spalte-kopf" },
        h("div", { class: "feld breit" },
          h("label", { for: "edTitel", text: t("quizTitel") }),
          h("input", { id: "edTitel", class: "eingabe gross-eingabe", type: "text", maxlength: "120", value: q.titel, oninput: function () { q.titel = this.value; speichereSpaeter(); } })
        ),
        h("span", { id: "speicherStatus", class: "klein", text: t("gespeichert") })
      ),
      h("div", { class: "knopf-reihe" },
        h("button", { class: "knopf", type: "button", text: t("btnRaumStarten"), onclick: function () { speichereJetzt().then(function () { SQ.host.starte(q.id); }); } }),
        h("button", { class: "knopf leise", type: "button", text: t("btnJsonEinzeln"), onclick: function () { speichereJetzt(); exportiere([q]); } }),
        h("button", { class: "knopf leise", type: "button", text: t("btnCsvExport"), onclick: function () { SQ.download("schoko-quiz-" + dateiName(q.titel) + ".csv", SQ.fragenZuCsv(q.fragen), "text/csv;charset=utf-8"); } }),
        h("button", { class: "knopf leise", type: "button", text: t("btnCsvAnhaengen"), onclick: function () { csvZiel = q.id; SQ.$("csvDatei").click(); } }),
        h("button", { class: "link-knopf", type: "button", text: t("zurListe"), onclick: function () { speichereJetzt(); SQ.zeigeTab("quizze"); } })
      ),
      h("p", { class: "hinweis klein", text: t("csvBilderHinweis") }),
      h("div", { id: "editorMeldung", class: "meldung", hidden: true })
    ));

    box.appendChild(h("div", { class: "karte" },
      h("h2", { text: t("punkteRegeln") }),
      h("div", { class: "einstellungen" },
        zahlFeld(t("einstPlus"), e.plus, function (v) { e.plus = v; }),
        zahlFeld(t("einstMinus"), e.minus, function (v) { e.minus = Math.abs(v); }),
        haken(t("einstSperre"), e.sperreFalsche, function (v) { e.sperreFalsche = v; }),
        haken(t("einstReihe"), e.reiheNachFalsch, function (v) { e.reiheNachFalsch = v; }),
        haken(t("einstFreigabe"), e.autoFreigabe, function (v) { e.autoFreigabe = v; }),
        haken(t("einstAuto"), e.autoAufloesen, function (v) { e.autoAufloesen = v; }),
        haken(t("einstZeitAuto"), e.zeitAuto, function (v) { e.zeitAuto = v; zeichneEditor(); })
      ),
      h("div", { class: "einstellungen board-einstellungen" },
        haken(t("einstBoard"), e.board, function (v) { e.board = v; zeichneEditor(); }),
        e.board ? haken(t("einstBoardAbzug"), e.boardAbzug, function (v) { e.boardAbzug = v; }) : null,
        e.board ? haken(t("einstBoardAbzugAlle"), e.boardAbzugAlle, function (v) { e.boardAbzugAlle = v; }) : null,
        e.board ? haken(t("einstBoardWaehler"), e.boardWaehler, function (v) { e.boardWaehler = v; }) : null
      ),
      e.board ? h("p", { class: "hinweis klein", text: t("boardEditorHinweis") }) : null
    ));
    // Vorschläge für das Kategorie-Feld
    var kats = {};
    q.fragen.forEach(function (f) { if (f.kategorie) kats[f.kategorie] = true; });
    box.appendChild(h.apply(null, ["datalist", { id: "edKategorien" }].concat(Object.keys(kats).map(function (k) { return h("option", { value: k }); }))));

    var liste = h("div", { class: "fragen-liste" });
    q.fragen.forEach(function (f, i) { liste.appendChild(frageKarte(f, i)); });
    box.appendChild(liste);
    box.appendChild(h("div", { class: "karte knopf-reihe" },
      h("button", { class: "knopf", type: "button", text: t("btnPlusBuzzer"), onclick: function () { q.fragen.push(SQ.neueFrage("buzzer")); speichereSpaeter(); zeichneEditor(); fokusLetzte(); } }),
      h("button", { class: "knopf", type: "button", text: t("btnPlusMc"), onclick: function () { q.fragen.push(SQ.neueFrage("mc")); speichereSpaeter(); zeichneEditor(); fokusLetzte(); } }),
      h("button", { class: "knopf", type: "button", text: t("btnPlusEingabe"), onclick: function () { q.fragen.push(SQ.neueFrage("eingabe")); speichereSpaeter(); zeichneEditor(); fokusLetzte(); } })
    ));
  }
  function fokusLetzte() { var l = document.querySelectorAll(".frage-edit textarea"); if (l.length) { l[l.length - 1].focus(); l[l.length - 1].scrollIntoView({ block: "center" }); } }
  function zahlFeld(label, wert, setze) {
    return h("label", { class: "zeile-label" }, h("span", { text: label }),
      h("input", { class: "zahl-eingabe", type: "number", step: "1", value: wert, oninput: function () { var n = Number(this.value); if (this.value !== "" && isFinite(n)) { setze(n); speichereSpaeter(); } } }));
  }
  function haken(label, wert, setze) {
    return h("label", { class: "haken" }, h("input", { type: "checkbox", checked: !!wert, onchange: function () { setze(this.checked); speichereSpaeter(); } }), " ", h("span", { text: label }));
  }

  function frageKarte(f, i) {
    var q = aktuell, n = q.fragen.length;
    function neu() { speichereSpaeter(); zeichneEditor(); }
    var kopf = h("div", { class: "frage-edit-kopf" },
      h("strong", { text: t("frageNr", i + 1) }),
      h("select", { class: "eingabe", "aria-label": t("frageTyp"), onchange: function () {
        f.typ = SQ.normTyp(this.value);
        if (f.typ === "mc" && f.optionen.length < 2) f.optionen = ["", "", "", ""];
        neu();
      } },
        h("option", { value: "buzzer", selected: f.typ === "buzzer", text: t("typBuzzer") }),
        h("option", { value: "mc", selected: f.typ === "mc", text: t("typMc") }),
        h("option", { value: "eingabe", selected: f.typ === "eingabe", text: t("typEingabe") })
      ),
      h("span", { class: "abstand" }),
      h("button", { class: "mini-knopf", type: "button", title: t("nachOben"), "aria-label": t("nachOben"), disabled: i === 0, text: "▲", onclick: function () { q.fragen.splice(i - 1, 0, q.fragen.splice(i, 1)[0]); neu(); } }),
      h("button", { class: "mini-knopf", type: "button", title: t("nachUnten"), "aria-label": t("nachUnten"), disabled: i === n - 1, text: "▼", onclick: function () { q.fragen.splice(i + 1, 0, q.fragen.splice(i, 1)[0]); neu(); } }),
      h("button", { class: "mini-knopf", type: "button", title: t("btnDuplizieren"), "aria-label": t("btnDuplizieren"), text: "⧉", onclick: function () { var k = JSON.parse(JSON.stringify(f)); k.id = SQ.zufall(8); q.fragen.splice(i + 1, 0, k); neu(); } }),
      h("button", { class: "mini-knopf gefahr-leise", type: "button", title: t("btnLoeschen"), "aria-label": t("btnLoeschen"), text: "✕", onclick: function () { if ((f.text || f.antwort) && !confirm(t("frageLoeschenFrage"))) return; q.fragen.splice(i, 1); neu(); } })
    );
    var koerper = h("div", { class: "frage-edit-koerper" },
      h("label", { class: "feld" }, h("span", { class: "feld-label", text: t("frageText") }),
        h("textarea", { class: "eingabe", rows: "2", maxlength: "2000", value: f.text, oninput: function () { f.text = this.value; speichereSpaeter(); } }))
    );
    if (f.typ !== "mc") {
      koerper.appendChild(h("label", { class: "feld" }, h("span", { class: "feld-label", text: f.typ === "eingabe" ? t("antwortEingabeHost") : t("antwortNurHost") }),
        h("input", { class: "eingabe", type: "text", maxlength: "1000", value: f.antwort, oninput: function () { f.antwort = this.value; speichereSpaeter(); } })));
    } else {
      var opts = h("div", { class: "optionen-edit", role: "radiogroup", "aria-label": t("optionen") });
      f.optionen.forEach(function (o, oi) {
        opts.appendChild(h("div", { class: "option-edit" },
          h("label", { class: "option-richtig", title: t("richtigMarkieren") },
            h("input", { type: "radio", name: "richtig-" + f.id, checked: f.richtig === oi, onchange: function () { f.richtig = oi; f.antwort = f.optionen[oi]; speichereSpaeter(); } }),
            h("span", { class: "option-buchstabe b" + oi, text: "ABCDEF"[oi] })),
          h("input", { class: "eingabe", type: "text", maxlength: "300", value: o, "aria-label": t("option") + " " + "ABCDEF"[oi], oninput: function () { f.optionen[oi] = this.value; if (f.richtig === oi) f.antwort = this.value; speichereSpaeter(); } }),
          f.optionen.length > 2 ? h("button", { class: "mini-knopf", type: "button", title: t("optionWeg"), "aria-label": t("optionWeg"), text: "✕", onclick: function () { f.optionen.splice(oi, 1); if (f.richtig >= f.optionen.length || f.richtig === oi) f.richtig = 0; else if (f.richtig > oi) f.richtig--; neu(); } }) : null
        ));
      });
      koerper.appendChild(h("div", { class: "feld" }, h("span", { class: "feld-label", text: t("optionenLabel") }), opts,
        f.optionen.length < 6 ? h("button", { class: "link-knopf", type: "button", text: t("optionDazu"), onclick: function () { f.optionen.push(""); neu(); } }) : null));
    }
    var zeile = h("div", { class: "einstellungen" },
      q.einstellungen.board ? h("label", { class: "zeile-label" }, h("span", { text: t("kategorie") }),
        h("input", { class: "eingabe kategorie-eingabe", type: "text", maxlength: "60", list: "edKategorien", value: f.kategorie || "", oninput: function () { f.kategorie = this.value; speichereSpaeter(); } })) : null,
      h("label", { class: "zeile-label" }, h("span", { text: q.einstellungen.board ? t("punkteKachel") : t("punkteFrage") }),
        h("input", { class: "zahl-eingabe", type: "number", step: "1", value: f.punkte === null ? "" : f.punkte, placeholder: String(q.einstellungen.plus), oninput: function () { f.punkte = this.value === "" ? null : Number(this.value); speichereSpaeter(); } })),
      f.typ !== "buzzer" ? h("label", { class: "zeile-label" + (aktuell && aktuell.einstellungen.zeitAuto ? "" : " inaktiv") }, h("span", { text: aktuell && aktuell.einstellungen.zeitAuto ? t("zeitFrage") : t("zeitFrageAus") }),
        h("input", { class: "zahl-eingabe", type: "number", min: "0", max: "600", step: "1", value: f.zeit || "", placeholder: "–", oninput: function () { var z = parseInt(this.value, 10); f.zeit = z > 0 ? Math.min(600, z) : null; speichereSpaeter(); } })) : null
    );
    koerper.appendChild(zeile);
    koerper.appendChild(bildFeld(f));
    return h("div", { class: "karte frage-edit" + (f.typ === "mc" ? " ist-mc" : f.typ === "eingabe" ? " ist-eingabe" : "") }, kopf, koerper);
  }

  function bildFeld(f) {
    var vorschau = h("div", { class: "bild-vorschau" });
    var fehler = h("span", { class: "warnung" });
    var urlIn = h("input", { class: "eingabe", type: "url", placeholder: "https://…", value: /^data:/.test(f.bild) ? "" : f.bild, oninput: function () {
      var u = this.value.trim(); f.bild = SQ.sichereBildUrl(u); fehler.textContent = u && !f.bild ? t("errBildUrl") : ""; zeigeVorschau(); speichereSpaeter();
    } });
    var datei = h("input", { type: "file", accept: "image/*", hidden: true, onchange: function () {
      var d = this.files[0]; this.value = ""; if (!d) return;
      fehler.textContent = t("bildWirdVerkleinert");
      SQ.bildZuDatenUrl(d).then(function (url) { f.bild = url; urlIn.value = ""; fehler.textContent = ""; zeigeVorschau(); speichereSpaeter(); }, function (e) { fehler.textContent = e.message; });
    } });
    function zeigeVorschau() {
      SQ.leere(vorschau);
      if (!f.bild) return;
      vorschau.appendChild(h("img", { src: f.bild, alt: "" }));
      vorschau.appendChild(h("div", { class: "klein" },
        /^data:/.test(f.bild) ? t("bildHochgeladen", Math.round(f.bild.length / 1024)) + " " : "",
        h("button", { class: "link-knopf", type: "button", text: t("bildEntfernen"), onclick: function () { f.bild = ""; urlIn.value = ""; zeigeVorschau(); speichereSpaeter(); } })));
    }
    zeigeVorschau();
    return h("div", { class: "feld bild-feld" },
      h("span", { class: "feld-label", text: t("bildOptional") }),
      h("div", { class: "link-zeile" }, urlIn, h("button", { class: "knopf leise", type: "button", text: t("btnBildHochladen"), onclick: function () { datei.click(); } }), datei),
      fehler, vorschau);
  }

  SQ.beiSprache(function () {
    if (SQ.$("tab-quizze").classList.contains("aktiv")) zeigeListe();
    if (SQ.$("tab-editor").classList.contains("aktiv")) zeichneEditor();
  });
  zeigeListe();
})();
