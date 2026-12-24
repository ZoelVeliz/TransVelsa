/** Contrato de los cálculos de PostgreSQL; los cierres conservan el desglose. */
export type Liquidacion = {
  cantidadViajes: number;
  pagoViajes: number;
  viaticos: number;
  base: number;
  total: number;
  adelantos: number;
  prestamos: number;
  viajesPagados: number;
  pagadoPorViaje: number;
  liquido: number;
};
export type PilotoRecibo = { id: number; nombre: string; activo: boolean; pagoDiario: boolean };
export type DetalleQuincena = Omit<Liquidacion, "base"> & {
  id: number;
  nombre: string;
  activo: boolean;
  pago_diario: boolean;
  base: number;
  basePeriodo: number;
  viatico_por_viaje: number;
  incluido: boolean;
};
export type SegmentoLiquidacion = {
  desde: string;
  hasta: string;
  cerrado: boolean;
  detalle: DetalleQuincena[];
};
const monetarios = ["pagoViajes", "viaticos", "base", "total", "adelantos", "prestamos", "pagadoPorViaje", "liquido"] as const;
const centavos = (n: number) => Math.round(n * 100);
const sumaDinero = (a: number, b: number) => (centavos(a) + centavos(b)) / 100;

/** Agrega quincenas sin volver a calcular las cerradas con parámetros actuales. */
export function combinarLiquidaciones(segmentos: SegmentoLiquidacion[]) {
  const mapa = new Map<number, { piloto: PilotoRecibo; calculo: Liquidacion }>();
  for (const segmento of segmentos) {
    for (const d of segmento.detalle) {
      if (!d.incluido) continue;
      const calculo: Liquidacion = {
        cantidadViajes: d.cantidadViajes, pagoViajes: d.pagoViajes, viaticos: d.viaticos,
        base: d.basePeriodo, total: d.total, adelantos: d.adelantos, prestamos: d.prestamos,
        viajesPagados: d.viajesPagados, pagadoPorViaje: d.pagadoPorViaje, liquido: d.liquido,
      };
      const fila = mapa.get(d.id);
      if (!fila) {
        mapa.set(d.id, { piloto: { id: d.id, nombre: d.nombre, activo: d.activo, pagoDiario: d.pago_diario }, calculo });
        continue;
      }
      fila.piloto = { id: d.id, nombre: d.nombre, activo: d.activo, pagoDiario: fila.piloto.pagoDiario && d.pago_diario };
      fila.calculo.cantidadViajes += d.cantidadViajes;
      fila.calculo.viajesPagados += d.viajesPagados;
      for (const campo of monetarios) fila.calculo[campo] = sumaDinero(fila.calculo[campo], calculo[campo]);
    }
  }
  return [...mapa.values()].sort((a,b) => a.piloto.nombre.localeCompare(b.piloto.nombre,"es"));
}
