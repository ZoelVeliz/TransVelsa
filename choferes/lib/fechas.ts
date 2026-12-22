// Fechas como texto AAAA-MM-DD, siempre en hora de Guatemala.

export function hoyISO() {
  return new Date().toLocaleDateString("en-CA", { timeZone: "America/Guatemala" });
}

export function sumarDias(iso: string, dias: number) {
  const [a, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(a, m - 1, d + dias)).toISOString().slice(0, 10);
}

// "2026-09-16" -> "16/09/2026" sin pasar por Date (evita corrimientos de zona).
export function formatoFecha(iso: string) {
  const [a, m, d] = iso.split("-");
  return `${d}/${m}/${a}`;
}

const DIAS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
const MESES = [
  "enero", "febrero", "marzo", "abril", "mayo", "junio",
  "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre",
];

// "2026-11-09" -> "lunes 9 de noviembre"
export function fechaLarga(iso: string) {
  const [a, m, d] = iso.split("-").map(Number);
  const dia = new Date(Date.UTC(a, m - 1, d)).getUTCDay();
  return `${DIAS[dia]} ${d} de ${MESES[m - 1]}`;
}

// "2026-11-09" -> { dia: "9", mes: "nov" } para bloques tipo calendario.
export function diaYMes(iso: string) {
  const [, m, d] = iso.split("-").map(Number);
  return { dia: String(d), mes: MESES[m - 1].slice(0, 3) };
}

// Etiqueta corta relativa a hoy: "Hoy", "Mañana", "Ayer" o null.
export function etiquetaDia(iso: string, hoy: string) {
  if (iso === hoy) return "Hoy";
  if (iso === sumarDias(hoy, 1)) return "Mañana";
  if (iso === sumarDias(hoy, -1)) return "Ayer";
  return null;
}

// Año y semana ISO (lunes a domingo), igual que la oficina (frontend/lib/formato.ts).
export function anioSemana(iso: string) {
  const [a, m, d] = iso.split("-").map(Number);
  const fecha = new Date(Date.UTC(a, m - 1, d));
  const dia = fecha.getUTCDay() || 7;
  fecha.setUTCDate(fecha.getUTCDate() + 4 - dia);
  const inicio = new Date(Date.UTC(fecha.getUTCFullYear(), 0, 1));
  const semana = Math.ceil(((+fecha - +inicio) / 86400000 + 1) / 7);
  return { anio: fecha.getUTCFullYear(), semana };
}

const horaGuatemala = new Intl.DateTimeFormat("es-GT", {
  timeZone: "America/Guatemala",
  hour: "2-digit",
  minute: "2-digit",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hourCycle: "h23",
});

/**
 * Momento exacto -> "14:05" si fue hoy (hora de Guatemala), si no "14:05 · 16/11".
 * Las marcas de la app se guardan en UTC y Drizzle las lee como UTC.
 */
export function horaCorta(momento: Date, hoy: string) {
  const p = Object.fromEntries(horaGuatemala.formatToParts(momento).map((x) => [x.type, x.value]));
  const dos = (v: string) => v.padStart(2, "0");
  const hora = `${dos(p.hour)}:${dos(p.minute)}`;
  const dia = `${p.year}-${dos(p.month)}-${dos(p.day)}`;
  return dia === hoy ? hora : `${hora} · ${dos(p.day)}/${dos(p.month)}`;
}
