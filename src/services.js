// La logique métier ne connaît pas HTTP : elle renvoie des objets ou lève une ProblemeHttp.
// La forme des données (types, champs obligatoires, limites) est déjà vérifiée par le contrat
// avant d'arriver ici ; il ne reste que les règles qui dépendent des données.

import * as db from "./donnees.js";
import { voitTout, hacherMotDePasse } from "./securite.js";
import { ProblemeHttp, introuvable, nonAuthentifie } from "./problemes.js";

/** GET /modeles/{id}/pannes/{code} */
export function diagnostiquerPanne(modeleId, code) {
  const modele = db.modeles.get(modeleId);
  if (!modele) throw introuvable(`Aucun modèle n'a l'identifiant ${modeleId}.`);
  const panne = db.pannes.get(`${modeleId}|${code}`);
  if (!panne) {
    throw new ProblemeHttp(404, "code-panne-inconnu", "Code panne inconnu",
      `Le code ${code} n'existe pas pour le modèle ${modeleId} (${modele.nom}).`);
  }
  return { ...panne, liens: { pieces: { href: `/v1/modeles/${modeleId}/pieces` } } };
}

/** POST /appareils/{id}/interventions
 *  Le contrat garantit déjà la forme : un entretien, ou une réparation avec au moins une pièce. */
export function declarerIntervention(appareilId, corps, chauffagiste, maintenant = new Date()) {
  const appareil = db.appareils.get(appareilId);
  if (!appareil) throw introuvable(`Aucun appareil n'a l'identifiant ${appareilId}.`);

  // Règle 1 : on ne déclare pas une intervention qui n'a pas encore eu lieu
  if (new Date(corps.date) > maintenant) {
    throw new ProblemeHttp(422, "date-future", "Date d'intervention dans le futur",
      "Une intervention ne peut pas être déclarée avant d'avoir eu lieu.",
      { errors: [{ pointer: "#/date", detail: "date postérieure à maintenant" }] });
  }

  // Règle 2 : chaque pièce changée doit aller sur le modèle de l'appareil
  const ids = corps.piecesChangees ?? [];
  const refusees = [];
  ids.forEach((id, i) => {
    const piece = db.pieces.get(id);
    if (!piece) refusees.push({ pointer: `#/piecesChangees/${i}`, detail: `pièce ${id} inconnue` });
    else if (!piece.modeleIds.includes(appareil.modeleId)) {
      refusees.push({ pointer: `#/piecesChangees/${i}`, detail: `pièce incompatible avec le modèle ${appareil.modeleId}` });
    }
  });
  if (refusees.length) {
    throw new ProblemeHttp(422, "piece-incompatible", "Pièce incompatible avec cet appareil",
      `${refusees.length} pièce(s) ne conviennent pas à l'appareil ${appareilId}.`, { errors: refusees });
  }

  const intervention = {
    id: db.nouvelIdIntervention(),
    appareilId,
    chauffagiste: { id: chauffagiste.id, nom: chauffagiste.nom },
    type: corps.type,
    date: corps.date,
    piecesChangees: ids.map((id) => ({ id, nom: db.pieces.get(id).nom })),
    ...(corps.codePanne !== undefined && { codePanne: corps.codePanne }),
    ...(corps.commentaire !== undefined && { commentaire: corps.commentaire }),
  };
  db.interventions.set(intervention.id, intervention);
  return intervention;
}

/** GET /interventions/{id} : l'adresse donnée par Location doit répondre */
export function lireIntervention(id) {
  const intervention = db.interventions.get(id);
  if (!intervention) throw introuvable(`Aucune intervention n'a l'identifiant ${id}.`);
  return intervention;
}

// ================================================================ propriété des objets
// Ordre : le jeton (401) et le scope (403) sont déjà vérifiés par le middleware `autoriser`.
// Ici, la troisième vérification : l'objet doit appartenir à l'appelant. Sinon 404, comme s'il n'existait pas.


export function paginer(liste, page = 1, limit = 20) {
  const debut = (page - 1) * limit;
  return { elements: liste.slice(debut, debut + limit), pagination: { page, limit, total: liste.length } };
}

