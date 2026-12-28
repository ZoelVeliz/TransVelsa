import { and, asc, between, eq, gt, inArray, lt, or, type SQL } from "drizzle-orm";
import { camiones, db, pilotos, viajes, type EstatusViaje } from "./db";
import type { Periodo } from "./periodo";

export type ViajePlan = {
  id: number;
  pedido: string;
  fecha: string;
  entregaProgramada: string | null;
  destino: string;
  producto: string;
  cliente: string | null;
  detalle: string | null;
  planta: string;
  estatus: EstatusViaje;
  placa: string | null;
  piloto: string | null;
  enRutaEn: Date | null;
  entregadoEn: Date | null;
};

/** Tope por consulta (un mes muy cargado); la pantalla avisa si se llega. */
export const MAX_VIAJES = 500;

const SIN_SALIR: EstatusViaje[] = ["Por asignar", "Programado", "En ruta"];

/**
 * Viajes con fecha de carga dentro del periodo, en los estatus pedidos. Si el
 * periodo incluye hoy, también los que siguen sin entregar de fechas
 * anteriores (atrasados), para que no se pierdan de vista. Con
 * `porAsignarFuturos`, además los "Por asignar" de fechas posteriores: quien
 * envía pedidos ve siempre todo lo que sigue esperando camión.
 * Solo datos de la operación: los montos no se leen.
 */
export function viajesDelPeriodo(
  periodo: Periodo,
  estatus: EstatusViaje[],
  { porAsignarFuturos = false } = {},
): Promise<ViajePlan[]> {
  const pendientes = estatus.filter((e) => SIN_SALIR.includes(e));
  const extra: SQL[] = [];
  if (periodo.contieneHoy && pendientes.length > 0) {
    extra.push(and(lt(viajes.fecha, periodo.desde), inArray(viajes.estatus, pendientes))!);
  }
  if (periodo.contieneHoy && porAsignarFuturos && estatus.includes("Por asignar")) {
    extra.push(and(gt(viajes.fecha, periodo.hasta), eq(viajes.estatus, "Por asignar"))!);
  }
  const enRango = between(viajes.fecha, periodo.desde, periodo.hasta);
  return db
    .select({
      id: viajes.id,
      pedido: viajes.pedido,
      fecha: viajes.fecha,
      entregaProgramada: viajes.entregaProgramada,
      destino: viajes.destino,
      producto: viajes.producto,
      cliente: viajes.cliente,
      detalle: viajes.detalle,
      planta: viajes.planta,
      estatus: viajes.estatus,
      placa: camiones.placa,
      piloto: pilotos.nombre,
      enRutaEn: viajes.enRutaEn,
      entregadoEn: viajes.entregadoEn,
    })
    .from(viajes)
    .leftJoin(camiones, eq(viajes.camionId, camiones.id))
    .leftJoin(pilotos, eq(viajes.pilotoId, pilotos.id))
    .where(and(inArray(viajes.estatus, estatus), extra.length > 0 ? or(enRango, ...extra) : enRango))
    .orderBy(asc(viajes.fecha), asc(viajes.id))
    .limit(MAX_VIAJES);
}
