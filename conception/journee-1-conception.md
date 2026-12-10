> **Archive de la journée 1.** Depuis la journée 2, la source de vérité est `openapi.yaml`.
> Changement depuis cette version : une requête hors contrat donne **400** `requete-invalide`, et 422 est réservé aux règles métier.

# ThermoDoc – API de documentation et de dépannage des chaudières et pompes à chaleur

## Fiche projet

1. **Le projet en une phrase** : ThermoDoc permet aux chauffagistes et aux particuliers de trouver la notice, la signification d'un code panne et les pièces détachées d'une chaudière ou d'une pompe à chaleur, et garde l'historique des interventions sur chaque appareil installé.
2. **Qui appelle l'API** : le site web (particuliers, administrateur), l'application mobile (chauffagistes), un thermostat connecté (script, Raspberry Pi ou ESP32) et un grossiste partenaire identifié par une clé d'API.
3. **Les 3 actions principales** : consulter un modèle et ses documents, diagnostiquer un code panne, déclarer une intervention.
4. **Les données principales** : marque, modèle, document, code panne, pièce, appareil, intervention, alerte, utilisateur.
5. **Règle métier** : les documents de niveau « professionnel » (schémas électriques, procédures sur le circuit gaz) ne sont accessibles qu'aux chauffagistes dont le compte a été validé par l'administrateur. Sinon : **401** si personne n'est connecté, **403** `acces-reserve-professionnel` si l'utilisateur connecté n'est pas un chauffagiste validé.

---

## 1. Inventaire des ressources

| Ressource | Ce que c'est | Appartient à |
|---|---|---|
| **Marque** | le fabricant (Saunier Duval, Daikin…) | — |
| **Modèle** | un type d'appareil du catalogue : marque, type, nom, gamme | une marque (filtre `?marque=`) |
| **Document** | notice d'utilisation, notice d'installation ou schéma électrique, public ou professionnel | un modèle |
| **Code panne** | la signification d'un code (F28…), ses causes et sa procédure | un modèle (le code n'est unique que dans un modèle) |
| **Pièce** | une pièce détachée, compatible avec plusieurs modèles | — (relation plusieurs-à-plusieurs avec les modèles) |
| **Appareil** | un appareil installé chez un client : n° de série, date, adresse, QR code | — |
| **Intervention** | un entretien ou une réparation sur un appareil | un appareil |
| **Alerte** | un code panne envoyé par le thermostat connecté | un appareil |
| **Utilisateur** | particulier, chauffagiste ou administrateur | — |
| **Validation** | la validation d'un compte chauffagiste par l'administrateur | un utilisateur |

**Actions métier transformées en ressources** : valider un compte devient `POST /utilisateurs/{id}/validation`, et non un `PATCH {"valide": true}` ; signaler une panne devient `POST /appareils/{id}/alertes`.

