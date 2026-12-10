# Atelier : quel code de statut ?

| # | Situation | Code | En-tête |
|---|---|---|---|
| 1 | Léa réserve le bateau 12, créneau libre | **201 Created** | `Location: /reservations/{id}` |
| 2 | Hugo réserve le même créneau une minute après | **409 Conflict** | — |
| 3 | Inès réserve pour 14 passagers un bateau de 6 places | **422 Unprocessable Content** | — |
| 4 | `GET /bateaux/9999`, qui n'existe pas | **404 Not Found** | — |
| 5 | Aucun bateau de 12 places libre le 14 juillet | **200 OK**, corps `[]` | — |
| 6 | Corps de `POST /reservations` avec une virgule en trop | **400 Bad Request** | — |
| 7 | `POST /reservations` avec `Content-Type: text/plain` | **415 Unsupported Media Type** | `Accept-Post: application/json` |
| 8 | Chloé, non connectée, appelle `GET /clients/moi/reservations` | **401 Unauthorized** | `WWW-Authenticate: Bearer` |

## Justifications

1. **201 Created** : une création renvoie 201, et l'en-tête `Location` donne l'adresse de la nouvelle réservation. Répondre 200 serait une erreur.
2. **409 Conflict** : la requête est correcte, mais elle entre en conflit avec l'état actuel de la ressource, puisque le créneau est déjà pris.
3. **422 Unprocessable Content** : le JSON est bien formé, c'est la règle métier qui n'est pas respectée. On répond donc 422 et pas 400, car 400 est pour une requête mal construite. Le 409 ne convient pas non plus : il n'y a aucun conflit avec une autre réservation.
4. **404 Not Found** : la ressource identifiée par l'URL n'existe pas.
5. **200 OK avec `[]` (le piège)** : ce n'est pas une erreur. Une recherche qui ne trouve rien a quand même réussi, et la collection existe, elle est seulement vide. On évite le 404, qui ferait croire que `/bateaux` n'existe pas, et le 204, car le client attend une liste.
6. **400 Bad Request** : la syntaxe du corps est invalide, donc le serveur ne peut même pas le lire.
7. **415 Unsupported Media Type** : le serveur refuse ce format. L'en-tête `Accept-Post` (ou `Accept`) indique au client quel format envoyer.
8. **401 Unauthorized** : c'est 401, pas 403. Chloé n'est pas authentifiée, et la norme oblige à envoyer `WWW-Authenticate` avec un 401. Le 403 sert quand l'utilisateur est connecté mais n'a pas le droit d'accéder à la ressource.
