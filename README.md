# ThermoDoc – API de documentation et de dépannage des chaudières et pompes à chaleur

## Fiche projet

1. **Le projet en une phrase** : ThermoDoc permet aux chauffagistes et aux particuliers de trouver la notice, la signification d'un code panne et les pièces détachées d'une chaudière ou d'une pompe à chaleur, et garde l'historique des interventions sur chaque appareil installé.
2. **Qui appelle l'API** : le site web (particuliers, administrateur), l'application mobile (chauffagistes), un thermostat connecté (script, Raspberry Pi ou ESP32) et un grossiste en pièces détachées (partenaire, clé d'API).
3. **Les 3 actions principales** : consulter un modèle et ses documents, diagnostiquer un code panne, déclarer une intervention.
4. **Les données principales** : marque, modèle, document, code panne, pièce, appareil, intervention, alerte, utilisateur.
5. **Règle métier** : les documents de niveau « professionnel » ne sont accessibles qu'aux chauffagistes dont le compte a été validé par l'administrateur. Sinon : 401 si personne n'est connecté, 403 `acces-reserve-professionnel` si l'utilisateur connecté n'est pas un chauffagiste validé.

---

Conception de la journée 1 : [conception/journee-1-conception.md](conception/journee-1-conception.md)
