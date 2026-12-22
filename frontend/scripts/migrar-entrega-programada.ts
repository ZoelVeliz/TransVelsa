// Agrega a "viajes" la columna opcional entrega_programada: el día en que el
// cliente espera recibir el pedido (la fecha del viaje es la fecha de carga).
// No confundir con fecha_entrega, el día en que realmente se entregó, que es
// el que usa la liquidación. Los viajes existentes quedan con la columna vacía.
// Si la columna ya existe, no hace nada.
// Uso: npm run db:entrega-programada
import { neon } from "@neondatabase/serverless";

const sql = neon(process.env.DATABASE_URL!);

async function main() {
  const [{ existe }] = await sql`
    select exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = 'viajes' and column_name = 'entrega_programada'
    ) as existe`;
  if (existe) {
    console.log("La columna viajes.entrega_programada ya existe. Nada que hacer.");
    return;
  }
  await sql`ALTER TABLE "viajes" ADD COLUMN "entrega_programada" date`;
  console.log("Listo: los viajes ya pueden guardar su fecha de entrega programada. Los existentes no cambian.");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
