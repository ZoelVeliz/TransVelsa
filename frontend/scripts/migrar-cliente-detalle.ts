// Agrega a "viajes" dos columnas opcionales de texto:
//   cliente: a quién se entrega (la ferretería, bodega o bloquera).
//   detalle: qué se carga, p. ej. "Cemento 420 UGC - 210 Obrero".
// El destino y el producto siguen saliendo del tarifario (definen el flete);
// estas columnas solo informan. Los viajes existentes quedan vacíos.
// Si las columnas ya existen, no hace nada.
// Uso: npm run db:cliente-detalle
import { neon } from "@neondatabase/serverless";

const sql = neon(process.env.DATABASE_URL!);

async function main() {
  const existentes = await sql`
    select column_name from information_schema.columns
    where table_schema = 'public' and table_name = 'viajes' and column_name in ('cliente', 'detalle')`;
  if (existentes.length === 2) {
    console.log("Las columnas viajes.cliente y viajes.detalle ya existen. Nada que hacer.");
    return;
  }
  await sql`ALTER TABLE "viajes" ADD COLUMN IF NOT EXISTS "cliente" text, ADD COLUMN IF NOT EXISTS "detalle" text`;
  console.log("Listo: los viajes ya pueden guardar cliente y detalle. Los existentes no cambian.");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
