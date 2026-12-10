// Tests de la logique métier : aucune dépendance, `node --test` suffit.
import { test } from "node:test";
import assert from "node:assert/strict";
import { diagnostiquerPanne, declarerIntervention, lireIntervention } from "../src/services.js";
import { versProbleme } from "../src/problemes.js";

const karim = { id: "u-208", nom: "Karim Benali" };
const hier = "2026-12-08T10:30:00+01:00";
const maintenant = new Date("2026-12-10T12:00:00+01:00");

test("diagnostic : F28 sur l'Isotwin 30", () => {
  const p = diagnostiquerPanne("m-42", "F28");
  assert.equal(p.signification, "Défaut d'allumage au démarrage");
  assert.equal(p.liens.pieces.href, "/v1/modeles/m-42/pieces");
});

test("diagnostic : code inconnu pour ce modèle → 404 code-panne-inconnu", () => {
  const { status, corps } = versProbleme(captureErreur(() => diagnostiquerPanne("m-42", "F99")));
  assert.equal(status, 404);
  assert.equal(corps.type, "https://api.thermodoc.example/problemes/code-panne-inconnu");
});

test("diagnostic : un code existe dans un modèle, pas dans un autre", () => {
  assert.ok(diagnostiquerPanne("m-57", "U4"));
  assert.equal(versProbleme(captureErreur(() => diagnostiquerPanne("m-42", "U4"))).status, 404);
});

test("diagnostic : modèle inconnu → 404 ressource-introuvable", () => {
  const { corps } = versProbleme(captureErreur(() => diagnostiquerPanne("m-999", "F28")));
  assert.equal(corps.type, "https://api.thermodoc.example/problemes/ressource-introuvable");
});

test("intervention : créée, puis relue à l'adresse de Location", () => {
  const i = declarerIntervention("a-1187", { type: "reparation", date: hier, piecesChangees: ["p-77"] }, karim, maintenant);
  assert.match(i.id, /^i-\d+$/);
  assert.deepEqual(i.piecesChangees, [{ id: "p-77", nom: "Électrode d'allumage" }]);
  assert.deepEqual(lireIntervention(i.id), i);
});

test("intervention : le code panne d'une réparation est enregistré", () => {
  const i = declarerIntervention("a-1187", { type: "reparation", date: hier, piecesChangees: ["p-77"], codePanne: "F28" }, karim, maintenant);
  assert.equal(i.codePanne, "F28");
});

test("intervention : date dans le futur → 422 date-future", () => {
  const { status, corps } = versProbleme(captureErreur(() =>
    declarerIntervention("a-1187", { type: "entretien", date: "2027-01-01T09:00:00+01:00" }, karim, maintenant)));
  assert.equal(status, 422);
  assert.equal(corps.errors[0].pointer, "#/date");
});

test("intervention : pièce incompatible → 422 piece-incompatible, avec le pointeur", () => {
  const { status, corps } = versProbleme(captureErreur(() =>
    declarerIntervention("a-1203", { type: "reparation", date: hier, piecesChangees: ["p-90"] }, karim, maintenant)));
  assert.equal(status, 422);
  assert.equal(corps.type, "https://api.thermodoc.example/problemes/piece-incompatible");
  assert.equal(corps.errors[0].pointer, "#/piecesChangees/0");
});

test("intervention : appareil inconnu → 404", () => {
  const { status } = versProbleme(captureErreur(() =>
    declarerIntervention("a-9999", { type: "entretien", date: hier }, karim, maintenant)));
  assert.equal(status, 404);
});

test("erreur du validateur : /body/type devient le pointeur #/type", () => {
  const { status, corps } = versProbleme({ status: 400, message: "request/body/type must be equal to one of the allowed values",
    errors: [{ path: "/body/type", message: "must be equal to one of the allowed values" }, { path: "/query/limit", message: "must be <= 100" }] });
  assert.equal(status, 400);
  assert.deepEqual(corps.errors, [
    { pointer: "#/type", detail: "must be equal to one of the allowed values" },
    { parametre: "limit", detail: "must be <= 100" },
  ]);
});

test("bug inattendu → 500 sobre, sans la pile", () => {
  const { status, corps } = versProbleme(new TypeError("Cannot read properties of undefined"));
  assert.equal(status, 500);
  assert.deepEqual(corps, { type: "about:blank", title: "Internal Server Error", status: 500 });
});

function captureErreur(fn) {
  try { fn(); } catch (e) { return e; }
  throw new Error("une erreur était attendue");
}
