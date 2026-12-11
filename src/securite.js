// Authentification (identité de l'appelant) et autorisation (droits sur l'action), pilotées par le contrat.
// Ordre, sur chaque requête : 401 (jeton) → 403 (scope) → 404 (propriété, dans services.js).

import { SignJWT, jwtVerify } from "jose";
import argon2 from "argon2";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import * as db from "./donnees.js";
import { ProblemeHttp, nonAuthentifie, accesRefuse } from "./problemes.js";

export const EMETTEUR = "https://api.thermodoc.example";
export const AUDIENCE = "https://api.thermodoc.example/v1";
export const DUREE_JETON = 15 * 60; // 15 minutes, en secondes
const ALGORITHME = "HS256";        // imposé par l'API, jamais lu dans le jeton

/** Ce que chaque rôle peut faire. Un chauffagiste non validé n'a aucun scope. */
export const SCOPES_PAR_ROLE = {
  particulier: ["appareils:lecture"],
  chauffagiste: ["appareils:lecture", "appareils:ecriture", "interventions:ecriture", "documents:professionnels"],
  administrateur: ["appareils:lecture", "catalogue:ecriture", "utilisateurs:gestion", "documents:professionnels"],
};
export const scopesDe = (u) => (u.role === "chauffagiste" && !u.valide ? [] : SCOPES_PAR_ROLE[u.role] ?? []);

// ---------------------------------------------------------------- mots de passe (Argon2id)
const PARAMETRES_ARGON2 = { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 }; // 19 Mio, 2 passes
export const hacherMotDePasse = (motDePasse) => argon2.hash(motDePasse, PARAMETRES_ARGON2);
let empreinteLeurre; // pour qu'un e-mail inconnu prenne autant de temps qu'un mauvais mot de passe

/** Remplace les mots de passe de démonstration par leur empreinte Argon2id. À lancer avant d'écouter. */
export async function preparerComptes() {
  empreinteLeurre ??= await hacherMotDePasse(randomBytes(16).toString("hex"));
  for (const u of db.utilisateurs.values()) {
    if (u.motDePasseDemo) {
      u.empreinte = await hacherMotDePasse(u.motDePasseDemo);
      delete u.motDePasseDemo;
    }
  }
}

// ---------------------------------------------------------------- jetons (JWT)
/** Le secret vient de l'environnement (THERMODOC_JWT_SECRET, 256 bits au moins), jamais du dépôt. */
export function lireSecret(valeur = process.env.THERMODOC_JWT_SECRET) {
  if (valeur) {
    const octets = new TextEncoder().encode(valeur);
    if (octets.length < 32) throw new Error("THERMODOC_JWT_SECRET doit faire au moins 32 caractères (256 bits).");
    return octets;
  }
  console.warn("THERMODOC_JWT_SECRET absent : secret aléatoire, les jetons ne survivront pas à un redémarrage.");
  return randomBytes(32);
}

