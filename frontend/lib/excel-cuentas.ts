import ExcelJS from "exceljs";
import { and, asc, eq, gte, lte, type SQL } from "drizzle-orm";
import { camiones, db, gastos, viajes } from "./db";
import { CUENTAS, libroDelPeriodo, type Asiento } from "./cuentas";
import { paramFecha, paramNumero, type Params } from "./filtros";
import { cantidad, fechasDeSemanas, formatoFecha } from "./formato";
import {
  aFecha,
  agregarLogo,
  AZUL,
  BLANCO,
  borde,
  colorDeCuenta,
  NEGRO,
  OSCUROS,
  paraImprimir,
  pintar,
  Q,
  relleno,
  tabla,
  TENUE,
  titulo,
} from "./excel";

export type PeriodoCuentas = { fechaDesde?: string; fechaHasta?: string };

const CAJA = "Caja chica";
const VERDE = "FF15803D";
const ROJO_TEXTO = "FFB91C1C";

const CATEGORIAS = [
  { categoria: "Diesel", nombre: "Diésel", color: "FFFEF3C7" },
  { categoria: "Repuestos", nombre: "Repuestos y otros", color: "FFE2E8F0" },
  { categoria: "Pago piloto", nombre: "Pagos a pilotos", color: "FFDBEAFE" },
] as const;
const nombreCategoria = (c: string) => CATEGORIAS.find((x) => x.categoria === c)?.nombre ?? c;
const colorCategoria = (c: string) => CATEGORIAS.find((x) => x.categoria === c)?.color ?? BLANCO;

const COLOR_TIPO: Record<Asiento["tipo"], string> = {
  Ingreso: "FFDCFCE7",
  Egreso: "FFFEE2E2",
  Transferencia: "FFDBEAFE",
  Gasto: "FFFEF3C7",
};

/**
 * Periodo del reporte a partir de la URL. Caja y cuentas manda fechas; Gastos
 * también puede mandar año y semana, que se pasan a fechas (lunes a domingo).
 */
export function periodoDeParams(sp: Params): PeriodoCuentas {
  let desde = paramFecha(sp, "fechaDesde");
  let hasta = paramFecha(sp, "fechaHasta");
  if (desde && hasta && desde > hasta) [desde, hasta] = [hasta, desde];
  const anio = paramNumero(sp, "anio");
  if (anio) {
    const semana = paramNumero(sp, "semana");
    const r = fechasDeSemanas(anio, semana ?? 1, semana ?? 53);
    desde = desde && desde > r.desde ? desde : r.desde;
    hasta = hasta && hasta < r.hasta ? hasta : r.hasta;
  }
  return { fechaDesde: desde, fechaHasta: hasta };
}

export function textoPeriodo({ fechaDesde, fechaHasta }: PeriodoCuentas) {
  if (fechaDesde && fechaHasta) return `Del ${formatoFecha(fechaDesde)} al ${formatoFecha(fechaHasta)}`;
  if (fechaDesde) return `Desde el ${formatoFecha(fechaDesde)}`;
  if (fechaHasta) return `Hasta el ${formatoFecha(fechaHasta)}`;
  return "Todo el historial";
}

const centavos = (n: number) => Math.round(n * 100) / 100;
const sumar = <T>(lista: T[], valor: (x: T) => number) => centavos(lista.reduce((s, x) => s + valor(x), 0));

// Transferencias: "→ Darwin" si salió hacia Darwin, "← Zoel" si llegó de Zoel.
const deHacia = (a: Asiento) => (a.otra ? `${a.monto < 0 ? "→" : "←"} ${a.otra}` : null);
const entradaSalida = (a: Asiento) =>
  a.monto > 0 ? [a.monto, null] : [null, Math.abs(a.monto)];

// Barra de datos de Excel (relleno azul, sin degradado) sobre un rango. Con
// `tope` la barra llena es ese valor (1 = 100%); sin él, el mayor del rango.
function barras(hoja: ExcelJS.Worksheet, ref: string, tope?: number) {
  hoja.addConditionalFormatting({
    ref,
    rules: [
      {
        type: "dataBar",
        priority: 1,
        gradient: false,
        cfvo: [{ type: "num", value: 0 }, tope === undefined ? { type: "max" } : { type: "num", value: tope }],
        color: { argb: "FF93C5FD" },
      } as ExcelJS.DataBarRuleType,
    ],
  });
}

