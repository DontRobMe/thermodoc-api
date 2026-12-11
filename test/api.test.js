// Tests de bout en bout : la vraie app, le vrai validateur, de vraies requêtes HTTP.
// Il faut avoir fait `npm install` (sinon ces tests sont ignorés).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";

let creerApp, SignJWT;
try {
  ({ creerApp } = await import("../src/app.js"));
  ({ SignJWT } = await import("jose"));
} catch { /* dépendances absentes */ }
const ignorer = !creerApp && "dépendances absentes : lancez npm install";

const SECRET = randomBytes(32);
const EMETTEUR = "https://api.thermodoc.example";
const AUDIENCE = "https://api.thermodoc.example/v1";
const CLE_THERMOSTAT_1187 = "thermo-a1187-7f3c9e2b5d41a8c6";

let serveur, base;
const jetons = {};
before(async () => {
  if (ignorer) return;
  serveur = (await creerApp({ strict: true, secret: SECRET })).listen(0);
  await new Promise((ok) => serveur.once("listening", ok));
  base = `http://localhost:${serveur.address().port}`;
  for (const [qui, email, mdp] of [
    ["lea", "lea.moreau@thermodoc.example", "Particulier-Lea-26"],      // particulier A
    ["hugo", "hugo.petit@thermodoc.example", "Particulier-Hugo-26"],    // particulier B
    ["karim", "karim.benali@thermodoc.example", "Chauffagiste-F28!"],   // chauffagiste validé
    ["julie", "julie.martin@thermodoc.example", "chaudiere-F28-ok!"],   // chauffagiste non validé
    ["admin", "admin@thermodoc.example", "Admin-ThermoDoc-2026"],
  ]) jetons[qui] = await connecter(email, mdp);
});
after(() => serveur?.close());

async function connecter(email, motDePasse) {
  const r = await envoyer("POST", "/v1/jetons", { corps: { email, motDePasse } });
  assert.equal(r.status, 200, `connexion de ${email}`);
  return (await r.json()).accessToken;
}

function envoyer(methode, chemin, { corps, jeton, enTetes = {} } = {}) {
  const h = { ...enTetes };
  if (corps !== undefined) h["Content-Type"] ??= "application/json";
  if (jeton) h.Authorization = `Bearer ${jeton}`;
  return fetch(base + chemin, { method: methode, headers: h, body: typeof corps === "string" ? corps : corps && JSON.stringify(corps) });
}
const typeDe = async (r) => (await r.json()).type.replace("https://api.thermodoc.example/problemes/", "");
const intervention = { type: "reparation", date: "2026-12-08T10:30:00+01:00", piecesChangees: ["p-77"], codePanne: "F28" };

// ================================================================ connexion
test("connexion : jeton de 15 min, Cache-Control: no-store, ni e-mail ni nom dans le jeton", { skip: ignorer }, async () => {
  const r = await envoyer("POST", "/v1/jetons", { corps: { email: "karim.benali@thermodoc.example", motDePasse: "Chauffagiste-F28!" } });
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("cache-control"), "no-store");
  const j = await r.json();
  assert.equal(j.expiresIn, 900);
  const charge = JSON.parse(Buffer.from(j.accessToken.split(".")[1], "base64url").toString());
  assert.equal(charge.sub, "u-208");
  assert.equal(charge.exp - charge.iat, 900);
  assert.equal(charge.iss, EMETTEUR);
  assert.equal(charge.aud, AUDIENCE);
  assert.ok(!("email" in charge) && !("nom" in charge));
});

test("connexion : mauvais mot de passe → 401 identifiants-invalides", { skip: ignorer }, async () => {
  const r = await envoyer("POST", "/v1/jetons", { corps: { email: "lea.moreau@thermodoc.example", motDePasse: "mauvais" } });
  assert.equal(r.status, 401);
  assert.equal(await typeDe(r), "identifiants-invalides");
});

test("connexion : e-mail inconnu → même 401 (on ne révèle pas qui a un compte)", { skip: ignorer }, async () => {
  const r = await envoyer("POST", "/v1/jetons", { corps: { email: "personne@thermodoc.example", motDePasse: "nimportequoi" } });
  assert.equal(r.status, 401);
  assert.equal(await typeDe(r), "identifiants-invalides");
});

