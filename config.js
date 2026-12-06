/* Schoko-Quiz – Einstellungen für die Verbindung.
   Hier musst du normalerweise nichts ändern. */
window.SQ_KONFIG = {
  // Vorsatz für die Raum-ID beim PeerJS-Vermittler (damit wir nicht mit anderen Seiten kollidieren)
  peerPraefix: "schokoquiz-v1-",

  // null = kostenloser öffentlicher PeerJS-Vermittler (0.peerjs.com).
  // Eigener Vermittler später z. B.: { host: "peer.example.de", port: 443, path: "/", secure: true }
  peerServer: null,

  // STUN-Server helfen Geräten, sich gegenseitig zu finden.
  // TURN (offener Punkt): Für sehr strenge Netze bräuchte man zusätzlich einen TURN-Server, z. B.
  // { urls: "turn:turn.example.de:3478", username: "…", credential: "…" } – dafür braucht man einen Anbieter/Zugang.
  iceServers: [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" },
    { urls: "stun:global.stun.twilio.com:3478" }
  ],

  // Hochgeladene Bilder werden verkleinert, bis sie höchstens so groß sind (Bytes, als Daten-URL)
  bildMaxBytes: 350000,
  bildMaxKante: 1024
};
