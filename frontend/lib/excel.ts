import { readFile } from "node:fs/promises";
import path from "node:path";
import type ExcelJS from "exceljs";
import { RESPONSABLES } from "./constantes";

// Colores de la marca en formato ARGB de Excel.
export const NEGRO = "FF0A0D14";
export const AZUL = "FF1D4ED8";
export const ROJO = "FFE11D2A";
export const GRIS = "FFF1F5F9";
export const BLANCO = "FFFFFFFF";
export const TENUE = "FF475569";
export const Q = '"Q"#,##0.00;[Red]-"Q"#,##0.00';

// Mismos colores por persona que en la página (lib/constantes.ts).
export const COLOR_RESPONSABLE: Record<(typeof RESPONSABLES)[number]["nombre"], string> = {
  Zoel: "FFF87171",
  Darwin: "FFFDE047",
  Mama: "FF4ADE80",
  Joelmir: "FF7DD3FC",
  "Caja chica": "FF1E3A8A",
  Efectivo: "FFA78BFA",
};
// Rellenos oscuros que necesitan letra blanca.
export const OSCUROS = new Set(["FF1E3A8A", NEGRO, AZUL, ROJO]);

export const colorDeCuenta = (cuenta: string) =>
  COLOR_RESPONSABLE[cuenta as keyof typeof COLOR_RESPONSABLE] ?? BLANCO;

export const relleno = (argb: string): ExcelJS.Fill => ({
  type: "pattern",
  pattern: "solid",
  fgColor: { argb },
});

export const borde: Partial<ExcelJS.Borders> = {
  top: { style: "thin", color: { argb: "FFCBD5E1" } },
  bottom: { style: "thin", color: { argb: "FFCBD5E1" } },
  left: { style: "thin", color: { argb: "FFCBD5E1" } },
  right: { style: "thin", color: { argb: "FFCBD5E1" } },
};

/** Pinta una celda con el color de una persona (letra blanca si el fondo es oscuro). */
export function pintar(celda: ExcelJS.Cell, argb: string) {
  celda.fill = relleno(argb);
  if (OSCUROS.has(argb)) celda.font = { ...celda.font, color: { argb: BLANCO } };
}

// "2026-09-16" -> fecha real de Excel (sin corrimiento de zona horaria).
export const aFecha = (iso: string) => {
  const [a, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(a, m - 1, d));
};

export type Columna = {
  titulo: string;
  ancho: number;
  formato?: string;
  alinear?: "left" | "center" | "right";
};

// Valor numérico de una celda ya escrita (número, o resultado de su fórmula).
const numeroDe = (v: ExcelJS.CellValue) =>
  typeof v === "number"
    ? v
    : v && typeof v === "object" && "result" in v && typeof v.result === "number"
      ? v.result
      : 0;

