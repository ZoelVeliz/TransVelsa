// Agrega a "viajes" la columna opcional fecha_entrega (día en que se entregó,
// hora de Guatemala). La liquidación paga cada viaje en el periodo de su entrega.
// Los viajes que ya existen quedan con la columna vacía y se siguen liquidando
// por su fecha programada, así que ninguna liquidación pasada cambia.
// Si la columna ya existe, no hace nada.
// Uso: npm run db:fecha-entrega
import { neon } from "@neondatabase/serverless";

const sql = neon(process.env.DATABASE_URL!);

async function main() {
  const [{ existe }] = await sql`
    select exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = 'viajes' and column_name = 'fecha_entrega'
    ) as existe`;
  if (existe) {
    console.log("La columna viajes.fecha_entrega ya existe. Nada que hacer.");
    return;
  }
  await sql`ALTER TABLE "viajes" ADD COLUMN "fecha_entrega" date`;
  console.log("Listo: los viajes ya guardan su fecha de entrega. Los existentes no cambian.");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
