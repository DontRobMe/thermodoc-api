// La logique métier ne connaît pas HTTP : elle renvoie des objets ou lève une ProblemeHttp.
// La forme des données (types, champs obligatoires, limites) est déjà vérifiée par le contrat
// avant d'arriver ici ; il ne reste que les règles qui dépendent des données.

import * as db from "./donnees.js";
import { ProblemeHttp, introuvable } from "./problemes.js";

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
