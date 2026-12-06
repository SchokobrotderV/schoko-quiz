/* Schoko-Quiz – Quizze speichern (IndexedDB → localStorage → nur Arbeitsspeicher), CSV- und JSON-Import/Export */
(function () {
  "use strict";
  var SQ = window.SQ;

  // ---------- Datenmodell ----------
  SQ.neueEinstellungen = function () {
    return { plus: 1, minus: 0, sperreFalsche: true, reiheNachFalsch: true, autoFreigabe: true, autoAufloesen: true, board: false, boardAbzug: false, boardAbzugAlle: false, boardWaehler: false, zeitAuto: false };
  };
  // Fragetypen: "buzzer" (wer zuerst drückt), "mc" (Multiple Choice), "eingabe" (alle tippen ihre Antwort ein)
  SQ.normTyp = function (typ) { return typ === "mc" || typ === "eingabe" ? typ : "buzzer"; };
  SQ.neueFrage = function (typ) {
    return { id: SQ.zufall(8), typ: SQ.normTyp(typ), text: "", antwort: "", optionen: typ === "mc" ? ["", "", "", ""] : [], richtig: 0, punkte: null, zeit: null, bild: "", kategorie: "" };
  };
  SQ.neuesQuiz = function (titel) {
    var jetzt = new Date().toISOString();
    return { id: "q" + Date.now().toString(36) + SQ.zufall(4), titel: titel || SQ.t("neuesQuizTitel"), erstellt: jetzt, geaendert: jetzt, einstellungen: SQ.neueEinstellungen(), fragen: [] };
  };
  // Bringt ein (importiertes) Quiz in eine saubere Form
  SQ.saeubereQuiz = function (q) {
    if (!q || typeof q !== "object") return null;
    var neu = SQ.neuesQuiz(String(q.titel || q.title || "").slice(0, 120) || undefined);
    if (typeof q.id === "string" && /^[\w-]{3,40}$/.test(q.id)) neu.id = q.id;
    if (q.erstellt) neu.erstellt = String(q.erstellt);
    var e = q.einstellungen || {};
    neu.einstellungen = {
      plus: zahl(e.plus, 1), minus: zahl(e.minus, 0),
      sperreFalsche: e.sperreFalsche !== false, reiheNachFalsch: e.reiheNachFalsch !== false, autoFreigabe: e.autoFreigabe !== false, autoAufloesen: e.autoAufloesen !== false,
      board: e.board === true, boardAbzug: e.boardAbzug === true, boardAbzugAlle: e.boardAbzugAlle === true, boardWaehler: e.boardWaehler === true, zeitAuto: e.zeitAuto === true
    };
    neu.fragen = (Array.isArray(q.fragen) ? q.fragen : []).map(saeubereFrage).filter(Boolean);
    return neu;
  };
  function zahl(v, def) { var n = Number(v); return isFinite(n) && String(v).trim() !== "" && v !== null ? Math.round(n * 100) / 100 : def; }
  function saeubereFrage(f) {
    if (!f || typeof f !== "object") return null;
    var n = SQ.neueFrage(f.typ);
    if (typeof f.id === "string" && /^[\w-]{1,20}$/.test(f.id)) n.id = f.id;
    n.text = String(f.text || "").slice(0, 2000);
    n.antwort = String(f.antwort || "").slice(0, 1000);
    if (n.typ === "mc") {
      n.optionen = (Array.isArray(f.optionen) ? f.optionen : []).map(function (o) { return String(o || "").slice(0, 300); }).slice(0, 6);
      while (n.optionen.length < 2) n.optionen.push("");
      var r = parseInt(f.richtig, 10); n.richtig = r >= 0 && r < n.optionen.length ? r : 0;
    }
    n.punkte = f.punkte === null || f.punkte === undefined || f.punkte === "" ? null : zahl(f.punkte, null);
    n.zeit = f.zeit === null || f.zeit === undefined || f.zeit === "" ? null : Math.max(0, Math.min(600, parseInt(f.zeit, 10) || 0)) || null;
    n.bild = SQ.sichereBildUrl(f.bild);
    n.kategorie = String(f.kategorie || f.category || "").replace(/\s+/g, " ").trim().slice(0, 60);
    return n;
  }

  // ---------- Speicher-Schicht ----------
  var DB_NAME = "schoko-quiz", STORE = "quizze", LS_KEY = "sq-quizze";
  var modus = null; // "idb" | "ls" | "mem"
  var db = null, mem = {};
  SQ.speicherModus = function () { return modus; };

  function oeffneIdb() {
    return new Promise(function (ok, nein) {
      var fertig = false;
      var timer = setTimeout(function () { if (!fertig) { fertig = true; nein(new Error("timeout")); } }, 2500);
      try {
        var req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = function () { req.result.createObjectStore(STORE, { keyPath: "id" }); };
        req.onsuccess = function () { if (fertig) return; fertig = true; clearTimeout(timer); ok(req.result); };
        req.onerror = function () { if (fertig) return; fertig = true; clearTimeout(timer); nein(req.error); };
        req.onblocked = function () { if (fertig) return; fertig = true; clearTimeout(timer); nein(new Error("blocked")); };
      } catch (e) { fertig = true; clearTimeout(timer); nein(e); }
    });
  }
  var bereit = null;
  SQ.speicherBereit = function () {
    if (bereit) return bereit;
    bereit = oeffneIdb().then(function (d) { db = d; modus = "idb"; }, function () {
      try { localStorage.setItem("sq-test", "1"); localStorage.removeItem("sq-test"); modus = "ls"; } catch (e) { modus = "mem"; }
    });
    return bereit;
  };
  function idbTx(art, fn) {
    return new Promise(function (ok, nein) {
      try {
        var tx = db.transaction(STORE, art), st = tx.objectStore(STORE), erg;
        var r = fn(st);
        if (r) r.onsuccess = function () { erg = r.result; };
        tx.oncomplete = function () { ok(erg); };
        tx.onerror = function () { nein(tx.error); };
        tx.onabort = function () { nein(tx.error || new Error("abort")); };
      } catch (e) { nein(e); }
    });
  }
  function lsAlle() { return SQ.json(SQ.ls.get(LS_KEY, "{}"), {}); }

  SQ.alleQuizze = function () {
    return SQ.speicherBereit().then(function () {
      var p;
      if (modus === "idb") p = idbTx("readonly", function (st) { return st.getAll(); });
      else if (modus === "ls") p = Promise.resolve(Object.keys(lsAlle()).map(function (k) { return lsAlle()[k]; }));
      else p = Promise.resolve(Object.keys(mem).map(function (k) { return mem[k]; }));
      return p.then(function (l) { return (l || []).sort(function (a, b) { return String(b.geaendert).localeCompare(String(a.geaendert)); }); });
    });
  };
  SQ.ladeQuiz = function (id) {
    return SQ.speicherBereit().then(function () {
      if (modus === "idb") return idbTx("readonly", function (st) { return st.get(id); });
      if (modus === "ls") return lsAlle()[id] || null;
      return mem[id] || null;
    });
  };
  SQ.speichereQuiz = function (q) {
    q.geaendert = new Date().toISOString();
    var kopie = JSON.parse(JSON.stringify(q));
    return SQ.speicherBereit().then(function () {
      if (modus === "idb") return idbTx("readwrite", function (st) { return st.put(kopie); });
      if (modus === "ls") {
        var alle = lsAlle(); alle[q.id] = kopie;
        if (!SQ.ls.set(LS_KEY, JSON.stringify(alle))) throw new Error("voll");
        return;
      }
      mem[q.id] = kopie;
    });
  };
  SQ.loescheQuiz = function (id) {
    return SQ.speicherBereit().then(function () {
      if (modus === "idb") return idbTx("readwrite", function (st) { return st.delete(id); });
      if (modus === "ls") { var alle = lsAlle(); delete alle[id]; SQ.ls.set(LS_KEY, JSON.stringify(alle)); return; }
      delete mem[id];
    });
  };

  // ---------- JSON-Sicherung ----------
  SQ.exportJson = function (quizze) {
    return JSON.stringify({ format: "schoko-quiz", version: 1, exportiert: new Date().toISOString(), quizze: quizze }, null, 2);
  };
  SQ.importJson = function (text) {
    var d = JSON.parse(String(text).replace(/^﻿/, ""));
    var liste = Array.isArray(d) ? d : (d && Array.isArray(d.quizze) ? d.quizze : (d && Array.isArray(d.fragen) ? [d] : null));
    if (!liste) throw new Error(SQ.t("errKeinQuizJson"));
    return liste.map(SQ.saeubereQuiz).filter(Boolean);
  };

  // ---------- CSV ----------
  // Text aus Datei: UTF-8 (mit/ohne BOM), sonst Windows-1252 (so speichert Excel „CSV (Trennzeichen-getrennt)“)
  SQ.dekodiereText = function (buffer) {
    var bytes = new Uint8Array(buffer);
    try { return new TextDecoder("utf-8", { fatal: true }).decode(bytes).replace(/^﻿/, ""); }
    catch (e) { try { return new TextDecoder("windows-1252").decode(bytes); } catch (e2) { return new TextDecoder().decode(bytes); } }
  };
  SQ.parseCsv = function (text) {
    text = String(text).replace(/^﻿/, "");
    var ersteZeile = text.split(/\r?\n/)[0] || "";
    var trenner = zaehle(ersteZeile, "\t") ? "\t" : (zaehle(ersteZeile, ";") >= zaehle(ersteZeile, ",") ? ";" : ",");
    if (!zaehle(ersteZeile, trenner)) trenner = ";";
    var zeilen = [], zeile = [], feld = "", inQ = false, i = 0, c;
    for (; i < text.length; i++) {
      c = text[i];
      if (inQ) {
        if (c === '"') { if (text[i + 1] === '"') { feld += '"'; i++; } else inQ = false; }
        else feld += c;
      } else if (c === '"' && feld === "") inQ = true;
      else if (c === trenner) { zeile.push(feld); feld = ""; }
      else if (c === "\n" || c === "\r") {
        if (c === "\r" && text[i + 1] === "\n") i++;
        zeile.push(feld); zeilen.push(zeile); zeile = []; feld = "";
      } else feld += c;
    }
    if (feld !== "" || zeile.length) { zeile.push(feld); zeilen.push(zeile); }
    return { trenner: trenner, zeilen: zeilen };
  };
  function zaehle(s, z) { return s.split(z).length - 1; }

  var SPALTEN = {
    typ: ["typ", "type", "art"],
    text: ["frage", "question", "fragetext"],
    antwort: ["antwort", "answer", "lösung", "loesung", "solution"],
    a: ["a", "option a", "antwort a"], b: ["b", "option b", "antwort b"], c: ["c", "option c", "antwort c"], d: ["d", "option d", "antwort d"],
    e: ["e", "option e"], f: ["f", "option f"],
    richtig: ["richtig", "correct", "richtige", "korrekt"],
    punkte: ["punkte", "points", "pkt"],
    zeit: ["zeit", "time", "sekunden", "seconds", "zeitlimit"],
    bild: ["bild", "image", "bild-url", "bild url", "image url", "bildurl"],
    kategorie: ["kategorie", "category", "kat"]
  };
  var STANDARD_REIHENFOLGE = ["typ", "text", "antwort", "a", "b", "c", "d", "richtig", "punkte", "zeit", "bild", "kategorie"];

  // Liefert { fragen: [...], fehler: ["Zeile 4: …"] }
  SQ.csvZuFragen = function (text) {
    var p = SQ.parseCsv(text), zeilen = p.zeilen.filter(function (z) { return z.some(function (f) { return String(f).trim() !== ""; }); });
    var fehler = [], fragen = [];
    if (!zeilen.length) return { fragen: [], fehler: [SQ.t("csvLeer")] };
    // Kopfzeile erkennen
    var kopf = zeilen[0].map(function (s) { return String(s).trim().toLowerCase(); });
    var index = {}, hatKopf = false;
    kopf.forEach(function (name, i) {
      Object.keys(SPALTEN).forEach(function (k) { if (SPALTEN[k].indexOf(name) >= 0 && index[k] === undefined) { index[k] = i; hatKopf = true; } });
    });
    if (!hatKopf || index.text === undefined) { index = {}; STANDARD_REIHENFOLGE.forEach(function (k, i) { index[k] = i; }); hatKopf = false; }
    var start = hatKopf ? 1 : 0;
    // Zeilennummern für Fehlermeldungen: Original-Zeilen zählen
    for (var z = start; z < zeilen.length; z++) {
      var r = zeilen[z], nr = p.zeilen.indexOf(r) + 1;
      var hol = function (k) { return index[k] === undefined ? "" : String(r[index[k]] === undefined ? "" : r[index[k]]).trim(); };
      var text = hol("text");
      if (!text) { fehler.push(SQ.t("csvZeile", nr) + SQ.t("csvOhneFrage")); continue; }
      var optionen = ["a", "b", "c", "d", "e", "f"].map(hol);
      while (optionen.length && !optionen[optionen.length - 1]) optionen.pop();
      var typRoh = hol("typ").toLowerCase().replace(/[\s_-]/g, "");
      var typ;
      if (/^(mc|multiplechoice|auswahl|choice|quiz)$/.test(typRoh)) typ = "mc";
      else if (/^(eingabe|eintippen|antworteintippen|tippen|schreiben|typed|typeanswer|typetheanswer|input)$/.test(typRoh)) typ = "eingabe";
      else if (/^(buzzer|frei|free|open|offen|text)$/.test(typRoh)) typ = "buzzer";
      else if (typRoh) { fehler.push(SQ.t("csvZeile", nr) + SQ.t("csvTypUnbekannt", hol("typ"))); continue; }
      else typ = optionen.filter(Boolean).length >= 2 ? "mc" : "buzzer";
      var f = SQ.neueFrage(typ);
      f.text = text.slice(0, 2000);
      f.antwort = hol("antwort").slice(0, 1000);
      if (typ === "mc") {
        if (optionen.filter(Boolean).length < 2 || optionen.some(function (o) { return !o; })) { fehler.push(SQ.t("csvZeile", nr) + SQ.t("csvZuWenigOptionen")); continue; }
        f.optionen = optionen;
        var ri = hol("richtig"), idx = -1;
        if (/^[a-f]$/i.test(ri)) idx = ri.toUpperCase().charCodeAt(0) - 65;
        else if (/^[1-6]$/.test(ri)) idx = parseInt(ri, 10) - 1;
        else if (ri) idx = optionen.map(function (o) { return o.toLowerCase(); }).indexOf(ri.toLowerCase());
        if (idx < 0 || idx >= optionen.length) { fehler.push(SQ.t("csvZeile", nr) + SQ.t("csvRichtigFehlt")); continue; }
        f.richtig = idx;
        if (!f.antwort) f.antwort = optionen[idx];
      }
      var pk = hol("punkte").replace(",", ".");
      if (pk) { if (isFinite(Number(pk))) f.punkte = Number(pk); else fehler.push(SQ.t("csvZeile", nr) + SQ.t("csvPunkteUngueltig")); }
      var zt = hol("zeit");
      if (zt) { var zn = parseInt(zt, 10); if (zn > 0) f.zeit = Math.min(600, zn); }
      var bild = hol("bild");
      if (bild) { f.bild = SQ.sichereBildUrl(bild); if (!f.bild) fehler.push(SQ.t("csvZeile", nr) + SQ.t("csvBildUngueltig")); }
      f.kategorie = hol("kategorie").slice(0, 60);
      fragen.push(f);
    }
    return { fragen: fragen, fehler: fehler };
  };

  function csvFeld(s) { s = String(s === null || s === undefined ? "" : s); return /[;"\r\n\t]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }
  SQ.fragenZuCsv = function (fragen) {
    var en = SQ.sprache === "en";
    var kopf = en ? ["Type", "Question", "Answer", "A", "B", "C", "D", "Correct", "Points", "Time", "Image", "Category"]
                  : ["Typ", "Frage", "Antwort", "A", "B", "C", "D", "Richtig", "Punkte", "Zeit", "Bild", "Kategorie"];
    var zeilen = [kopf.join(";")];
    fragen.forEach(function (f) {
      var o = f.optionen || [];
      zeilen.push([f.typ, f.text, f.antwort, o[0], o[1], o[2], o[3], f.typ === "mc" ? "ABCDEF"[f.richtig] : "", f.punkte === null ? "" : f.punkte, f.zeit || "", /^data:/.test(f.bild || "") ? "" : (f.bild || ""), f.kategorie || ""].map(csvFeld).join(";"));
    });
    return "﻿" + zeilen.join("\r\n") + "\r\n";
  };
  SQ.csvVorlage = function () {
    var en = SQ.sprache === "en";
    var bsp = en ? [
      { typ: "buzzer", text: "What is the capital of Austria?", antwort: "Vienna", optionen: [], punkte: null, zeit: null, bild: "", kategorie: "Geography" },
      { typ: "mc", text: "What colour is a ripe lemon?", antwort: "", optionen: ["Green", "Yellow", "Blue", "Purple"], richtig: 1, punkte: null, zeit: 20, bild: "", kategorie: "Nature" },
      { typ: "mc", text: "How many legs does a spider have?", antwort: "", optionen: ["6", "8", "10"], richtig: 1, punkte: 2, zeit: 15, bild: "", kategorie: "Nature" },
      { typ: "eingabe", text: "Which country is famous for Swiss chocolate?", antwort: "Switzerland", optionen: [], punkte: null, zeit: 30, bild: "", kategorie: "Geography" }
    ] : [
      { typ: "buzzer", text: "Wie heißt die Hauptstadt von Österreich?", antwort: "Wien", optionen: [], punkte: null, zeit: null, bild: "", kategorie: "Erdkunde" },
      { typ: "mc", text: "Welche Farbe hat eine reife Zitrone?", antwort: "", optionen: ["Grün", "Gelb", "Blau", "Lila"], richtig: 1, punkte: null, zeit: 20, bild: "", kategorie: "Natur" },
      { typ: "mc", text: "Wie viele Beine hat eine Spinne?", antwort: "", optionen: ["6", "8", "10"], richtig: 1, punkte: 2, zeit: 15, bild: "", kategorie: "Natur" },
      { typ: "eingabe", text: "Wie heißt die Hauptstadt der Schweiz? (Antwort eintippen)", antwort: "Bern", optionen: [], punkte: null, zeit: 30, bild: "", kategorie: "Erdkunde" }
    ];
    return SQ.fragenZuCsv(bsp);
  };

  // ---------- Bilder verkleinern (Upload → Daten-URL) ----------
  SQ.bildZuDatenUrl = function (datei) {
    var max = SQ.K.bildMaxBytes || 350000, kante = SQ.K.bildMaxKante || 1024;
    return new Promise(function (ok, nein) {
      if (!/^image\//.test(datei.type)) return nein(new Error(SQ.t("errKeinBild")));
      var fr = new FileReader();
      fr.onerror = function () { nein(fr.error); };
      fr.onload = function () {
        var url = fr.result;
        // klein genug und gängiges Format: so lassen (GIF bleibt animiert)
        if (url.length <= max && /^data:image\/(png|jpe?g|gif|webp);/i.test(url)) return ok(url);
        var img = new Image();
        img.onerror = function () { nein(new Error(SQ.t("errKeinBild"))); };
        img.onload = function () {
          var k = kante, q = 0.85, erg = "";
          for (var versuch = 0; versuch < 12; versuch++) {
            var s = Math.min(1, k / Math.max(img.naturalWidth, img.naturalHeight));
            var c = document.createElement("canvas");
            c.width = Math.max(1, Math.round(img.naturalWidth * s)); c.height = Math.max(1, Math.round(img.naturalHeight * s));
            var g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
            erg = c.toDataURL("image/jpeg", q);
            if (erg.length <= max) return ok(erg);
            if (q > 0.55) q -= 0.1; else k = Math.round(k * 0.8);
          }
          nein(new Error(SQ.t("errBildZuGross")));
        };
        img.src = url;
      };
      fr.readAsDataURL(datei);
    });
  };

  // ---------- Beispiel-Quiz ----------
  SQ.beispielQuiz = function () {
    var en = SQ.sprache === "en";
    var q = SQ.neuesQuiz(en ? "Sample quiz" : "Beispiel-Quiz");
    var f = [
      ["buzzer", en ? "Which planet is known as the Red Planet?" : "Welcher Planet wird „Roter Planet“ genannt?", en ? "Mars" : "Mars"],
      ["mc", en ? "How many minutes are in a day?" : "Wie viele Minuten hat ein Tag?", "", ["1240", "1440", "1600", "2400"], 1, 20],
      ["buzzer", en ? "What is the largest ocean on Earth?" : "Wie heißt der größte Ozean der Erde?", en ? "Pacific Ocean" : "Pazifik (Pazifischer Ozean)"],
      ["mc", en ? "Which of these is NOT a primary colour (light)?" : "Welche dieser Farben ist KEINE Grundfarbe des Lichts?", "", en ? ["Red", "Green", "Yellow", "Blue"] : ["Rot", "Grün", "Gelb", "Blau"], 2, 15],
      ["buzzer", en ? "From the seeds of which plant is chocolate made?" : "Aus den Samen welcher Pflanze wird Schokolade gemacht?", en ? "Cacao tree (cocoa beans)" : "Kakaobaum (Kakaobohnen)"],
      ["eingabe", en ? "Type it in: which sweet is made of sugar, gelatine and air and often toasted over a campfire?" : "Eintippen: Welche Süßigkeit aus Zucker, Gelatine und Luft röstet man gern am Lagerfeuer?", en ? "Marshmallow" : "Marshmallow", null, null, 30]
    ];
    q.fragen = f.map(function (x) {
      var n = SQ.neueFrage(x[0]); n.text = x[1]; n.antwort = x[2] || "";
      if (x[0] === "eingabe") n.zeit = x[5];
      if (x[0] === "mc") { n.optionen = x[3]; n.richtig = x[4]; n.zeit = x[5]; n.antwort = x[3][x[4]]; }
      return n;
    });
    return q;
  };
})();