/** Un particulier ne voit que ses appareils (proprietaireId) ; chauffagiste validé et administrateur voient tout. */
const peutVoir = (u, appareil) => voitTout(u) || appareil.proprietaireId === u.id;

function appareilVisible(u, id) {
  const a = db.appareils.get(id);
  if (!a || !peutVoir(u, a)) throw introuvable(`Aucun appareil n'a l'identifiant ${id}.`); // même réponse dans les deux cas
  return a;
}

const representerAppareil = (a) => ({
  ...a,
  liens: { interventions: { href: `/v1/appareils/${a.id}/interventions` }, alertes: { href: `/v1/appareils/${a.id}/alertes` } },
});

export function listerAppareils(u, { qr, page, limit } = {}) {
  let liste = [...db.appareils.values()].filter((a) => peutVoir(u, a));
  if (qr) liste = liste.filter((a) => a.qr === qr);
  return paginer(liste.map(representerAppareil), page, limit);
}

export const lireAppareil = (u, id) => representerAppareil(appareilVisible(u, id));

export function listerInterventions(u, appareilId, { tri = "-date", page, limit } = {}) {
  appareilVisible(u, appareilId);
  const sens = tri === "date" ? 1 : -1;
  const liste = [...db.interventions.values()]
    .filter((i) => i.appareilId === appareilId)
    .sort((a, b) => sens * (Date.parse(a.date) - Date.parse(b.date)));
  return paginer(liste, page, limit);
}

/** GET /interventions/{id} : une intervention d'un appareil d'un autre particulier répond 404. */
export function lireInterventionPour(u, id) {
  const i = db.interventions.get(id);
  const a = i && db.appareils.get(i.appareilId);
  if (!i || !a || !peutVoir(u, a)) throw introuvable(`Aucune intervention n'a l'identifiant ${id}.`);
  return i;
}

export function listerAlertes(u, appareilId, { page, limit } = {}) {
  appareilVisible(u, appareilId);
  return paginer([...db.alertes.values()].filter((x) => x.appareilId === appareilId), page, limit);
}

export function lireAlerte(u, id) {
  const al = db.alertes.get(id);
  const a = al && db.appareils.get(al.appareilId);
  if (!al || !a || !peutVoir(u, a)) throw introuvable(`Aucune alerte n'a l'identifiant ${id}.`);
  return al;
}

/** POST /appareils/{id}/alertes : un thermostat ne signale que pour l'appareil de sa clé (sinon 404). */
export function signalerAlerte(thermostat, appareilId, corps) {
  const a = db.appareils.get(appareilId);
  if (!a || thermostat.appareilId !== appareilId) throw introuvable(`Aucun appareil n'a l'identifiant ${appareilId}.`);
  const panne = db.pannes.get(`${a.modeleId}|${corps.code}`);
  const alerte = {
    id: db.nouvelId("al"),
    appareilId,
    code: corps.code,
    survenueLe: corps.survenueLe,
    codeReconnu: !!panne, // un code inconnu est quand même enregistré
    signification: panne?.signification ?? null,
    ...(panne && { liens: { panne: { href: `/v1/modeles/${a.modeleId}/pannes/${corps.code}` } } }),
  };
  db.alertes.set(alerte.id, alerte);
  return alerte;
}

// ---------------------------------------------------------------- documents : la règle métier de la fiche projet
const peutLireLesPdfPros = (u) => !!u && u.scopes.includes("documents:professionnels");

function representerDocument(d, u) {
  const liens = { self: { href: `/v1/documents/${d.id}` } };
  if (d.acces === "public" || peutLireLesPdfPros(u)) liens.fichier = { href: `/v1/documents/${d.id}`, type: "application/pdf" };
  return { ...d, liens };
}

export function listerDocuments(u, modeleId, { type, acces, page, limit } = {}) {
  if (!db.modeles.has(modeleId)) throw introuvable(`Aucun modèle n'a l'identifiant ${modeleId}.`);
  const liste = [...db.documents.values()]
    .filter((d) => d.modeleId === modeleId && (!type || d.type === type) && (!acces || d.acces === acces))
    .map((d) => representerDocument(d, u));
  return paginer(liste, page, limit);
}

