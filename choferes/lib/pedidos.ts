import { createHash, timingSafeEqual } from "node:crypto";

const hash = (texto: string) => createHash("sha256").update(texto).digest();

/**
 * Compara el token de la URL con el de una variable de entorno. Sin la variable
 * (o con una clave de menos de 32 caracteres) la pantalla queda apagada. Se
 * comparan los hashes para no revelar nada por el tiempo de respuesta.
 */
function tokenValido(variable: string | undefined, token: unknown) {
  const esperado = variable?.trim();
  if (!esperado || esperado.length < 32 || typeof token !== "string") return false;
  return timingSafeEqual(hash(token), hash(esperado));
}

/** Pantalla de pedidos (/p/<token>): un solo enlace secreto en PEDIDOS_TOKEN. */
export function tokenPedidosValido(token: unknown) {
  return tokenValido(process.env.PEDIDOS_TOKEN, token);
}

/**
 * Pantalla de planificación para los dueños de las ferreterías (/v/<token>):
 * un solo enlace secreto, de solo lectura, en PLANIFICACION_TOKEN.
 */
export function tokenPlanificacionValido(token: unknown) {
  return tokenValido(process.env.PLANIFICACION_TOKEN, token);
}
