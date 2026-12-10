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
- `readOnly` sur tout ce que l'API décide (identifiants, dates de création, chauffagiste, QR code…), `writeOnly` sur le mot de passe
- Une composition : une intervention est **soit un entretien, soit une réparation** (`oneOf` + `discriminator` sur `type`). Une réparation exige au moins une pièce changée et peut noter le code panne réparé ; un exemple de chaque forme est dans le contrat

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
git clone https://github.com/DontRobMe/thermodoc-api.git
cd thermodoc-api
```


```bash
npm install
npm run lint     # Spectral : 0 error attendu
npm test         # tests métier + tests HTTP avec le vrai validateur
npm start        # API sur http://localhost:3000/v1, doc sur http://localhost:3000/docs/
npm run mock     # Prism : faux serveur d'après le contrat, sur http://localhost:4010
npm run types    # régénère client/api.d.ts depuis le contrat
npm run typecheck
```

## Les 2 points d'entrée implémentés

Les deux passent par `express-openapi-validator` : les requêtes hors contrat sont refusées en 400, et les réponses hors contrat sont signalées (elles cassent les tests).

| Point d'entrée | Succès | Erreurs gérées |
|---|---|---|
| `GET /v1/modeles/{id}/pannes/{code}` · diagnostiquer une panne | 200 + code panne | 400 code hors motif · 404 `code-panne-inconnu` · 404 modèle inconnu |
| `POST /v1/appareils/{id}/interventions` · déclarer un entretien ou une réparation | 201 + `Location` | 400 hors contrat (dont une réparation sans pièce) ou JSON illisible · 404 appareil · 415 · 422 `date-future` · 422 `piece-incompatible` |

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

## Client typé

Les types du client sont **générés depuis le contrat** (`openapi-typescript`) dans `client/api.d.ts` : on ne modifie jamais ce fichier, on change le contrat puis on lance `npm run types`.

`client/exemple.ts` appelle l'API avec `openapi-fetch` :

- le chemin, les paramètres et le corps sont vérifiés par le compilateur ; `data` a le type de la réponse, `error` celui de `Probleme` ;
- le `switch` sur `type` connaît les deux formes d'intervention, grâce au `discriminator` ;
- une faute de frappe dans le chemin (`/modele/…`) ne compile pas : `npm run typecheck` le prouve à chaque lancement.

```bash
npm run typecheck   # 0 erreur
npm run client      # avec l'API démarrée (npm start)
```

## Documentation

- **En ligne** : <https://dontrobme.github.io/thermodoc-api/docs/> (GitHub Pages, branche `main`)
- **En local** : `npm start`, puis <http://localhost:3000/docs/> (Swagger UI servi par l'API, qui lit `/openapi.yaml`)
- **Page autonome** : `npm run docs:build` produit `docs/redoc.html` (Redoc)

## Check-list avant la revue (journée 2)

| # | Exigence | Où |
|---|---|---|
| 1 | `openapi: 3.1.0`, `info.version`, `servers` | `openapi.yaml`, en tête (+ `info.contact`, serveur du mock Prism) |
| 2 | Au moins 3 ressources liées | modèles → codes panne, pièces, documents ; appareils → interventions, alertes |
| 3 | `operationId`, `summary`, `tags`, toutes les réponses | sur les 30 opérations |
| 4 | Schémas dans `components`, avec `required` et des limites | `minLength`, `maxLength`, `pattern`, `enum`, `maximum`, `additionalProperties: false` sur les corps envoyés, `readOnly` sur ce que l'API décide |
| 5 | Erreurs `problem+json` et pagination écrites une fois ; un exemple par corps | `components/responses`, `components/parameters/Page` et `Limite` |
| 6 | `spectral lint` : 0 error | `.spectral.yaml` : règles `spectral:oas` + 4 règles maison |
| 7 | Documentation publiée, avec une URL | <https://dontrobme.github.io/thermodoc-api/docs/>, et `/docs/` sur l'API |
| 8 | 2 points d'entrée implémentés, validés par le contrat | `src/app.js` |
| 9 | `openapi.yaml` et `.spectral.yaml` à la racine, commités | ✔ |

## Capsule « OpenAPI, plus loin »

| Étape | Exigence | Où |
|---|---|---|
| 1 | `readOnly` et `writeOnly` : aucun champ calculé par le serveur accepté en entrée | tous les schémas ; les corps envoyés ont `additionalProperties: false` |
| 2 | Une composition, avec un exemple JSON de chaque forme | `NouvelleIntervention` : `oneOf` de `NouvelEntretien` et `NouvelleReparation`, `discriminator` sur `type` |
| 3 | Types générés et appel typé ; une faute de frappe dans le chemin casse la compilation | `client/api.d.ts`, `client/exemple.ts`, `npm run typecheck` |
| 4 | Spectral : 0 erreur | `npm run lint` |

## Conception de la journée 1

Archivée dans [`conception/`](conception/) : fiche projet, ressources, URI, table des points d'entrée et rendu PDF.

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
client/api.d.ts       types générés depuis le contrat (ne pas modifier)
client/exemple.ts     appels typés avec openapi-fetch
conception/           travaux de la journée 1
```
