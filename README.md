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

- 9 ressources liées, 22 chemins, 31 opérations
- Sécurité déclarée : `securitySchemes` (jeton JWT des utilisateurs, clé des thermostats), `security` à la racine (tout est protégé par défaut), exceptions publiques en `security: []`, scope exigé par chaque opération, 401 et 403 décrits
- Erreurs écrites une fois dans `components/responses`, au format `application/problem+json` (RFC 9457)
- Pagination écrite une fois : paramètres `Page` et `Limite` (100 au plus), schémas `PageDe…`
- Un exemple nommé par corps de requête, un exemple par réponse
- `readOnly` sur tout ce que l'API décide (identifiants, dates de création, chauffagiste, QR code…), `writeOnly` sur le mot de passe
- Une composition : une intervention est **soit un entretien, soit une réparation** (`oneOf` + `discriminator` sur `type`). Une réparation exige au moins une pièce changée et peut noter le code panne réparé ; un exemple de chaque forme est dans le contrat

**Qui répond quoi :**

| Statut | Quand | Exemple ThermoDoc |
|---|---|---|
| 400 `requete-invalide` | requête illisible **ou hors contrat** (le validateur refuse avant le code) | `type: "nettoyage"`, `limit=1000`, JSON avec une virgule en trop |
| 401 | jeton absent, modifié ou expiré (avec `WWW-Authenticate`) | `GET /appareils` sans `Authorization` |
| 403 | connecté, mais pas le droit | un particulier qui déclare une intervention |
| 404 | ressource ou code panne inconnu, **ou objet d'un autre** | `GET /modeles/m-42/pannes/F99` ; Hugo sur l'appareil de Léa |
| 409 | conflit avec l'état actuel | numéro de série déjà enregistré, compte déjà validé |
| 415 | format envoyé refusé | `Content-Type: text/plain` |
| 422 | requête conforme, mais **refusée par une règle métier** (vérifiée dans le code) | date d'intervention dans le futur, pièce incompatible avec le modèle |

## Démarrer

```bash
git clone https://github.com/DontRobMe/thermodoc-api.git
cd thermodoc-api
npm install
cp .env.example .env   # puis y mettre un secret aléatoire (la commande est dans le fichier)
```

```bash
npm run lint     # Spectral : 0 error attendu
npm test         # tests métier + tests HTTP avec le vrai validateur
npm start        # API sur http://localhost:3000/v1, doc sur http://localhost:3000/docs/
npm run mock     # Prism : faux serveur d'après le contrat, sur http://localhost:4010
npm run types    # régénère client/api.d.ts depuis le contrat
npm run typecheck
```

## Sécurité

La matrice des droits, écrite avant le code, est dans [`conception/matrice-des-droits.md`](conception/matrice-des-droits.md).

- **Authentifier** : `POST /v1/jetons` vérifie le mot de passe (stocké en **Argon2id**, 19 Mio, 2 passes) et renvoie un **JWT HS256 de 15 minutes**. L'API impose l'algorithme et vérifie la signature, `iss`, `aud` et `exp`. Le jeton ne contient qu'un identifiant, un rôle et des scopes. Le secret vient de `.env`, jamais du dépôt.
- **Autoriser** : le middleware `autoriser` (`src/securite.js`) lit la `security` de chaque opération **dans le contrat**. Toutes les routes du contrat, même celles pas encore codées, répondent donc 401 puis 403 avant tout le reste.
- **Propriété** : vérifiée dans `src/services.js`. Un particulier ne voit que ses appareils (`proprietaireId`), leurs interventions et leurs alertes ; un thermostat ne signale que pour son appareil. L'objet d'un autre répond **404**, comme un objet inexistant.
- **L'identité vient du jeton** : le chauffagiste d'une intervention est le `sub` du jeton ; un champ `chauffagiste` envoyé dans le corps est refusé (400).

**Comptes de démonstration** (données en mémoire, recréées à chaque démarrage) :

| Rôle | E-mail | Mot de passe | Possède |
|---|---|---|---|
| Particulier **A** (Léa) | `lea.moreau@thermodoc.example` | `Particulier-Lea-26` | appareil `a-1187`, intervention `i-4410`, alerte `al-902` |
| Particulier **B** (Hugo) | `hugo.petit@thermodoc.example` | `Particulier-Hugo-26` | appareil `a-1203` |
| Chauffagiste validé (Karim) | `karim.benali@thermodoc.example` | `Chauffagiste-F28!` | — |
| Chauffagiste non validé (Julie) | `julie.martin@thermodoc.example` | `chaudiere-F28-ok!` | — |
| Administrateur (Claire) | `admin@thermodoc.example` | `Admin-ThermoDoc-2026` | — |
| Thermostat de `a-1187` | en-tête `X-Cle-Appareil` | `thermo-a1187-7f3c9e2b5d41a8c6` | — |

