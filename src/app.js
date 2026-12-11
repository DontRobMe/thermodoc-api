import express from "express";
import * as OpenApiValidator from "express-openapi-validator";
import { fileURLToPath } from "node:url";
import path from "node:path";
import * as service from "./services.js";
import { versProbleme } from "./problemes.js";
import { creerSecurite, lireSecret, preparerComptes } from "./securite.js";

const racine = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CONTRAT = path.join(racine, "openapi.yaml");

/** Pagination : les valeurs par défaut sont celles du contrat. */
const pagination = (q) => ({ page: Number(q.page ?? 1), limit: Number(q.limit ?? 20) });

/** Express 4 ne rattrape pas les erreurs des fonctions async : on les passe à next(). */
const asynchrone = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

export async function creerApp({ strict = process.env.NODE_ENV !== "production", secret = lireSecret() } = {}) {
  await preparerComptes(); // mots de passe de démonstration → empreintes Argon2id
  const securite = creerSecurite(secret);
  const app = express();
  app.disable("x-powered-by");

  // Documentation publiée par l'API : /docs (Swagger UI) lit /openapi.yaml.
  // Déclarées avant le validateur : ces routes ne font pas partie du contrat.
  app.get("/openapi.yaml", (req, res) => res.type("application/yaml").sendFile(CONTRAT));
  app.use("/docs", express.static(path.join(racine, "docs")));

  // 1. Repérer l'opération du contrat (req.openapi), sans rien valider encore
  app.use(OpenApiValidator.middleware({
    apiSpec: CONTRAT, validateRequests: false, validateResponses: false, validateSecurity: false, fileUploader: false,
  }));

  // 2. Authentification puis autorisation (401, puis 403), AVANT de lire le corps :
  //    un visiteur sans jeton reçoit 401, jamais un 400 ou un 415 qui décrirait le contrat
  app.use(securite.autoriser());

  // 3. Seulement ensuite : lire le corps et valider la requête contre le contrat
  app.use(express.json());
  app.use(
    OpenApiValidator.middleware({
      apiSpec: CONTRAT,
      validateRequests: true, // refuse les requêtes hors contrat (400, 404, 405, 415)
      validateSecurity: false, // la sécurité est déjà vérifiée par `autoriser`
      validateResponses: {    // signale NOS réponses hors contrat
        onError: (err, corps, req) => {
          if (corps?.status === 501) return; // « pas encore implémenté » : hors contrat, voulu
          const message = `Réponse hors contrat sur ${req.method} ${req.path} : ${err.message}`;
          if (strict) throw new Error(message); // en dev et en test : on casse tout de suite
          console.warn(message);                // en production : on journalise
        },
      },
    }),
  );

  // --- Authentification
  app.post("/v1/jetons", asynchrone(async (req, res) => {
    const jeton = await securite.connecter(req.body.email, req.body.motDePasse);
    res.set("Cache-Control", "no-store").json(jeton);
  }));

  // --- Comptes (/utilisateurs/moi avant /utilisateurs/:id)
  app.post("/v1/utilisateurs", asynchrone(async (req, res) => {
    const u = await service.inscrire(req.body);
    res.status(201).location(`/v1/utilisateurs/${u.id}`).json(u);
  }));
  app.get("/v1/utilisateurs", (req, res) => {
    res.json(service.listerUtilisateurs(req.utilisateur, { role: req.query.role, valide: req.query.valide, ...pagination(req.query) }));
  });
  app.get("/v1/utilisateurs/moi", (req, res) => res.json(service.monProfil(req.utilisateur)));
  app.get("/v1/utilisateurs/:id", (req, res) => res.json(service.lireUtilisateur(req.utilisateur, req.params.id)));
  app.post("/v1/utilisateurs/:id/validation", (req, res) => {
    const v = service.validerCompte(req.utilisateur, req.params.id, req.body);
    res.status(201).location(`/v1/utilisateurs/${req.params.id}/validation`).json(v);
  });

  // --- Catalogue public
  app.get("/v1/modeles/:id/pannes/:code", (req, res) => {
    res.json(service.diagnostiquerPanne(req.params.id, req.params.code));
  });
  app.get("/v1/modeles/:id/documents", (req, res) => {
    res.json(service.listerDocuments(req.utilisateur, req.params.id,
      { type: req.query.type, acces: req.query.acces, ...pagination(req.query) }));
  });
  app.get("/v1/documents/:id", (req, res) => {
    const doc = service.lireDocument(req.utilisateur, req.params.id); // 401 / 403 / 404 d'abord
    if (req.accepts(["application/json", "application/pdf"]) === "application/pdf") {
      return res.status(501).type("application/problem+json").json({
        type: "about:blank", title: "Not Implemented", status: 501, detail: "Les fichiers PDF ne sont pas encore stockés.",
      });
    }
    res.json(doc);
  });

  // --- Appareils, interventions, alertes : 404 sur l'objet d'un autre
  app.get("/v1/appareils", (req, res) => {
    res.json(service.listerAppareils(req.utilisateur, { qr: req.query.qr, ...pagination(req.query) }));
  });
  app.get("/v1/appareils/:id", (req, res) => res.json(service.lireAppareil(req.utilisateur, req.params.id)));
  app.get("/v1/appareils/:id/interventions", (req, res) => {
    res.json(service.listerInterventions(req.utilisateur, req.params.id, { tri: req.query.tri, ...pagination(req.query) }));
  });
  app.post("/v1/appareils/:id/interventions", (req, res) => {
    // Le chauffagiste est celui du jeton, jamais un champ envoyé
    const intervention = service.declarerIntervention(req.params.id, req.body, req.utilisateur);
    res.status(201).location(`/v1/interventions/${intervention.id}`).json(intervention);
  });
  app.get("/v1/interventions/:id", (req, res) => res.json(service.lireInterventionPour(req.utilisateur, req.params.id)));
  app.get("/v1/appareils/:id/alertes", (req, res) => {
    res.json(service.listerAlertes(req.utilisateur, req.params.id, pagination(req.query)));
  });
  app.post("/v1/appareils/:id/alertes", (req, res) => {
    const alerte = service.signalerAlerte(req.thermostat, req.params.id, req.body);
    res.status(201).location(`/v1/alertes/${alerte.id}`).json(alerte);
  });
  app.get("/v1/alertes/:id", (req, res) => res.json(service.lireAlerte(req.utilisateur, req.params.id)));

  // Décrit dans le contrat mais pas encore codé (déjà passé par `autoriser` : 401/403 avant 501)
  app.use("/v1", (req, res) => {
    res.status(501).type("application/problem+json").json({
      type: "about:blank", title: "Not Implemented", status: 501,
      detail: `${req.method} ${req.path} est décrit dans le contrat mais pas encore implémenté.`,
    });
  });

  // Gestionnaire d'erreurs global : tout sort en problem+json
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    const { status, corps, entetes, aJournaliser } = versProbleme(err);
    if (aJournaliser) console.error(err); // la pile reste côté serveur
    if (entetes) res.set(entetes);
    res.status(status).type("application/problem+json").json(corps);
  });

  return app;
}