// ================================================================ 1. sans jeton → 401
for (const [m, chemin, corps] of [
  ["GET", "/v1/appareils"], ["GET", "/v1/appareils/a-1187"], ["GET", "/v1/appareils/a-1187/interventions"],
  ["POST", "/v1/appareils/a-1187/interventions", intervention], ["GET", "/v1/interventions/i-4410"],
  ["GET", "/v1/alertes/al-902"], ["GET", "/v1/utilisateurs/moi"], ["GET", "/v1/utilisateurs"],
  ["POST", "/v1/marques", { nom: "Atlantic" }], // pas encore codée : 401 quand même, avant 501
]) {
  test(`sans jeton : ${m} ${chemin} → 401 + WWW-Authenticate`, { skip: ignorer }, async () => {
    const r = await envoyer(m, chemin, { corps });
    assert.equal(r.status, 401);
    assert.match(r.headers.get("www-authenticate"), /^Bearer realm="thermodoc"/);
    assert.match(r.headers.get("content-type"), /application\/problem\+json/);
  });
}

test("sans jeton ET sans corps (ou corps illisible) → 401 quand même, pas 400 ni 415", { skip: ignorer }, async () => {
  for (const [m, chemin] of [["POST", "/v1/marques"], ["POST", "/v1/appareils/a-1187/interventions"], ["POST", "/v1/modeles/m-42/documents"], ["PATCH", "/v1/modeles/m-42"]]) {
    assert.equal((await fetch(base + chemin, { method: m })).status, 401, `${m} ${chemin} sans corps`);
  }
  const illisible = await envoyer("POST", "/v1/appareils/a-1187/interventions", { corps: '{"type": "entretien",}' });
  assert.equal(illisible.status, 401);
});

test("mauvais rôle ET corps absent → 403, pas 415", { skip: ignorer }, async () => {
  assert.equal((await fetch(`${base}/v1/marques`, { method: "POST", headers: { Authorization: `Bearer ${jetons.lea}` } })).status, 403);
});

test("routes publiques sans jeton : catalogue et diagnostic → 200", { skip: ignorer }, async () => {
  assert.equal((await envoyer("GET", "/v1/modeles/m-42/pannes/F28")).status, 200);
  assert.equal((await envoyer("GET", "/v1/documents/d-310")).status, 200); // document public
});

// ================================================================ 2. jeton modifié, expiré, « none » → 401
test("jeton modifié (un caractère de la charge utile) → 401 invalid_token", { skip: ignorer }, async () => {
  const [h, charge, sig] = jetons.lea.split(".");
  const i = Math.floor(charge.length / 2);
  const modifie = `${h}.${charge.slice(0, i)}${charge[i] === "A" ? "B" : "A"}${charge.slice(i + 1)}.${sig}`;
  const r = await envoyer("GET", "/v1/appareils", { jeton: modifie });
  assert.equal(r.status, 401);
  assert.match(r.headers.get("www-authenticate"), /error="invalid_token"/);
});

test("rôle réécrit dans le jeton (« administrateur ») sans pouvoir le signer → 401", { skip: ignorer }, async () => {
  const [h, , sig] = jetons.lea.split(".");
  const charge = Buffer.from(JSON.stringify({ sub: "u-301", role: "administrateur", scope: "utilisateurs:gestion",
    iss: EMETTEUR, aud: AUDIENCE, exp: Math.floor(Date.now() / 1000) + 600 })).toString("base64url");
  assert.equal((await envoyer("GET", "/v1/utilisateurs", { jeton: `${h}.${charge}.${sig}` })).status, 401);
});

test("jeton « alg: none » sans signature → 401", { skip: ignorer }, async () => {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const jeton = `${b64({ alg: "none", typ: "JWT" })}.${b64({ sub: "u-1", scope: "utilisateurs:gestion", iss: EMETTEUR, aud: AUDIENCE })}.`;
  assert.equal((await envoyer("GET", "/v1/utilisateurs", { jeton })).status, 401);
});

