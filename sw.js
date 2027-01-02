// Mode hors ligne : ne s'active qu'en HTTPS (GitHub Pages) ou sur localhost.
// Réseau d'abord (mises à jour), cache en secours sans connexion. Changer VERSION à chaque mise en ligne.
const VERSION = "cine-quizz-v7";
const CARTES = ["rouge", "bleu", "jaune", "vert", "violet", "orange", "noir", "argent"].map(c => `img/carte-${c}.jpg`);
const CORE = ["./", "index.html", "style.css", "game.js", "questions.js", "sons.js", "manifest.webmanifest",
  "img/bobine.png", "img/pion.png", "icones/icone-180.png", "icones/icone-192.png", "icones/icone-512.png", ...CARTES];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(VERSION).then(c => Promise.allSettled(CORE.map(u => c.add(u)))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith("cine-quizz-") && k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  if (e.request.method !== "GET") return;
  e.respondWith(
    fetch(e.request)
      .then(res => { if (res.ok) { const copy = res.clone(); caches.open(VERSION).then(c => c.put(e.request, copy)); } return res; })
      // ignoreSearch : index.html charge les fichiers avec ?t=… (anti-cache)
      .catch(() => caches.match(e.request, { ignoreSearch: true }))
  );
});
