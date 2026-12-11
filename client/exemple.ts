// Appels typés à l'API ThermoDoc. Les types viennent de client/api.d.ts,
// généré depuis openapi.yaml par `npm run types` : on ne modifie jamais ce fichier à la main.
import createClient from "openapi-fetch";
import type { paths, components } from "./api";

type NouvelleIntervention = components["schemas"]["NouvelleIntervention"];

const api = createClient<paths>({ baseUrl: process.env.THERMODOC_URL ?? "http://localhost:3000/v1" });

/** Le switch connaît chaque forme du oneOf, grâce au discriminator sur `type`. */
export function decrire(i: NouvelleIntervention): string {
  switch (i.type) {
    case "entretien":
      return `Entretien du ${i.date}`;
    case "reparation":
      // piecesChangees est obligatoire ici : le compilateur le sait
      return `Réparation${i.codePanne ? ` du ${i.codePanne}` : ""} : ${i.piecesChangees.length} pièce(s) changée(s)`;
  }
}

/** GET /modeles/{id}/pannes/{code} : data est un CodePanne, error un Probleme. */
export async function diagnostiquer(modeleId: string, code: string): Promise<string> {
  const { data, error } = await api.GET("/modeles/{id}/pannes/{code}", { params: { path: { id: modeleId, code } } });
  if (error) return `${error.status} ${error.title} : ${error.detail ?? ""}`;
  return `${data.code} : ${data.signification}`;
}

/** POST /jetons : renvoie le jeton d'accès (15 minutes). */
export async function connecter(email: string, motDePasse: string): Promise<string> {
  const { data, error } = await api.POST("/jetons", { body: { email, motDePasse } });
  if (error) throw new Error(`${error.status} ${error.title}`);
  return data.accessToken;
}

/** POST /appareils/{id}/interventions : le corps doit être un entretien ou une réparation ; il faut un jeton. */
export async function declarer(jeton: string, appareilId: string, corps: NouvelleIntervention): Promise<string> {
  const { data, error } = await api.POST("/appareils/{id}/interventions", {
    params: { path: { id: appareilId } },
    headers: { Authorization: `Bearer ${jeton}` },
    body: corps,
  });
  if (error) return `${error.status} ${error.title}`;
  return `Intervention ${data.id} enregistrée pour ${data.chauffagiste.nom}`;
}

// Une faute de frappe dans le chemin ne compile pas (« modele » au lieu de « modeles »).
// @ts-expect-error : si cette ligne compilait, tsc échouerait ici.
export const fauteDeFrappe = () => api.GET("/modele/{id}/pannes/{code}", { params: { path: { id: "m-42", code: "F28" } } });

// Lancé directement (npm run client) : quelques appels contre l'API démarrée avec npm start
if (process.argv[1]?.endsWith("exemple.ts")) {
  const reparation: NouvelleIntervention = { type: "reparation", date: "2026-12-08T10:30:00+01:00", piecesChangees: ["p-77"], codePanne: "F28" };
  console.log(decrire(reparation));
  console.log(await diagnostiquer("m-42", "F28"));
  console.log(await diagnostiquer("m-42", "F99"));
  console.log(await declarer("jeton-bidon", "a-1187", reparation)); // 401 : jeton invalide
  const jeton = await connecter("karim.benali@thermodoc.example", "Chauffagiste-F28!"); // compte de démonstration
  console.log(await declarer(jeton, "a-1187", reparation));
}