test("jeton expiré → 401 « Le jeton a expiré »", { skip: ignorer }, async () => {
  const jeton = await new SignJWT({ role: "chauffagiste", scope: "appareils:lecture" })
    .setProtectedHeader({ alg: "HS256" }).setSubject("u-208").setIssuer(EMETTEUR).setAudience(AUDIENCE)
    .setIssuedAt(Math.floor(Date.now() / 1000) - 1200).setExpirationTime(Math.floor(Date.now() / 1000) - 120).sign(SECRET);
  const r = await envoyer("GET", "/v1/appareils/a-1187", { jeton });
  assert.equal(r.status, 401);
  assert.match((await r.json()).detail, /expiré/);
});

test("jeton fait pour une autre API (mauvaise aud) → 401", { skip: ignorer }, async () => {
  const jeton = await new SignJWT({ scope: "appareils:lecture" }).setProtectedHeader({ alg: "HS256" }).setSubject("u-208")
    .setIssuer(EMETTEUR).setAudience("https://autre-api.example").setIssuedAt().setExpirationTime("5m").sign(SECRET);
  assert.equal((await envoyer("GET", "/v1/appareils", { jeton })).status, 401);
});

test("jeton présenté sur une route publique optionnelle : modifié → 401", { skip: ignorer }, async () => {
  assert.equal((await envoyer("GET", "/v1/documents/d-310", { jeton: jetons.lea + "x" })).status, 401);
});

// ================================================================ 3. objet d'un autre → 404
test("B (Hugo) sur l'appareil de A (Léa) → 404, comme un appareil inexistant", { skip: ignorer }, async () => {
  const r = await envoyer("GET", "/v1/appareils/a-1187", { jeton: jetons.hugo });
  assert.equal(r.status, 404);
  assert.equal(await typeDe(r), "ressource-introuvable");
  assert.equal((await envoyer("GET", "/v1/appareils/a-9999", { jeton: jetons.hugo })).status, 404);
});

test("B sur l'historique, une intervention, une alerte de A → 404", { skip: ignorer }, async () => {
  for (const chemin of ["/v1/appareils/a-1187/interventions", "/v1/interventions/i-4410", "/v1/appareils/a-1187/alertes", "/v1/alertes/al-902"]) {
    assert.equal((await envoyer("GET", chemin, { jeton: jetons.hugo })).status, 404, chemin);
  }
});

test("A (Léa) voit son appareil et son historique → 200", { skip: ignorer }, async () => {
  assert.equal((await envoyer("GET", "/v1/appareils/a-1187", { jeton: jetons.lea })).status, 200);
  assert.equal((await envoyer("GET", "/v1/appareils/a-1187/interventions", { jeton: jetons.lea })).status, 200);
});

test("GET /appareils : un particulier ne reçoit que les siens", { skip: ignorer }, async () => {
  const p = await (await envoyer("GET", "/v1/appareils", { jeton: jetons.hugo })).json();
  assert.deepEqual(p.elements.map((a) => a.id), ["a-1203"]);
  const k = await (await envoyer("GET", "/v1/appareils", { jeton: jetons.karim })).json();
  assert.ok(k.elements.length >= 2);
});

test("un utilisateur sur le compte d'un autre → 404 ; l'administrateur → 200", { skip: ignorer }, async () => {
  assert.equal((await envoyer("GET", "/v1/utilisateurs/u-301", { jeton: jetons.hugo })).status, 404);
  assert.equal((await envoyer("GET", "/v1/utilisateurs/u-301", { jeton: jetons.lea })).status, 200);
  assert.equal((await envoyer("GET", "/v1/utilisateurs/u-301", { jeton: jetons.admin })).status, 200);
});

// ================================================================ 4. mauvais rôle → 403
test("particulier qui déclare une intervention → 403 acces-refuse", { skip: ignorer }, async () => {
  const r = await envoyer("POST", "/v1/appareils/a-1187/interventions", { jeton: jetons.lea, corps: intervention });
  assert.equal(r.status, 403);
  assert.equal(await typeDe(r), "acces-refuse");
});

test("chauffagiste non validé qui déclare une intervention → 403 compte-non-valide", { skip: ignorer }, async () => {
  const r = await envoyer("POST", "/v1/appareils/a-1187/interventions", { jeton: jetons.julie, corps: intervention });
  assert.equal(r.status, 403);
  assert.equal(await typeDe(r), "compte-non-valide");
});