| Acteur | Client | Accès |
|---|---|---|
| Particulier | site web | marques, modèles, documents **publics**, codes panne, pièces |
| Chauffagiste validé | appli mobile | idem, plus les documents **professionnels**, les appareils, les interventions et les alertes |
| Administrateur | site web | gestion du catalogue (marques, modèles, documents, codes panne, pièces), validation des comptes |
| Thermostat | objet connecté (clé propre à l'appareil) | création d'alertes sur **son** appareil |
| Grossiste | partenaire (clé d'API) | lecture des modèles et des pièces compatibles |

## 2. Arbre des URI

Base : `https://api.thermodoc.example/v1`. Il y a 8 racines, et deux niveaux au plus sous un élément.

```
/marques
    /{id}
/modeles                  ?q=  ?marque=  ?type=  ?tri=  ?page=  ?limit=
    /{id}
        /documents        ?type=  ?acces=public|professionnel
        /pannes
            /{code}       ex. /modeles/m-42/pannes/F28
        /pieces
/documents
    /{id}                 JSON ou PDF selon Accept
/pieces
    /{id}
/appareils                ?qr=
    /{id}
        /interventions
        /alertes
/interventions
    /{id}
/alertes
    /{id}
/utilisateurs             ?role=  ?valide=
    /{id}
        /validation
    /moi
```

**Choix justifiés**

- `/modeles/{id}/pannes/{code}` : c'est le seul chemin plus profond. Un code comme F28 n'a de sens que dans un modèle.
- Documents, interventions et alertes sont **listés sous leur parent**, mais on lit un élément à sa racine (`/documents/{id}`, `/interventions/{id}`, `/alertes/{id}`). On reste ainsi à deux niveaux, et l'en-tête `Location` d'un 201 a une adresse courte.
- `?qr=` : le scan du QR code est un **filtre** de recherche, pas un segment de chemin.
- Pas de `DELETE` sur les interventions ni sur les alertes : l'historique d'un appareil doit rester fiable.

---

<!--paysage-->

## 3. Table des points d'entrée

Abréviations dans la colonne « Qui » : **tous** = sans connexion · **conn.** = utilisateur connecté · **chauff.** = chauffagiste validé · **admin** = administrateur · **thermo.** = clé du thermostat · **part.** = clé du grossiste partenaire.

Les erreurs **401** (non connecté) et **403** `acces-refuse` (rôle insuffisant) s'appliquent à toutes les lignes protégées ; elles sont rappelées dans la table. Le **400** `requete-illisible` s'applique à tout corps JSON mal formé.

| # | Méthode | Chemin | Qui | Corps envoyé · paramètres | Succès | Erreurs prévues |
|---|---|---|---|---|---|---|
| 1 | GET | `/marques` | tous | `?page` `?limit` (max 100) | 200 liste paginée | 422 `parametre-invalide` |
| 2 | GET | `/marques/{id}` | tous | — | 200 marque | 404 `ressource-introuvable` |
| 3 | POST | `/marques` | admin | `nom` | 201 + `Location` | 400 · 401 · 403 · 409 `ressource-existante` · 422 `valeurs-invalides` |
| 4 | GET | `/modeles` | tous, part. | `?q` `?marque` `?type` `?tri` `?page` `?limit` | 200 liste paginée | 422 `parametre-invalide` |
| 5 | GET | `/modeles/{id}` | tous, part. | — | 200 modèle + liens | 404 |
| 6 | POST | `/modeles` | admin | `marqueId`, `type`, `nom`, `gamme` | 201 + `Location` | 400 · 401 · 403 · 409 · 422 (marque inconnue, type invalide) |
| 7 | PATCH | `/modeles/{id}` | admin | `nom` et/ou `gamme` | 200 modèle | 400 · 401 · 403 · 404 · 422 |
| 8 | GET | `/modeles/{id}/documents` | tous | `?type` `?acces` | 200 liste (le lien `fichier` est absent si l'accès est refusé) | 404 · 422 `parametre-invalide` |
| 9 | POST | `/modeles/{id}/documents` | admin | `multipart/form-data` : `fichier` (PDF), `titre`, `type`, `acces` | 201 + `Location` | 400 · 401 · 403 · 404 · 413 `fichier-trop-volumineux` · 415 `format-non-supporte` · 422 |
| 10 | GET | `/documents/{id}` | tous ; chauff. si professionnel | `Accept: application/json` ou `application/pdf` | 200 document ou fichier PDF | 401 · 403 `acces-reserve-professionnel` · 404 · 406 `format-non-disponible` |
| 11 | GET | `/modeles/{id}/pannes` | tous | `?page` `?limit` | 200 liste paginée | 404 |
| 12 | GET | `/modeles/{id}/pannes/{code}` | tous | — | 200 code panne | 404 `code-panne-inconnu` |
| 13 | POST | `/modeles/{id}/pannes` | admin | `code`, `signification`, `causes[]`, `procedure[]` | 201 + `Location` | 400 · 401 · 403 · 404 · 409 · 422 |
| 14 | GET | `/modeles/{id}/pieces` | tous, part. | `?page` `?limit` | 200 liste paginée | 404 |
| 15 | GET | `/pieces/{id}` | tous, part. | — | 200 pièce | 404 |
| 16 | POST | `/pieces` | admin | `reference`, `nom`, `modeleIds[]` | 201 + `Location` | 400 · 401 · 403 · 409 · 422 (modèle inconnu) |
| 17 | GET | `/appareils` | chauff. | `?qr` `?page` `?limit` | 200 liste (vide si QR inconnu) | 401 · 403 · 422 `parametre-invalide` |
| 18 | GET | `/appareils/{id}` | chauff. | — | 200 appareil | 401 · 403 · 404 |
| 19 | POST | `/appareils` | chauff. | `modeleId`, `numeroSerie`, `dateInstallation`, `adresse` | 201 + `Location` | 400 · 401 · 403 · 409 (n° de série existant) · 422 |
| 20 | GET | `/appareils/{id}/interventions` | chauff. | `?tri` `?page` `?limit` | 200 liste paginée | 401 · 403 · 404 |
| 21 | POST | `/appareils/{id}/interventions` | chauff. | `type`, `date`, `piecesChangees[]`, `commentaire` | 201 + `Location` | 400 · 401 · 403 `compte-non-valide` · 404 · 422 (date future, pièce incompatible) |
| 22 | GET | `/interventions/{id}` | chauff. | — | 200 intervention | 401 · 403 · 404 |
| 23 | GET | `/appareils/{id}/alertes` | chauff. | `?page` `?limit` | 200 liste paginée | 401 · 403 · 404 |
| 24 | POST | `/appareils/{id}/alertes` | thermo. | `code`, `survenueLe` | 201 + `Location`, avec la signification | 400 · 401 · 403 (autre appareil) · 404 · 422 |
| 25 | GET | `/alertes/{id}` | chauff. | — | 200 alerte | 401 · 403 · 404 |
| 26 | POST | `/utilisateurs` | tous | `nom`, `email`, `motDePasse`, `role` (particulier ou chauffagiste) | 201 + `Location` | 400 · 409 (email déjà utilisé) · 422 (rôle administrateur interdit, mot de passe trop court) |
| 27 | GET | `/utilisateurs` | admin | `?role` `?valide` `?page` `?limit` | 200 liste paginée | 401 · 403 · 422 `parametre-invalide` |
| 28 | GET | `/utilisateurs/{id}` | admin, ou soi-même | — | 200 utilisateur | 401 · 403 · 404 |
| 29 | GET | `/utilisateurs/moi` | conn. | — | 200 utilisateur | 401 |
| 30 | POST | `/utilisateurs/{id}/validation` | admin | `commentaire` (facultatif) | 201 + `Location` | 401 · 403 · 404 · 409 `compte-deja-valide` · 422 (pas un chauffagiste) |

### Types d'erreurs (problem details, RFC 9457)

Toutes les erreurs sont envoyées avec `Content-Type: application/problem+json`. Leur `type` vaut `https://api.thermodoc.example/problemes/{slug}`.

| Slug | Statut | Titre |
|---|---|---|
| `requete-illisible` | 400 | La requête est illisible (JSON mal formé) |
| `non-authentifie` | 401 | Authentification requise (+ en-tête `WWW-Authenticate`) |
| `acces-refuse` | 403 | Votre rôle ne permet pas cette action |
| `acces-reserve-professionnel` | 403 | Document réservé aux chauffagistes validés |
| `compte-non-valide` | 403 | Votre compte chauffagiste n'est pas encore validé |
| `ressource-introuvable` | 404 | Ressource introuvable |
| `code-panne-inconnu` | 404 | Code panne inconnu pour ce modèle |
| `format-non-disponible` | 406 | Format demandé indisponible |
| `ressource-existante` | 409 | Cette ressource existe déjà (extension `champ`) |
| `compte-deja-valide` | 409 | Ce compte est déjà validé |
| `fichier-trop-volumineux` | 413 | Fichier trop volumineux (20 Mo au plus) |
| `format-non-supporte` | 415 | Format envoyé non supporté (+ en-tête `Accept-Post`) |
| `parametre-invalide` | 422 | Paramètre de requête invalide (extension `errors[]`) |
| `valeurs-invalides` | 422 | La requête contient des valeurs invalides (extension `errors[]` avec `pointer`) |

Exemple de réponse d'erreur :

```http
HTTP/1.1 403 Forbidden
Content-Type: application/problem+json

{
  "type": "https://api.thermodoc.example/problemes/acces-reserve-professionnel",
  "title": "Document réservé aux chauffagistes validés",
  "status": 403,
  "detail": "Le schéma électrique de l'Isotwin 30 est réservé aux professionnels.",
  "instance": "urn:uuid:3c1f7a52-9e4b-4d2a-8b61-0f5e2c7d9a14"
}
```

<!--/paysage-->

---

## 4. Exemples de réponses de succès

Conventions : JSON en camelCase, identifiants sous forme de chaînes, dates ISO 8601 avec fuseau, énumérations en minuscules. Une liste est toujours un objet `{ "elements": [], "pagination": {}, "liens": {} }`.

### 1 · `GET /marques` → 200

```json
{
  "elements": [
    { "id": "mq-3", "nom": "Saunier Duval" },
    { "id": "mq-5", "nom": "Daikin" }
  ],
  "pagination": { "page": 1, "limit": 20, "total": 2 },
  "liens": { "self": { "href": "/v1/marques?page=1&limit=20" } }
}
```

### 2 · `GET /marques/mq-3` → 200

```json
{
  "id": "mq-3",
  "nom": "Saunier Duval",
  "liens": { "modeles": { "href": "/v1/modeles?marque=mq-3" } }
}
```

### 3 · `POST /marques` → 201

```http
HTTP/1.1 201 Created
Location: /v1/marques/mq-9
Content-Type: application/json

{ "id": "mq-9", "nom": "Atlantic" }
```

### 4 · `GET /modeles?q=isotwin&type=chaudiere-gaz` → 200

```json
{
  "elements": [
    { "id": "m-42", "marqueId": "mq-3", "type": "chaudiere-gaz", "nom": "Isotwin 30", "gamme": "Condens" }
  ],
  "pagination": { "page": 1, "limit": 20, "total": 1 },
  "liens": { "self": { "href": "/v1/modeles?q=isotwin&type=chaudiere-gaz&page=1" } }
}
```

### 5 · `GET /modeles/m-42` → 200

```json
{
  "id": "m-42",
  "marque": { "id": "mq-3", "nom": "Saunier Duval" },
  "type": "chaudiere-gaz",
  "nom": "Isotwin 30",
  "gamme": "Condens",
  "liens": {
    "self":      { "href": "/v1/modeles/m-42" },
    "documents": { "href": "/v1/modeles/m-42/documents" },
    "pannes":    { "href": "/v1/modeles/m-42/pannes" },
    "pieces":    { "href": "/v1/modeles/m-42/pieces" }
  }
}
```

### 6 · `POST /modeles` → 201

```http
HTTP/1.1 201 Created
Location: /v1/modeles/m-57
Content-Type: application/json

{ "id": "m-57", "marqueId": "mq-5", "type": "pompe-a-chaleur", "nom": "Altherma 3 H", "gamme": "Air-eau" }
```

### 7 · `PATCH /modeles/m-57` → 200

```json
{ "id": "m-57", "marqueId": "mq-5", "type": "pompe-a-chaleur", "nom": "Altherma 3 H HT", "gamme": "Air-eau" }
```

### 8 · `GET /modeles/m-42/documents` (particulier) → 200

```json
{
  "elements": [
    {
      "id": "d-310", "type": "notice-utilisation", "titre": "Notice d'utilisation Isotwin 30", "acces": "public",
      "liens": { "self": { "href": "/v1/documents/d-310" }, "fichier": { "href": "/v1/documents/d-310", "type": "application/pdf" } }
    },
    {
      "id": "d-311", "type": "schema-electrique", "titre": "Schéma électrique Isotwin 30", "acces": "professionnel",
      "liens": { "self": { "href": "/v1/documents/d-311" } }
    }
  ],
  "pagination": { "page": 1, "limit": 20, "total": 2 }
}
```

Le document professionnel apparaît dans la liste, mais **sans lien `fichier`** pour un particulier.

### 9 · `POST /modeles/m-42/documents` → 201

```http
HTTP/1.1 201 Created
Location: /v1/documents/d-318
Content-Type: application/json

{ "id": "d-318", "modeleId": "m-42", "type": "notice-installation", "titre": "Notice d'installation Isotwin 30",
  "acces": "professionnel", "tailleOctets": 2483120, "ajouteLe": "2026-12-08T14:05:00+01:00" }
```

### 10 · `GET /documents/d-311` → 200

Avec `Accept: application/json` :

```json
{
  "id": "d-311", "modeleId": "m-42", "type": "schema-electrique",
  "titre": "Schéma électrique Isotwin 30", "acces": "professionnel",
  "tailleOctets": 1048576, "ajouteLe": "2026-10-02T09:12:00+02:00"
}
```

Avec `Accept: application/pdf` :

```http
HTTP/1.1 200 OK
Content-Type: application/pdf
Content-Length: 1048576

(contenu du fichier PDF)
```

### 11 · `GET /modeles/m-42/pannes` → 200

```json
{
  "elements": [
    { "code": "F22", "signification": "Manque d'eau dans le circuit de chauffage" },
    { "code": "F28", "signification": "Défaut d'allumage au démarrage" }
  ],
  "pagination": { "page": 1, "limit": 20, "total": 2 }
}
```

### 12 · `GET /modeles/m-42/pannes/F28` → 200

```json
{
  "modeleId": "m-42",
  "code": "F28",
  "signification": "Défaut d'allumage au démarrage",
  "causes": ["Robinet gaz fermé", "Électrode d'allumage encrassée", "Pression gaz insuffisante"],
  "procedure": [
    "Vérifier que le robinet gaz est ouvert",
    "Réarmer la chaudière",
    "Si le défaut persiste, contrôler l'électrode d'allumage"
  ],
  "liens": { "pieces": { "href": "/v1/modeles/m-42/pieces" } }
}
```

### 13 · `POST /modeles/m-42/pannes` → 201

```http
HTTP/1.1 201 Created
Location: /v1/modeles/m-42/pannes/F75
Content-Type: application/json

{ "modeleId": "m-42", "code": "F75", "signification": "Défaut du capteur de pression",
  "causes": ["Capteur de pression défectueux"], "procedure": ["Contrôler la pression du circuit", "Remplacer le capteur"] }
```

### 14 · `GET /modeles/m-42/pieces` → 200

```json
{
  "elements": [
    { "id": "p-77", "reference": "S1006000", "nom": "Électrode d'allumage" },
    { "id": "p-81", "reference": "S1074600", "nom": "Capteur de pression" }
  ],
  "pagination": { "page": 1, "limit": 20, "total": 2 }
}
```

### 15 · `GET /pieces/p-77` → 200

```json
{
  "id": "p-77",
  "reference": "S1006000",
  "nom": "Électrode d'allumage",
  "modeleIds": ["m-42", "m-43"]
}
```

### 16 · `POST /pieces` → 201

```http
HTTP/1.1 201 Created
Location: /v1/pieces/p-90
Content-Type: application/json

{ "id": "p-90", "reference": "S1023400", "nom": "Vase d'expansion 8 L", "modeleIds": ["m-42"] }
```

### 17 · `GET /appareils?qr=TD-8F3K2Q` → 200

```json
{
  "elements": [
    { "id": "a-1187", "modeleId": "m-42", "numeroSerie": "21304500100078", "qr": "TD-8F3K2Q" }
  ],
  "pagination": { "page": 1, "limit": 20, "total": 1 }
}
```

Si le QR code est inconnu, la réponse est **200 avec `"elements": []`**, pas 404 : la recherche a fonctionné, elle n'a rien trouvé.

### 18 · `GET /appareils/a-1187` → 200

```json
{
  "id": "a-1187",
  "modele": { "id": "m-42", "nom": "Isotwin 30" },
  "numeroSerie": "21304500100078",
  "dateInstallation": "2021-03-15",
  "adresse": { "rue": "12 rue des Lilas", "codePostal": "31000", "ville": "Toulouse" },
  "qr": "TD-8F3K2Q",
  "liens": {
    "interventions": { "href": "/v1/appareils/a-1187/interventions" },
    "alertes":       { "href": "/v1/appareils/a-1187/alertes" }
  }
}
```

### 19 · `POST /appareils` → 201

```http
HTTP/1.1 201 Created
Location: /v1/appareils/a-1203
Content-Type: application/json

{ "id": "a-1203", "modeleId": "m-57", "numeroSerie": "DK2026A00451", "dateInstallation": "2026-12-08",
  "adresse": { "rue": "4 allée des Pins", "codePostal": "31200", "ville": "Toulouse" }, "qr": "TD-Q7M1ZP" }
```

### 20 · `GET /appareils/a-1187/interventions?tri=-date` → 200

```json
{
  "elements": [
    { "id": "i-5021", "type": "reparation", "date": "2026-12-08T10:30:00+01:00", "chauffagisteId": "u-208" },
    { "id": "i-4410", "type": "entretien", "date": "2025-11-20T14:00:00+01:00", "chauffagisteId": "u-208" }
  ],
  "pagination": { "page": 1, "limit": 20, "total": 2 }
}
```

### 21 · `POST /appareils/a-1187/interventions` → 201

```http
HTTP/1.1 201 Created
Location: /v1/interventions/i-5021
Content-Type: application/json

{ "id": "i-5021", "appareilId": "a-1187", "chauffagisteId": "u-208", "type": "reparation",
  "date": "2026-12-08T10:30:00+01:00", "piecesChangees": ["p-77"],
  "commentaire": "F28 : électrode encrassée remplacée, allumage OK" }
```

### 22 · `GET /interventions/i-5021` → 200

```json
{
  "id": "i-5021",
  "appareilId": "a-1187",
  "chauffagiste": { "id": "u-208", "nom": "Karim Benali" },
  "type": "reparation",
  "date": "2026-12-08T10:30:00+01:00",
  "piecesChangees": [{ "id": "p-77", "nom": "Électrode d'allumage" }],
  "commentaire": "F28 : électrode encrassée remplacée, allumage OK"
}
```

### 23 · `GET /appareils/a-1187/alertes` → 200

```json
{
  "elements": [
    { "id": "al-902", "code": "F28", "survenueLe": "2026-12-07T06:42:10+01:00", "codeReconnu": true }
  ],
  "pagination": { "page": 1, "limit": 20, "total": 1 }
}
```

### 24 · `POST /appareils/a-1187/alertes` (thermostat) → 201

```http
HTTP/1.1 201 Created
Location: /v1/alertes/al-902
Content-Type: application/json

{ "id": "al-902", "appareilId": "a-1187", "code": "F28", "survenueLe": "2026-12-07T06:42:10+01:00",
  "codeReconnu": true, "signification": "Défaut d'allumage au démarrage",
  "liens": { "panne": { "href": "/v1/modeles/m-42/pannes/F28" } } }
```

Un code inconnu pour ce modèle est **quand même enregistré** (`"codeReconnu": false`, `"signification": null`), pour qu'aucune alerte ne soit perdue.

### 25 · `GET /alertes/al-902` → 200

```json
{
  "id": "al-902", "appareilId": "a-1187", "code": "F28",
  "survenueLe": "2026-12-07T06:42:10+01:00", "codeReconnu": true,
  "signification": "Défaut d'allumage au démarrage"
}
```

### 26 · `POST /utilisateurs` → 201

```http
HTTP/1.1 201 Created
Location: /v1/utilisateurs/u-214
Content-Type: application/json

{ "id": "u-214", "nom": "Julie Martin", "email": "julie.martin@example.com",
  "role": "chauffagiste", "valide": false, "creeLe": "2026-12-08T13:50:00+01:00" }
```

Le mot de passe n'est jamais renvoyé.

### 27 · `GET /utilisateurs?role=chauffagiste&valide=false` → 200

```json
{
  "elements": [
    { "id": "u-214", "nom": "Julie Martin", "role": "chauffagiste", "valide": false }
  ],
  "pagination": { "page": 1, "limit": 20, "total": 1 }
}
```

### 28 · `GET /utilisateurs/u-214` → 200

```json
{
  "id": "u-214", "nom": "Julie Martin", "email": "julie.martin@example.com",
  "role": "chauffagiste", "valide": false, "creeLe": "2026-12-08T13:50:00+01:00",
  "liens": { "validation": { "href": "/v1/utilisateurs/u-214/validation", "methode": "POST" } }
}
```

Le lien `validation` n'apparaît que pour un chauffagiste pas encore validé, et seulement pour l'administrateur.

### 29 · `GET /utilisateurs/moi` → 200

```json
{
  "id": "u-208", "nom": "Karim Benali", "email": "karim.benali@example.com",
  "role": "chauffagiste", "valide": true, "creeLe": "2025-09-01T08:00:00+02:00"
}
```

### 30 · `POST /utilisateurs/u-214/validation` → 201

```http
HTTP/1.1 201 Created
Location: /v1/utilisateurs/u-214/validation
Content-Type: application/json

{ "utilisateurId": "u-214", "valideePar": "u-1", "valideeLe": "2026-12-08T15:12:00+01:00",
  "commentaire": "Attestation Qualigaz vérifiée" }
```
