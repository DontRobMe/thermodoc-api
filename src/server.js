import { creerApp } from "./app.js";

// Le secret des jetons vient de .env (jamais commité). Voir .env.example.
try { process.loadEnvFile(); } catch { /* pas de fichier .env */ }

const port = Number(process.env.PORT ?? 3000);
const app = await creerApp();
app.listen(port, () => {
  console.log(`API ThermoDoc sur http://localhost:${port}/v1`);
  console.log(`Documentation sur http://localhost:${port}/docs/`);
});