test("chauffagiste ou particulier qui ajoute une marque → 403 (route pas encore codée : 403 avant 501)", { skip: ignorer }, async () => {
  assert.equal((await envoyer("POST", "/v1/marques", { jeton: jetons.karim, corps: { nom: "Atlantic" } })).status, 403);
  assert.equal((await envoyer("POST", "/v1/marques", { jeton: jetons.lea, corps: { nom: "Atlantic" } })).status, 403);
});

test("particulier qui liste les comptes → 403", { skip: ignorer }, async () => {
  assert.equal((await envoyer("GET", "/v1/utilisateurs", { jeton: jetons.lea })).status, 403);
});

// ================================================================ la règle métier : documents professionnels
test("document professionnel : anonyme 401, particulier 403, chauffagiste non validé 403, chauffagiste validé 200", { skip: ignorer }, async () => {
  const anonyme = await envoyer("GET", "/v1/documents/d-311");
  assert.equal(anonyme.status, 401);
  assert.ok(anonyme.headers.get("www-authenticate"));
  const lea = await envoyer("GET", "/v1/documents/d-311", { jeton: jetons.lea });
  assert.equal(lea.status, 403);
  assert.equal(await typeDe(lea), "acces-reserve-professionnel");
  assert.equal((await envoyer("GET", "/v1/documents/d-311", { jeton: jetons.julie })).status, 403);
  assert.equal((await envoyer("GET", "/v1/documents/d-311", { jeton: jetons.karim })).status, 200);
});

test("liste des documents : le lien du PDF pro n'apparaît que pour un pro", { skip: ignorer }, async () => {
  const lien = async (jeton) => (await (await envoyer("GET", "/v1/modeles/m-42/documents", { jeton })).json())
    .elements.find((d) => d.id === "d-311").liens.fichier;
  assert.equal(await lien(undefined), undefined);
  assert.equal(await lien(jetons.lea), undefined);
  assert.ok(await lien(jetons.karim));
});

// ================================================================ thermostat
test("thermostat : sa clé sur son appareil → 201", { skip: ignorer }, async () => {
  const r = await envoyer("POST", "/v1/appareils/a-1187/alertes",
    { enTetes: { "X-Cle-Appareil": CLE_THERMOSTAT_1187 }, corps: { code: "F28", survenueLe: "2026-12-11T06:42:10+01:00" } });
  assert.equal(r.status, 201);
  assert.equal((await r.json()).codeReconnu, true);
});

test("thermostat : sa clé sur l'appareil d'un autre → 404", { skip: ignorer }, async () => {
  const r = await envoyer("POST", "/v1/appareils/a-1203/alertes",
    { enTetes: { "X-Cle-Appareil": CLE_THERMOSTAT_1187 }, corps: { code: "U4", survenueLe: "2026-12-11T06:42:10+01:00" } });
  assert.equal(r.status, 404);
});

test("thermostat : sans clé, clé inconnue ou jeton d'utilisateur → 401", { skip: ignorer }, async () => {
  const corps = { code: "F28", survenueLe: "2026-12-11T06:42:10+01:00" };
  assert.equal((await envoyer("POST", "/v1/appareils/a-1187/alertes", { corps })).status, 401);
  assert.equal((await envoyer("POST", "/v1/appareils/a-1187/alertes", { corps, enTetes: { "X-Cle-Appareil": "devinee" } })).status, 401);
  assert.equal((await envoyer("POST", "/v1/appareils/a-1187/alertes", { corps, jeton: jetons.karim })).status, 401);
});

// ================================================================ ce qui marchait hier marche toujours
test("POST intervention par Karim → 201 + Location ; le chauffagiste vient du jeton", { skip: ignorer }, async () => {
  const r = await envoyer("POST", "/v1/appareils/a-1187/interventions", { jeton: jetons.karim, corps: intervention });
  assert.equal(r.status, 201);
  const i = await r.json();
  assert.equal(i.chauffagiste.id, "u-208");
  assert.equal((await envoyer("GET", r.headers.get("location"), { jeton: jetons.karim })).status, 200);
  assert.equal((await envoyer("GET", r.headers.get("location"), { jeton: jetons.lea })).status, 200);  // son appareil
  assert.equal((await envoyer("GET", r.headers.get("location"), { jeton: jetons.hugo })).status, 404); // pas le sien
});