// Escribe una tabla con encabezado negro, bordes, filtro y fila de total opcional.
// Los totales son fórmulas SUM que ya traen su resultado: se ven bien aunque el
// archivo se abra en una vista previa que no recalcula (WhatsApp, Drive).
// `total.columnas` cuenta desde la primera columna de la tabla (1 = la primera),
// y `colInicio` permite poner dos tablas lado a lado.
export function tabla(
  hoja: ExcelJS.Worksheet,
  filaInicio: number,
  columnas: Columna[],
  filas: ExcelJS.CellValue[][],
  total?: { etiqueta: string; columnas: number[] },
  colInicio = 1,
) {
  const c0 = colInicio - 1;
  columnas.forEach((c, i) => {
    const col = hoja.getColumn(c0 + i + 1);
    col.width = Math.max(col.width ?? 0, c.ancho);
  });

  const encabezado = hoja.getRow(filaInicio);
  columnas.forEach((c, i) => {
    const celda = encabezado.getCell(c0 + i + 1);
    celda.value = c.titulo;
    celda.font = { bold: true, color: { argb: BLANCO } };
    celda.fill = relleno(NEGRO);
    celda.alignment = { horizontal: c.alinear ?? "left", vertical: "middle" };
    celda.border = borde;
  });
  encabezado.height = 22;

  filas.forEach((valores, r) => {
    const fila = hoja.getRow(filaInicio + 1 + r);
    valores.forEach((v, i) => {
      const celda = fila.getCell(c0 + i + 1);
      celda.value = v;
      celda.border = borde;
      celda.alignment = { horizontal: columnas[i].alinear ?? "left" };
      if (columnas[i].formato) celda.numFmt = columnas[i].formato!;
      if (r % 2 === 1) celda.fill = relleno("FFF8FAFC");
    });
  });

  const ultima = filaInicio + filas.length;
  if (total && filas.length > 0) {
    const fila = hoja.getRow(ultima + 1);
    columnas.forEach((c, i) => {
      const celda = fila.getCell(c0 + i + 1);
      celda.fill = relleno(GRIS);
      celda.font = { bold: true };
      celda.border = { ...borde, top: { style: "medium", color: { argb: NEGRO } } };
      celda.alignment = { horizontal: c.alinear ?? "left" };
      if (c.formato) celda.numFmt = c.formato;
    });
    fila.getCell(colInicio).value = total.etiqueta;
    for (const n of total.columnas) {
      const letra = hoja.getColumn(c0 + n).letter;
      fila.getCell(c0 + n).value = {
        formula: `SUM(${letra}${filaInicio + 1}:${letra}${ultima})`,
        result: filas.reduce((s, f) => s + numeroDe(f[n - 1]), 0),
      };
    }
  }

  if (filas.length > 0) {
    hoja.autoFilter = {
      from: { row: filaInicio, column: colInicio },
      to: { row: ultima, column: c0 + columnas.length },
    };
  }
  return ultima + (total ? 1 : 0);
}

/** Barra de título de una hoja (fila 1) y subtítulo (fila 2). */
export function titulo(
  hoja: ExcelJS.Worksheet,
  texto: string,
  subtitulo: string,
  columnas: number,
  fondo = AZUL,
) {
  hoja.mergeCells(1, 1, 1, columnas);
  const t = hoja.getCell(1, 1);
  t.value = texto;
  t.font = { bold: true, size: 14, color: { argb: OSCUROS.has(fondo) ? BLANCO : NEGRO } };
  t.fill = relleno(fondo);
  t.alignment = { vertical: "middle", horizontal: "center" };
  hoja.getRow(1).height = 26;

  hoja.mergeCells(2, 1, 2, columnas);
  const s = hoja.getCell(2, 1);
  s.value = subtitulo;
  s.font = { italic: true, color: { argb: TENUE } };
  s.alignment = { horizontal: "center" };
}

/** Logo de la empresa; sin el archivo el reporte sigue siendo válido. */
export async function agregarLogo(
  libro: ExcelJS.Workbook,
  hoja: ExcelJS.Worksheet,
  col: number,
  lado: number,
) {
  try {
    const logo = await readFile(path.join(process.cwd(), "public", "Transveliz.jpeg"));
    const id = libro.addImage({ buffer: logo as unknown as ExcelJS.Buffer, extension: "jpeg" });
    hoja.addImage(id, { tl: { col, row: 0 }, ext: { width: lado, height: lado } });
  } catch {
    // Sin logo.
  }
}

/** Pie de página al imprimir: nombre del reporte y número de página. */
export function paraImprimir(hoja: ExcelJS.Worksheet, nombre: string, horizontal = true) {
  hoja.pageSetup = {
    ...hoja.pageSetup,
    orientation: horizontal ? "landscape" : "portrait",
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
    margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.6, header: 0.3, footer: 0.3 },
  };
  hoja.headerFooter.oddFooter = `&L&8TransVelsa · ${nombre}&R&8Página &P de &N`;
}

export async function respuestaExcel(libro: ExcelJS.Workbook, nombre: string) {
  const buffer = await libro.xlsx.writeBuffer();
  return new Response(buffer as ArrayBuffer, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${nombre}"`,
      "Cache-Control": "no-store",
    },
  });
}
