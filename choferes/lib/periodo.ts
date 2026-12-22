import { fechaLarga, sumarDias } from "./fechas";

export type Vista = "dia" | "semana" | "mes";

export type Periodo = {
  vista: Vista;
  /** Día de referencia (AAAA-MM-DD) que va en la URL. */
  fecha: string;
  desde: string;
  hasta: string;
  titulo: string;
  anterior: string;
  siguiente: string;
  /** Si el periodo incluye hoy: entonces también se muestran los atrasados. */
  contieneHoy: boolean;
};

const MESES = [
  "Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio",
  "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre",
];
const MES_CORTO = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

const FECHA = /^\d{4}-\d{2}-\d{2}$/;

function esFecha(valor: unknown): valor is string {
  if (typeof valor !== "string" || !FECHA.test(valor)) return false;
  const [a, m, d] = valor.split("-").map(Number);
  // Con Date.UTC los años 0-99 se vuelven 19xx y no coinciden: se rechazan.
  return new Date(Date.UTC(a, m - 1, d)).toISOString().slice(0, 10) === valor;
}

const uno = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

// "2026-11-30" -> "30 nov"
function diaCorto(iso: string) {
  const [, m, d] = iso.split("-").map(Number);
  return `${d} ${MES_CORTO[m - 1]}`;
}

const mayuscula = (t: string) => t.replace(/^./, (c) => c.toUpperCase());

/** Lee ?vista=dia|semana|mes&fecha=AAAA-MM-DD. Por defecto: la semana de hoy. */
export function leerPeriodo(sp: Record<string, string | string[] | undefined>, hoy: string): Periodo {
  const v = uno(sp.vista);
  const vista: Vista = v === "dia" || v === "mes" ? v : "semana";
  const f = uno(sp.fecha);
  const fecha = esFecha(f) ? f : hoy;
  const [a, m, d] = fecha.split("-").map(Number);

  let desde: string, hasta: string, titulo: string, anterior: string, siguiente: string;
  if (vista === "dia") {
    desde = hasta = fecha;
    titulo = mayuscula(fechaLarga(fecha));
    anterior = sumarDias(fecha, -1);
    siguiente = sumarDias(fecha, 1);
  } else if (vista === "semana") {
    const diaSemana = new Date(Date.UTC(a, m - 1, d)).getUTCDay() || 7; // lunes = 1
    desde = sumarDias(fecha, 1 - diaSemana);
    hasta = sumarDias(desde, 6);
    titulo = `${diaCorto(desde)} al ${diaCorto(hasta)}`;
    anterior = sumarDias(desde, -7);
    siguiente = sumarDias(desde, 7);
  } else {
    desde = new Date(Date.UTC(a, m - 1, 1)).toISOString().slice(0, 10);
    hasta = new Date(Date.UTC(a, m, 0)).toISOString().slice(0, 10);
    titulo = `${MESES[m - 1]} ${a}`;
    anterior = new Date(Date.UTC(a, m - 2, 1)).toISOString().slice(0, 10);
    siguiente = new Date(Date.UTC(a, m, 1)).toISOString().slice(0, 10);
  }
  return { vista, fecha, desde, hasta, titulo, anterior, siguiente, contieneHoy: desde <= hoy && hoy <= hasta };
}

export function urlPeriodo(ruta: string, vista: Vista, fecha: string) {
  return `${ruta}?vista=${vista}&fecha=${fecha}`;
}