test("le corps ne peut pas imposer le chauffagiste → 400 (champ en trop)", { skip: ignorer }, async () => {
  const r = await envoyer("POST", "/v1/appareils/a-1187/interventions",
    { jeton: jetons.karim, corps: { ...intervention, chauffagiste: { id: "u-1", nom: "Quelqu'un" } } });
  assert.equal(r.status, 400);
});

test("POST intervention : réparation sans pièce → 400 ; pièce incompatible → 422", { skip: ignorer }, async () => {
  assert.equal((await envoyer("POST", "/v1/appareils/a-1187/interventions",
    { jeton: jetons.karim, corps: { type: "reparation", date: "2026-12-08T10:30:00+01:00" } })).status, 400);
  const r = await envoyer("POST", "/v1/appareils/a-1203/interventions",
    { jeton: jetons.karim, corps: { type: "reparation", date: "2026-12-08T10:30:00+01:00", piecesChangees: ["p-90"] } });
  assert.equal(r.status, 422);
});

test("POST intervention en text/plain → 415 ; JSON illisible → 400", { skip: ignorer }, async () => {
  assert.equal((await envoyer("POST", "/v1/appareils/a-1187/interventions",
    { jeton: jetons.karim, corps: "entretien", enTetes: { "Content-Type": "text/plain" } })).status, 415);
  assert.equal((await envoyer("POST", "/v1/appareils/a-1187/interventions",
    { jeton: jetons.karim, corps: '{"type": "entretien",}' })).status, 400);
});

test("diagnostic : code inconnu 404, code en minuscules 400", { skip: ignorer }, async () => {
  assert.equal((await envoyer("GET", "/v1/modeles/m-42/pannes/F99")).status, 404);
  assert.equal((await envoyer("GET", "/v1/modeles/m-42/pannes/f28")).status, 400);
});

// ================================================================ comptes
test("inscription : 201, mot de passe jamais renvoyé ; e-mail déjà pris → 409", { skip: ignorer }, async () => {
  const corps = { nom: "Nina Roux", email: "nina.roux@thermodoc.example", motDePasse: "Une-Phrase-Longue-26", role: "particulier" };
  const r = await envoyer("POST", "/v1/utilisateurs", { corps });
  assert.equal(r.status, 201);
  const u = await r.json();
  assert.ok(!("motDePasse" in u) && !("empreinte" in u));
  assert.ok(await connecter(corps.email, corps.motDePasse));
  assert.equal((await envoyer("POST", "/v1/utilisateurs", { corps })).status, 409);
});

test("inscription : impossible de se déclarer administrateur → 400", { skip: ignorer }, async () => {
  const r = await envoyer("POST", "/v1/utilisateurs",
    { corps: { nom: "Pirate", email: "pirate@thermodoc.example", motDePasse: "Une-Phrase-Longue-26", role: "administrateur" } });
  assert.equal(r.status, 400);
});

test("l'administrateur valide Julie → 201 ; reconnectée, elle peut déclarer une intervention", { skip: ignorer }, async () => {
  const r = await envoyer("POST", "/v1/utilisateurs/u-214/validation", { jeton: jetons.admin, corps: { commentaire: "Qualigaz vérifié" } });
  assert.equal(r.status, 201);
  assert.equal((await envoyer("POST", "/v1/utilisateurs/u-214/validation", { jeton: jetons.admin, corps: {} })).status, 409);
  const nouveau = await connecter("julie.martin@thermodoc.example", "chaudiere-F28-ok!");
  assert.equal((await envoyer("POST", "/v1/appareils/a-1187/interventions", { jeton: nouveau, corps: intervention })).status, 201);
});

test("La documentation est publiée sur /docs/", { skip: ignorer }, async () => {
  assert.equal((await fetch(`${base}/docs/`)).status, 200);
  assert.equal((await fetch(`${base}/openapi.yaml`)).status, 200);
});
