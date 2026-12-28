import ExcelJS from "exceljs";
import type { NextRequest } from "next/server";
import { RESPONSABLES } from "@/lib/constantes";
import {
  agregarLogo,
  aFecha,
  AZUL,
  BLANCO,
  borde,
  colorDeCuenta,
  NEGRO,
  pintar,
  Q,
  relleno,
  respuestaExcel,
  ROJO,
  tabla,
  titulo,
} from "@/lib/excel";
import { gastosDe, obtenerDetalle, obtenerReporte, resolverPeriodo } from "@/lib/reporte";
import { exigirSesion, SinSesion } from "@/lib/sesion";

const ESTATUS_COLOR: Record<string, string> = {
  "Por asignar": "FFFFEDD5",
  Programado: "FFDBEAFE",
  "En ruta": "FFFEF3C7",
  Entregado: "FFBBF7D0",
  Cancelado: "FFE2E8F0",
};

export async function GET(request: NextRequest) {
  try {
    await exigirSesion();
  } catch (e) {
    if (e instanceof SinSesion) return new Response("Sesión vencida", { status: 401 });
    throw e;
  }
  const sp = Object.fromEntries(request.nextUrl.searchParams);
  const { periodo } = await resolverPeriodo(sp);
  const [reporte, detalle] = await Promise.all([
    obtenerReporte(periodo),
    obtenerDetalle(periodo),
  ]);
  const { anio, desde, hasta } = periodo;
  const rango = `Año ${anio} · semanas ${desde} a ${hasta}`;

  const libro = new ExcelJS.Workbook();
  libro.creator = "TransVelsa";
  libro.created = new Date();
  libro.calcProperties.fullCalcOnLoad = true;

  // ---- Resumen ----
  const resumen = libro.addWorksheet("Resumen", {
    views: [{ showGridLines: false }],
  });
  resumen.getColumn(1).width = 34;
  resumen.getColumn(2).width = 14;
  resumen.getColumn(3).width = 18;

  await agregarLogo(libro, resumen, 3.2, 130);

  resumen.getCell("A1").value = "TRANSVELSA";
  resumen.getCell("A1").font = { bold: true, size: 20, color: { argb: NEGRO } };
  resumen.getCell("A2").value = "Reporte de viajes y gastos";
  resumen.getCell("A2").font = { bold: true, size: 12, color: { argb: AZUL } };
  resumen.getCell("A3").value = rango;
  resumen.getCell("A3").font = { color: { argb: "FF475569" } };

  const kpis: [string, number, string?][] = [
    ["Ingresos por fletes entregados", reporte.total.ingresos, Q],
    ["Viajes entregados", reporte.total.viajes, "0"],
    ["Gasto en diésel", reporte.total.diesel, Q],
    ["Gasto en repuestos y otros", reporte.total.repuestos, Q],
    ["Pagos a pilotos por viaje", reporte.total.pilotos, Q],
    ["Total gastos", reporte.total.gastos, Q],
    ["Resultado (ingresos − gastos)", reporte.total.resultado, Q],
    ["Margen", reporte.total.margen / 100, "0%"],
    ["Por entregar (programados / en ruta)", reporte.pendiente.ingresos, Q],
  ];
  kpis.forEach(([etiqueta, valor, formato], i) => {
    const fila = resumen.getRow(6 + i);
    fila.getCell(1).value = etiqueta;
    fila.getCell(2).value = valor;
    fila.getCell(2).numFmt = formato ?? Q;
    fila.getCell(2).alignment = { horizontal: "right" };
    [1, 2].forEach((c) => (fila.getCell(c).border = borde));
    if (etiqueta.startsWith("Resultado")) {
      [1, 2].forEach((c) => {
        fila.getCell(c).fill = relleno(AZUL);
        fila.getCell(c).font = { bold: true, color: { argb: BLANCO } };
      });
    }
  });
  resumen.mergeCells(5, 1, 5, 2);
  resumen.getCell("A5").value = "RESUMEN";
  resumen.getCell("A5").font = { bold: true, color: { argb: BLANCO } };
  resumen.getCell("A5").fill = relleno(ROJO);

  let fila = 6 + kpis.length + 2;
  const seccion = (texto: string) => {
    resumen.mergeCells(fila, 1, fila, 3);
    const c = resumen.getCell(fila, 1);
    c.value = texto;
    c.font = { bold: true, color: { argb: BLANCO } };
    c.fill = relleno(ROJO);
    fila++;
  };

  seccion("RESULTADO POR CAMIÓN");
  fila = tabla(
    resumen,
    fila,
    [
      { titulo: "Placa", ancho: 34 },
      { titulo: "Viajes", ancho: 14, formato: "0", alinear: "right" },
      { titulo: "Ingresos", ancho: 18, formato: Q, alinear: "right" },
      { titulo: "Gastos", ancho: 18, formato: Q, alinear: "right" },
      { titulo: "Resultado", ancho: 18, formato: Q, alinear: "right" },
    ],
    // "General" = gastos sin camión asignado.
    reporte.porCamion.map((c) => [c.general ? "General (sin camión)" : c.etiqueta, c.viajes, c.valor, c.gastos, c.resultado]),
    { etiqueta: "Total", columnas: [2, 3, 4, 5] },
  ) + 2;

  seccion("INGRESOS POR DESTINO");
  fila = tabla(
    resumen,
    fila,
    [
      { titulo: "Destino / Producto", ancho: 34 },
      { titulo: "Viajes", ancho: 14, formato: "0", alinear: "right" },
      { titulo: "Ingresos", ancho: 18, formato: Q, alinear: "right" },
    ],
    reporte.porDestino.map((d) => [`${d.destino} / ${d.producto}`, d.viajes, d.valor]),
    { etiqueta: "Total", columnas: [2, 3] },
  ) + 2;

  seccion("VIAJES POR PILOTO");
  fila = tabla(
    resumen,
    fila,
    [
      { titulo: "Piloto", ancho: 34 },
      { titulo: "Viajes", ancho: 14, formato: "0", alinear: "right" },
      { titulo: "Ingresos", ancho: 18, formato: Q, alinear: "right" },
    ],
    reporte.porPiloto.map((p) => [p.etiqueta, p.viajes, p.valor]),
    { etiqueta: "Total", columnas: [2, 3] },
  ) + 2;

  seccion("GASTOS POR QUIÉN PAGÓ");
  tabla(
    resumen,
    fila,
    [
      { titulo: "Pagado por", ancho: 34 },
      { titulo: "", ancho: 14 },
      { titulo: "Monto", ancho: 18, formato: Q, alinear: "right" },
    ],
    RESPONSABLES.map((r) => [
      r.nombre,
      "",
      reporte.porResponsable.find((p) => p.etiqueta === r.nombre)?.valor ?? 0,
    ]),
    { etiqueta: "Total", columnas: [3] },
  );
  // Las tablas del resumen no llevan autofiltro (solo cabe uno por hoja).
  resumen.autoFilter = undefined as unknown as ExcelJS.AutoFilter;

  // ---- Por semana ----
  const semanal = libro.addWorksheet("Por semana", {
    views: [{ state: "frozen", ySplit: 3 }],
  });
  titulo(semanal, "INGRESOS VS GASTOS POR SEMANA", rango, 7);
  const finSemanal = tabla(
    semanal,
    3,
    [
      { titulo: "Semana", ancho: 12, formato: "0", alinear: "center" },
      { titulo: "Viajes", ancho: 10, formato: "0", alinear: "right" },
      { titulo: "Ingresos", ancho: 16, formato: Q, alinear: "right" },
      { titulo: "Diésel", ancho: 16, formato: Q, alinear: "right" },
      { titulo: "Repuestos", ancho: 16, formato: Q, alinear: "right" },
      { titulo: "Pagos pilotos", ancho: 16, formato: Q, alinear: "right" },
      { titulo: "Resultado", ancho: 16, formato: Q, alinear: "right" },
    ],
    reporte.semanas.map((s) => [
      s.semana,
      s.viajes,
      s.ingresos,
      s.diesel,
      s.repuestos,
      s.pilotos,
      s.ingresos - gastosDe(s),
    ]),
    { etiqueta: "Total", columnas: [2, 3, 4, 5, 6, 7] },
  );
  if (reporte.semanas.length > 0) semanal.getCell(finSemanal, 1).alignment = { horizontal: "left" };

  // ---- Viajes (mismo orden de columnas que el Excel original) ----
  const hojaViajes = libro.addWorksheet("Viajes", {
    views: [{ state: "frozen", ySplit: 3 }],
  });
  titulo(hojaViajes, "PLANIFICACIÓN Y PROGRAMACIÓN DE VIAJES", rango, 14);
  tabla(
    hojaViajes,
    3,
    [
      { titulo: "Pedido", ancho: 13, alinear: "center" },
      { titulo: "Año", ancho: 8, formato: "0", alinear: "center" },
      { titulo: "Semana", ancho: 9, formato: "0", alinear: "center" },
      { titulo: "Fecha", ancho: 12, formato: "dd/mm/yyyy", alinear: "center" },
      { titulo: "Placa", ancho: 10, alinear: "center" },
      { titulo: "Piloto", ancho: 16, alinear: "center" },
      { titulo: "Planta", ancho: 8, alinear: "center" },
      { titulo: "Destino / Producto", ancho: 36, alinear: "center" },
      { titulo: "Estatus", ancho: 13, alinear: "center" },
      { titulo: "Tarifa Flete", ancho: 15, formato: Q, alinear: "right" },
      { titulo: "Pago chofer", ancho: 14, formato: Q, alinear: "right" },
      // La liquidación paga cada viaje por este día (o por "Fecha" si está vacío).
      { titulo: "Fecha entrega", ancho: 13, formato: "dd/mm/yyyy", alinear: "center" },
      // Al final para no mover las columnas del Excel original.
      { titulo: "Cliente", ancho: 30 },
      { titulo: "Detalle", ancho: 26 },
    ],
    detalle.viajes.map((v) => [
      v.pedido,
      v.anio,
      v.semana,
      aFecha(v.fecha),
      v.placa ?? "",
      v.piloto ?? "",
      v.planta,
      `${v.destino} / ${v.producto}`,
      v.estatus,
      v.tarifaFlete,
      v.pagoChofer,
      v.fechaEntrega ? aFecha(v.fechaEntrega) : "",
      v.cliente ?? "",
      v.detalle ?? "",
    ]),
    { etiqueta: "Total", columnas: [10, 11] },
  );
  detalle.viajes.forEach((v, i) => {
    hojaViajes.getCell(4 + i, 9).fill = relleno(ESTATUS_COLOR[v.estatus] ?? BLANCO);
  });

  // ---- Diésel, Repuestos y Pagos a pilotos ----
  const HOJAS_GASTO = [
    { categoria: "Diesel", hoja: "Diésel", titulo: "DIÉSEL" },
    { categoria: "Repuestos", hoja: "Repuestos", titulo: "REPUESTOS" },
    { categoria: "Pago piloto", hoja: "Pagos pilotos", titulo: "PAGOS A PILOTOS POR VIAJE" },
  ] as const;
  for (const { categoria, hoja: nombreHoja, titulo: tituloHoja } of HOJAS_GASTO) {
    const lista = detalle.gastos.filter((g) => g.categoria === categoria);
    const hoja = libro.addWorksheet(nombreHoja, {
      views: [{ state: "frozen", ySplit: 3 }],
    });
    titulo(hoja, tituloHoja, rango, 7);
    tabla(
      hoja,
      3,
      [
        { titulo: "Año", ancho: 8, formato: "0", alinear: "center" },
        { titulo: "Semana", ancho: 9, formato: "0", alinear: "center" },
        { titulo: "Fecha", ancho: 12, formato: "dd/mm/yyyy", alinear: "center" },
        { titulo: "Descripción", ancho: 34 },
        { titulo: "Costo", ancho: 15, formato: Q, alinear: "right" },
        { titulo: "Pagado por", ancho: 13, alinear: "center" },
        { titulo: "Camión", ancho: 13, alinear: "center" },
      ],
      lista.map((g) => [g.anio, g.semana, aFecha(g.fecha), g.descripcion, g.monto, g.pagadoPor, g.placa ?? "General"]),
      { etiqueta: "Total", columnas: [5] },
    );
    // Como en el Excel original: el año se pinta con el color de quien pagó.
    lista.forEach((g, i) => {
      for (const col of [1, 6]) pintar(hoja.getCell(4 + i, col), colorDeCuenta(g.pagadoPor));
    });
  }

  // ---- Liquidación de pilotos ----
  const hojaPilotos = libro.addWorksheet("Pilotos", {
    views: [{ state: "frozen", ySplit: 3 }],
  });
  titulo(hojaPilotos, "LIQUIDACIÓN DE PILOTOS", `${rango} · base por quincena completa · ${detalle.segmentos.every(s => s.cerrado) ? "cerrado" : "provisional"}`, 10);
  tabla(
    hojaPilotos,
    3,
    [
      { titulo: "Piloto", ancho: 18 },
      { titulo: "Viajes", ancho: 9, formato: "0", alinear: "right" },
      { titulo: "Pago viajes", ancho: 14, formato: Q, alinear: "right" },
      { titulo: "Viáticos", ancho: 14, formato: Q, alinear: "right" },
      { titulo: "Base", ancho: 14, formato: Q, alinear: "right" },
      { titulo: "Total", ancho: 14, formato: Q, alinear: "right" },
      { titulo: "Adelanto viático", ancho: 16, formato: Q, alinear: "right" },
      { titulo: "Desc. préstamo", ancho: 15, formato: Q, alinear: "right" },
      // Viajes que ya se pagaron el día (botón Pagar): se descuentan.
      { titulo: "Pagado por viaje", ancho: 16, formato: Q, alinear: "right" },
      { titulo: "Total líquido", ancho: 15, formato: Q, alinear: "right" },
    ],
    detalle.liquidaciones.map((l) => [
      l.piloto,
      l.cantidadViajes,
      l.pagoViajes,
      l.viaticos,
      l.base,
      l.total,
      l.adelantos,
      l.prestamos,
      l.pagadoPorViaje,
      l.liquido,
    ]),
    { etiqueta: "Total", columnas: [2, 3, 4, 5, 6, 7, 8, 9, 10] },
  );
  detalle.liquidaciones.forEach((_, i) => {
    const celda = hojaPilotos.getCell(4 + i, 10);
    celda.font = { bold: true, color: { argb: AZUL } };
  });

  return respuestaExcel(libro, `Reporte-TransVelsa-${anio}-S${desde}-S${hasta}.xlsx`);
}
