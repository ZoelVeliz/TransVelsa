export const ESTATUS_VIAJE = [
  "Por asignar",
  "Programado",
  "En ruta",
  "Entregado",
  "Cancelado",
] as const;

// Estatus que la oficina puede poner a mano: "Por asignar" solo lo pone la
// pantalla de pedidos, y se sale de él asignando camión y piloto.
export const ESTATUS_ASIGNADO = ESTATUS_VIAJE.filter(
  (e): e is Exclude<(typeof ESTATUS_VIAJE)[number], "Por asignar"> => e !== "Por asignar",
);

/**
 * Pago al chofer de un viaje según su tarifa: el piloto con base (quincenal)
 * y el que cobra diario tienen precios distintos por destino.
 */
export const pagoDeTarifa = (
  tarifa: { pagoChofer: number; pagoDiario: number },
  pagoDiario: boolean,
) => (pagoDiario ? tarifa.pagoDiario : tarifa.pagoChofer);

// Largo máximo del cliente y del detalle de un viaje.
export const LARGO_TEXTO_VIAJE = 120;

export const CATEGORIAS_GASTO = ["Diesel", "Repuestos"] as const;

export const TIPOS_MOVIMIENTO = ["Adelanto", "Prestamo"] as const;

export const TIPOS_MOVIMIENTO_CAJA = ["Ingreso", "Egreso", "Transferencia"] as const;

// Quién pone el dinero de cada gasto (los colores de la leyenda del Excel).
export const RESPONSABLES = [
  { nombre: "Zoel", clase: "bg-red-400", texto: "text-tinta" },
  { nombre: "Darwin", clase: "bg-yellow-300", texto: "text-tinta" },
  { nombre: "Mama", clase: "bg-green-400", texto: "text-tinta" },
  { nombre: "Joelmir", clase: "bg-sky-300", texto: "text-tinta" },
  { nombre: "Caja chica", clase: "bg-blue-900", texto: "text-white" },
  { nombre: "Efectivo", clase: "bg-violet-400", texto: "text-tinta" },
] as const;

export const ESTILO_ESTATUS: Record<(typeof ESTATUS_VIAJE)[number], string> = {
  "Por asignar": "bg-orange-100 text-orange-800 ring-1 ring-orange-200",
  Programado: "bg-blue-100 text-blue-800 ring-1 ring-blue-200",
  "En ruta": "bg-amber-100 text-amber-800 ring-1 ring-amber-200",
  Entregado: "bg-green-100 text-green-800 ring-1 ring-green-200",
  Cancelado: "bg-slate-200 text-slate-500 line-through ring-1 ring-slate-300",
};
