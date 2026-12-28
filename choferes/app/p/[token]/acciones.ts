"use server";

import { eq } from "drizzle-orm";
import { refresh } from "next/cache";
import { db, tarifas, viajes } from "@/lib/db";
import { anioSemana } from "@/lib/fechas";
import { LARGO_TEXTO } from "@/lib/limites";
import { tokenPedidosValido } from "@/lib/pedidos";

export type EstadoPedido = { ok?: boolean; error?: string; pedido?: string };

const FECHA = /^\d{4}-\d{2}-\d{2}$/;

// AAAA-MM-DD y un día que exista en el calendario (rechaza 2026-02-30).
function esFecha(valor: string) {
  if (!FECHA.test(valor)) return false;
  const [a, m, d] = valor.split("-").map(Number);
  // Con Date.UTC los años 0-99 se vuelven 19xx y no coinciden: se rechazan.
  return new Date(Date.UTC(a, m - 1, d)).toISOString().slice(0, 10) === valor;
}

const campo = (form: FormData, nombre: string) => String(form.get(nombre) ?? "").trim();
// Texto libre opcional: espacios repetidos se juntan; vacío = null.
const opcional = (form: FormData, nombre: string) => campo(form, nombre).replace(/\s+/g, " ") || null;

/**
 * Crea un viaje "Por asignar": sin camión ni piloto, que pone la oficina.
 * El flete y el pago del chofer se copian del tarifario, igual que en la oficina.
 */
export async function crearPedido(token: string, _: EstadoPedido, form: FormData): Promise<EstadoPedido> {
  if (!tokenPedidosValido(token)) {
    return { error: "Este enlace ya no es válido. Pide uno nuevo a TransVelsa." };
  }
  const pedido = campo(form, "pedido");
  const fecha = campo(form, "fecha");
  const entregaProgramada = campo(form, "entregaProgramada");
  const planta = campo(form, "planta").toUpperCase();
  const tarifaId = Number(campo(form, "tarifaId"));
  const cliente = opcional(form, "cliente");
  const detalle = opcional(form, "detalle");
  if (!pedido) return { error: "Escribe el número de pedido." };
  if (pedido.length > 60) return { error: "El número de pedido es demasiado largo." };
  if (!esFecha(fecha)) return { error: "Elige una fecha de carga válida." };
  if (!esFecha(entregaProgramada)) return { error: "Elige una fecha de entrega válida." };
  if (entregaProgramada < fecha) return { error: "La fecha de entrega no puede ser antes de la de carga." };
  if (!planta) return { error: "Escribe la planta." };
  if (!Number.isSafeInteger(tarifaId)) return { error: "Elige el destino." };
  if ((cliente?.length ?? 0) > LARGO_TEXTO) return { error: `El cliente es demasiado largo (máximo ${LARGO_TEXTO} caracteres).` };
  if ((detalle?.length ?? 0) > LARGO_TEXTO) return { error: `El detalle es demasiado largo (máximo ${LARGO_TEXTO} caracteres).` };

  try {
    const [tarifa] = await db.select().from(tarifas).where(eq(tarifas.id, tarifaId)).limit(1);
    if (!tarifa) return { error: "Ese destino ya no existe. Actualiza la pantalla." };
    await db.insert(viajes).values({
      pedido,
      fecha,
      ...anioSemana(fecha),
      entregaProgramada,
      planta,
      destino: tarifa.destino,
      producto: tarifa.producto,
      cliente,
      detalle,
      tarifaFlete: tarifa.monto,
      pagoChofer: tarifa.pagoChofer,
      estatus: "Por asignar",
    });
  } catch (e) {
    const msg = String((e as { cause?: { message?: string } }).cause?.message ?? e);
    if (msg.includes("duplicate key")) return { error: `El pedido ${pedido} ya está registrado.` };
    console.error("No se pudo crear el pedido", e);
    return { error: "No se pudo guardar. Intenta de nuevo en un momento." };
  }
  refresh();
  return { ok: true, pedido };
}