export function creerSecurite(secret) {
  /** POST /jetons : vérifie le mot de passe, émet un jeton de 15 minutes. */
  async function connecter(email, motDePasse) {
    const u = [...db.utilisateurs.values()].find((x) => x.email === email.toLowerCase());
    const ok = await argon2.verify(u?.empreinte ?? empreinteLeurre, motDePasse); // comparaison en temps constant
    if (!u || !ok) {
      throw new ProblemeHttp(401, "identifiants-invalides", "Identifiants invalides", "E-mail ou mot de passe incorrect.",
        {}, { "WWW-Authenticate": 'Bearer realm="thermodoc"' });
    }
    const scope = scopesDe(u).join(" ");
    // Dans le jeton : un identifiant, un rôle, des scopes. Ni e-mail, ni nom, ni adresse.
    const accessToken = await new SignJWT({ role: u.role, scope })
      .setProtectedHeader({ alg: ALGORITHME, typ: "JWT" })
      .setSubject(u.id)
      .setIssuer(EMETTEUR)
      .setAudience(AUDIENCE)
      .setIssuedAt()
      .setExpirationTime(`${DUREE_JETON}s`)
      .sign(secret);
    return { accessToken, tokenType: "Bearer", expiresIn: DUREE_JETON, scope };
  }

  /** Vérifie (et ne se contente pas de décoder) : algorithme, signature, iss, aud, exp. */
  async function verifierJeton(enTete) {
    const m = /^Bearer ([A-Za-z0-9._~+/-]+=*)$/.exec(enTete ?? "");
    if (!m) throw nonAuthentifie("En-tête Authorization attendu : Bearer <jeton>.", true);
    let payload;
    try {
      ({ payload } = await jwtVerify(m[1], secret, {
        algorithms: [ALGORITHME], // « none » ou un autre algorithme : refusé
        issuer: EMETTEUR,
        audience: AUDIENCE,
        clockTolerance: 30,       // marge d'horloge : 30 s au plus
      }));
    } catch (e) {
      const raison = e?.code === "ERR_JWT_EXPIRED" ? "Le jeton a expiré." : "Le jeton est invalide.";
      throw nonAuthentifie(raison, true);
    }
    const u = db.utilisateurs.get(payload.sub);
    if (!u) throw nonAuthentifie("Ce compte n'existe plus.", true);
    // L'identité vient du jeton, jamais du corps ni de l'URL
    return { id: u.id, nom: u.nom, role: u.role, valide: u.valide, scopes: String(payload.scope ?? "").split(" ").filter(Boolean) };
  }

  /** Clé de thermostat : on compare des empreintes SHA-256, en temps constant. */
  function verifierCleThermostat(cle) {
    const recue = createHash("sha256").update(cle).digest();
    for (const t of db.thermostats.values()) {
      const attendue = Buffer.from(t.empreinteCle, "hex");
      if (attendue.length === recue.length && timingSafeEqual(attendue, recue)) return { appareilId: t.appareilId };
    }
    throw nonAuthentifie("Clé de thermostat inconnue.", true, "ApiKey");
  }

  /**
   * Middleware placé après le validateur : il lit la `security` de l'opération dans le contrat
   * (req.openapi.schema). Le contrat est donc la seule source des règles d'accès, y compris
   * pour les routes pas encore codées : elles répondent 401/403 avant 501.
   */
  function autoriser() {
    return async (req, res, next) => {
      try {
        const operation = req.openapi?.schema;
        if (!operation) return next(); // hors contrat : /docs, /openapi.yaml
        const exigences = operation.security ?? [{ jetonUtilisateur: [] }]; // par défaut : protégé
        req.utilisateur = null;
        req.thermostat = null;
        if (exigences.length === 0) return next(); // security: [] → route publique, on ignore tout jeton

        // 1. Identifier l'appelant. Un jeton présenté est toujours vérifié : modifié ou expiré → 401
        if (req.get("authorization") !== undefined) req.utilisateur = await verifierJeton(req.get("authorization"));
        if (req.get("x-cle-appareil") !== undefined) req.thermostat = verifierCleThermostat(req.get("x-cle-appareil"));

        // 2. Au moins une exigence doit être remplie (plusieurs entrées = l'une ou l'autre)
        let scopesManquants = null;
        let schemaAttendu = "Bearer";
        for (const exigence of exigences) {
          const noms = Object.keys(exigence);
          if (noms.length === 0) return next(); // {} : anonyme accepté (ex. documents publics)
          const remplie = noms.every((nom) => {
            if (nom === "cleThermostat") { schemaAttendu = "ApiKey"; return !!req.thermostat; }
            if (nom !== "jetonUtilisateur" || !req.utilisateur) return false;
            // Scopes exigés : l'extension x-scopes de l'opération (et ceux de `security`, s'il y en a)
            const exiges = [...exigence[nom], ...(operation["x-scopes"] ?? [])];
            const manquants = exiges.filter((s) => !req.utilisateur.scopes.includes(s));
            if (manquants.length) scopesManquants = manquants;
            return manquants.length === 0;
          });
          if (remplie) return next();
        }
        if (scopesManquants) {
          // 403 : on sait qui c'est, et c'est non
          if (req.utilisateur.role === "chauffagiste" && !req.utilisateur.valide) {
            throw new ProblemeHttp(403, "compte-non-valide", "Compte non validé",
              "Votre compte chauffagiste doit être validé par l'administrateur.");
          }
          throw accesRefuse(`Cette action exige le scope ${scopesManquants.join(", ")}.`);
        }
        if (req.utilisateur && schemaAttendu === "ApiKey") {
          throw nonAuthentifie("Cette route attend la clé du thermostat (X-Cle-Appareil).", false, "ApiKey");
        }
        throw nonAuthentifie(schemaAttendu === "ApiKey"
          ? "Clé de thermostat attendue (X-Cle-Appareil)."
          : "Connectez-vous (POST /jetons) et envoyez Authorization: Bearer <jeton>.", false, schemaAttendu);
      } catch (e) {
        next(e);
      }
    };
  }

  return { connecter, verifierJeton, autoriser };
}

/** Vrai pour les rôles qui voient tous les appareils (chauffagiste validé, administrateur). */
export const voitTout = (u) => !!u && u.role !== "particulier" && u.scopes.includes("appareils:lecture");
