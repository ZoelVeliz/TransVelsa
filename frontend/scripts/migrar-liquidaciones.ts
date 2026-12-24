// Ejecutar antes de desplegar ambas apps, primero en una rama de Neon de QA.
// No cierra quincenas, ni modifica montos o pagos existentes.
import { neon } from "@neondatabase/serverless";
import { readFileSync } from "node:fs";

async function main() {
  const sql = neon(process.env.DATABASE_URL!);
  const sentencias = readFileSync(new URL("./sql/liquidaciones.sql", import.meta.url), "utf8")
    .split("-- statement-breakpoint")
    .map((s) => s.trim()).filter(Boolean);
  await sql.transaction(sentencias.map((s) => sql.query(s)));
  console.log("Listo: cierres de quincena y protección de pagos instalados.");
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
