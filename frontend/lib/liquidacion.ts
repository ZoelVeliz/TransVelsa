import { between, sql } from "drizzle-orm";
import { db, movimientosPiloto, viajes } from "./db";
import { combinarLiquidaciones, type SegmentoLiquidacion } from "./liquidaciones-calculo";

/** Condición de los movimientos del periodo, por fecha real. */
export const movimientosEntreFechas = (desde: string, hasta: string) =>
  between(movimientosPiloto.fecha, desde, hasta);

/** Día de liquidación: entrega real o carga para registros anteriores. */
export const fechaLiquidacion = sql<string>`coalesce(${viajes.fechaEntrega}, ${viajes.fecha})`;

/** Mismo cálculo y cierres en el panel y la exportación. */
export async function obtenerLiquidaciones(desde: string, hasta: string) {
  const { rows } = await db.execute<SegmentoLiquidacion & { huella: string }>(sql`
    SELECT to_char(desde,'YYYY-MM-DD') AS desde, to_char(hasta,'YYYY-MM-DD') AS hasta,
      cerrado, detalle, md5(detalle::text) AS huella FROM tv_liquidaciones_rango(${desde}::date,${hasta}::date)
  `);
  return { liquidaciones: combinarLiquidaciones(rows), segmentos: rows.map(({desde,hasta,cerrado,huella}) => ({desde,hasta,cerrado,huella})) };
}
