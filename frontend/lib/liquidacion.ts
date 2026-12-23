import { and, between, count, eq, sql, sum, type SQL } from "drizzle-orm";
import { db, gastos, movimientosPiloto, viajes, type pilotos } from "./db";

type Piloto = typeof pilotos.$inferSelect;

/** Adelantos y préstamos de un piloto ya sumados (por la base, no fila por fila). */
export type Descuentos = { adelantos: number; prestamos: number };

export const SIN_DESCUENTOS: Descuentos = { adelantos: 0, prestamos: 0 };

/** Viajes entregados de un piloto en el periodo, ya sumados. */
export type DatosViajes = {
  cantidadViajes: number;
  pagoViajes: number;
  /** De esos viajes, los que ya se le pagaron el mismo día (botón Pagar)... */
  viajesPagados?: number;
  /** ...y cuánto se le dio por ellos. */
  pagadoPorViaje?: number;
};

export const SIN_VIAJES: DatosViajes = { cantidadViajes: 0, pagoViajes: 0 };

// Misma cuenta que la hoja "Taison" del Excel: pago de cada viaje (según su
// destino en el tarifario) + viáticos + base, menos adelantos y préstamos.
// Los viajes que ya se pagaron por día cuentan en lo devengado y lo que se
// pagó por ellos se descuenta: así no se pagan dos veces.
// Los pilotos que cobran diario no tienen base: solo sus viajes y viáticos.
export function calcularLiquidacion(
  piloto: Pick<Piloto, "viaticoPorViaje" | "base" | "pagoDiario">,
  { cantidadViajes, pagoViajes, viajesPagados = 0, pagadoPorViaje = 0 }: DatosViajes,
  { adelantos, prestamos }: Descuentos,
) {
  const viaticos = cantidadViajes * piloto.viaticoPorViaje;
  const base = piloto.pagoDiario ? 0 : piloto.base;
  const total = pagoViajes + viaticos + base;
  return {
    cantidadViajes,
    pagoViajes,
    viaticos,
    base,
    total,
    adelantos,
    prestamos,
    viajesPagados,
    pagadoPorViaje,
    liquido: total - adelantos - prestamos - pagadoPorViaje,
  };
}

export type Liquidacion = ReturnType<typeof calcularLiquidacion>;

/**
 * Total de adelantos y de préstamos por piloto, sumados en la base: una fila por
 * piloto y tipo, sin importar cuántos movimientos haya en el periodo.
 */
export async function descuentosPorPiloto(donde: SQL | undefined) {
  const filas = await db
    .select({
      pilotoId: movimientosPiloto.pilotoId,
      tipo: movimientosPiloto.tipo,
      monto: sum(movimientosPiloto.monto).mapWith(Number),
    })
    .from(movimientosPiloto)
    .where(donde)
    .groupBy(movimientosPiloto.pilotoId, movimientosPiloto.tipo);
  const mapa = new Map<number, Descuentos>();
  for (const f of filas) {
    const d = mapa.get(f.pilotoId) ?? { ...SIN_DESCUENTOS };
    if (f.tipo === "Adelanto") d.adelantos += f.monto ?? 0;
    else d.prestamos += f.monto ?? 0;
    mapa.set(f.pilotoId, d);
  }
  return (pilotoId: number) => mapa.get(pilotoId) ?? SIN_DESCUENTOS;
}

/** Condición "movimientos con fecha entre desde y hasta" (liquidación por fechas). */
export const movimientosEntreFechas = (desde: string, hasta: string) =>
  between(movimientosPiloto.fecha, desde, hasta);

/** Condición "movimientos del año y rango de semanas" (reportes y Excel). */
export const movimientosEnSemanas = (anio: number, desde: number, hasta: number) =>
  and(eq(movimientosPiloto.anio, anio), between(movimientosPiloto.semana, desde, hasta));

/**
 * Día con el que se liquida un viaje: el de su entrega; si no lo tiene (viajes
 * de antes de guardar la entrega), su fecha programada. Así un viaje que se
 * entrega después de cerrar su quincena se paga en la quincena siguiente.
 */
export const fechaLiquidacion = sql<string>`coalesce(${viajes.fechaEntrega}, ${viajes.fecha})`;

/**
 * Viajes entregados y su pago por piloto, liquidados entre dos fechas. Incluye
 * los que ya se pagaron por día (gasto "Pago piloto" del viaje), para
 * descontarlos: un viaje tiene a lo sumo un pago (índice único).
 */
export async function viajesEntregadosPorPiloto(desde: string, hasta: string) {
  const filas = await db
    .select({
      pilotoId: viajes.pilotoId,
      cantidadViajes: count(),
      pagoViajes: sum(viajes.pagoChofer).mapWith(Number),
      viajesPagados: count(gastos.id),
      pagadoPorViaje: sum(gastos.monto).mapWith(Number),
    })
    .from(viajes)
    .leftJoin(gastos, eq(gastos.viajeId, viajes.id))
    .where(and(eq(viajes.estatus, "Entregado"), between(fechaLiquidacion, desde, hasta)))
    .groupBy(viajes.pilotoId);
  const mapa = new Map<number | null, DatosViajes>(
    filas.map((f) => [
      f.pilotoId,
      {
        cantidadViajes: f.cantidadViajes,
        pagoViajes: f.pagoViajes ?? 0,
        viajesPagados: f.viajesPagados,
        pagadoPorViaje: f.pagadoPorViaje ?? 0,
      },
    ]),
  );
  return (pilotoId: number) => mapa.get(pilotoId);
}

/**
 * Pilotos que llevan recibo: los activos que cobran por quincena (por la base)
 * y, además, cualquiera que tuvo viajes entregados o adelantos/préstamos en el
 * periodo: inactivos (si no, su dinero no aparecería en ninguna liquidación) y
 * los que cobran diario (sin movimientos, su recibo saldría todo en cero).
 */
export function pilotosConRecibo<P extends { id: number; activo: boolean; pagoDiario: boolean }>(
  lista: P[],
  viajesDe: (id: number) => unknown,
  descuentosDe: (id: number) => Descuentos,
) {
  return lista.filter(
    (p) =>
      (p.activo && !p.pagoDiario) || viajesDe(p.id) !== undefined || descuentosDe(p.id) !== SIN_DESCUENTOS,
  );
}
