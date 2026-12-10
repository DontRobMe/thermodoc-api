import express from "express";
import * as OpenApiValidator from "express-openapi-validator";
import { fileURLToPath } from "node:url";
import path from "node:path";
import * as service from "./services.js";
import * as db from "./donnees.js";
import { versProbleme } from "./problemes.js";

const racine = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CONTRAT = path.join(racine, "openapi.yaml");

export function creerApp({ strict = process.env.NODE_ENV !== "production" } = {}) {
  const app = express();

  // Documentation publiée par l'API : /docs (Swagger UI) lit /openapi.yaml.
  // Déclarées avant le validateur : ces routes ne font pas partie du contrat.
  app.get("/openapi.yaml", (req, res) => res.type("application/yaml").sendFile(CONTRAT));
  app.get("/docs", (req, res) => res.redirect(301, "/docs/"));
  app.use("/docs", express.static(path.join(racine, "docs")));

  app.use(express.json());
  app.use(
    OpenApiValidator.middleware({
      apiSpec: CONTRAT,
      validateRequests: true, // refuse les requêtes hors contrat (400, 404, 405, 415)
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

  // En attendant la journée 3 : le chauffagiste « connecté » est Karim (u-208).
  const chauffagisteConnecte = () => db.utilisateurs.get("u-208");

  // --- Point d'entrée 1 : diagnostiquer une panne
  app.get("/v1/modeles/:id/pannes/:code", (req, res) => {
    res.json(service.diagnostiquerPanne(req.params.id, req.params.code));
  });

  // --- Point d'entrée 2 : déclarer une intervention (201 + Location)
  app.post("/v1/appareils/:id/interventions", (req, res) => {
    const intervention = service.declarerIntervention(req.params.id, req.body, chauffagisteConnecte());
    res.status(201).location(`/v1/interventions/${intervention.id}`).json(intervention);
  });

  // --- La cible de Location
  app.get("/v1/interventions/:id", (req, res) => {
    res.json(service.lireIntervention(req.params.id));
  });

  // Décrit dans le contrat mais pas encore codé
  app.use("/v1", (req, res) => {
    res.status(501).type("application/problem+json").json({
      type: "about:blank", title: "Not Implemented", status: 501,
      detail: `${req.method} ${req.path} est décrit dans le contrat mais pas encore implémenté.`,
    });
  });

  // Gestionnaire d'erreurs global : tout sort en problem+json
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    const { status, corps, aJournaliser } = versProbleme(err);
    if (aJournaliser) console.error(err); // la pile reste côté serveur
    res.status(status).type("application/problem+json").json(corps);
  });

  return app;
}