// Título de sección del Resumen: texto con una línea azul debajo.
function seccion(hoja: ExcelJS.Worksheet, fila: number, texto: string, desde = 1, hasta = 8) {
  for (let c = desde; c <= hasta; c++)
    hoja.getCell(fila, c).border = { bottom: { style: "medium", color: { argb: AZUL } } };
  const celda = hoja.getCell(fila, desde);
  celda.value = texto;
  celda.font = { bold: true, size: 12, color: { argb: NEGRO } };
  hoja.getRow(fila).height = 22;
}

function nota(hoja: ExcelJS.Worksheet, fila: number, texto: string, columnas = 8) {
  hoja.mergeCells(fila, 1, fila, columnas);
  const celda = hoja.getCell(fila, 1);
  celda.value = texto;
  celda.font = { italic: true, size: 9, color: { argb: TENUE } };
  celda.alignment = { wrapText: true, vertical: "top" };
  hoja.getRow(fila).height = 26;
}

// Tarjeta de cifra (3 filas x 2 columnas): etiqueta, monto grande y detalle.
function tarjeta(
  hoja: ExcelJS.Worksheet,
  fila: number,
  col: number,
  t: { etiqueta: string; valor: number; detalle: string; fondo: string; acento: string },
) {
  const oscuro = OSCUROS.has(t.fondo);
  const linea = { style: "thin" as const, color: { argb: "FFCBD5E1" } };
  for (let r = fila; r <= fila + 2; r++)
    for (let c = col; c <= col + 1; c++) {
      const celda = hoja.getCell(r, c);
      celda.fill = relleno(t.fondo);
      celda.border = {
        ...(r === fila && { top: { style: "thick", color: { argb: t.acento } } }),
        ...(r === fila + 2 && { bottom: linea }),
        ...(c === col && { left: linea }),
        ...(c === col + 1 && { right: linea }),
      };
    }
  for (let r = fila; r <= fila + 2; r++) hoja.mergeCells(r, col, r, col + 1);
  const [etiqueta, valor, detalle] = [0, 1, 2].map((i) => hoja.getCell(fila + i, col));
  etiqueta.value = t.etiqueta;
  etiqueta.font = { bold: true, size: 9, color: { argb: oscuro ? "FFBFDBFE" : TENUE } };
  etiqueta.alignment = { vertical: "bottom", indent: 1 };
  valor.value = t.valor;
  valor.numFmt = Q;
  valor.font = { bold: true, size: 18, color: { argb: oscuro ? BLANCO : NEGRO } };
  valor.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
  detalle.value = t.detalle;
  detalle.font = { size: 9, color: { argb: oscuro ? "FFCBD5E1" : TENUE } };
  detalle.alignment = { vertical: "top", indent: 1 };
}

// Reparto de un monto (por categoría, por persona...): cuántos, cuánto, % y barra.
function reparto(
  hoja: ExcelJS.Worksheet,
  fila: number,
  colInicio: number,
  encabezado: string,
  filas: { etiqueta: string; n: number; monto: number; color: string }[],
) {
  const total = sumar(filas, (f) => f.monto);
  const filaTotal = fila + filas.length + 1;
  const letra = (n: number) => hoja.getColumn(colInicio + n - 1).letter;
  const colMonto = letra(3);
  const fin = tabla(
    hoja,
    fila,
    [
      { titulo: encabezado, ancho: 15 },
      { titulo: "Registros", ancho: 15, formato: "0", alinear: "right" },
      { titulo: "Monto", ancho: 15, formato: Q, alinear: "right" },
      { titulo: "% del total", ancho: 15, formato: "0.0%", alinear: "right" },
    ],
    filas.map((f, i) => [
      f.etiqueta,
      f.n,
      f.monto,
      {
        formula: `IF(${colMonto}${filaTotal}=0,0,${colMonto}${fila + 1 + i}/${colMonto}${filaTotal})`,
        result: total ? f.monto / total : 0,
      },
    ]),
    { etiqueta: "Total", columnas: [2, 3] },
    colInicio,
  );
  hoja.getCell(filaTotal, colInicio + 3).value = total ? 1 : 0;
  filas.forEach((f, i) => pintar(hoja.getCell(fila + 1 + i, colInicio), f.color));
  if (filas.length) barras(hoja, `${letra(4)}${fila + 1}:${letra(4)}${fila + filas.length}`, 1);
  return fin;
}

