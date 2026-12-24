import { and, eq, isNotNull, isNull, sql } from "drizzle-orm";
import { gastos, movimientosCaja, movimientosPiloto, tarifas, viajes } from "./db/schema";
import type { Asiento } from "./cuentas";

export type PagoOriginal = Pick<typeof gastos.$inferSelect, "id" | "fecha" | "monto" | "pagadoPor">;
export type GastoOriginal = Pick<typeof gastos.$inferSelect, "id" | "fecha" | "anio" | "semana" | "monto" | "pagadoPor" | "categoria" | "descripcion" | "camionId">;
export type MovimientoOriginal = Pick<typeof movimientosPiloto.$inferSelect, "id" | "pilotoId" | "tipo" | "fecha" | "monto" | "descripcion">;
export type CajaOriginal = Pick<typeof movimientosCaja.$inferSelect, "id" | "fecha" | "cuenta" | "tipo" | "monto" | "cuentaDestino" | "descripcion">;
export type TarifaOriginal = typeof tarifas.$inferSelect;

// Comparar con lo mostrado al usuario evita sobrescribir una corrección ajena
// y permite detectar una fila eliminada sin crear un registro nuevo.
export function condicionPago(o: PagoOriginal) {
  return and(eq(gastos.id, o.id), eq(gastos.categoria, "Pago piloto"), isNotNull(gastos.viajeId),
    eq(gastos.fecha, o.fecha), eq(gastos.monto, o.monto), eq(gastos.pagadoPor, o.pagadoPor));
}

export function condicionGasto(o: GastoOriginal) {
  return and(eq(gastos.id, o.id), isNull(gastos.viajeId), eq(gastos.categoria, o.categoria),
    eq(gastos.fecha, o.fecha), eq(gastos.anio, o.anio), eq(gastos.semana, o.semana),
    eq(gastos.monto, o.monto), eq(gastos.pagadoPor, o.pagadoPor), eq(gastos.descripcion, o.descripcion),
    o.camionId === null ? isNull(gastos.camionId) : eq(gastos.camionId, o.camionId));
}

export function condicionMovimiento(o: MovimientoOriginal) {
  return and(eq(movimientosPiloto.id, o.id), eq(movimientosPiloto.pilotoId, o.pilotoId),
    eq(movimientosPiloto.tipo, o.tipo), eq(movimientosPiloto.fecha, o.fecha), eq(movimientosPiloto.monto, o.monto),
    o.descripcion === null ? isNull(movimientosPiloto.descripcion) : eq(movimientosPiloto.descripcion, o.descripcion));
}

export function condicionCaja(o: CajaOriginal) {
  return and(eq(movimientosCaja.id, o.id), eq(movimientosCaja.fecha, o.fecha),
    eq(movimientosCaja.cuenta, o.cuenta), eq(movimientosCaja.tipo, o.tipo),
    eq(movimientosCaja.monto, o.monto), eq(movimientosCaja.descripcion, o.descripcion),
    o.cuentaDestino === null ? isNull(movimientosCaja.cuentaDestino) : eq(movimientosCaja.cuentaDestino, o.cuentaDestino));
}

export function condicionTarifa(o: TarifaOriginal, renombra: boolean) {
  return and(eq(tarifas.id, o.id), eq(tarifas.destino, o.destino), eq(tarifas.producto, o.producto),
    eq(tarifas.monto, o.monto), eq(tarifas.pagoChofer, o.pagoChofer), eq(tarifas.pagoDiario, o.pagoDiario),
    renombra ? sql`NOT EXISTS (SELECT 1 FROM ${viajes} WHERE ${viajes.destino} = ${o.destino}
      AND ${viajes.producto} = ${o.producto} AND ${viajes.estatus} IN ('Por asignar', 'Programado', 'En ruta'))` : undefined);
}

// Ambas caras de una transferencia apuntan al mismo registro canónico.
export function cajaDeAsiento(a: Asiento): CajaOriginal | null {
  if (a.movimientoId === null || a.tipo === "Gasto") return null;
  const entradaTransferencia = a.tipo === "Transferencia" && a.monto > 0;
  return {
    id: a.movimientoId, fecha: a.fecha, tipo: a.tipo, descripcion: a.descripcion, monto: Math.abs(a.monto),
    cuenta: entradaTransferencia ? a.otra ?? "" : a.cuenta,
    cuentaDestino: a.tipo === "Transferencia" ? (entradaTransferencia ? a.cuenta : a.otra) : null,
  };
}
