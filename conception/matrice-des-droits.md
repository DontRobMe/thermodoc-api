# ThermoDoc : qui a le droit de quoi

Écrite avant le code. Le contrat (`security` de chaque opération) et le code appliquent exactement ces règles.

**Légende** : **oui** · **—** refusé · **le sien** = seulement ce qui lui appartient (sinon 404).

| Point d'entrée | Anonyme | Particulier | Chauffagiste non validé | Chauffagiste validé | Administrateur | Thermostat | Scope exigé |
|---|---|---|---|---|---|---|---|
| `POST /jetons` (connexion) | oui | oui | oui | oui | oui | — | aucun (public) |
| `POST /utilisateurs` (inscription) | oui | oui | oui | oui | oui | — | aucun (public) |
| `GET /marques`, `/modeles`, `/modeles/{id}`, `…/pannes`, `…/pannes/{code}`, `…/pieces`, `/pieces/{id}` | oui | oui | oui | oui | oui | — | aucun (public) |
| `GET /modeles/{id}/documents` | oui ¹ | oui ¹ | oui ¹ | oui | oui | — | facultatif |
| `GET /documents/{id}` : document **public** | oui | oui | oui | oui | oui | — | facultatif |
| `GET /documents/{id}` : document **professionnel** | — (401) | — (403) | — (403) | oui | oui | — | `documents:professionnels` |
| `POST /marques`, `/modeles`, `PATCH /modeles/{id}`, `POST …/documents`, `…/pannes`, `/pieces` | — | — | — | — | oui | — | `catalogue:ecriture` |
| `GET /appareils` | — | les siens | — | oui | oui | — | `appareils:lecture` |
| `GET /appareils/{id}` | — | le sien | — | oui | oui | — | `appareils:lecture` |
| `GET /appareils/{id}/interventions`, `/interventions/{id}` | — | les siennes ² | — | oui | oui | — | `appareils:lecture` |
| `GET /appareils/{id}/alertes`, `/alertes/{id}` | — | les siennes ² | — | oui | oui | — | `appareils:lecture` |
| `POST /appareils` | — | — | — | oui | — | — | `appareils:ecriture` |
| `POST /appareils/{id}/interventions` | — | — | — (403 `compte-non-valide`) | oui | — | — | `interventions:ecriture` |
| `POST /appareils/{id}/alertes` | — | — | — | — | — | le sien | clé `X-Cle-Appareil` |
| `GET /utilisateurs/moi` | — | oui | oui | oui | oui | — | jeton, sans scope |
| `GET /utilisateurs/{id}` | — | le sien | le sien | le sien | oui | — | jeton, sans scope |
| `GET /utilisateurs`, `POST /utilisateurs/{id}/validation` | — | — | — | — | oui | — | `utilisateurs:gestion` |

¹ Les documents professionnels sont listés, mais sans lien `fichier`.
² Celles d'un appareil qui lui appartient.

## Scopes donnés à la connexion

| Rôle | Scopes du jeton |
|---|---|
| Particulier | `appareils:lecture` |
| Chauffagiste non validé | aucun (il peut seulement lire son profil) |
| Chauffagiste validé | `appareils:lecture appareils:ecriture interventions:ecriture documents:professionnels` |
| Administrateur | `appareils:lecture catalogue:ecriture utilisateurs:gestion documents:professionnels` |

## Règles de propriété : le champ qui la prouve

| Objet | Champ | Règle |
|---|---|---|
| Appareil | `proprietaireId` | un particulier ne voit que les appareils où `proprietaireId` = l'identifiant de son jeton (`sub`) |
| Intervention, alerte | `appareilId` → `proprietaireId` | on remonte à l'appareil, puis même règle |
| Alerte envoyée | la clé `X-Cle-Appareil` | un thermostat ne signale que pour l'appareil de sa clé |
| Utilisateur | `id` | chacun lit son propre compte ; l'administrateur lit tous les comptes |

L'identifiant de l'utilisateur vient **toujours du jeton**, jamais du corps ni de l'URL. Pour le chauffagiste d'une intervention, c'est le `sub` du jeton, pas un champ envoyé.

## Ordre des vérifications, sur chaque requête

1. **401** : jeton absent, modifié, expiré, ou mauvais `iss`/`aud`, ou clé de thermostat inconnue
2. **403** : le jeton n'a pas le scope de l'action (`acces-refuse`), le chauffagiste n'est pas validé (`compte-non-valide`), ou le document est réservé aux pros (`acces-reserve-professionnel`)
3. **404** : l'objet n'existe pas **ou appartient à un autre** : même réponse, son existence reste cachée
