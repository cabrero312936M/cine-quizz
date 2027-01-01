/* Ciné Quizz — moteur du jeu (solo).
   Plateau = bobine : anneau de 42 cases, 6 rayons de 5 cases, moyeu central.
   Les questions viennent de questions.js (window.CATEGORIES / window.QUESTIONS). */
(() => {
"use strict";

const CATS = (window.CATEGORIES || []).slice(0, 6);
const QUESTIONS = window.QUESTIONS || [];
const Sons = window.Sons || new Proxy({}, { get: () => () => false });  // sons.js absent : silence
const TEINTES = {
  rouge: "#b3262b", bleu: "#2b4fae", jaune: "#d6a21e",
  vert: "#2e7d46", violet: "#7b3fa3", orange: "#e06a26",
};
const ACCENTS = { // couleur lisible sur le crème de la carte
  rouge: "#9b1f24", bleu: "#24438f", jaune: "#8c6410",
  vert: "#266a3a", violet: "#6a338d", orange: "#b5501a",
};
const CLE = "cinequizz.v1";
const CLE_RECORD = "cinequizz.record";
const CLE_NOMS = "cinequizz.noms";
const MAX_JOUEURS = 6;
// couleurs des pions, choisies pour ne pas se confondre avec les 6 catégories
const COULEURS_J = ["#f4f1ea", "#3fd0e0", "#ff7eb6", "#b8f03a", "#b48cff", "#9fb0c4"];

/* ===================== géométrie du plateau ===================== */
const C = 500, N = 42;
const R_ANN_IN = 372, R_ANN_OUT = 468;      // bande de pellicule
const R_CASE_IN = 389, R_CASE_OUT = 451;    // partie colorée
const R_ANN = (R_CASE_IN + R_CASE_OUT) / 2;
const R_MED = 54;                            // médaillons
const R_HUB = 96;
const RAYON_R = [308, 261, 214, 167, 120];   // centres des 5 cases de rayon
const deg = (a) => a * Math.PI / 180;
const pol = (r, a) => [C + r * Math.cos(deg(a)), C + r * Math.sin(deg(a))];
const angleAnneau = (i) => -90 + i * 360 / N;
const angleRayon = (k) => -90 + k * 60;

// nœuds : r0..r41 (anneau), s{k}_{j} (rayon k, j=1 près du médaillon … 5 près du centre), c
const NOEUDS = {};
function ajoute(id, x, y, type, cat) { NOEUDS[id] = { id, x, y, type, cat, voisins: [] }; }
function lie(a, b) { NOEUDS[a].voisins.push(b); NOEUDS[b].voisins.push(a); }

for (let i = 0; i < N; i++) {
  const [x, y] = pol(R_ANN, angleAnneau(i));
  const o = i % 7, k = Math.floor(i / 7);
  if (o === 0) ajoute("r" + i, x, y, "medaillon", k);
  else if (o === 3) ajoute("r" + i, x, y, "relance", null);
  else ajoute("r" + i, x, y, "normale", (k + o) % 6);
}
for (let i = 0; i < N; i++) lie("r" + i, "r" + ((i + 1) % N));
ajoute("c", C, C, "centre", null);
for (let k = 0; k < 6; k++) {
  for (let j = 1; j <= 5; j++) {
    const [x, y] = pol(RAYON_R[j - 1], angleRayon(k));
    ajoute(`s${k}_${j}`, x, y, "normale", (k + j) % 6);
  }
  lie("r" + 7 * k, `s${k}_1`);
  for (let j = 1; j < 5; j++) lie(`s${k}_${j}`, `s${k}_${j + 1}`);
  lie(`s${k}_5`, "c");
}

/* ===================== état ===================== */
let etat;
function nouveauJoueur(nom, i) {
  return { nom, couleur: COULEURS_J[i], pos: "c", segs: [false, false, false, false, false, false],
           tours: 1, bonnes: 0, ratees: 0 };
}
function nouvelEtat(noms) {
  noms = noms && noms.length ? noms : ["Joueur 1"];
  return {
    joueurs: noms.map(nouveauJoueur), courant: 0,
    phase: "lancer", de: null,
    // les paquets continuent d'une partie à l'autre : on ne revoit une question qu'une fois le thème épuisé
    paquets: (etat && etat.paquets) || {}, rates: (etat && etat.rates) || {}, signature: signatureQuestions(), fini: false, gagnant: null,
  };
}
const J = () => etat.joueurs[etat.courant];          // joueur dont c'est le tour
const solo = () => etat.joueurs.length === 1;
function signatureQuestions() { return QUESTIONS.length + ":" + QUESTIONS.map(q => (q.q || "").length).join(","); }
function sauve() { try { localStorage.setItem(CLE, JSON.stringify(etat)); } catch (e) {} }
function charge() {
  try {
    let e = JSON.parse(localStorage.getItem(CLE));
    if (e && !e.joueurs && NOEUDS[e.pos] && Array.isArray(e.segs)) {
      // ancienne sauvegarde (solo, avant le mode à plusieurs) : on la convertit
      e = { joueurs: [{ nom: "Joueur 1", couleur: COULEURS_J[0], pos: e.pos, segs: e.segs, tours: e.tours, bonnes: e.bonnes, ratees: e.ratees }],
            courant: 0, phase: e.phase, de: e.de, paquets: e.paquets || {}, signature: e.signature, fini: e.fini, gagnant: e.fini ? 0 : null };
    }
    if (e && Array.isArray(e.joueurs) && e.joueurs.length && e.joueurs.every(j => NOEUDS[j.pos] && Array.isArray(j.segs))) {
      if (e.signature !== signatureQuestions()) { e.paquets = {}; e.rates = {}; e.signature = signatureQuestions(); }
      e.paquets = e.paquets || {}; e.rates = e.rates || {};
      if (!(e.courant >= 0 && e.courant < e.joueurs.length)) e.courant = 0;
      if (e.phase !== "fin") e.phase = "lancer";  // on reprend toujours au lancer
      return e;
    }
  } catch (e) {}
  return null;
}

/* ===================== vérification des questions ===================== */
function verifieQuestions() {
  const pbs = [];
  if (CATS.length !== 6) pbs.push(`Il faut exactement 6 catégories dans questions.js (trouvé ${CATS.length}).`);
  const ids = new Set(CATS.map(c => c.id));
  CATS.forEach(c => { if (!TEINTES[c.couleur]) pbs.push(`Catégorie « ${c.nom} » : couleur « ${c.couleur} » inconnue (rouge, bleu, jaune, vert, violet, orange).`); });
  QUESTIONS.forEach((q, i) => {
    const ou = `Question n° ${i + 1}${q && q.q ? " (« " + String(q.q).slice(0, 40) + "… »)" : ""}`;
    if (!q || typeof q !== "object") { pbs.push(`${ou} : pas un objet { … }.`); return; }
    if (!ids.has(q.cat)) pbs.push(`${ou} : catégorie « ${q.cat} » inconnue.`);
    if (!q.q) pbs.push(`${ou} : texte « q » manquant.`);
    if (q.reponse === undefined || q.reponse === "") pbs.push(`${ou} : « reponse » manquante.`);
    if (q.choix !== undefined) {
      if (!Array.isArray(q.choix) || q.choix.length < 2) pbs.push(`${ou} : « choix » doit être une liste d'au moins 2 réponses.`);
      else if (!q.choix.map(String).includes(String(q.reponse))) pbs.push(`${ou} : la réponse « ${q.reponse} » n'est pas écrite à l'identique dans « choix ».`);
    }
  });
  const vides = CATS.filter(c => !QUESTIONS.some(q => q && q.cat === c.id)).map(c => c.nom);
  if (vides.length) pbs.push(`Aucune question pour : ${vides.join(", ")} (le jeu offrira la case).`);
  if (pbs.length) {
    const el = document.getElementById("alerte");
    el.innerHTML = `<b>questions.js — à corriger :</b><ul>${pbs.slice(0, 12).map(p => `<li>${esc(p)}</li>`).join("")}</ul>${pbs.length > 12 ? `… et ${pbs.length - 12} autres.` : ""}<button aria-label="Fermer">×</button>`;
    el.hidden = false;
    el.querySelector("button").onclick = () => { el.hidden = true; };
  }
}

/* ===================== dessin du plateau ===================== */
const svg = document.getElementById("plateau");
const NS = "http://www.w3.org/2000/svg";

function secteur(r1, r2, a1, a2) {
  const [x1, y1] = pol(r2, a1), [x2, y2] = pol(r2, a2), [x3, y3] = pol(r1, a2), [x4, y4] = pol(r1, a1);
  return `M${x1},${y1} A${r2},${r2} 0 0 1 ${x2},${y2} L${x3},${y3} A${r1},${r1} 0 0 0 ${x4},${y4} Z`;
}
function teinte(cat) { return TEINTES[CATS[cat] && CATS[cat].couleur] || "#777"; }

function dessinePlateau() {
  let h = `<defs>
    <radialGradient id="g-fond" cx="50%" cy="50%" r="50%">
      <stop offset="0" stop-color="#3a1018"/><stop offset=".7" stop-color="#1d0a10"/><stop offset="1" stop-color="#0b0608"/>
    </radialGradient>
    <linearGradient id="g-or" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#f6e2a6"/><stop offset=".45" stop-color="#c99a45"/><stop offset="1" stop-color="#8a6a2c"/>
    </linearGradient>
    <radialGradient id="g-lentille" cx="40%" cy="35%" r="65%">
      <stop offset="0" stop-color="#6c86a8"/><stop offset=".35" stop-color="#1b2433"/><stop offset="1" stop-color="#05070b"/>
    </radialGradient>
    <radialGradient id="g-ombre-case" cx="50%" cy="30%" r="80%">
      <stop offset="0" stop-color="#fff" stop-opacity=".22"/><stop offset="1" stop-color="#000" stop-opacity=".18"/>
    </radialGradient>
  </defs>`;
  // disque de fond + rayons Art déco
  h += `<circle cx="${C}" cy="${C}" r="492" fill="url(#g-fond)" stroke="url(#g-or)" stroke-width="5"/>`;
  h += `<circle cx="${C}" cy="${C}" r="482" fill="none" stroke="#c99a45" stroke-width="1" opacity=".5"/>`;
  let rais = "";
  for (let a = 0; a < 360; a += 5) {
    if (a % 60 === 30) continue;
    const [x1, y1] = pol(R_HUB + 20, a - 90), [x2, y2] = pol(R_ANN_IN - 14, a - 90);
    rais += `M${x1},${y1}L${x2},${y2}`;
  }
  h += `<path d="${rais}" stroke="#d4ad5f" stroke-width="1" opacity=".13"/>`;
  [R_ANN_IN - 26, 140].forEach(r => { h += `<circle cx="${C}" cy="${C}" r="${r}" fill="none" stroke="#d4ad5f" stroke-width="1.5" stroke-dasharray="2 7" opacity=".4"/>`; });

  // bande de pellicule
  h += `<path d="${secteur(R_ANN_IN, R_ANN_OUT, 0, 359.999)}" fill="#141014" stroke="url(#g-or)" stroke-width="3"/>`;
  let perfs = "";
  const nPerf = N * 3;
  for (let p = 0; p < nPerf; p++) {
    const a = -90 + (p + .5) * 360 / nPerf;
    [[R_ANN_IN + 8.5, 7], [R_ANN_OUT - 8.5, 7]].forEach(([r, s]) => {
      const [x, y] = pol(r, a);
      perfs += `<rect x="${x - s / 2}" y="${y - s / 2}" width="${s}" height="${s}" rx="1.5" transform="rotate(${a + 90} ${x} ${y})"/>`;
    });
  }
  h += `<g fill="#e9dcc0" opacity=".75">${perfs}</g>`;

  // cases de l'anneau
  const pas = 360 / N;
  for (let i = 0; i < N; i++) {
    const n = NOEUDS["r" + i];
    if (n.type === "medaillon") continue;
    const a = angleAnneau(i);
    const d = secteur(R_CASE_IN, R_CASE_OUT, a - pas / 2 + .6, a + pas / 2 - .6);
    if (n.type === "relance") {
      h += `<g class="case" data-n="${n.id}"><path class="forme" d="${d}" fill="#bfc3c9" stroke="#d4ad5f" stroke-width="2"/>
        <path d="${d}" fill="url(#g-ombre-case)"/>
        <text x="${n.x}" y="${n.y}" font-size="25" text-anchor="middle" dominant-baseline="central" transform="rotate(${a + 90} ${n.x} ${n.y})">🎲</text></g>`;
    } else {
      h += `<g class="case" data-n="${n.id}"><path class="forme" d="${d}" fill="${teinte(n.cat)}" stroke="#d4ad5f" stroke-width="2"/>
        <path d="${d}" fill="url(#g-ombre-case)" pointer-events="none"/></g>`;
    }
  }

  // rayons
  for (let k = 0; k < 6; k++) {
    const a = angleRayon(k);
    const [x1, y1] = pol(R_ANN_IN - 2, a), [x2, y2] = pol(R_HUB - 4, a);
    h += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="url(#g-or)" stroke-width="64" stroke-linecap="butt" opacity=".9"/>`;
    h += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#141014" stroke-width="58"/>`;
    for (let j = 1; j <= 5; j++) {
      const n = NOEUDS[`s${k}_${j}`];
      h += `<g class="case" data-n="${n.id}" transform="rotate(${a + 90} ${n.x} ${n.y})">
        <rect class="forme" x="${n.x - 25}" y="${n.y - 20}" width="50" height="40" rx="5" fill="${teinte(n.cat)}" stroke="#d4ad5f" stroke-width="2"/>
        <rect x="${n.x - 25}" y="${n.y - 20}" width="50" height="40" rx="5" fill="url(#g-ombre-case)" pointer-events="none"/></g>`;
    }
  }

  // médaillons
  for (let k = 0; k < 6; k++) {
    const n = NOEUDS["r" + 7 * k];
    const cat = CATS[k] || {};
    h += `<g class="case medaillon" data-n="${n.id}">
      <circle cx="${n.x}" cy="${n.y}" r="${R_MED + 7}" fill="#141014" stroke="url(#g-or)" stroke-width="4"/>
      <circle class="forme" cx="${n.x}" cy="${n.y}" r="${R_MED}" fill="${teinte(k)}" stroke="#f1d999" stroke-width="2"/>
      <circle cx="${n.x}" cy="${n.y}" r="${R_MED - 8}" fill="none" stroke="#f1d999" stroke-width="1" stroke-dasharray="3 4" opacity=".8"/>
      <circle cx="${n.x}" cy="${n.y}" r="${R_MED}" fill="url(#g-ombre-case)" pointer-events="none"/>
      <text x="${n.x}" y="${n.y + 2}" font-size="40" text-anchor="middle" dominant-baseline="central">${esc(cat.icone || "★")}</text>
      <path id="m-ok-${k}" d="M${n.x + 22},${n.y - 50} l8,8 l16,-18" fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round" stroke-linejoin="round" opacity="0"/>
    </g>`;
  }

  // moyeu central = objectif + mini-jauge
  h += `<g class="case" data-n="c">
    <circle class="forme" cx="${C}" cy="${C}" r="${R_HUB}" fill="#141014" stroke="url(#g-or)" stroke-width="5"/>`;
  for (let k = 0; k < 6; k++) {
    const a = angleRayon(k);
    h += `<path id="hub-${k}" d="${secteur(44, 84, a - 30 + 2, a + 30 - 2)}" fill="${teinte(k)}" stroke="#d4ad5f" stroke-width="1.5" opacity=".18"/>`;
  }
  h += `<circle cx="${C}" cy="${C}" r="40" fill="url(#g-or)"/>
    <circle cx="${C}" cy="${C}" r="33" fill="url(#g-lentille)" stroke="#2b2b2b" stroke-width="2"/>
    <circle cx="${C - 10}" cy="${C - 11}" r="7" fill="#fff" opacity=".35"/></g>`;

  h += `<g id="halos"></g>`;
  h += `<g id="pions"></g>`;
  svg.innerHTML = h;

  svg.addEventListener("click", (ev) => {
    const g = ev.target.closest(".case");
    if (g && g.classList.contains("cible")) choisitDestination(g.dataset.n);
  });
}

/* ===================== jauge ===================== */
function dessineJauge() {
  const j = document.getElementById("jauge-svg");
  const cx = 256, cy = 256;
  const p = (r, a) => [cx + r * Math.cos(deg(a)), cy + r * Math.sin(deg(a))];
  let h = `<defs><linearGradient id="j-or" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f6e2a6"/><stop offset="1" stop-color="#8a6a2c"/></linearGradient>
    <radialGradient id="j-brille" cx="50%" cy="20%" r="90%"><stop offset="0" stop-color="#fff" stop-opacity=".25"/><stop offset="1" stop-color="#000" stop-opacity=".15"/></radialGradient></defs>`;
  for (let k = 0; k < 6; k++) {
    const a1 = -90 + 60 * k + 1.2, a2 = -30 + 60 * k - 1.2, r1 = 50, r2 = 193;
    const [x1, y1] = p(r2, a1), [x2, y2] = p(r2, a2), [x3, y3] = p(r1, a2), [x4, y4] = p(r1, a1);
    const d = `M${x1},${y1} A${r2},${r2} 0 0 1 ${x2},${y2} L${x3},${y3} A${r1},${r1} 0 0 0 ${x4},${y4} Z`;
    h += `<path id="j-${k}" class="vide" d="${d}" fill="${teinte(k)}" stroke="url(#j-or)" stroke-width="4"/>`;
    h += `<path id="jb-${k}" class="vide" d="${d}" fill="url(#j-brille)" pointer-events="none"/>`;
  }
  j.innerHTML = h;

  document.getElementById("legende").innerHTML = CATS.map((c, k) =>
    `<li id="leg-${k}"><i style="background:${teinte(k)}"></i>${esc(c.icone || "")} ${esc(c.nom)}</li>`).join("");
}

function majAffichage(nouveauSeg) {
  const j = J();
  j.segs.forEach((ok, k) => {
    ["j-", "jb-"].forEach(p => {
      const el = document.getElementById(p + k);
      el.classList.toggle("vide", !ok);
      if (k === nouveauSeg) { el.classList.remove("gagne"); void el.getBBox(); el.classList.add("gagne"); }
    });
    document.getElementById("hub-" + k).setAttribute("opacity", ok ? "1" : ".18");
    document.getElementById("m-ok-" + k).setAttribute("opacity", ok ? "1" : "0");
    document.getElementById("leg-" + k).classList.toggle("ok", ok);
  });
  document.body.classList.toggle("multi", !solo());
  document.getElementById("c-tours").textContent = j.tours;
  document.getElementById("c-bonnes").textContent = j.bonnes;
  document.getElementById("c-ratees").textContent = j.ratees;
  document.querySelector("#c-tours + span").textContent = j.tours > 1 ? "tours" : "tour";
  document.getElementById("joueurs").innerHTML = solo() ? "" : etat.joueurs.map((x, i) =>
    `<li class="${i === etat.courant && etat.phase !== "fin" ? "actif" : ""}${etat.gagnant === i ? " gagnant" : ""}">
      <i class="pastille" style="background:${x.couleur}"></i><span class="nom">${esc(x.nom)}</span>
      <span class="mini">${x.segs.map((ok, k) => `<b style="${ok ? `background:${teinte(k)}` : ""}"></b>`).join("")}</span></li>`).join("");
  document.getElementById("jauge").title = `Bobines de ${j.nom}`;
  const rec = Number(localStorage.getItem(CLE_RECORD));
  document.getElementById("record").textContent = solo() && rec ? `Record en solo : partie gagnée en ${rec} tour${rec > 1 ? "s" : ""}` : "";
  const btn = document.getElementById("btn-de");
  btn.disabled = etat.phase !== "lancer";
  btn.classList.toggle("pret", etat.phase === "lancer");
}

// crée les pions (un par joueur)
function creePions() {
  document.getElementById("pions").innerHTML = etat.joueurs.map((x, i) =>
    `<g class="pion" id="pion-${i}"><g class="corps">
      ${solo() ? "" : `<circle r="46" fill="${x.couleur}" stroke="#141014" stroke-width="4"/>`}
      <image href="img/pion.png" x="-44" y="-44" width="88" height="88"/>
      ${solo() ? "" : `<circle cx="32" cy="-32" r="15" fill="#141014" stroke="${x.couleur}" stroke-width="3"/>
      <text x="32" y="-31" font-size="19" font-weight="700" fill="${x.couleur}" text-anchor="middle" dominant-baseline="central">${i + 1}</text>`}
    </g></g>`).join("");
}

// place tous les pions ; plusieurs pions sur une même case s'écartent en cercle
function placePions() {
  const parCase = {};
  etat.joueurs.forEach((x, i) => (parCase[x.pos] = parCase[x.pos] || []).push(i));
  const calque = document.getElementById("pions");
  Object.entries(parCase).forEach(([id, liste]) => {
    const n = NOEUDS[id];
    liste.forEach((i, r) => {
      const ecart = liste.length > 1 ? (id === "c" ? 40 : 30) : 0;
      // écart perpendiculaire au rayon : côte à côte sur la case plutôt que sur les cases voisines
      const base = id === "c" ? -Math.PI / 2 : Math.atan2(n.y - C, n.x - C) + Math.PI / 2;
      const a = base + (2 * Math.PI * r) / liste.length;
      deplacePion(i, n.x + ecart * Math.cos(a), n.y + ecart * Math.sin(a));
    });
  });
  // le joueur courant passe au-dessus des autres
  const g = document.getElementById("pion-" + etat.courant);
  if (g) calque.appendChild(g);
}
function deplacePion(i, x, y) {
  const g = document.getElementById("pion-" + i);
  const actif = i === etat.courant;
  const s = solo() ? 1 : actif ? 0.78 : 0.6;
  g.style.transform = `translate(${x}px, ${y}px) scale(${s})`;
  g.classList.toggle("actif", actif && !solo());
}

function message(html) { document.getElementById("message").innerHTML = html; }

/* ===================== dé ===================== */
const POINTS = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
function afficheDe(v) {
  const f = document.querySelector("#btn-de .faces");
  if (!f.children.length) f.innerHTML = "<i></i>".repeat(9);
  f.classList.toggle("vide", !v);
  [...f.children].forEach((el, i) => el.classList.toggle("on", !!v && POINTS[v].includes(i)));
}

function lance() {
  if (etat.phase !== "lancer") return;
  etat.phase = "roule";
  majAffichage();
  const btn = document.getElementById("btn-de");
  btn.classList.remove("roule"); void btn.offsetWidth; btn.classList.add("roule");
  Sons.de();
  let n = 0;
  const t = setInterval(() => {
    afficheDe(1 + Math.floor(Math.random() * 6));
    if (++n >= 8) {
      clearInterval(t);
      const v = 1 + Math.floor(Math.random() * 6);
      etat.de = v;
      afficheDe(v);
      proposeDestinations(v);
    }
  }, 65);
}

/* ===================== déplacements ===================== */
let chemins = {};
function destinations(depart, d) {
  const res = {};
  const marche = (id, chemin) => {
    if (chemin.length - 1 === d) { if (!res[id]) res[id] = chemin.slice(); return; }
    for (const v of NOEUDS[id].voisins) {
      if (chemin.includes(v)) continue;
      chemin.push(v); marche(v, chemin); chemin.pop();
    }
  };
  marche(depart, [depart]);
  // règle solo : avec les 6 bobines, on peut s'arrêter au centre même si le dé dépasse
  if (J().segs.every(Boolean) && depart !== "c" && !res.c) {
    const prec = { [depart]: null }, file = [depart];
    while (file.length) {
      const u = file.shift();
      if (u === "c") break;
      for (const v of NOEUDS[u].voisins) if (!(v in prec)) { prec[v] = u; file.push(v); }
    }
    const ch = []; for (let u = "c"; u !== null; u = prec[u]) ch.unshift(u);
    if (ch.length - 1 <= d) res.c = ch;
  }
  return res;
}

function proposeDestinations(v) {
  chemins = destinations(J().pos, v);
  etat.phase = "choisir";
  majAffichage();
  const ids = Object.keys(chemins);
  // un voile assombrit le plateau ; une copie agrandie de chaque case jouable bat par-dessus le plateau
  const calque = document.getElementById("halos");
  calque.innerHTML = `<circle class="voile" cx="${C}" cy="${C}" r="495"/>`;
  ids.forEach(id => {
    const g = svg.querySelector(`.case[data-n="${id}"]`), n = NOEUDS[id];
    g.classList.add("cible");
    const copie = g.cloneNode(true);
    copie.querySelectorAll("[id]").forEach(e => e.removeAttribute("id"));
    // contour qui suit la forme : sombre dehors, blanc dedans
    const forme = copie.querySelector("circle, .forme");
    ["contour-sombre", "contour-clair"].forEach(c => {
      const o = forme.cloneNode(); o.setAttribute("class", c); o.removeAttribute("stroke"); o.removeAttribute("stroke-width");
      copie.insertBefore(o, forme);
    });
    const place = (x, y) => { const e = document.createElementNS("http://www.w3.org/2000/svg", "g"); e.setAttribute("transform", `translate(${x} ${y})`); return e; };
    const dehors = place(n.x, n.y), bat = place(0, 0), dedans = place(-n.x, -n.y);
    bat.setAttribute("class", "bat" + (n.type === "medaillon" || n.type === "centre" ? " grand" : ""));
    dedans.append(copie); bat.append(dedans); dehors.append(bat); calque.append(dehors);
  });
  Sons.cible();
  message(solo() ? `Vous avez fait <b>${v}</b>. Touchez une case éclairée.` : `${qui()}<b>${v}</b> ! Touche une case éclairée.`);
}

function effaceCibles() {
  document.getElementById("halos").innerHTML = "";
  svg.querySelectorAll(".case.cible").forEach(g => g.classList.remove("cible"));
}

function choisitDestination(id) {
  if (etat.phase !== "choisir" || !chemins[id]) return;
  const chemin = chemins[id];
  effaceCibles();
  etat.phase = "marche";
  message("…");
  const i0 = etat.courant;
  const g = document.getElementById("pion-" + i0);
  let i = 1;
  const pas = () => {
    if (i >= chemin.length) { J().pos = id; sauve(); placePions(); setTimeout(() => arrive(id), 250); return; }
    const n = NOEUDS[chemin[i]];
    deplacePion(i0, n.x, n.y);
    g.classList.remove("saute"); void g.getBBox(); g.classList.add("saute");
    Sons.pas();
    i++;
    setTimeout(pas, 210);
  };
  pas();
}

/* ===================== questions ===================== */
function melange(t) { for (let i = t.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [t[i], t[j]] = [t[j], t[i]]; } return t; }

// une question ratée repasse en fin de paquet : elle revient quand les autres du thème sont passées.
// Une seule fois par tour de paquet ; sinon (ou s'il ne reste presque plus de cartes) elle attend la fin du paquet suivant.
function remetEnFin(cle, idx) {
  const p = etat.paquets[cle] || (etat.paquets[cle] = []);
  const r = etat.rates[cle] || (etat.rates[cle] = { remis: [], attente: [] });
  if (p.length >= 10 && !r.remis.includes(idx)) { p.unshift(idx); r.remis.push(idx); }
  else if (!r.attente.includes(idx)) r.attente.unshift(idx);
}

function tireQuestion(k) {
  const id = CATS[k].id;
  let p = etat.paquets[id];
  let remelange = false;
  if (!p || !p.length) {
    const tous = QUESTIONS.map((q, i) => (q && q.cat === id ? i : -1)).filter(i => i >= 0);
    if (!tous.length) return { q: null };
    remelange = !!p;   // le paquet existait et a été épuisé
    const fin = (etat.rates[id] || { attente: [] }).attente;   // ratées du paquet précédent : tout au fond
    p = etat.paquets[id] = fin.concat(melange(tous.filter(i => !fin.includes(i))));
    delete etat.rates[id];
  }
  const idx = p.pop();
  sauve();
  return { q: QUESTIONS[idx], idx, remelange };
}

function arrive(id) {
  const n = NOEUDS[id];
  if (n.type === "relance") {
    etat.phase = "lancer"; sauve(); majAffichage();
    Sons.relance();
    message(`Case <b>🎲 Relance</b> : ${solo() ? "rejouez" : nomJ() + " rejoue"} !`);
    return;
  }
  if (n.type === "centre") {
    if (J().segs.every(Boolean)) {
      const k = Math.floor(Math.random() * 6);
      poseQuestion(k, { finale: true });
    } else {
      choixCategorie();
    }
    return;
  }
  poseQuestion(n.cat, { medaillon: n.type === "medaillon" });
}

const voile = document.getElementById("voile");
const carte = document.getElementById("carte");
const contenu = document.getElementById("carte-contenu");

function ouvreCarte(couleur, html) {
  carte.style.backgroundImage = `url("img/carte-${couleur}.jpg")`;
  carte.style.setProperty("--accent", ACCENTS[couleur] || "#8a6a2c");
  contenu.classList.remove("repondu");
  contenu.innerHTML = html;
  contenu.scrollTop = 0;
  voile.hidden = false;
  carte.style.animation = "none"; void carte.offsetWidth; carte.style.animation = "";
  Sons.carte();
}
function fermeCarte() { voile.hidden = true; }

function choixCategorie() {
  etat.phase = "question"; majAffichage();
  ouvreCarte("noir", `<div class="carte-texte"><h2>Le moyeu</h2>
    <p style="text-align:center">${solo() ? "Il vous manque" : esc(J().nom) + ", il te manque"} encore des bobines.<br>Choisissez la catégorie de la question :</p></div>
    <div class="choix">${CATS.map((c, k) => `<button data-k="${k}" style="border-left:2.4cqw solid ${teinte(k)}">${esc(c.icone)} ${esc(c.nom)}</button>`).join("")}</div>`);
  contenu.querySelectorAll(".choix button").forEach(b => b.onclick = () => poseQuestion(+b.dataset.k, {}));
}

function poseQuestion(k, opts) {
  etat.phase = "question"; majAffichage();
  const cat = CATS[k];
  const { q, idx, remelange } = tireQuestion(k);
  const entete = `<div class="carte-cat">${esc(cat.icone)} ${esc(cat.nom)}${opts.medaillon && !J().segs[k] ? " · 🎞 bobine" : ""}${opts.finale ? " · finale" : ""}${solo() ? "" : ` — ${esc(J().nom)}`}</div>`;

  if (!q) {
    ouvreCarte(cat.couleur, `${entete}<p class="carte-q">Pas encore de question dans cette catégorie.</p>
      <p class="carte-info">Ajoutez-en dans questions.js. En attendant, la case est offerte.</p>
      <div class="boutons"><button class="btn-carte">Continuer</button></div>`);
    contenu.querySelector(".btn-carte").onclick = () => resultat(true, k, opts, idx);
    return;
  }

  const img = q.image ? `<img class="carte-img" src="${esc(q.image)}" alt="">` : "";
  const note = remelange ? `<p class="carte-info">Toutes les questions de cette catégorie sont passées : on remélange le paquet.</p>` : "";

  if (Array.isArray(q.choix) && q.choix.length) {
    const choix = melange(q.choix.map(String));
    ouvreCarte(cat.couleur, `${entete}${note}${img}<p class="carte-q">${typo(q.q)}</p>
      <div class="choix${choix.every(c => c.length <= 24) ? " court" : ""}">${choix.map((c, i) => `<button data-i="${i}">${typo(c)}</button>`).join("")}</div>
      <div id="apres"></div>`);
    const boutons = [...contenu.querySelectorAll(".choix button")];
    boutons.forEach(b => b.onclick = () => {
      const bon = choix[+b.dataset.i] === String(q.reponse);
      boutons.forEach(x => {
        x.disabled = true;
        if (choix[+x.dataset.i] === String(q.reponse)) x.classList.add("juste");
      });
      if (!bon) b.classList.add("faux");
      bon ? Sons.bon() : Sons.faux();
      boutons.forEach(x => { if (!x.classList.contains("juste") && !x.classList.contains("faux")) x.hidden = true; });
      contenu.classList.add("repondu");
      const ap = document.getElementById("apres");
      ap.innerHTML = `${q.info ? `<p class="carte-info">${typo(q.info)}</p>` : ""}
        <div class="boutons"><span class="carte-verdict ${bon ? "ok" : "ko"}">${bon ? "Bonne réponse !" : "Raté…"}</span><button class="btn-carte">Continuer</button></div>`;
      ap.querySelector(".btn-carte").onclick = () => resultat(bon, k, opts, idx);
      ap.scrollIntoView({ behavior: "smooth", block: "end" });
    });
  } else {
    ouvreCarte(cat.couleur, `${entete}${note}${img}<p class="carte-q">${typo(q.q)}</p>
      <div id="apres" class="boutons"><button class="btn-carte">Voir la réponse</button></div>`);
    contenu.querySelector("#apres .btn-carte").onclick = () => {
      contenu.classList.add("repondu");
      const ap = document.getElementById("apres");
      ap.className = "";
      ap.innerHTML = `<p class="carte-rep">${typo(q.reponse)}</p>
        ${q.info ? `<p class="carte-info">${typo(q.info)}</p>` : ""}
        <div class="boutons"><button class="btn-carte ok">J'avais bon</button><button class="btn-carte ko">Raté</button></div>`;
      ap.querySelector(".ok").onclick = () => { Sons.bon(); resultat(true, k, opts, idx); };
      ap.querySelector(".ko").onclick = () => { Sons.faux(); resultat(false, k, opts, idx); };
      ap.scrollIntoView({ behavior: "smooth", block: "end" });
    };
  }
}

function resultat(bon, k, opts, idx) {
  fermeCarte();
  const j = J();
  let nouveau = null;
  if (!bon && idx !== undefined) remetEnFin(CATS[k].id, idx);
  if (bon) {
    j.bonnes++;
    if (opts.finale) { return victoire(); }
    if (opts.medaillon && !j.segs[k]) { j.segs[k] = true; nouveau = k; setTimeout(Sons.bobine, 350); }
    const reste = j.segs.filter(s => !s).length;
    const rejoue = solo() ? "Rejouez." : `${nomJ()} rejoue.`;
    if (nouveau !== null) {
      message(reste ? `Bobine <b>${esc(CATS[k].nom)}</b> gagnée ! Encore ${reste}. ${rejoue}`
                    : `Les 6 bobines ! ${solo() ? "Rejoignez" : nomJ() + " doit rejoindre"} le <b>moyeu central</b> pour la question finale.`);
    } else {
      message(j.segs.every(Boolean) ? `Bonne réponse ! Cap sur le <b>moyeu central</b>. ${rejoue}` : `Bonne réponse : ${solo() ? "rejouez." : nomJ() + " rejoue."}`);
    }
  } else {
    j.ratees++;
    j.tours++;
    if (solo()) {
      message(opts.finale ? "Raté ! Ressortez et revenez au centre pour une autre question finale." : `Raté. Tour n° ${j.tours} : lancez le dé.`);
    } else {
      etat.courant = (etat.courant + 1) % etat.joueurs.length;
      setTimeout(Sons.tour, 900);
      message(`Raté${opts.finale ? " (question finale)" : ""}. ${qui()}à toi de jouer !`);
      placePions();
    }
  }
  etat.phase = "lancer";
  sauve();
  majAffichage(nouveau);
}

function victoire() {
  const j = J();
  etat.phase = "fin"; etat.fini = true; etat.gagnant = etat.courant; sauve();
  setTimeout(Sons.victoire, 300);
  let corps;
  if (solo()) {
    const rec = Number(localStorage.getItem(CLE_RECORD));
    const record = !rec || j.tours < rec;
    if (record) localStorage.setItem(CLE_RECORD, j.tours);
    corps = `<p style="text-align:center">Les six bobines et la question finale : la séance est complète.</p>
      <p style="text-align:center"><b>${j.tours}</b> tour${j.tours > 1 ? "s" : ""} · ${j.bonnes} bonnes réponses · ${j.ratees} ratées</p>
      ${record ? `<p class="carte-verdict ok">Nouveau record !</p>` : `<p class="carte-info">Record : ${rec} tours</p>`}`;
  } else {
    const classement = etat.joueurs.map((x, i) => ({ ...x, i }))
      .sort((a, b) => (b.i === etat.gagnant) - (a.i === etat.gagnant) || b.segs.filter(Boolean).length - a.segs.filter(Boolean).length || b.bonnes - a.bonnes);
    corps = `<p style="text-align:center">Six bobines et la question finale : bravo !</p>
      <ol class="classement">${classement.map(x => `<li><i class="pastille" style="background:${x.couleur}"></i>${esc(x.nom)}
        <span>${x.segs.filter(Boolean).length} 🎞 · ${x.bonnes} ✓</span></li>`).join("")}</ol>`;
  }
  majAffichage();
  message(solo() ? "Partie gagnée !" : `${qui()}a gagné la partie !`);
  ouvreCarte("jaune", `<div class="carte-texte"><h2>${solo() ? "Fin !" : "Victoire " + (/^[aeiouyhàâéèêëîïôöûü]/i.test(j.nom) ? "d’" : "de ") + esc(j.nom) + " !"}</h2>${corps}</div>
    <div class="boutons"><button class="btn-carte">Nouvelle partie</button></div>`);
  contenu.querySelector(".btn-carte").onclick = () => { fermeCarte(); reglages(false); };
}

/* ===================== règles, nouvelle partie ===================== */
function regles() {
  const avant = etat.phase;
  ouvreCarte("argent", `<div class="carte-texte"><h2>Règles</h2>
    <p>Tout le monde part du <b>moyeu</b>. Lancez le dé, puis touchez une case éclairée : on avance exactement du nombre indiqué, sans revenir en arrière.</p>
    <p>Chaque couleur est une catégorie. Bonne réponse : on rejoue. Mauvaise réponse : ${solo() ? "un tour de plus au compteur" : "la main passe au joueur suivant"}.</p>
    <p>Sur un grand <b>médaillon</b>, une bonne réponse donne la <b>bobine</b> de sa couleur. Les cases 🎲 font rejouer.</p>
    <p>Avec les 6 bobines, revenez au moyeu (pas besoin du compte exact) pour une question finale au hasard : ${solo() ? "c'est gagné" : "le premier qui y répond juste gagne"}.</p>
    <p>${solo() ? "But : finir en <b>le moins de tours possible</b>. " : ""}La partie est sauvegardée automatiquement.</p></div>
    <div class="boutons"><button class="btn-carte">Compris</button></div>`);
  contenu.querySelector(".btn-carte").onclick = () => { fermeCarte(); etat.phase = avant; majAffichage(); };
}

// écran de début : nombre de joueurs et prénoms
function reglages(annulable) {
  let noms;
  try { noms = JSON.parse(localStorage.getItem(CLE_NOMS)); } catch (e) {}
  if (!Array.isArray(noms) || !noms.length) noms = ["Joueur 1"];
  let n = noms.length;
  const avant = etat && etat.phase;
  if (etat) { etat.phase = "reglages"; majAffichage(); }
  const champ = (i) => `<label><i class="pastille" style="background:${COULEURS_J[i]}"></i>
    <input type="text" maxlength="14" value="${esc(noms[i] || "Joueur " + (i + 1))}" data-i="${i}" autocomplete="off"></label>`;
  ouvreCarte("noir", `<div class="carte-texte"><h2>Nouvelle partie</h2></div>
    <p class="reg-titre">Combien de joueurs ?</p>
    <div class="nb-joueurs">${Array.from({ length: MAX_JOUEURS }, (_, i) => `<button data-n="${i + 1}">${i + 1}</button>`).join("")}</div>
    <div class="noms"></div>
    <div class="boutons">${annulable ? `<button class="btn-carte discret" id="reg-annule">Annuler</button>` : ""}<button class="btn-carte" id="reg-ok">Jouer</button></div>`);
  const zone = contenu.querySelector(".noms");
  const lit = () => zone.querySelectorAll("input").forEach(x => { noms[+x.dataset.i] = x.value.trim() || "Joueur " + (+x.dataset.i + 1); });
  const affiche = () => {
    lit();
    zone.innerHTML = Array.from({ length: n }, (_, i) => champ(i)).join("");
    contenu.querySelectorAll(".nb-joueurs button").forEach(b => b.classList.toggle("choisi", +b.dataset.n === n));
  };
  contenu.querySelectorAll(".nb-joueurs button").forEach(b => b.onclick = () => { n = +b.dataset.n; affiche(); });
  affiche();
  contenu.querySelector("#reg-ok").onclick = () => {
    lit();
    const liste = noms.slice(0, n).map((x, i) => x || "Joueur " + (i + 1));
    try { localStorage.setItem(CLE_NOMS, JSON.stringify(liste)); } catch (e) {}
    demarre(nouvelEtat(liste));
    message(solo() ? "Nouvelle partie. Lancez le dé !" : `Nouvelle partie à ${n}. ${qui()}à toi de commencer !`);
  };
  if (annulable) contenu.querySelector("#reg-annule").onclick = () => { fermeCarte(); etat.phase = avant === "reglages" ? "lancer" : avant; majAffichage(); };
}

function nouvellePartie() {
  const enCours = etat && !etat.fini && etat.joueurs.some(x => x.bonnes || x.ratees);
  if (enCours && !confirm("Abandonner la partie en cours et en commencer une nouvelle ?")) return;
  reglages(true);
}

function demarre(e) {
  etat = e;
  chemins = {}; effaceCibles(); fermeCarte();
  creePions(); placePions(); afficheDe(etat.de); sauve(); majAffichage();
}

// « Prénom : » coloré, ou rien en solo
function nomJ() { return `<b style="color:${J().couleur}">${esc(J().nom)}</b>`; }
function qui() { return solo() ? "" : nomJ() + ", "; }

// texte affiché sur les cartes : échappé + espaces insécables de la typographie française
function typo(s) { return esc(s).replace(/« /g, "«&nbsp;").replace(/ ([»?!:;])/g, "&nbsp;$1"); }
function esc(s) { return String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])); }