/** GET /documents/{id} : professionnel → 401 sans connexion, 403 si pas chauffagiste validé ni administrateur. */
export function lireDocument(u, id) {
  const d = db.documents.get(id);
  if (!d) throw introuvable(`Aucun document n'a l'identifiant ${id}.`);
  if (d.acces === "professionnel") {
    if (!u) throw nonAuthentifie("Ce document est réservé aux professionnels : connectez-vous.");
    if (!peutLireLesPdfPros(u)) {
      throw new ProblemeHttp(403, "acces-reserve-professionnel", "Document réservé aux professionnels",
        `${d.titre} est réservé aux chauffagistes dont le compte a été validé.`);
    }
  }
  return representerDocument(d, u);
}

// ---------------------------------------------------------------- comptes
function representerUtilisateur(cible, lecteur) {
  const r = { id: cible.id, nom: cible.nom, email: cible.email, role: cible.role, valide: cible.valide, creeLe: cible.creeLe };
  if (lecteur?.scopes.includes("utilisateurs:gestion") && cible.role === "chauffagiste" && !cible.valide) {
    r.liens = { validation: { href: `/v1/utilisateurs/${cible.id}/validation`, methode: "POST" } };
  }
  return r; // jamais l'empreinte du mot de passe
}

/** POST /utilisateurs : le mot de passe est stocké en Argon2id, jamais en clair. */
export async function inscrire(corps) {
  const email = corps.email.toLowerCase();
  if ([...db.utilisateurs.values()].some((x) => x.email === email)) {
    throw new ProblemeHttp(409, "ressource-existante", "Ressource déjà existante", "Cet e-mail est déjà utilisé.", { champ: "email" });
  }
  const u = {
    id: db.nouvelId("u"),
    nom: corps.nom,
    email,
    role: corps.role,
    valide: corps.role === "particulier", // un chauffagiste attend la validation de l'administrateur
    creeLe: new Date().toISOString(),
    empreinte: await hacherMotDePasse(corps.motDePasse),
  };
  db.utilisateurs.set(u.id, u);
  return representerUtilisateur(u);
}

export const monProfil = (u) => representerUtilisateur(db.utilisateurs.get(u.id), u);

/** GET /utilisateurs/{id} : son propre compte, ou tous pour l'administrateur ; sinon 404. */
export function lireUtilisateur(u, id) {
  const cible = db.utilisateurs.get(id);
  if (!cible || (cible.id !== u.id && !u.scopes.includes("utilisateurs:gestion"))) {
    throw introuvable(`Aucun utilisateur n'a l'identifiant ${id}.`);
  }
  return representerUtilisateur(cible, u);
}

export function listerUtilisateurs(u, { role, valide, page, limit } = {}) {
  const liste = [...db.utilisateurs.values()]
    .filter((x) => (!role || x.role === role) && (valide === undefined || x.valide === valide))
    .map((x) => representerUtilisateur(x, u));
  return paginer(liste, page, limit);
}

/** POST /utilisateurs/{id}/validation : l'administrateur valide un compte chauffagiste. */
export function validerCompte(admin, id, corps = {}) {
  const cible = db.utilisateurs.get(id);
  if (!cible) throw introuvable(`Aucun utilisateur n'a l'identifiant ${id}.`);
  if (cible.role !== "chauffagiste") {
    throw new ProblemeHttp(422, "compte-non-chauffagiste", "Ce compte n'est pas un compte chauffagiste",
      `Le compte ${id} est un compte ${cible.role}.`);
  }
  if (cible.valide) throw new ProblemeHttp(409, "compte-deja-valide", "Compte déjà validé", `Le compte ${id} est déjà validé.`);
  cible.valide = true;
  cible.validation = {
    utilisateurId: id,
    valideePar: admin.id,
    valideeLe: new Date().toISOString(),
    ...(corps.commentaire !== undefined && { commentaire: corps.commentaire }),
  };
  return cible.validation;
}
