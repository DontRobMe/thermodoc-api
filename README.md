# ThermoDoc – API de documentation et de dépannage des chaudières et pompes à chaleur

## Fiche projet

1. **Le projet en une phrase** : ThermoDoc permet aux chauffagistes et aux particuliers de trouver la notice, la signification d'un code panne et les pièces détachées d'une chaudière ou d'une pompe à chaleur, et garde l'historique des interventions sur chaque appareil installé.
2. **Qui appelle l'API** : le site web (particuliers, administrateur), l'application mobile (chauffagistes), un thermostat connecté (script, Raspberry Pi ou ESP32) et un grossiste en pièces détachées (partenaire, clé d'API).
3. **Les 3 actions principales** : consulter un modèle et ses documents, diagnostiquer un code panne, déclarer une intervention.
4. **Les données principales** : marque, modèle, document, code panne, pièce, appareil, intervention, alerte, utilisateur.
5. **Règle métier** : les documents de niveau « professionnel » ne sont accessibles qu'aux chauffagistes dont le compte a été validé par l'administrateur. Sinon : 401 si personne n'est connecté, 403 `acces-reserve-professionnel` si l'utilisateur connecté n'est pas un chauffagiste validé.

---

## Le contrat

`openapi.yaml` (OpenAPI 3.1, design-first) est la **source de vérité** : si le code dit autre chose, c'est le code qui a tort.

- 9 ressources liées, 21 chemins, 30 opérations
- Erreurs écrites une fois dans `components/responses`, au format `application/problem+json` (RFC 9457)
- Pagination écrite une fois : paramètres `Page` et `Limite` (100 au plus), schémas `PageDe…`
- Un exemple nommé par corps de requête, un exemple par réponse

**Qui répond quoi :**

| Statut | Quand | Exemple ThermoDoc |
|---|---|---|
| 400 `requete-invalide` | requête illisible **ou hors contrat** (le validateur refuse avant le code) | `type: "nettoyage"`, `limit=1000`, JSON avec une virgule en trop |
| 404 | ressource ou code panne inconnu | `GET /modeles/m-42/pannes/F99` |
| 409 | conflit avec l'état actuel | numéro de série déjà enregistré, compte déjà validé |
| 415 | format envoyé refusé | `Content-Type: text/plain` |
| 422 | requête conforme, mais **refusée par une règle métier** (vérifiée dans le code) | date d'intervention dans le futur, pièce incompatible avec le modèle |

## Démarrer

```bash
git clone https://github.com/<votre-compte>/thermodoc-api.git
cd thermodoc-api
```


```bash
npm install
npm run lint     # Spectral : 0 error attendu
npm test         # tests métier + tests HTTP avec le vrai validateur
npm start        # API sur http://localhost:3000/v1, doc sur http://localhost:3000/docs/
npm run mock     # Prism : faux serveur d'après le contrat, sur http://localhost:4010
```

## Les 2 points d'entrée implémentés

Les deux passent par `express-openapi-validator` : les requêtes hors contrat sont refusées en 400, et les réponses hors contrat sont signalées (elles cassent les tests).

| Point d'entrée | Succès | Erreurs gérées |
|---|---|---|
| `GET /v1/modeles/{id}/pannes/{code}` · diagnostiquer une panne | 200 + code panne | 400 code hors motif · 404 `code-panne-inconnu` · 404 modèle inconnu |
| `POST /v1/appareils/{id}/interventions` · déclarer une intervention | 201 + `Location` | 400 hors contrat ou JSON illisible · 404 appareil · 415 · 422 `date-future` · 422 `piece-incompatible` |

`GET /v1/interventions/{id}` répond aussi, pour que l'adresse donnée par `Location` existe. Les autres opérations du contrat répondent 501 tant qu'elles ne sont pas codées.

**Essayer :**

```bash
curl -i http://localhost:3000/v1/modeles/m-42/pannes/F28

curl -i -X POST http://localhost:3000/v1/appareils/a-1187/interventions \
  -H "Content-Type: application/json" \
  -d '{"type": "reparation", "date": "2026-12-08T10:30:00+01:00", "piecesChangees": ["p-77"]}'

# Erreur métier : le vase d'expansion p-90 ne va pas sur la pompe à chaleur a-1203 → 422
curl -i -X POST http://localhost:3000/v1/appareils/a-1203/interventions \
  -H "Content-Type: application/json" \
  -d '{"type": "reparation", "date": "2026-12-08T10:30:00+01:00", "piecesChangees": ["p-90"]}'
```

## Publier la documentation

- **Par l'API** : `npm start`, puis <http://localhost:3000/docs/> (Swagger UI lit `/openapi.yaml`).
- **Avec une URL publique (GitHub Pages)** : Settings → Pages → Branch `main`, dossier `/ (root)`. La doc est alors sur `https://<votre-compte>.github.io/<dépôt>/docs/`. On peut aussi produire une page Redoc autonome avec `npm run docs:build`.

## Check-list avant la revue (journée 2)

| # | Exigence | Où |
|---|---|---|
| 1 | `openapi: 3.1.0`, `info.version`, `servers` | `openapi.yaml`, en tête (+ `info.contact`, serveur du mock Prism) |
| 2 | Au moins 3 ressources liées | modèles → codes panne, pièces, documents ; appareils → interventions, alertes |
| 3 | `operationId`, `summary`, `tags`, toutes les réponses | sur les 30 opérations |
| 4 | Schémas dans `components`, avec `required` et des limites | `minLength`, `maxLength`, `pattern`, `enum`, `maximum`, `additionalProperties: false` sur les corps envoyés, `readOnly` sur ce que l'API décide |
| 5 | Erreurs `problem+json` et pagination écrites une fois ; un exemple par corps | `components/responses`, `components/parameters/Page` et `Limite` |
| 6 | `spectral lint` : 0 error | `.spectral.yaml` : règles `spectral:oas` + 4 règles maison |
| 7 | Documentation publiée, avec une URL | `/docs/` sur l'API, ou GitHub Pages |
| 8 | 2 points d'entrée implémentés, validés par le contrat | `src/app.js` |
| 9 | `openapi.yaml` et `.spectral.yaml` à la racine, commités | ✔ |

## La question de la revue, transposée

> « L'appli mobile reçoit **422** sur `POST /appareils/{id}/interventions` : que lit-elle dans la réponse, et où est-ce décrit dans le contrat ? »

Elle reçoit `Content-Type: application/problem+json`. Elle **teste `type`** pour savoir quelle règle a refusé la demande :

```json
{
  "type": "https://api.thermodoc.example/problemes/piece-incompatible",
  "title": "Pièce incompatible avec cet appareil",
  "status": 422,
  "detail": "1 pièce(s) ne conviennent pas à l'appareil a-1203.",
  "errors": [{ "pointer": "#/piecesChangees/0", "detail": "pièce incompatible avec le modèle m-57" }]
}
```

`errors[].pointer` lui dit quel champ du formulaire surligner. C'est décrit dans le contrat à la ligne `"422": $ref: '#/components/responses/InterventionRefusee'` de l'opération `declarerIntervention`. Cette réponse pointe vers le schéma `Probleme`, et ses deux exemples (`piece-incompatible`, `date-future`) donnent les deux `type` possibles. Une erreur de **forme** (un champ manquant, un type inconnu) donne 400 `requete-invalide`, pas 422.

## Conception de la journée 1

Archivée dans [`conception/`](conception/) : fiche, ressources, URI, rendu PDF et atelier des codes de statut.

## Structure

```
openapi.yaml          le contrat (source de vérité)
.spectral.yaml        règles du linter
docs/index.html       Swagger UI, lit ../openapi.yaml
src/app.js            Express + validateur + gestionnaire d'erreurs
src/services.js       règles métier (ne connaît pas HTTP)
src/problemes.js      traduction des erreurs en problem+json
src/donnees.js        données en mémoire
test/                 tests métier et HTTP (node --test)
conception/           travaux de la journée 1
```

## Remarques du binôme (journée 1)

_À compléter : ce que le binôme a relevé, et ce qui a été corrigé._
