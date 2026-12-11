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
    adresse: { rue: "12 rue des Lilas", codePostal: "31000", ville: "Toulouse" }, qr: "TD-8F3K2Q", proprietaireId: "u-301" }],
  ["a-1203", { id: "a-1203", modeleId: "m-57", numeroSerie: "DK2026A00451", dateInstallation: "2026-12-08",
    adresse: { rue: "4 allée des Pins", codePostal: "31200", ville: "Toulouse" }, qr: "TD-Q7M1ZP", proprietaireId: "u-302" }],
]);

// Comptes de démonstration. Au démarrage, preparerComptes() remplace motDePasseDemo
// par son empreinte Argon2id : aucun mot de passe en clair ne reste en mémoire.
const creeLe = "2026-09-01T08:00:00+02:00";
export const utilisateurs = new Map([
  ["u-1", { id: "u-1", nom: "Claire Dubois", email: "admin@thermodoc.example", role: "administrateur", valide: true, creeLe,
    motDePasseDemo: "Admin-ThermoDoc-2026" }],
  ["u-208", { id: "u-208", nom: "Karim Benali", email: "karim.benali@thermodoc.example", role: "chauffagiste", valide: true, creeLe,
    motDePasseDemo: "Chauffagiste-F28!" }],
  ["u-214", { id: "u-214", nom: "Julie Martin", email: "julie.martin@thermodoc.example", role: "chauffagiste", valide: false, creeLe,
    motDePasseDemo: "chaudiere-F28-ok!" }],
  ["u-301", { id: "u-301", nom: "Léa Moreau", email: "lea.moreau@thermodoc.example", role: "particulier", valide: true, creeLe,
    motDePasseDemo: "Particulier-Lea-26" }],
  ["u-302", { id: "u-302", nom: "Hugo Petit", email: "hugo.petit@thermodoc.example", role: "particulier", valide: true, creeLe,
    motDePasseDemo: "Particulier-Hugo-26" }],
]);

// Un thermostat par appareil. On ne garde que l'empreinte SHA-256 de sa clé (clé aléatoire, longue).
export const thermostats = new Map([
  ["th-1187", { id: "th-1187", appareilId: "a-1187",
    empreinteCle: "46db6a954f1a82ddb4cde3151734c21a47d2194fd9f655ec3edbe4f48ca7e06f" }],
  ["th-1203", { id: "th-1203", appareilId: "a-1203",
    empreinteCle: "fef0fc078ffdc46334b2ccf282f0d196e2e3df65734eb316a44516e874ed4dfc" }],
]);

export const documents = new Map([
  ["d-310", { id: "d-310", modeleId: "m-42", type: "notice-utilisation", titre: "Notice d'utilisation Isotwin 30",
    acces: "public", tailleOctets: 2097152, ajouteLe: "2026-10-02T09:10:00+02:00" }],
  ["d-311", { id: "d-311", modeleId: "m-42", type: "schema-electrique", titre: "Schéma électrique Isotwin 30",
    acces: "professionnel", tailleOctets: 1048576, ajouteLe: "2026-10-02T09:12:00+02:00" }],
]);

export const interventions = new Map([
  ["i-4410", { id: "i-4410", appareilId: "a-1187", chauffagiste: { id: "u-208", nom: "Karim Benali" }, type: "entretien",
    date: "2025-11-20T14:00:00+01:00", piecesChangees: [] }],
]);
export const alertes = new Map([
  ["al-902", { id: "al-902", appareilId: "a-1187", code: "F28", survenueLe: "2026-12-07T06:42:10+01:00", codeReconnu: true,
    signification: "Défaut d'allumage au démarrage" }],
]);

const compteurs = { i: 5020, al: 902, u: 400 };
export const nouvelId = (prefixe) => `${prefixe}-${++compteurs[prefixe]}`;
export const nouvelIdIntervention = () => nouvelId("i");
