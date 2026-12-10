import { creerApp } from "./app.js";

const port = Number(process.env.PORT ?? 3000);
creerApp().listen(port, () => {
  console.log(`API ThermoDoc sur http://localhost:${port}/v1`);
  console.log(`Documentation sur http://localhost:${port}/docs/`);
});