/* ===================== démarrage ===================== */
dessinePlateau();
dessineJauge();
verifieQuestions();
const sauvee = charge();
if (sauvee) {
  demarre(sauvee);
  if (etat.phase === "fin") message("Partie terminée. Touchez « Nouvelle partie » pour rejouer.");
  else if (etat.joueurs.some(x => x.bonnes || x.ratees)) message(`Partie reprise. ${qui()}${solo() ? "Lancez" : "lance"} le dé.`);
} else {
  demarre(nouvelEtat());
  reglages(false);
}

document.getElementById("btn-de").onclick = lance;
document.getElementById("btn-regles").onclick = regles;
const btnSon = document.getElementById("btn-son");
const majSon = () => { const on = !window.Sons || Sons.actif(); btnSon.textContent = on ? "🔊" : "🔇"; btnSon.title = on ? "Couper le son" : "Remettre le son"; btnSon.setAttribute("aria-label", btnSon.title); };
btnSon.onclick = () => { if (window.Sons) Sons.bascule(); majSon(); };
majSon();
document.getElementById("btn-nouvelle").onclick = nouvellePartie;
document.addEventListener("keydown", (e) => {
  if ((e.key === " " || e.key === "Enter") && etat.phase === "lancer" && voile.hidden) { e.preventDefault(); lance(); }
});
})();
