// Tests de bout en bout : la vraie app, le vrai validateur, de vraies requêtes HTTP.
// Il faut avoir fait `npm install` (sinon ces tests sont ignorés).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";

let creerApp;
try { ({ creerApp } = await import("../src/app.js")); } catch { /* dépendances absentes */ }
const ignorer = !creerApp && "dépendances absentes : lancez npm install";

let serveur, base;
before(async () => {
  if (ignorer) return;
  serveur = creerApp({ strict: true }).listen(0);
  await new Promise((ok) => serveur.once("listening", ok));
  base = `http://localhost:${serveur.address().port}`;
});
after(() => serveur?.close());

const json = (methode, chemin, corps, enTetes = {}) =>
  fetch(base + chemin, {
    method: methode,
    headers: { "Content-Type": "application/json", ...enTetes },
    body: typeof corps === "string" ? corps : corps && JSON.stringify(corps),
  });

test("GET diagnostic → 200", { skip: ignorer }, async () => {
  const r = await fetch(`${base}/v1/modeles/m-42/pannes/F28`);
  assert.equal(r.status, 200);
  assert.equal((await r.json()).code, "F28");
});

test("GET diagnostic, code inconnu → 404 problem+json", { skip: ignorer }, async () => {
  const r = await fetch(`${base}/v1/modeles/m-42/pannes/F99`);
  assert.equal(r.status, 404);
  assert.match(r.headers.get("content-type"), /application\/problem\+json/);
  assert.equal((await r.json()).type, "https://api.thermodoc.example/problemes/code-panne-inconnu");
});

test("GET diagnostic, code hors motif (minuscules) → 400 du validateur", { skip: ignorer }, async () => {
  const r = await fetch(`${base}/v1/modeles/m-42/pannes/f28`);
  assert.equal(r.status, 400);
  assert.equal((await r.json()).errors[0].parametre, "code");
});

test("POST intervention → 201 + Location, puis GET de Location → 200", { skip: ignorer }, async () => {
  const r = await json("POST", "/v1/appareils/a-1187/interventions",
    { type: "reparation", date: "2026-12-08T10:30:00+01:00", piecesChangees: ["p-77"], commentaire: "électrode remplacée" });
  assert.equal(r.status, 201);
  const location = r.headers.get("location");
  assert.match(location, /^\/v1\/interventions\/i-\d+$/);
  assert.equal((await fetch(base + location)).status, 200);
});

test("POST entretien sans pièce → 201 (forme entretien du oneOf)", { skip: ignorer }, async () => {
  const r = await json("POST", "/v1/appareils/a-1187/interventions",
    { type: "entretien", date: "2026-11-20T14:00:00+01:00", commentaire: "entretien annuel" });
  assert.equal(r.status, 201);
  const i = await r.json();
  assert.equal(i.type, "entretien");
  assert.deepEqual(i.piecesChangees, []);
});

test("POST réparation avec code panne → 201, le code est enregistré", { skip: ignorer }, async () => {
  const r = await json("POST", "/v1/appareils/a-1187/interventions",
    { type: "reparation", date: "2026-12-08T10:30:00+01:00", piecesChangees: ["p-77"], codePanne: "F28" });
  assert.equal(r.status, 201);
  assert.equal((await r.json()).codePanne, "F28");
});

test("POST réparation sans pièce → 400 : le contrat l'interdit", { skip: ignorer }, async () => {
  const r = await json("POST", "/v1/appareils/a-1187/interventions",
    { type: "reparation", date: "2026-12-08T10:30:00+01:00" });
  assert.equal(r.status, 400);
  assert.equal((await r.json()).type, "https://api.thermodoc.example/problemes/requete-invalide");
});

test("POST entretien avec un codePanne → 400 : ce champ n'existe que pour une réparation", { skip: ignorer }, async () => {
  const r = await json("POST", "/v1/appareils/a-1187/interventions",
    { type: "entretien", date: "2026-11-20T14:00:00+01:00", codePanne: "F28" });
  assert.equal(r.status, 400);
});

test("POST intervention hors contrat (type inconnu, champ en trop) → 400 avec pointeurs", { skip: ignorer }, async () => {
  const r = await json("POST", "/v1/appareils/a-1187/interventions",
    { type: "nettoyage", date: "2026-12-08T10:30:00+01:00", prix: 120 });
  assert.equal(r.status, 400);
  const p = await r.json();
  assert.equal(p.type, "https://api.thermodoc.example/problemes/requete-invalide");
  assert.ok(p.errors.length >= 1);
});

test("POST intervention, JSON avec une virgule en trop → 400", { skip: ignorer }, async () => {
  const r = await json("POST", "/v1/appareils/a-1187/interventions", '{"type": "entretien",}');
  assert.equal(r.status, 400);
});

test("POST intervention en text/plain → 415", { skip: ignorer }, async () => {
  const r = await json("POST", "/v1/appareils/a-1187/interventions", "entretien", { "Content-Type": "text/plain" });
  assert.equal(r.status, 415);
});

test("POST intervention, pièce incompatible → 422 règle métier", { skip: ignorer }, async () => {
  const r = await json("POST", "/v1/appareils/a-1203/interventions",
    { type: "reparation", date: "2026-12-08T10:30:00+01:00", piecesChangees: ["p-90"] });
  assert.equal(r.status, 422);
  assert.equal((await r.json()).errors[0].pointer, "#/piecesChangees/0");
});

test("POST intervention, appareil inconnu → 404", { skip: ignorer }, async () => {
  const r = await json("POST", "/v1/appareils/a-9999/interventions", { type: "entretien", date: "2026-12-08T10:30:00+01:00" });
  assert.equal(r.status, 404);
});

test("La documentation est publiée sur /docs/", { skip: ignorer }, async () => {
  assert.equal((await fetch(`${base}/docs/`)).status, 200);
  assert.equal((await fetch(`${base}/openapi.yaml`)).status, 200);
});
