import { CATEGORIAS_GASTO, LARGO_TEXTO_VIAJE, RESPONSABLES, TIPOS_MOVIMIENTO, TIPOS_MOVIMIENTO_CAJA } from "./constantes";
import { anioSemana } from "./formato";

// `nombre` es como se llama el campo en pantalla (para el mensaje de error).
export function texto(form: FormData, campo: string, nombre = campo) {
  const valor = String(form.get(campo) ?? "").trim();
  if (!valor) throw new ErrorCampo(`Falta el campo "${nombre}"`);
  return valor;
}

// Texto libre opcional (cliente, detalle): espacios repetidos se juntan; vacío = null.
export function textoLibre(form: FormData, campo: string, nombre = campo, largo = LARGO_TEXTO_VIAJE) {
  const valor = String(form.get(campo) ?? "").replace(/\s+/g, " ").trim();
  if (valor.length > largo) throw new ErrorCampo(`"${nombre}" es muy largo: máximo ${largo} caracteres`);
  return valor || null;
}

export function numero(form: FormData, campo: string, nombre = campo) {
  const valor = Number(texto(form, campo, nombre));
  if (!Number.isFinite(valor) || valor < 0)
    throw new ErrorCampo(`"${nombre}" debe ser un número válido`);
  return valor;
}

// Fecha AAAA-MM-DD que exista en el calendario (rechaza 2026-02-30).
export function esFecha(valor: unknown): valor is string {
  if (typeof valor !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(valor)) return false;
  const [a, m, d] = valor.split("-").map(Number);
  return new Date(Date.UTC(a, m - 1, d)).toISOString().slice(0, 10) === valor;
}

export function fecha(form: FormData, campo: string, nombre = campo) {
  const valor = texto(form, campo, nombre);
  if (!esFecha(valor)) throw new ErrorCampo(`"${nombre}" no es una fecha válida`);
  return valor;
}

// Id de un select (camión, piloto, tarifa): entero positivo.
export function id(form: FormData, campo: string, nombre = campo) {
  const valor = Number(texto(form, campo, nombre));
  if (!Number.isSafeInteger(valor) || valor <= 0 || valor > 2147483647) throw new ErrorCampo(`Elige ${nombre} de la lista`);
  return valor;
}

export function opcion<T extends readonly string[]>(
  form: FormData,
  campo: string,
  opciones: T,
): T[number] {
  const valor = texto(form, campo);
  if (!opciones.includes(valor))
    throw new ErrorCampo(`"${campo}" no es válido`);
  return valor;
}

export class ErrorCampo extends Error {}

// PostgreSQL numeric(12,2): cantidades no negativas y hasta dos decimales.
export function montoRegistro(form: FormData, positivo = false, campo = "monto") {
  const valor = texto(form, campo, "Monto");
  if (!/^\d{1,10}(?:\.\d{1,2})?$/.test(valor))
    throw new ErrorCampo("Escribe un monto válido, con hasta dos decimales.");
  const monto = Number(valor);
  if (positivo && monto <= 0) throw new ErrorCampo("El monto debe ser mayor que cero.");
  return monto;
}

export function semanaGasto(form: FormData, dia: string, anterior?: { fecha: string; semana: number }) {
  const calculada = anioSemana(dia);
  const raw = String(form.get("semana") ?? "").trim();
  if (!raw) return { ...calculada, semana: anterior?.fecha === dia ? anterior.semana : calculada.semana };
  const semana = Number(raw);
  if (!Number.isInteger(semana) || semana < 1 || semana > 53)
    throw new ErrorCampo("La semana debe ser un entero entre 1 y 53.");
  return { ...calculada, semana };
}

const responsables = RESPONSABLES.map((r) => r.nombre);
export function datosPago(form: FormData) {
  const dia = fecha(form, "fecha", "Fecha");
  return { fecha: dia, ...anioSemana(dia), monto: montoRegistro(form, true), pagadoPor: opcion(form, "pagadoPor", responsables) };
}

export function datosGasto(form: FormData, anterior?: { fecha: string; semana: number }) {
  const dia = fecha(form, "fecha", "Fecha");
  return {
    fecha: dia,
    ...semanaGasto(form, dia, anterior),
    categoria: opcion(form, "categoria", CATEGORIAS_GASTO),
    descripcion: texto(form, "descripcion", "Descripción"),
    monto: montoRegistro(form),
    pagadoPor: opcion(form, "pagadoPor", responsables),
    camionId: textoOpcional(form, "camionId") ? id(form, "camionId", "el camión") : null,
  };
}

function textoOpcional(form: FormData, campo: string) {
  return String(form.get(campo) ?? "").trim();
}

export function datosMovimiento(form: FormData) {
  const dia = fecha(form, "fecha", "Fecha");
  return {
    pilotoId: id(form, "pilotoId", "el piloto"),
    tipo: opcion(form, "tipo", TIPOS_MOVIMIENTO),
    fecha: dia,
    ...anioSemana(dia),
    monto: montoRegistro(form),
    descripcion: textoOpcional(form, "descripcion") || null,
  };
}

export function datosCaja(form: FormData) {
  const cuenta = opcion(form, "cuenta", responsables);
  const tipo = opcion(form, "tipo", TIPOS_MOVIMIENTO_CAJA);
  let cuentaDestino: string | null = null;
  if (tipo === "Transferencia") {
    if (!form.get("cuentaDestino")) throw new ErrorCampo("Elige a qué cuenta va la transferencia.");
    cuentaDestino = opcion(form, "cuentaDestino", responsables);
    if (cuentaDestino === cuenta) throw new ErrorCampo("La transferencia debe ir a otra cuenta.");
  }
  return { fecha: fecha(form, "fecha", "Fecha"), cuenta, tipo, monto: montoRegistro(form, true), cuentaDestino, descripcion: texto(form, "descripcion", "Descripción") };
}

export function datosTarifa(form: FormData) {
  return {
    destino: texto(form, "destino", "Destino"),
    producto: texto(form, "producto", "Producto"),
    monto: montoRegistro(form),
    pagoChofer: montoRegistro(form, false, "pagoChofer"),
    pagoDiario: montoRegistro(form, false, "pagoDiario"),
  };
}
