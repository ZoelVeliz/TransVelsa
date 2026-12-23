// Pilotos que cobran diario:
// - pilotos.pago_diario: cobran cada viaje el mismo día (botón Pagar en Viajes)
//   y no tienen base en la liquidación. Los existentes quedan como quincenales.
// - tarifas.pago_diario: lo que se le paga por viaje a un piloto que cobra
//   diario (pago_chofer es el del piloto con base). Arranca igual que
//   pago_chofer para que ninguna tarifa quede en Q0; luego se ajusta a mano.
// Se puede correr varias veces: lo que ya existe no se toca.
// Uso: npm run db:pago-diario
import { neon } from "@neondatabase/serverless";

const sql = neon(process.env.DATABASE_URL!);

async function main() {
  await sql`ALTER TABLE "pilotos" ADD COLUMN IF NOT EXISTS "pago_diario" boolean DEFAULT false NOT NULL`;
  await sql`ALTER TABLE "tarifas" ADD COLUMN IF NOT EXISTS "pago_diario" numeric(12, 2)`;
  const copiadas = await sql`UPDATE "tarifas" SET "pago_diario" = "pago_chofer" WHERE "pago_diario" IS NULL RETURNING id`;
  await sql`ALTER TABLE "tarifas" ALTER COLUMN "pago_diario" SET DEFAULT 150`;
  await sql`ALTER TABLE "tarifas" ALTER COLUMN "pago_diario" SET NOT NULL`;
  console.log(
    `Listo: ya se puede marcar qué pilotos cobran diario. ${copiadas.length} tarifas recibieron su pago diario (igual al pago con base, por ahora).`,
  );
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
