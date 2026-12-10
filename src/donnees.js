// Données en mémoire, en attendant une base. Mêmes valeurs que les exemples du contrat.

export const modeles = new Map([
  ["m-42", { id: "m-42", marqueId: "mq-3", type: "chaudiere-gaz", nom: "Isotwin 30", gamme: "Condens" }],
  ["m-43", { id: "m-43", marqueId: "mq-3", type: "chaudiere-gaz", nom: "Isotwin 35", gamme: "Condens" }],
  ["m-57", { id: "m-57", marqueId: "mq-5", type: "pompe-a-chaleur", nom: "Altherma 3 H", gamme: "Air-eau" }],
]);

// Codes panne : la clé est "modèle|code", car un code n'existe que dans un modèle.
export const pannes = new Map([
  ["m-42|F22", { modeleId: "m-42", code: "F22", signification: "Manque d'eau dans le circuit de chauffage",
    causes: ["Pression du circuit trop basse", "Fuite sur le circuit"],
    procedure: ["Contrôler la pression au manomètre", "Remettre le circuit à 1,2 bar", "Rechercher une fuite si le défaut revient"] }],
  ["m-42|F28", { modeleId: "m-42", code: "F28", signification: "Défaut d'allumage au démarrage",
    causes: ["Robinet gaz fermé", "Électrode d'allumage encrassée", "Pression gaz insuffisante"],
    procedure: ["Vérifier que le robinet gaz est ouvert", "Réarmer la chaudière", "Si le défaut persiste, contrôler l'électrode d'allumage"] }],
  ["m-57|U4", { modeleId: "m-57", code: "U4", signification: "Défaut de communication entre l'unité extérieure et l'unité intérieure",
    causes: ["Câble de liaison débranché"], procedure: ["Couper l'alimentation", "Vérifier le câble de liaison"] }],
]);

export const pieces = new Map([
  ["p-77", { id: "p-77", reference: "S1006000", nom: "Électrode d'allumage", modeleIds: ["m-42", "m-43"] }],
  ["p-81", { id: "p-81", reference: "S1074600", nom: "Capteur de pression", modeleIds: ["m-42"] }],
  ["p-90", { id: "p-90", reference: "S1023400", nom: "Vase d'expansion 8 L", modeleIds: ["m-42"] }],
]);

export const appareils = new Map([
  ["a-1187", { id: "a-1187", modeleId: "m-42", numeroSerie: "21304500100078", dateInstallation: "2021-03-15",
    adresse: { rue: "12 rue des Lilas", codePostal: "31000", ville: "Toulouse" }, qr: "TD-8F3K2Q" }],
  ["a-1203", { id: "a-1203", modeleId: "m-57", numeroSerie: "DK2026A00451", dateInstallation: "2026-12-08",
    adresse: { rue: "4 allée des Pins", codePostal: "31200", ville: "Toulouse" }, qr: "TD-Q7M1ZP" }],
]);

export const utilisateurs = new Map([
  ["u-208", { id: "u-208", nom: "Karim Benali", role: "chauffagiste", valide: true }],
]);

export const interventions = new Map();
let compteur = 5020;
export const nouvelIdIntervention = () => `i-${++compteur}`;
