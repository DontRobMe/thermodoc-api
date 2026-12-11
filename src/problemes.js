// Un seul endroit traduit les erreurs en problem details (RFC 9457).
// Les slugs et les statuts sont ceux de components/responses dans openapi.yaml.

export const BASE_PROBLEMES = "https://api.thermodoc.example/problemes/";

/** Erreur métier : le code lève, le gestionnaire global la transforme en problem+json. */
export class ProblemeHttp extends Error {
  constructor(status, slug, title, detail, extensions = {}, entetes = {}) {
    super(detail);
    this.status = status;
    this.slug = slug;
    this.title = title;
    this.extensions = extensions;
    this.entetes = entetes; // ex. WWW-Authenticate sur un 401
  }
}

export const introuvable = (detail) =>
  new ProblemeHttp(404, "ressource-introuvable", "Ressource introuvable", detail);

/** 401 : porte toujours WWW-Authenticate (RFC 9110), au format Bearer (RFC 6750). */
export const nonAuthentifie = (detail, jetonInvalide = false, schema = "Bearer") =>
  new ProblemeHttp(401, "non-authentifie", "Authentification requise", detail, {}, {
    "WWW-Authenticate": jetonInvalide
      ? `${schema} realm="thermodoc", error="invalid_token", error_description="${detail.replace(/"/g, "'")}"`
      : `${schema} realm="thermodoc"`,
  });

export const accesRefuse = (detail) => new ProblemeHttp(403, "acces-refuse", "Accès refusé", detail);

/** Erreurs du validateur OpenAPI : un chemin comme "/body/type" devient un JSON Pointer "#/type". */
function versErreursDeChamp(erreurs = []) {
  return erreurs.map((e) => {
    const chemin = e.path ?? "";
    const [, lieu, ...reste] = chemin.split("/");
    if (lieu === "body") return { pointer: "#/" + reste.join("/"), detail: e.message };
    if (["query", "params", "path", "headers"].includes(lieu)) return { parametre: reste.join("/"), detail: e.message };
    return { detail: e.message };
  });
}

/** Transforme n'importe quelle erreur en { status, corps, entetes } au format problem details. */
export function versProbleme(err) {
  if (err instanceof ProblemeHttp) {
    return {
      status: err.status,
      entetes: err.entetes,
      corps: { type: BASE_PROBLEMES + err.slug, title: err.title, status: err.status, detail: err.message, ...err.extensions },
    };
  }
  // express.json() : corps illisible (virgule en trop…)
  if (err?.type === "entity.parse.failed") {
    return {
      status: 400,
      corps: { type: BASE_PROBLEMES + "requete-invalide", title: "La requête ne respecte pas le contrat", status: 400,
               detail: "Le corps JSON est illisible." },
    };
  }
  // express-openapi-validator : requête hors contrat
  const parStatut = {
    400: ["requete-invalide", "La requête ne respecte pas le contrat"],
    404: ["ressource-introuvable", "Ressource introuvable"],
    405: ["methode-non-permise", "Méthode non permise"],
    406: ["format-non-disponible", "Format non disponible"],
    413: ["fichier-trop-volumineux", "Corps trop volumineux"],
    415: ["format-non-supporte", "Format non supporté"],
  };
  if (parStatut[err?.status]) {
    const [slug, title] = parStatut[err.status];
    const corps = { type: BASE_PROBLEMES + slug, title, status: err.status, detail: err.message };
    if (err.status === 400 && err.errors?.length) corps.errors = versErreursDeChamp(err.errors);
    return { status: err.status, corps };
  }
  // Tout le reste : un 500 sobre, la pile reste côté serveur
  return { status: 500, corps: { type: "about:blank", title: "Internal Server Error", status: 500 }, aJournaliser: true };
}
