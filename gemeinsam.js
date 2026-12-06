/* Schoko-Quiz – gemeinsame Helfer für alle Seiten (Sprache, Hell/Dunkel, Speicher, Ton, Verbindung, QR) */
(function () {
  "use strict";
  var SQ = window.SQ = window.SQ || {};
  var K = SQ.K = window.SQ_KONFIG || {};

  // ---------- Speicher (immer mit try/catch: privater Modus, blockierter Speicher …) ----------
  SQ.ls = {
    get: function (k, def) { try { var v = localStorage.getItem(k); return v === null ? def : v; } catch (e) { return def; } },
    set: function (k, v) { try { localStorage.setItem(k, v); return true; } catch (e) { return false; } },
    del: function (k) { try { localStorage.removeItem(k); } catch (e) { } }
  };
  SQ.ss = {
    get: function (k, def) { try { var v = sessionStorage.getItem(k); return v === null ? def : v; } catch (e) { return def; } },
    set: function (k, v) { try { sessionStorage.setItem(k, v); return true; } catch (e) { return false; } },
    del: function (k) { try { sessionStorage.removeItem(k); } catch (e) { } }
  };
  SQ.json = function (s, def) { try { var v = JSON.parse(s); return v === null || v === undefined ? def : v; } catch (e) { return def; } };

  // ---------- Version (steht im <meta name="sq-version"> der Seite, gesetzt von werkzeuge\version.ps1) ----------
  SQ.version = (function () { var m = document.querySelector('meta[name="sq-version"]'); return (m && m.getAttribute("content")) || "?"; })();

  // ---------- Sprache ----------
  // Ersatz für einen fehlenden Text: Schlüssel ohne Vorsilbe in Wörter zerlegen ("einstBoardAbzug" -> "Board Abzug").
  SQ.ersatzText = function (key) {
    var s = String(key || "").replace(/^(btn|einst|err|anz|rm|bz|csv|tab)(?=[A-Z])/, "").replace(/([a-zäöüß0-9])([A-ZÄÖÜ])/g, "$1 $2").trim();
    return s ? s.charAt(0).toUpperCase() + s.slice(1) : "…";
  };
  var sp = SQ.ls.get("sq-sprache", "");
  if (sp !== "de" && sp !== "en") sp = /^en\b/i.test(navigator.language || "") && !/^de/i.test(navigator.language || "") ? "en" : "de";
  SQ.sprache = sp;
  var spracheHoerer = [];
  // Fehlt ein Text (z. B. alte texte.js aus dem Browser-Cache), nie den rohen Schlüssel zeigen:
  // erst die andere Sprache, sonst eine Warnung in der Konsole und ein lesbarer Ersatz aus dem Schlüssel.
  var gewarnt = {};
  SQ.t = function (key) {
    var e = (SQ.TEXTE || {})[key];
    var nr = SQ.sprache === "en" ? 1 : 0;
    var s = e && typeof e[nr] === "string" && e[nr] ? e[nr] : (e && typeof e[1 - nr] === "string" && e[1 - nr] ? e[1 - nr] : null);
    if (s === null) {
      if (!gewarnt[key]) { gewarnt[key] = true; try { console.warn("Schoko-Quiz: Text fehlt für „" + key + "“ (Version " + SQ.version + ")"); } catch (x) { } }
      s = SQ.ersatzText(key);
    }
    for (var i = 1; i < arguments.length; i++) s = s.split("{" + (i - 1) + "}").join(String(arguments[i]));
    return s;
  };
  SQ.wendeSpracheAn = function () {
    document.documentElement.lang = SQ.sprache;
    document.querySelectorAll("[data-i18n]").forEach(function (el) { el.textContent = SQ.t(el.getAttribute("data-i18n")); });
    document.querySelectorAll("[data-i18n-ph]").forEach(function (el) { el.setAttribute("placeholder", SQ.t(el.getAttribute("data-i18n-ph"))); });
    document.querySelectorAll("[data-i18n-title]").forEach(function (el) { el.setAttribute("title", SQ.t(el.getAttribute("data-i18n-title"))); el.setAttribute("aria-label", SQ.t(el.getAttribute("data-i18n-title"))); });
    document.querySelectorAll("[data-version]").forEach(function (el) { el.textContent = SQ.t("versionHinweis", SQ.version); });
    document.querySelectorAll("[data-sprache]").forEach(function (b) { b.classList.toggle("aktiv", b.getAttribute("data-sprache") === SQ.sprache); b.setAttribute("aria-pressed", b.getAttribute("data-sprache") === SQ.sprache); });
    spracheHoerer.forEach(function (f) { f(); });
  };
  SQ.beiSprache = function (f) { spracheHoerer.push(f); };
  SQ.setzeSprache = function (s) { SQ.sprache = s; SQ.ls.set("sq-sprache", s); SQ.wendeSpracheAn(); };

  // ---------- Hell / Dunkel ----------
  SQ.wendeThemeAn = function () {
    var th = SQ.ls.get("sq-theme", "auto");
    if (th === "light" || th === "dark") document.documentElement.setAttribute("data-theme", th);
    else document.documentElement.removeAttribute("data-theme");
    document.querySelectorAll("[data-theme-wahl]").forEach(function (b) { b.classList.toggle("aktiv", b.getAttribute("data-theme-wahl") === th); b.setAttribute("aria-pressed", b.getAttribute("data-theme-wahl") === th); });
  };

  // ---------- kleine DOM-Hilfe: h("div", {class:"x", onclick: f}, "Text", kind) ----------
  SQ.h = function (tag, props) {
    var el = document.createElement(tag);
    if (props) Object.keys(props).forEach(function (k) {
      var v = props[k];
      if (v === null || v === undefined || v === false) return;
      if (k.slice(0, 2) === "on" && typeof v === "function") el.addEventListener(k.slice(2), v);
      else if (k === "class") el.className = v;
      else if (k === "text") el.textContent = v;
      else if (k === "value") el.value = v;
      else if (k === "html") el.innerHTML = v; // nur für selbst erzeugtes Markup (z. B. QR-SVG)
      else if (k in el && typeof v !== "string") el[k] = v;
      else el.setAttribute(k, v === true ? "" : v);
    });
    for (var i = 2; i < arguments.length; i++) anhaengen(el, arguments[i]);
    return el;
  };
  function anhaengen(el, k) {
    if (k === null || k === undefined || k === false) return;
    if (Array.isArray(k)) { k.forEach(function (x) { anhaengen(el, x); }); return; }
    el.appendChild(typeof k === "object" ? k : document.createTextNode(String(k)));
  }
  SQ.$ = function (id) { return document.getElementById(id); };
  SQ.leere = function (el) { while (el.firstChild) el.removeChild(el.firstChild); return el; };

  SQ.zufall = function (n, alphabet) {
    alphabet = alphabet || "abcdefghijkmnpqrstuvwxyz23456789";
    var a = new Uint32Array(n), s = "";
    (window.crypto || window.msCrypto).getRandomValues(a);
    for (var i = 0; i < n; i++) s += alphabet[a[i] % alphabet.length];
    return s;
  };
  SQ.CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // ohne I, L, O, 0, 1 (verwechselbar)
  SQ.normCode = function (s) { return String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8); };
  // Antworten vergleichen: Groß/klein, Leerzeichen und Umlaut-Schreibweise (ä/ae, ö/oe, ü/ue, ß/ss) egal
  SQ.normAntwort = function (s) {
    s = String(s || "");
    try { s = s.normalize("NFC"); } catch (e) { }
    return s.toLowerCase().replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss").replace(/\s+/g, ""); // auch „Mäuse speck“ = „Mäusespeck“
  };
  // Quiz-Board zeichnen (Host: mit Klick auf Kacheln, Anzeige/Spieler: nur ansehen)
  // board = { kategorien: [{ name, kacheln: [{ nr, wert, gespielt, namen }] }] }
  SQ.boardGitter = function (board, klick) {
    var h = SQ.h, t = SQ.t, kats = board.kategorien || [], zeilen = 0;
    kats.forEach(function (k) { zeilen = Math.max(zeilen, k.kacheln.length); });
    var gitter = h("div", { class: "board", style: "--spalten:" + Math.max(1, kats.length) });
    kats.forEach(function (k) { gitter.appendChild(h("div", { class: "board-kopf", text: k.name || t("boardOhneKategorie") })); });
    for (var r = 0; r < zeilen; r++) {
      kats.forEach(function (k) {
        var c = k.kacheln[r];
        if (!c) { gitter.appendChild(h("div", { class: "board-leer" })); return; }
        var name = k.name || t("boardOhneKategorie");
        var label = t("boardKachel", name, c.wert) + (c.gespielt ? " – " + t("boardGespieltVon", c.namen.length ? c.namen.join(", ") : "–") : "");
        var props = { class: "board-kachel" + (c.gespielt ? " gespielt" : ""), "data-nr": String(c.nr), "aria-label": label, title: label };
        var inhalt = [h("span", { class: "board-wert", text: String(c.wert) }),
          c.gespielt ? h("span", { class: "board-namen", text: c.namen.length ? c.namen.join(", ") : "–" }) : null];
        if (klick) { props.type = "button"; props.onclick = function () { klick(c, name); }; gitter.appendChild(h.apply(null, ["button", props].concat(inhalt))); }
        else gitter.appendChild(h.apply(null, ["div", props].concat(inhalt)));
      });
    }
    return h("div", { class: "board-huelle" }, gitter);
  };
  SQ.antwortPasst = function (eingabe, loesung) { var a = SQ.normAntwort(eingabe); return !!a && a === SQ.normAntwort(loesung); };
  SQ.normName = function (s) { return String(s || "").replace(/[\u0000-\u001f\u007f<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 20); };

  // Nur sichere Bildquellen anzeigen
  SQ.sichereBildUrl = function (u) {
    u = String(u || "").trim();
    if (/^data:image\/(png|jpe?g|gif|webp|svg\+xml);base64,/i.test(u)) return u;
    if (/^https?:\/\//i.test(u)) return u;
    return "";
  };

  SQ.download = function (name, inhalt, typ) {
    var blob = inhalt instanceof Blob ? inhalt : new Blob([inhalt], { type: typ || "application/octet-stream" });
    var url = URL.createObjectURL(blob);
    var a = SQ.h("a", { href: url, download: name });
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 1000);
  };

  SQ.kopiere = function (text, knopf) {
    function ok() { if (knopf) { var alt = knopf.textContent; knopf.textContent = SQ.t("kopiert"); setTimeout(function () { knopf.textContent = alt; }, 1400); } }
    try {
      if (navigator.clipboard && window.isSecureContext) { navigator.clipboard.writeText(text).then(ok, fallback); return; }
    } catch (e) { }
    fallback();
    function fallback() {
      var ta = SQ.h("textarea", { style: "position:fixed;left:-9999px" }); ta.value = text; document.body.appendChild(ta); ta.select();
      try { document.execCommand("copy"); ok(); } catch (e) { window.prompt(SQ.t("kopierenManuell"), text); }
      ta.remove();
    }
  };

  // ---------- QR-Code (Bibliothek qrcode-generator, sonst nur Link) ----------
  SQ.qrSvg = function (text) {
    if (typeof window.qrcode !== "function") return null;
    try { var q = window.qrcode(0, "M"); q.addData(text); q.make(); return q.createSvgTag({ cellSize: 4, margin: 2, scalable: true }); } catch (e) { return null; }
  };

  // ---------- Ton (WebAudio, keine Dateien) + Vibration ----------
  var ctx = null;
  SQ.tonAn = function () { return SQ.ls.get("sq-ton", "1") === "1"; };
  SQ.setzeTon = function (an) { SQ.ls.set("sq-ton", an ? "1" : "0"); if (an) SQ.tonWecken(); };
  SQ.tonWecken = function () {
    try { if (!ctx) { var AC = window.AudioContext || window.webkitAudioContext; if (AC) ctx = new AC(); } if (ctx && ctx.state === "suspended") ctx.resume(); } catch (e) { }
  };
  function ton(folge) {
    if (!SQ.tonAn()) return;
    SQ.tonWecken(); if (!ctx) return;
    try {
      var t = ctx.currentTime;
      folge.forEach(function (n) {
        var o = ctx.createOscillator(), g = ctx.createGain();
        o.type = n.typ || "square"; o.frequency.setValueAtTime(n.f, t + n.s);
        if (n.f2) o.frequency.linearRampToValueAtTime(n.f2, t + n.s + n.d);
        g.gain.setValueAtTime(0.0001, t + n.s);
        g.gain.exponentialRampToValueAtTime(n.v || 0.18, t + n.s + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0001, t + n.s + n.d);
        o.connect(g); g.connect(ctx.destination); o.start(t + n.s); o.stop(t + n.s + n.d + 0.02);
      });
    } catch (e) { }
  }
  SQ.ton = {
    buzz: function () { ton([{ f: 220, f2: 180, s: 0, d: 0.35, typ: "sawtooth", v: 0.22 }, { f: 330, s: 0, d: 0.35, typ: "square", v: 0.08 }]); },
    richtig: function () { ton([{ f: 660, s: 0, d: 0.12, typ: "triangle" }, { f: 880, s: 0.12, d: 0.22, typ: "triangle" }]); },
    falsch: function () { ton([{ f: 200, s: 0, d: 0.18, typ: "square", v: 0.12 }, { f: 150, s: 0.18, d: 0.3, typ: "square", v: 0.12 }]); },
    klick: function () { ton([{ f: 520, s: 0, d: 0.05, typ: "triangle", v: 0.1 }]); },
    zeitUm: function () { ton([{ f: 880, s: 0, d: 0.12, typ: "square", v: 0.1 }, { f: 880, s: 0.2, d: 0.12, typ: "square", v: 0.1 }, { f: 440, s: 0.4, d: 0.6, typ: "sawtooth", v: 0.14 }]); }
  };
  SQ.vibriere = function (ms) { try { if (navigator.vibrate) navigator.vibrate(ms); } catch (e) { } };

  // ---------- Verbindung (PeerJS) ----------
  SQ.peerOptionen = function () {
    var o = { debug: 1, config: { iceServers: K.iceServers || [] } };
    if (K.peerServer) Object.keys(K.peerServer).forEach(function (k) { o[k] = K.peerServer[k]; });
    return o;
  };
  SQ.hostPeerId = function (code) { return (K.peerPraefix || "schokoquiz-v1-") + code.toLowerCase(); };
  SQ.peerDa = function () { return typeof window.Peer === "function"; };
  SQ.fehlerText = function (err) {
    var typ = err && err.type ? err.type : "";
    var map = {
      "peer-unavailable": "errRaumNichtGefunden",
      "network": "errVermittler", "server-error": "errVermittler", "socket-error": "errVermittler", "socket-closed": "errVermittler", "disconnected": "errVermittler",
      "browser-incompatible": "errBrowser", "webrtc": "errWebrtc", "unavailable-id": "errIdBelegt", "ice": "errIce", "timeout": "errIce"
    };
    return SQ.t(map[typ] || "errUnbekannt") + (map[typ] ? "" : " (" + (typ || (err && err.message) || "?") + ")");
  };
  // Seite für einen Raum (Spieler / Anzeige)
  SQ.seitenUrl = function (datei, params) {
    var u = new URL(datei, location.href);
    u.hash = ""; u.search = "";
    Object.keys(params || {}).forEach(function (k) { if (params[k] !== undefined && params[k] !== null && params[k] !== "") u.searchParams.set(k, params[k]); });
    return u.toString();
  };

  // ---------- Start: Sprache, Theme, Knöpfe ----------
  function init() {
    SQ.wendeThemeAn();
    SQ.wendeSpracheAn();
    document.addEventListener("click", function (e) {
      var b = e.target.closest ? e.target.closest("[data-sprache],[data-theme-wahl]") : null;
      if (!b) return;
      if (b.hasAttribute("data-sprache")) SQ.setzeSprache(b.getAttribute("data-sprache"));
      else { SQ.ls.set("sq-theme", b.getAttribute("data-theme-wahl")); SQ.wendeThemeAn(); }
    });
  }
  SQ.wendeThemeAn();
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