**Les refus, testés à la main** : `requetes/refus.http` (extension VS Code REST Client) rejoue sans jeton, jeton modifié, objet d'un autre et mauvais rôle. Les mêmes cas sont automatisés dans `test/api.test.js`.

```bash
# Se connecter, puis appeler avec le jeton
JETON=$(curl -s -X POST http://localhost:3000/v1/jetons -H "Content-Type: application/json" \
  -d '{"email": "karim.benali@thermodoc.example", "motDePasse": "Chauffagiste-F28!"}' | sed -E 's/.*"accessToken":"([^"]+)".*/\1/')

curl -i http://localhost:3000/v1/appareils/a-1187 -H "Authorization: Bearer $JETON"   # 200
curl -i http://localhost:3000/v1/appareils/a-1187                                     # 401
```

## Les points d'entrée implémentés

Chaque requête passe d'abord par `autoriser` (401, puis 403), **avant** que son corps soit lu, puis par `express-openapi-validator` (requêtes hors contrat refusées en 400, réponses hors contrat signalées). Un visiteur sans jeton reçoit donc toujours 401, jamais un 400 ou un 415 qui décrirait le contrat.

| Point d'entrée | Succès | Refus et erreurs |
|---|---|---|
| `POST /v1/jetons` · se connecter | 200 + jeton, `Cache-Control: no-store` | 400 · 401 `identifiants-invalides` |
| `POST /v1/utilisateurs` · créer un compte | 201 + `Location` | 400 (dont le rôle administrateur) · 409 e-mail déjà pris |
| `GET /v1/utilisateurs/moi`, `/v1/utilisateurs/{id}` | 200 | 401 · 404 le compte d'un autre |
| `GET /v1/utilisateurs`, `POST /v1/utilisateurs/{id}/validation` · administrateur | 200, 201 | 401 · 403 · 404 · 409 · 422 |
| `GET /v1/modeles/{id}/pannes/{code}` · diagnostiquer une panne (public) | 200 | 400 · 404 `code-panne-inconnu` |
| `GET /v1/modeles/{id}/documents`, `/v1/documents/{id}` | 200 | 401 · 403 `acces-reserve-professionnel` · 404 |
| `GET /v1/appareils`, `/v1/appareils/{id}` | 200 (un particulier : les siens) | 401 · 403 · 404 l'appareil d'un autre |
| `GET /v1/appareils/{id}/interventions`, `/v1/interventions/{id}` | 200 | 401 · 403 · 404 |
| `POST /v1/appareils/{id}/interventions` · entretien ou réparation | 201 + `Location` | 400 · 401 · 403 `acces-refuse` ou `compte-non-valide` · 404 · 415 · 422 |
| `GET /v1/appareils/{id}/alertes`, `/v1/alertes/{id}` | 200 | 401 · 403 · 404 |
| `POST /v1/appareils/{id}/alertes` · thermostat | 201 + `Location` | 400 · 401 clé absente ou inconnue · 404 l'appareil d'un autre |

Les autres opérations du contrat répondent 501 tant qu'elles ne sont pas codées, **après** les contrôles 401 et 403.

**Essayer :**

```bash
curl -i http://localhost:3000/v1/modeles/m-42/pannes/F28

curl -i -X POST http://localhost:3000/v1/appareils/a-1187/interventions \
  -H "Authorization: Bearer $JETON" -H "Content-Type: application/json" \
  -d '{"type": "reparation", "date": "2026-12-08T10:30:00+01:00", "piecesChangees": ["p-77"]}'

# Erreur métier : le vase d'expansion p-90 ne va pas sur la pompe à chaleur a-1203 → 422
curl -i -X POST http://localhost:3000/v1/appareils/a-1203/interventions \
  -H "Authorization: Bearer $JETON" -H "Content-Type: application/json" \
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

## Conception

Dans [`conception/`](conception/) : la conception initiale (fiche projet, ressources, URI, table des points d'entrée) et la matrice des droits.

## Structure

```
openapi.yaml          le contrat (source de vérité)
.spectral.yaml        règles du linter
docs/index.html       Swagger UI, lit ../openapi.yaml
src/app.js            Express + validateur + routes + gestionnaire d'erreurs
src/securite.js       Argon2id, jetons JWT, middleware autoriser (401/403)
src/services.js       règles métier et propriété des objets (ne connaît pas HTTP)
src/problemes.js      traduction des erreurs en problem+json
src/donnees.js        données en mémoire
test/                 tests métier et HTTP, dont tous les refus (node --test)
requetes/refus.http   les refus, à rejouer à la main (VS Code REST Client)
.env.example          le secret des jetons (copier en .env, jamais commité)
client/api.d.ts       types générés depuis le contrat (ne pas modifier)
client/exemple.ts     appels typés avec openapi-fetch
conception/           conception initiale et matrice des droits
```
