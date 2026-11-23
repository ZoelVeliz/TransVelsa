// Agrega a "gastos" la columna opcional camion_id (a qué camión se carga el gasto).
// Los gastos que ya existen quedan sin camión ("General"); no se modifica ningún
// dato. Si la columna ya existe, no hace nada.
// Uso: npm run db:gastos-camion
// SQL generado con drizzle-kit a partir de lib/db/schema.ts (mismos nombres).
import { neon } from "@neondatabase/serverless";

const sql = neon(process.env.DATABASE_URL!);

async function main() {
  const [{ existe }] = await sql`
    select exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = 'gastos' and column_name = 'camion_id'
    ) as existe`;
  if (existe) {
    console.log("La columna gastos.camion_id ya existe. Nada que hacer.");
    return;
  }
  // Todo o nada.
  await sql.transaction([
    sql`ALTER TABLE "gastos" ADD COLUMN "camion_id" integer`,
    sql`ALTER TABLE "gastos" ADD CONSTRAINT "gastos_camion_id_camiones_id_fk"
      FOREIGN KEY ("camion_id") REFERENCES "public"."camiones"("id") ON DELETE no action ON UPDATE no action`,
    sql`CREATE INDEX "gastos_camion_id_idx" ON "gastos" USING btree ("camion_id")`,
  ]);
  console.log("Listo: los gastos ya pueden llevar camión. Los existentes quedaron como \"General\".");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
