// Pago diario por viaje: algunos pilotos cobran cada viaje el mismo día.
// - Agrega la categoría de gasto "Pago piloto".
// - Agrega a "gastos" la columna opcional viaje_id: el viaje que paga ese gasto.
//   Índice único: un viaje se paga una sola vez. La liquidación descuenta ese
//   pago, así no se le vuelve a pagar en la quincena.
// No cambia ningún dato existente. Se puede correr varias veces.
// Uso: npm run db:pago-viaje
import { neon } from "@neondatabase/serverless";

const sql = neon(process.env.DATABASE_URL!);

async function main() {
  await sql`ALTER TYPE "categoria_gasto" ADD VALUE IF NOT EXISTS 'Pago piloto'`;
  await sql`ALTER TABLE "gastos" ADD COLUMN IF NOT EXISTS "viaje_id" integer REFERENCES "viajes"("id")`;
  await sql`CREATE UNIQUE INDEX IF NOT EXISTS "gastos_viaje_id_unico" ON "gastos" ("viaje_id")`;
  // La llave foránea con el nombre que usa Drizzle (así db:push no la recrea).
  await sql`
    DO $$ BEGIN
      IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'gastos_viaje_id_fkey') THEN
        ALTER TABLE "gastos" RENAME CONSTRAINT "gastos_viaje_id_fkey" TO "gastos_viaje_id_viajes_id_fk";
      END IF;
    END $$`;
  console.log("Listo: los gastos ya pueden registrar el pago de un viaje. Nada existente cambió.");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