/** Arma el Excel de gastos y cuentas de un periodo. */
export async function libroGastosYCuentas(periodo: PeriodoCuentas, hoy: string) {
  const { fechaDesde, fechaHasta } = periodo;
  const condiciones: SQL[] = [];
  if (fechaDesde) condiciones.push(gte(gastos.fecha, fechaDesde));
  if (fechaHasta) condiciones.push(lte(gastos.fecha, fechaHasta));

  const [listaGastos, { asientos, inicial }] = await Promise.all([
    db
      .select({
        fecha: gastos.fecha,
        anio: gastos.anio,
        semana: gastos.semana,
        categoria: gastos.categoria,
        descripcion: gastos.descripcion,
        monto: gastos.monto,
        pagadoPor: gastos.pagadoPor,
        placa: camiones.placa,
        pedido: viajes.pedido,
      })
      .from(gastos)
      .leftJoin(camiones, eq(gastos.camionId, camiones.id))
      .leftJoin(viajes, eq(gastos.viajeId, viajes.id))
      .where(and(...condiciones))
      .orderBy(asc(gastos.fecha), asc(gastos.id)),
    libroDelPeriodo(periodo),
  ]);

  // Cada cuenta: saldo inicial, lo que movió en el periodo y saldo final.
  // Caja chica primero, como en la página.
  const cuentas = [...CUENTAS]
    .sort((a, b) => Number(b === CAJA) - Number(a === CAJA))
    .map((cuenta) => {
      const suyos = asientos.filter((a) => a.cuenta === cuenta);
      const de = (f: (a: Asiento) => boolean) => sumar(suyos.filter(f), (a) => Math.abs(a.monto));
      const c = {
        cuenta,
        asientos: suyos,
        inicial: centavos(inicial[cuenta] ?? 0),
        ingresos: de((a) => a.tipo === "Ingreso"),
        recibido: de((a) => a.tipo === "Transferencia" && a.monto > 0),
        enviado: de((a) => a.tipo === "Transferencia" && a.monto < 0),
        egresos: de((a) => a.tipo === "Egreso"),
        gastos: de((a) => a.tipo === "Gasto"),
      };
      return {
        ...c,
        final: centavos(c.inicial + c.ingresos + c.recibido - c.enviado - c.egresos - c.gastos),
      };
    });

  const rango = textoPeriodo(periodo);
  const subtitulo = `${rango} · generado el ${formatoFecha(hoy)}`;
  const libro = new ExcelJS.Workbook();
  libro.creator = "TransVelsa";
  libro.created = new Date();
  libro.calcProperties.fullCalcOnLoad = true;

  // ———— Resumen ————
  const resumen = libro.addWorksheet("Resumen", {
    views: [{ showGridLines: false }],
    properties: { tabColor: { argb: AZUL } },
  });
  [24, 15, 15, 15, 15, 15, 15, 15].forEach((w, i) => (resumen.getColumn(i + 1).width = w));
  resumen.getCell("A1").value = "TRANSVELSA";
  resumen.getCell("A1").font = { bold: true, size: 20, color: { argb: NEGRO } };
  resumen.getRow(1).height = 30;
  resumen.getCell("A2").value = "Reporte de gastos y cuentas";
  resumen.getCell("A2").font = { bold: true, size: 12, color: { argb: AZUL } };
  resumen.getCell("A3").value = subtitulo;
  resumen.getCell("A3").font = { color: { argb: TENUE } };
  await agregarLogo(libro, resumen, 7.25, 66);

  const ingresos = asientos.filter((a) => a.tipo === "Ingreso");
  const egresos = asientos.filter((a) => a.tipo === "Egreso");
  const totalGastos = sumar(listaGastos, (g) => g.monto);
  [
    {
      etiqueta: "TOTAL EN CUENTAS",
      valor: sumar(cuentas, (c) => c.final),
      detalle: `Saldo al cierre de las ${cuentas.length} cuentas`,
      fondo: NEGRO,
      acento: AZUL,
    },
    {
      etiqueta: "ENTRÓ (INGRESOS)",
      valor: sumar(ingresos, (a) => a.monto),
      detalle: cantidad(ingresos.length, "ingreso", "ingresos"),
      fondo: "FFF0FDF4",
      acento: "FF16A34A",
    },
    {
      etiqueta: "SALIÓ (EGRESOS)",
      valor: sumar(egresos, (a) => Math.abs(a.monto)),
      detalle: cantidad(egresos.length, "egreso", "egresos"),
      fondo: "FFFEF2F2",
      acento: "FFDC2626",
    },
    {
      etiqueta: "GASTOS",
      valor: totalGastos,
      detalle: `${cantidad(listaGastos.length, "gasto", "gastos")} · diésel, repuestos y pilotos`,
      fondo: "FFFFFBEB",
      acento: "FFD97706",
    },
  ].forEach((t, i) => tarjeta(resumen, 5, 1 + i * 2, t));
  resumen.getRow(5).height = 20;
  resumen.getRow(6).height = 32;
  resumen.getRow(7).height = 18;

  // Saldos por cuenta.
  let fila = 9;
  seccion(resumen, fila, "Saldos por cuenta");
  fila += 1;
  const inicioSaldos = fila;
  fila = tabla(
    resumen,
    fila,
    [
      { titulo: "Cuenta", ancho: 24 },
      { titulo: "Saldo inicial", ancho: 15, formato: Q, alinear: "right" },
      { titulo: "Ingresos", ancho: 15, formato: Q, alinear: "right" },
      { titulo: "Recibió", ancho: 15, formato: Q, alinear: "right" },
      { titulo: "Envió", ancho: 15, formato: Q, alinear: "right" },
      { titulo: "Egresos", ancho: 15, formato: Q, alinear: "right" },
      { titulo: "Gastos", ancho: 15, formato: Q, alinear: "right" },
      { titulo: "Saldo final", ancho: 15, formato: Q, alinear: "right" },
    ],
    cuentas.map((c, i) => {
      const r = inicioSaldos + 1 + i;
      return [
        c.cuenta,
        c.inicial,
        c.ingresos,
        c.recibido,
        c.enviado,
        c.egresos,
        c.gastos,
        { formula: `B${r}+C${r}+D${r}-E${r}-F${r}-G${r}`, result: c.final },
      ];
    }),
    { etiqueta: "Total", columnas: [2, 3, 4, 5, 6, 7, 8] },
  );
  cuentas.forEach((c, i) => {
    pintar(resumen.getCell(inicioSaldos + 1 + i, 1), colorDeCuenta(c.cuenta));
    resumen.getCell(inicioSaldos + 1 + i, 8).font = { bold: true };
  });
  nota(
    resumen,
    fila + 1,
    "Recibió y Envió son transferencias entre cuentas: mueven el dinero pero no cambian el total. " +
      "Saldo final = saldo inicial + ingresos + recibió − envió − egresos − gastos.",
  );
  fila += 3;

  // Gastos por categoría y por quién pagó, lado a lado.
  seccion(resumen, fila, "Gastos por categoría", 1, 4);
  seccion(resumen, fila, "Gastos por quién pagó", 5, 8);
  fila += 1;
  const finCategorias = reparto(
    resumen,
    fila,
    1,
    "Categoría",
    CATEGORIAS.map((c) => {
      const suyos = listaGastos.filter((g) => g.categoria === c.categoria);
      return { etiqueta: c.nombre, n: suyos.length, monto: sumar(suyos, (g) => g.monto), color: c.color };
    }),
  );
  const finPersonas = reparto(
    resumen,
    fila,
    5,
    "Pagado por",
    cuentas.map((c) => {
      const suyos = listaGastos.filter((g) => g.pagadoPor === c.cuenta);
      return {
        etiqueta: c.cuenta,
        n: suyos.length,
        monto: sumar(suyos, (g) => g.monto),
        color: colorDeCuenta(c.cuenta),
      };
    }),
  );
  fila = Math.max(finCategorias, finPersonas) + 2;

  // Gastos por camión (los que no son de un camión van en "General").
  seccion(resumen, fila, "Gastos por camión");
  fila += 1;
  const placas = [...new Set(listaGastos.map((g) => g.placa))].sort((a, b) =>
    a === null ? 1 : b === null ? -1 : a.localeCompare(b),
  );
  const porCamion = placas
    .map((placa) => {
      const suyos = listaGastos.filter((g) => g.placa === placa);
      const de = (c: string) => sumar(suyos.filter((g) => g.categoria === c), (g) => g.monto);
      return {
        placa: placa ?? "General (sin camión)",
        n: suyos.length,
        diesel: de("Diesel"),
        repuestos: de("Repuestos"),
        pilotos: de("Pago piloto"),
        total: sumar(suyos, (g) => g.monto),
      };
    })
    .sort((a, b) => Number(a.placa.startsWith("General")) - Number(b.placa.startsWith("General")) || b.total - a.total);
  const inicioCamion = fila;
  const filaTotalCamion = fila + porCamion.length + 1;
  fila = tabla(
    resumen,
    fila,
    [
      { titulo: "Camión", ancho: 24 },
      { titulo: "Registros", ancho: 15, formato: "0", alinear: "right" },
      { titulo: "Diésel", ancho: 15, formato: Q, alinear: "right" },
      { titulo: "Repuestos", ancho: 15, formato: Q, alinear: "right" },
      { titulo: "Pagos pilotos", ancho: 15, formato: Q, alinear: "right" },
      { titulo: "% del total", ancho: 15, formato: "0.0%", alinear: "right" },
      { titulo: "Total", ancho: 15, formato: Q, alinear: "right" },
    ],
    porCamion.map((c, i) => {
      const r = inicioCamion + 1 + i;
      return [
        c.placa,
        c.n,
        c.diesel,
        c.repuestos,
        c.pilotos,
        {
          formula: `IF(G${filaTotalCamion}=0,0,G${r}/G${filaTotalCamion})`,
          result: totalGastos ? c.total / totalGastos : 0,
        },
        { formula: `SUM(C${r}:E${r})`, result: c.total },
      ];
    }),
    { etiqueta: "Total", columnas: [2, 3, 4, 5, 7] },
  );
  if (porCamion.length) {
    resumen.getCell(filaTotalCamion, 6).value = totalGastos ? 1 : 0;
    barras(resumen, `F${inicioCamion + 1}:F${inicioCamion + porCamion.length}`, 1);
  } else {
    nota(resumen, fila + 1, "Sin gastos en este periodo.");
    fila += 1;
  }
  fila += 2;

  // Gastos por semana (semana ISO, de lunes a domingo).
  seccion(resumen, fila, "Gastos por semana");
  fila += 1;
  const semanas = [...new Set(listaGastos.map((g) => `${g.anio}-${g.semana}`))].map((clave) => {
    const [anio, semana] = clave.split("-").map(Number);
    const suyos = listaGastos.filter((g) => g.anio === anio && g.semana === semana);
    const de = (c: string) => sumar(suyos.filter((g) => g.categoria === c), (g) => g.monto);
    const { desde, hasta } = fechasDeSemanas(anio, semana, semana);
    return { anio, semana, desde, hasta, n: suyos.length, diesel: de("Diesel"), repuestos: de("Repuestos"), pilotos: de("Pago piloto") };
  });
  semanas.sort((a, b) => a.anio - b.anio || a.semana - b.semana);
  const inicioSemanas = fila;
  fila = tabla(
    resumen,
    fila,
    [
      { titulo: "Semana", ancho: 24 },
      { titulo: "Registros", ancho: 15, formato: "0", alinear: "right" },
      { titulo: "Del", ancho: 15, formato: "dd/mm/yyyy", alinear: "center" },
      { titulo: "Al", ancho: 15, formato: "dd/mm/yyyy", alinear: "center" },
      { titulo: "Diésel", ancho: 15, formato: Q, alinear: "right" },
      { titulo: "Repuestos", ancho: 15, formato: Q, alinear: "right" },
      { titulo: "Pagos pilotos", ancho: 15, formato: Q, alinear: "right" },
      { titulo: "Total", ancho: 15, formato: Q, alinear: "right" },
    ],
    semanas.map((s, i) => {
      const r = inicioSemanas + 1 + i;
      return [
        `Semana ${s.semana} · ${s.anio}`,
        s.n,
        aFecha(s.desde),
        aFecha(s.hasta),
        s.diesel,
        s.repuestos,
        s.pilotos,
        { formula: `SUM(E${r}:G${r})`, result: centavos(s.diesel + s.repuestos + s.pilotos) },
      ];
    }),
    { etiqueta: "Total", columnas: [2, 5, 6, 7, 8] },
  );
  if (semanas.length) barras(resumen, `H${inicioSemanas + 1}:H${inicioSemanas + semanas.length}`);
  else nota(resumen, fila + 1, "Sin gastos en este periodo.");
  // Las tablas del resumen no llevan autofiltro (solo cabe uno por hoja).
  resumen.autoFilter = undefined as unknown as ExcelJS.AutoFilter;
  paraImprimir(resumen, `Gastos y cuentas · ${rango}`, false);

  // ———— Gastos ————
  const hojaGastos = libro.addWorksheet("Gastos", {
    views: [{ state: "frozen", ySplit: 3 }],
    properties: { tabColor: { argb: "FFD97706" } },
  });
  titulo(hojaGastos, "GASTOS", subtitulo, 8);
  tabla(
    hojaGastos,
    3,
    [
      { titulo: "Fecha", ancho: 12, formato: "dd/mm/yyyy", alinear: "center" },
      { titulo: "Semana", ancho: 9, formato: "0", alinear: "center" },
      { titulo: "Categoría", ancho: 18, alinear: "center" },
      { titulo: "Descripción", ancho: 40 },
      { titulo: "Camión", ancho: 18, alinear: "center" },
      { titulo: "Pedido", ancho: 13, alinear: "center" },
      { titulo: "Pagado por", ancho: 13, alinear: "center" },
      { titulo: "Monto", ancho: 15, formato: Q, alinear: "right" },
    ],
    listaGastos.map((g) => [
      aFecha(g.fecha),
      g.semana,
      nombreCategoria(g.categoria),
      g.descripcion,
      g.placa ?? "General",
      g.pedido ?? null,
      g.pagadoPor,
      g.monto,
    ]),
    { etiqueta: "Total", columnas: [8] },
  );
  listaGastos.forEach((g, i) => {
    hojaGastos.getCell(4 + i, 3).fill = relleno(colorCategoria(g.categoria));
    pintar(hojaGastos.getCell(4 + i, 7), colorDeCuenta(g.pagadoPor));
  });
  if (!listaGastos.length) nota(hojaGastos, 4, "Sin gastos en este periodo.");
  paraImprimir(hojaGastos, `Gastos · ${rango}`);

  // ———— Movimientos (todas las cuentas juntas, en orden de fecha) ————
  const hojaMov = libro.addWorksheet("Movimientos", {
    views: [{ state: "frozen", ySplit: 3 }],
    properties: { tabColor: { argb: NEGRO } },
  });
  titulo(hojaMov, "MOVIMIENTOS DE TODAS LAS CUENTAS", `${subtitulo} · el saldo es el de cada cuenta`, 8);
  tabla(
    hojaMov,
    3,
    [
      { titulo: "Fecha", ancho: 12, formato: "dd/mm/yyyy", alinear: "center" },
      { titulo: "Cuenta", ancho: 13, alinear: "center" },
      { titulo: "Tipo", ancho: 14, alinear: "center" },
      { titulo: "Descripción", ancho: 40 },
      { titulo: "De / hacia", ancho: 14, alinear: "center" },
      { titulo: "Entrada", ancho: 15, formato: Q, alinear: "right" },
      { titulo: "Salida", ancho: 15, formato: Q, alinear: "right" },
      { titulo: "Saldo de la cuenta", ancho: 18, formato: Q, alinear: "right" },
    ],
    asientos.map((a) => [
      aFecha(a.fecha),
      a.cuenta,
      a.tipo,
      a.descripcion,
      deHacia(a),
      ...entradaSalida(a),
      a.saldo,
    ]),
    { etiqueta: "Total", columnas: [6, 7] },
  );
  asientos.forEach((a, i) => {
    pintar(hojaMov.getCell(4 + i, 2), colorDeCuenta(a.cuenta));
    hojaMov.getCell(4 + i, 3).fill = relleno(COLOR_TIPO[a.tipo]);
    hojaMov.getCell(4 + i, 6).font = { color: { argb: VERDE } };
    hojaMov.getCell(4 + i, 7).font = { color: { argb: ROJO_TEXTO } };
  });
  if (!asientos.length) nota(hojaMov, 4, "Sin movimientos en este periodo.");
  paraImprimir(hojaMov, `Movimientos · ${rango}`);

  // ———— Estado de cuenta de cada persona (solo las que tienen algo) ————
  for (const c of cuentas) {
    if (!c.asientos.length && Math.abs(c.inicial) < 0.005) continue;
    const color = colorDeCuenta(c.cuenta);
    const hoja = libro.addWorksheet(c.cuenta, {
      views: [{ state: "frozen", ySplit: 3 }],
      properties: { tabColor: { argb: color } },
    });
    titulo(hoja, `ESTADO DE CUENTA · ${c.cuenta.toUpperCase()}`, subtitulo, 7, color);
    const filaInicial = 4;
    let saldo = c.inicial;
    const finTabla = tabla(
      hoja,
      3,
      [
        { titulo: "Fecha", ancho: 12, formato: "dd/mm/yyyy", alinear: "center" },
        { titulo: "Tipo", ancho: 14, alinear: "center" },
        { titulo: "Descripción", ancho: 42 },
        { titulo: "De / hacia", ancho: 14, alinear: "center" },
        { titulo: "Entrada", ancho: 15, formato: Q, alinear: "right" },
        { titulo: "Salida", ancho: 15, formato: Q, alinear: "right" },
        { titulo: "Saldo", ancho: 16, formato: Q, alinear: "right" },
      ],
      [
        [
          fechaDesde ? aFecha(fechaDesde) : null,
          "Saldo inicial",
          fechaDesde ? "Lo que tenía la cuenta antes del periodo" : "Arranque de la cuenta",
          null,
          null,
          null,
          c.inicial,
        ],
        ...c.asientos.map((a, i) => {
          const r = filaInicial + 1 + i;
          saldo = centavos(saldo + a.monto);
          return [
            aFecha(a.fecha),
            a.tipo,
            a.descripcion,
            deHacia(a),
            ...entradaSalida(a),
            { formula: `G${r - 1}+E${r}-F${r}`, result: saldo },
          ];
        }),
      ],
      { etiqueta: "Totales del periodo", columnas: [5, 6] },
    );
    hoja.getCell(filaInicial, 2).font = { bold: true };
    hoja.getCell(filaInicial, 7).font = { bold: true };
    // La etiqueta es más ancha que la columna Fecha: alineada a la izquierda
    // se extiende sobre la celda vacía de al lado en vez de cortarse.
    hoja.getCell(finTabla, 1).alignment = { horizontal: "left" };
    c.asientos.forEach((a, i) => {
      hoja.getCell(filaInicial + 1 + i, 2).fill = relleno(COLOR_TIPO[a.tipo]);
      hoja.getCell(filaInicial + 1 + i, 5).font = { color: { argb: VERDE } };
      hoja.getCell(filaInicial + 1 + i, 6).font = { color: { argb: ROJO_TEXTO } };
    });
    // Saldo final: inicial + entradas − salidas. Barra oscura como la tarjeta
    // del Resumen: un saldo negativo (rojo) se lee bien sobre cualquier cuenta.
    const filaFinal = finTabla + 1;
    for (let col = 1; col <= 7; col++) {
      const celda = hoja.getCell(filaFinal, col);
      celda.border = { ...borde, top: { style: "medium", color: { argb: color } } };
      celda.fill = relleno(NEGRO);
      celda.font = { bold: true, size: 12, color: { argb: BLANCO } };
    }
    hoja.mergeCells(filaFinal, 1, filaFinal, 6);
    hoja.getCell(filaFinal, 1).value = "Saldo final";
    hoja.getCell(filaFinal, 7).value = {
      formula: `G${filaInicial}+E${finTabla}-F${finTabla}`,
      result: c.final,
    };
    hoja.getCell(filaFinal, 7).numFmt = Q;
    hoja.getCell(filaFinal, 7).alignment = { horizontal: "right" };
    hoja.getRow(filaFinal).height = 22;
    paraImprimir(hoja, `Estado de cuenta ${c.cuenta} · ${rango}`);
  }

  const nombre =
    fechaDesde && fechaHasta
      ? `Gastos-y-cuentas-${fechaDesde}-a-${fechaHasta}.xlsx`
      : fechaDesde
        ? `Gastos-y-cuentas-desde-${fechaDesde}.xlsx`
        : fechaHasta
          ? `Gastos-y-cuentas-hasta-${fechaHasta}.xlsx`
          : `Gastos-y-cuentas-historial-al-${hoy}.xlsx`;
  return { libro, nombre };
}
