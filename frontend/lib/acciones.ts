"use server";

import { randomBytes } from "node:crypto";
import { and, between, count, eq, inArray, isNotNull, isNull, ne, notInArray, or, sql } from "drizzle-orm";
import { refresh } from "next/cache";
import {
  ESTATUS_ASIGNADO,
  pagoDeTarifa,
  RESPONSABLES,
} from "./constantes";
import {
  camiones,
  db,
  gastos,
  movimientosCaja,
  movimientosPiloto,
  pilotos,
  tarifas,
  viajes,
} from "./db";
import { anioSemana, hoyISO, rangoQuincena } from "./formato";
import { datosCaja, datosGasto, datosMovimiento, datosPago, datosTarifa, ErrorCampo, esFecha, fecha, id, numero, opcion, texto, textoLibre } from "./formularios-registros";
import {
  condicionCaja, condicionGasto, condicionMovimiento, condicionPago, condicionTarifa,
  type CajaOriginal, type GastoOriginal, type MovimientoOriginal, type PagoOriginal, type TarifaOriginal,
} from "./edicion-registros";
import { fechaLiquidacion } from "./liquidacion";
import { exigirAdmin, exigirSesion, SinSesion } from "./sesion";

export type Estado = { error?: string; ok?: boolean };

// Entrega programada (opcional): vacía = null; si viene, no antes de la carga.
function entregaProgramada(form: FormData, carga: string) {
  if (!String(form.get("entregaProgramada") ?? "").trim()) return null;
  const valor = fecha(form, "entregaProgramada", "Entrega programada");
  if (valor < carga) throw new ErrorCampo("La entrega programada no puede ser antes de la fecha de carga");
  return valor;
}

// Envuelve una mutación para devolver errores al formulario en vez de romper la página.
async function ejecutar(fn: () => Promise<unknown>): Promise<Estado> {
  try {
    await exigirSesion();
    await fn();
  } catch (e) {
    if (e instanceof ErrorCampo || e instanceof SinSesion) return { error: e.message };
    const msg = String((e as { cause?: { message?: string } }).cause?.message ?? e);
    if (msg.includes("TV_NOMINA:")) return { error: msg.split("TV_NOMINA:")[1].split("\n")[0].trim() };
    if (msg.includes("duplicate key")) return { error: "Ese registro ya existe" };
    if (msg.includes("foreign key"))
      return { error: "No se pudo guardar: revisa los registros asociados." };
    throw e;
  }
  refresh();
  return { ok: true };
}

// ---- Viajes ----

// Camión y piloto existen y están activos. En una edición se acepta el que el
// viaje ya tenía aunque se haya desactivado después. Devuelve si el piloto
// cobra diario (define qué precio de la tarifa le toca).
async function exigirActivos(
  camionId: number,
  pilotoId: number,
  actuales: { camionId: number | null; pilotoId: number | null } = { camionId: null, pilotoId: null },
) {
  const [[camion], [piloto]] = await Promise.all([
    db.select({ activo: camiones.activo }).from(camiones).where(eq(camiones.id, camionId)),
    db.select({ activo: pilotos.activo, pagoDiario: pilotos.pagoDiario }).from(pilotos).where(eq(pilotos.id, pilotoId)),
  ]);
  if (!camion || !piloto) throw new ErrorCampo("Ese camión o piloto ya no existe. Actualiza la página.");
  if (!camion.activo && camionId !== actuales.camionId)
    throw new ErrorCampo("Ese camión está desactivado. Actívalo en Tarifario y choferes o elige otro.");
  if (!piloto.activo && pilotoId !== actuales.pilotoId)
    throw new ErrorCampo("Ese piloto está desactivado. Actívalo en Tarifario y choferes o elige otro.");
  return { pagoDiario: piloto.pagoDiario };
}

export async function crearViaje(_: Estado, form: FormData) {
  return ejecutar(async () => {
    const dia = fecha(form, "fecha", "Fecha de carga");
    const entrega = entregaProgramada(form, dia);
    const [tarifa] = await db
      .select()
      .from(tarifas)
      .where(eq(tarifas.id, id(form, "tarifaId", "el destino")));
    if (!tarifa) throw new ErrorCampo("Selecciona un destino del tarifario");
    const camionId = id(form, "camionId", "la placa");
    const pilotoId = id(form, "pilotoId", "el piloto");
    const { pagoDiario } = await exigirActivos(camionId, pilotoId);
    await db.insert(viajes).values({
      pedido: texto(form, "pedido", "Pedido"),
      fecha: dia,
      ...anioSemana(dia),
      entregaProgramada: entrega,
      camionId,
      pilotoId,
      planta: texto(form, "planta"),
      destino: tarifa.destino,
      producto: tarifa.producto,
      cliente: textoLibre(form, "cliente", "Cliente"),
      detalle: textoLibre(form, "detalle", "Detalle"),
      tarifaFlete: tarifa.monto,
      pagoChofer: pagoDeTarifa(tarifa, pagoDiario),
      estatus: opcion(form, "estatus", ESTATUS_ASIGNADO),
    });
  });
}

// Corrige un viaje ya registrado: fecha, pedido, planta, destino, montos y,
// si ya tiene asignación, camión y piloto. Si es Entregado, también el día de
// entrega (con el que se liquida). El WHERE exige que el estatus siga siendo el
// que se leyó: si el chofer lo cambió mientras tanto, no se pisa.
export async function editarViaje(viajeId: number, _: Estado, form: FormData) {
  return ejecutar(async () => {
    if (!Number.isSafeInteger(viajeId)) throw new ErrorCampo("Este viaje ya no existe. Actualiza la página.");
    const [actual] = await db
      .select({ estatus: viajes.estatus, camionId: viajes.camionId, pilotoId: viajes.pilotoId })
      .from(viajes)
      .where(eq(viajes.id, viajeId));
    if (!actual) throw new ErrorCampo("Este viaje ya no existe. Actualiza la página.");
    // Los campos del formulario dependen del estatus que se vio al abrirlo.
    if (form.get("estatus") !== actual.estatus) {
      refresh();
      throw new ErrorCampo("El viaje cambió de estatus mientras lo editabas. Ciérralo y vuelve a abrirlo.");
    }

    const dia = fecha(form, "fecha", "Fecha de carga");
    const cambios: Partial<typeof viajes.$inferInsert> = {
      pedido: texto(form, "pedido", "Pedido"),
      fecha: dia,
      ...anioSemana(dia),
      entregaProgramada: entregaProgramada(form, dia),
      planta: texto(form, "planta", "Planta"),
      cliente: textoLibre(form, "cliente", "Cliente"),
      detalle: textoLibre(form, "detalle", "Detalle"),
      tarifaFlete: numero(form, "tarifaFlete", "Tarifa flete"),
      pagoChofer: numero(form, "pagoChofer", "Pago chofer"),
    };
    // Sin tarifa elegida se conserva el destino/producto que ya tenía.
    if (String(form.get("tarifaId") ?? "").trim()) {
      const [tarifa] = await db
        .select({ destino: tarifas.destino, producto: tarifas.producto })
        .from(tarifas)
        .where(eq(tarifas.id, id(form, "tarifaId", "el destino")));
      if (!tarifa) throw new ErrorCampo("Ese destino ya no está en el tarifario. Actualiza la página.");
      cambios.destino = tarifa.destino;
      cambios.producto = tarifa.producto;
    }
    // Un viaje "Por asignar" recibe camión y piloto con el botón Asignar.
    if (actual.estatus !== "Por asignar") {
      const camionId = id(form, "camionId", "la placa");
      const pilotoId = id(form, "pilotoId", "el piloto");
      await exigirActivos(camionId, pilotoId, actual);
      // El pago por día ya se le dio a su piloto: cambiarlo descontaría ese
      // pago de la liquidación de otro.
      if (pilotoId !== actual.pilotoId && (await pagoDelViaje(viajeId))) {
        throw new ErrorCampo(
          "Este viaje ya se le pagó a su piloto. Para cambiar de piloto, primero borra ese pago en Tarifario y choferes › Pagos por viaje.",
        );
      }
      cambios.camionId = camionId;
      cambios.pilotoId = pilotoId;
    }
    // Vacía = se liquida por la fecha programada (viajes de antes de guardarla).
    if (actual.estatus === "Entregado") {
      cambios.fechaEntrega = String(form.get("fechaEntrega") ?? "").trim()
        ? fecha(form, "fechaEntrega", "Fecha de entrega")
        : null;
    }

    const filas = await db
      .update(viajes)
      .set(cambios)
      .where(and(eq(viajes.id, viajeId), eq(viajes.estatus, actual.estatus)))
      .returning({ id: viajes.id });
    if (filas.length === 0) {
      refresh();
      throw new ErrorCampo("El viaje cambió de estatus mientras lo editabas. Ciérralo y vuelve a abrirlo.");
    }
  });
}

// Da camión y piloto a un viaje "Por asignar" y lo deja Programado. El WHERE
// exige que siga por asignar: si otra persona ya lo asignó, no se pisa.
// El pago al chofer se fija aquí, con el precio de su tarifa que le toca a ese
// piloto (con base o diario); si el destino ya no está en el tarifario, se
// conserva el que traía.
export async function asignarViaje(viajeId: number, _: Estado, form: FormData) {
  return ejecutar(async () => {
    const camionId = id(form, "camionId", "el camión");
    const pilotoId = id(form, "pilotoId", "el piloto");
    const { pagoDiario } = await exigirActivos(camionId, pilotoId);
    const [tarifa] = await db
      .select({ pagoChofer: tarifas.pagoChofer, pagoDiario: tarifas.pagoDiario })
      .from(tarifas)
      .innerJoin(viajes, and(eq(viajes.destino, tarifas.destino), eq(viajes.producto, tarifas.producto)))
      .where(eq(viajes.id, viajeId));
    const filas = await db
      .update(viajes)
      .set({
        camionId,
        pilotoId,
        estatus: "Programado",
        ...(tarifa && { pagoChofer: pagoDeTarifa(tarifa, pagoDiario) }),
      })
      .where(and(eq(viajes.id, viajeId), eq(viajes.estatus, "Por asignar")))
      .returning({ id: viajes.id });
    if (filas.length === 0) throw new ErrorCampo("Este viaje ya fue asignado o borrado");
  });
}

// en_ruta_en / entregado_en solo los pone la app del chofer. Si la oficina pone
// el viaje En ruta o Entregado a mano, se borra esa hora para que la lista no
// diga "desde la app" por un cambio que hizo la oficina.
// fecha_entrega sí se guarda (hoy, en Guatemala): con ella se liquida. Se
// corrige con "Editar" si se marcó tarde. Al salir de Entregado se conserva
// (la liquidación solo cuenta viajes Entregados, así que no suma de más).
// Un viaje sin piloto no cambia de estatus aquí: primero se asigna (asignarViaje).
export async function cambiarEstatusViaje(id: number, estatus: string) {
  await exigirSesion();
  if (!ESTATUS_ASIGNADO.includes(estatus as never)) return;
  await db
    .update(viajes)
    .set({
      estatus: estatus as (typeof ESTATUS_ASIGNADO)[number],
      ...(estatus === "En ruta" && { enRutaEn: null }),
      // Si ya tenía día de entrega (se sacó de Entregado y se regresa), se
      // conserva: así un viaje ya liquidado no salta a la quincena de hoy.
      ...(estatus === "Entregado" && {
        entregadoEn: null,
        fechaEntrega: sql<string>`coalesce(${viajes.fechaEntrega}, ${hoyISO()}::date)`,
      }),
    })
    // Sin cambio real (pestaña desactualizada que ya decía ese estatus) no se toca.
    .where(and(eq(viajes.id, id), isNotNull(viajes.pilotoId), ne(viajes.estatus, estatus as (typeof ESTATUS_ASIGNADO)[number])));
  refresh();
}

export async function borrarViaje(id: number) {
  await exigirSesion();
  await db.delete(viajes).where(eq(viajes.id, id));
  refresh();
}

// ---- Pago por viaje (pilotos que cobran diario) ----

async function pagoDelViaje(viajeId: number) {
  const [pago] = await db.select({ id: gastos.id }).from(gastos).where(eq(gastos.viajeId, viajeId));
  return pago;
}

/**
 * Paga un viaje a su piloto el mismo día. Crea el gasto "Pago piloto" del
 * viaje: suma en Gastos (cargado a su camión), resta de la cuenta de quien
 * pagó y se descuenta en la liquidación para no pagarlo dos veces. Un viaje se
 * paga una sola vez (índice único); para corregirlo se edita el pago asociado.
 */
export async function pagarViaje(viajeId: number, pilotoEsperado: number | null, _: Estado, form: FormData) {
  return ejecutar(async () => {
    if (!Number.isSafeInteger(viajeId)) throw new ErrorCampo("Este viaje ya no existe. Actualiza la página.");
    const [v] = await db
      .select({
        pedido: viajes.pedido,
        destino: viajes.destino,
        estatus: viajes.estatus,
        camionId: viajes.camionId,
        piloto: pilotos.nombre,
        pilotoId: pilotos.id,
        pagoDiario: pilotos.pagoDiario,
      })
      .from(viajes)
      .innerJoin(pilotos, eq(viajes.pilotoId, pilotos.id))
      .where(eq(viajes.id, viajeId));
    if (!v) throw new ErrorCampo("Este viaje no tiene piloto asignado. Actualiza la página.");
    if (v.pilotoId !== pilotoEsperado) throw new ErrorCampo("El piloto cambió. Actualiza la página antes de pagar.");
    // Al quincenal se le paga el viaje en su liquidación (con su base).
    if (!v.pagoDiario) {
      refresh();
      throw new ErrorCampo(
        `${v.piloto} cobra por quincena: este viaje se le paga en su liquidación. Si le diste dinero antes, regístralo como adelanto.`,
      );
    }
    if (v.estatus === "Por asignar" || v.estatus === "Cancelado") {
      refresh();
      throw new ErrorCampo(`Un viaje ${v.estatus.toLowerCase()} no se puede pagar.`);
    }
    const dia = fecha(form, "fecha", "Fecha");
    const monto = numero(form, "monto", "Monto");
    if (monto <= 0) throw new ErrorCampo("El monto debe ser mayor a cero");
    const pagadoPor = opcion(
      form,
      "pagadoPor",
      RESPONSABLES.map((r) => r.nombre),
    );
    try {
      await db.insert(gastos).values({
        categoria: "Pago piloto",
        fecha: dia,
        ...anioSemana(dia),
        descripcion: `Viaje ${v.pedido} · ${v.piloto} · ${v.destino}`,
        monto,
        pagadoPor,
        camionId: v.camionId,
        viajeId,
        pilotoPagoId: v.pilotoId,
      });
    } catch (e) {
      const msg = String((e as { cause?: { message?: string } }).cause?.message ?? e);
      if (msg.includes("duplicate key")) {
        refresh();
        throw new ErrorCampo("Este viaje ya está pagado.");
      }
      throw e;
    }
  });
}

// ---- Gastos ----

async function exigirCamionGasto(camionId: number | null, actual: number | null = null) {
  if (camionId === null) return;
  const [camion] = await db.select({ activo: camiones.activo }).from(camiones).where(eq(camiones.id, camionId));
  if (!camion) throw new ErrorCampo("Ese camión ya no existe. Actualiza la página.");
  if (!camion.activo && camionId !== actual) throw new ErrorCampo("Elige un camión activo.");
}

export async function crearGasto(_: Estado, form: FormData) {
  return ejecutar(async () => {
    const datos = datosGasto(form);
    await exigirCamionGasto(datos.camionId);
    await db.insert(gastos).values(datos);
  });
}

// El pago asociado a un viaje únicamente admite correcciones en fecha, monto
// y responsable del pago. No se cambia su beneficiario, viaje ni categoría.
export async function editarPagoViaje(original: PagoOriginal, _: Estado, form: FormData) {
  return ejecutar(async () => {
    const filas = await db.update(gastos).set(datosPago(form)).where(condicionPago(original)).returning({ id: gastos.id });
    if (!filas.length) throw new ErrorCampo("El pago cambió o ya no existe. Actualiza la página.");
  });
}

export async function editarGasto(original: GastoOriginal, _: Estado, form: FormData) {
  return ejecutar(async () => {
    if (original.categoria === "Pago piloto") throw new ErrorCampo("Usa la edición del pago del viaje.");
    const datos = datosGasto(form, original);
    await exigirCamionGasto(datos.camionId, original.camionId);
    const filas = await db.update(gastos).set(datos).where(condicionGasto(original)).returning({ id: gastos.id });
    if (!filas.length) throw new ErrorCampo("El gasto cambió o ya no existe. Actualiza la página.");
  });
}

export async function borrarGasto(id: number) {
  await exigirSesion();
  await db.delete(gastos).where(eq(gastos.id, id));
  refresh();
}

// ---- Tarifario, pilotos y camiones ----

export async function crearTarifa(_: Estado, form: FormData) {
  return ejecutar(() => db.insert(tarifas).values(datosTarifa(form)));
}

export async function editarTarifa(original: TarifaOriginal, _: Estado, form: FormData) {
  return ejecutar(async () => {
    const datos = datosTarifa(form);
    // Los viajes almacenan sus precios y textos históricos. Si hay viajes
    // pendientes con esta clave, no se desvincula su tarifario al renombrarla.
    const renombra = datos.destino !== original.destino || datos.producto !== original.producto;
    const filas = await db.update(tarifas).set(datos).where(condicionTarifa(original, renombra)).returning({ id: tarifas.id });
    if (!filas.length) throw new ErrorCampo(renombra
      ? "No se puede renombrar: hay viajes pendientes con esa tarifa o el registro cambió. Actualiza la página."
      : "La tarifa cambió o ya no existe. Actualiza la página.");
  });
}

export async function actualizarMontoTarifa(id: number, monto: number) {
  await exigirSesion();
  if (!Number.isFinite(monto) || monto < 0) return;
  await db.update(tarifas).set({ monto }).where(eq(tarifas.id, id));
  refresh();
}

// Igual que el flete: solo afecta a los viajes que se registren después.
export async function actualizarPagoChoferTarifa(id: number, pagoChofer: number) {
  await exigirSesion();
  if (!Number.isFinite(pagoChofer) || pagoChofer < 0) return;
  await db.update(tarifas).set({ pagoChofer }).where(eq(tarifas.id, id));
  refresh();
}

export async function actualizarPagoDiarioTarifa(id: number, pagoDiario: number) {
  await exigirSesion();
  if (!Number.isFinite(pagoDiario) || pagoDiario < 0) return;
  await db.update(tarifas).set({ pagoDiario }).where(eq(tarifas.id, id));
  refresh();
}

export type CamposTarifa = { flete: boolean; pago: boolean };
export type PreviaTarifa = { n: number; difFlete: number; difPago: number; error?: string };

// Viajes de una tarifa (mismo destino y producto) que se liquidan entre `desde`
// y `hasta` (por su día de entrega, o el programado si aún no se entregan), sin
// los cancelados, cuyo flete o pago al chofer es distinto del que hoy les toca
// según la tarifa. El pago depende de cómo cobra el piloto del viaje, así que
// van en dos grupos, cada uno con su precio: con base (o sin piloto aún) y diario.
async function viajesDistintosDeTarifa(tarifaId: unknown, desde: unknown, hasta: unknown, campos: CamposTarifa) {
  if (!Number.isSafeInteger(tarifaId) || !esFecha(desde) || !esFecha(hasta))
    throw new ErrorCampo("Revisa las fechas.");
  const flete = campos?.flete === true;
  const pago = campos?.pago === true;
  if (!flete && !pago) throw new ErrorCampo("Elige qué monto quieres actualizar.");
  const [[tarifa], diarios] = await Promise.all([
    db.select().from(tarifas).where(eq(tarifas.id, tarifaId as number)),
    db.select({ id: pilotos.id }).from(pilotos).where(eq(pilotos.pagoDiario, true)),
  ]);
  if (!tarifa) throw new ErrorCampo("Esa tarifa ya no existe. Actualiza la página.");
  const [a, b] = desde <= hasta ? [desde, hasta] : [hasta, desde];
  const ids = diarios.map((p) => p.id);
  const grupos = [
    {
      pagoChofer: tarifa.pagoChofer,
      dePiloto: ids.length ? or(isNull(viajes.pilotoId), notInArray(viajes.pilotoId, ids)) : undefined,
    },
    ...(ids.length ? [{ pagoChofer: tarifa.pagoDiario, dePiloto: inArray(viajes.pilotoId, ids) }] : []),
  ].map(({ pagoChofer, dePiloto }) => ({
    pagoChofer,
    donde: and(
      eq(viajes.destino, tarifa.destino),
      eq(viajes.producto, tarifa.producto),
      // Mismo día que usa la liquidación: el de entrega o, si no tiene, el programado.
      between(fechaLiquidacion, a, b),
      sql`NOT (${viajes.estatus} = 'Entregado' AND tv_periodo_cerrado(${fechaLiquidacion}))`,
      ne(viajes.estatus, "Cancelado"),
      dePiloto,
      or(
        flete ? ne(viajes.tarifaFlete, tarifa.monto) : undefined,
        pago ? ne(viajes.pagoChofer, pagoChofer) : undefined,
      ),
    ),
  }));
  return { tarifa, grupos, flete, pago };
}

// Errores esperados se devuelven como texto; los demás se relanzan.
function mensajeError(e: unknown) {
  if (e instanceof ErrorCampo || e instanceof SinSesion) return e.message;
  const msg = String((e as { cause?: { message?: string } }).cause?.message ?? e);
  if (msg.includes("TV_NOMINA:")) return msg.split("TV_NOMINA:")[1].split("\n")[0].trim();
  throw e;
}

// Cuántos viajes cambiarían y en cuánto, sin tocar nada.
export async function previsualizarTarifa(
  tarifaId: number,
  desde: string,
  hasta: string,
  campos: CamposTarifa,
): Promise<PreviaTarifa> {
  try {
    await exigirSesion();
    const { tarifa, grupos, flete, pago } = await viajesDistintosDeTarifa(tarifaId, desde, hasta, campos);
    const filas = await Promise.all(
      grupos.map(({ pagoChofer, donde }) =>
        db
          .select({
            n: count(),
            difFlete: sql<number>`coalesce(sum(${tarifa.monto}::numeric - ${viajes.tarifaFlete}), 0)`.mapWith(Number),
            difPago: sql<number>`coalesce(sum(${pagoChofer}::numeric - ${viajes.pagoChofer}), 0)`.mapWith(Number),
          })
          .from(viajes)
          .where(donde),
      ),
    );
    const suma = (campo: "n" | "difFlete" | "difPago") => filas.reduce((s, [f]) => s + f[campo], 0);
    return { n: suma("n"), difFlete: flete ? suma("difFlete") : 0, difPago: pago ? suma("difPago") : 0 };
  } catch (e) {
    return { n: 0, difFlete: 0, difPago: 0, error: mensajeError(e) };
  }
}

// Pone el flete y/o el pago al chofer que tiene hoy la tarifa en los viajes ya
// registrados (corrige liquidaciones de ese periodo).
export async function aplicarTarifaAViajes(
  tarifaId: number,
  desde: string,
  hasta: string,
  campos: CamposTarifa,
): Promise<{ n: number; error?: string }> {
  let n = 0;
  try {
    await exigirSesion();
    const { tarifa, grupos, flete, pago } = await viajesDistintosDeTarifa(tarifaId, desde, hasta, campos);
    // Los grupos no se cruzan (cada viaje tiene un solo piloto).
    const filas = await Promise.all(
      grupos.map(({ pagoChofer, donde }) =>
        db
          .update(viajes)
          .set({
            ...(flete && { tarifaFlete: tarifa.monto }),
            ...(pago && { pagoChofer }),
          })
          .where(donde)
          .returning({ id: viajes.id }),
      ),
    );
    n = filas.reduce((s, f) => s + f.length, 0);
  } catch (e) {
    return { n: 0, error: mensajeError(e) };
  }
  refresh();
  return { n };
}

export async function borrarTarifa(id: number) {
  await exigirSesion();
  await db.delete(tarifas).where(eq(tarifas.id, id));
  refresh();
}

// Forma de pago y base del formulario de piloto. Quien cobra diario no usa la
// base: si el campo viene vacío no se exige (null = no cambiarla).
function pagoPiloto(form: FormData) {
  const pagoDiario = opcion(form, "formaPago", ["quincenal", "diario"] as const) === "diario";
  const base =
    pagoDiario && !String(form.get("base") ?? "").trim() ? null : numero(form, "base", "Base");
  return { pagoDiario, base };
}

export async function crearPiloto(_: Estado, form: FormData) {
  return ejecutar(() => {
    const { pagoDiario, base } = pagoPiloto(form);
    return db.insert(pilotos).values({
      nombre: texto(form, "nombre"),
      viaticoPorViaje: numero(form, "viaticoPorViaje"),
      pagoDiario,
      base: base ?? 0,
    });
  });
}

// Viajes pendientes de un piloto (programados o en ruta, aún sin pagar) al
// precio de su tarifa que le toca ahora. Los entregados conservan el suyo.
async function repreciarPendientes(pilotoId: number, pagoDiario: boolean) {
  const pendientes = ["Programado", "En ruta"] as const;
  const lista = await db
    .select({ id: viajes.id, pagoChofer: tarifas.pagoChofer, pagoDiario: tarifas.pagoDiario })
    .from(viajes)
    .innerJoin(tarifas, and(eq(tarifas.destino, viajes.destino), eq(tarifas.producto, viajes.producto)))
    .leftJoin(gastos, eq(gastos.viajeId, viajes.id))
    .where(and(eq(viajes.pilotoId, pilotoId), inArray(viajes.estatus, pendientes), isNull(gastos.id)));
  // Una actualización por precio: suelen ser pocos destinos.
  const porPrecio = new Map<number, number[]>();
  for (const v of lista) {
    const precio = pagoDeTarifa(v, pagoDiario);
    porPrecio.set(precio, [...(porPrecio.get(precio) ?? []), v.id]);
  }
  await Promise.all(
    [...porPrecio].map(([precio, ids]) =>
      db
        .update(viajes)
        .set({ pagoChofer: precio })
        .where(and(inArray(viajes.id, ids), eq(viajes.pilotoId, pilotoId), inArray(viajes.estatus, pendientes))),
    ),
  );
}

export async function editarPiloto(pilotoId: number, _: Estado, form: FormData) {
  return ejecutar(async () => {
    const { pagoDiario, base } = pagoPiloto(form);
    const [antes] = await db
      .select({ pagoDiario: pilotos.pagoDiario })
      .from(pilotos)
      .where(eq(pilotos.id, pilotoId));
    const filas = await db
      .update(pilotos)
      .set({
        nombre: texto(form, "nombre", "Nombre"),
        viaticoPorViaje: numero(form, "viaticoPorViaje", "Viático por viaje"),
        pagoDiario,
        ...(base !== null && { base }),
      })
      .where(eq(pilotos.id, pilotoId))
      .returning({ id: pilotos.id });
    if (filas.length === 0) throw new ErrorCampo("Este piloto ya no existe. Actualiza la página.");
    if (antes && antes.pagoDiario !== pagoDiario) await repreciarPendientes(pilotoId, pagoDiario);
  });
}

// Inactivo: no aparece para viajes nuevos ni adelantos y su app deja de abrir
// (choferes/lib/choferes.ts exige activo). Su historial no se toca.
export async function cambiarActivoPiloto(pilotoId: number, activo: boolean) {
  await exigirSesion();
  if (!Number.isSafeInteger(pilotoId) || typeof activo !== "boolean") return;
  await db.update(pilotos).set({ activo }).where(eq(pilotos.id, pilotoId));
  refresh();
}

// Enlace personal a la app de choferes (/c/<token>). Crear uno nuevo
// reemplaza el anterior, que deja de funcionar.
export async function generarEnlaceChofer(pilotoId: number) {
  await exigirSesion();
  if (!Number.isInteger(pilotoId)) return;
  await db
    .update(pilotos)
    .set({ token: randomBytes(24).toString("base64url") })
    .where(eq(pilotos.id, pilotoId));
  refresh();
}

export async function quitarEnlaceChofer(pilotoId: number) {
  await exigirSesion();
  if (!Number.isInteger(pilotoId)) return;
  await db.update(pilotos).set({ token: null }).where(eq(pilotos.id, pilotoId));
  refresh();
}

export async function crearCamion(_: Estado, form: FormData) {
  return ejecutar(() =>
    db.insert(camiones).values({ placa: texto(form, "placa").toUpperCase() }),
  );
}

export async function editarCamion(camionId: number, _: Estado, form: FormData) {
  return ejecutar(async () => {
    const filas = await db
      .update(camiones)
      .set({ placa: texto(form, "placa", "Placa").toUpperCase() })
      .where(eq(camiones.id, camionId))
      .returning({ id: camiones.id });
    if (filas.length === 0) throw new ErrorCampo("Este camión ya no existe. Actualiza la página.");
  });
}

// Inactivo: no aparece para viajes ni gastos nuevos; su historial no se toca.
export async function cambiarActivoCamion(camionId: number, activo: boolean) {
  await exigirSesion();
  if (!Number.isSafeInteger(camionId) || typeof activo !== "boolean") return;
  await db.update(camiones).set({ activo }).where(eq(camiones.id, camionId));
  refresh();
}

async function exigirPilotoMovimiento(pilotoId: number, actual?: number) {
  const [piloto] = await db.select({ activo: pilotos.activo }).from(pilotos).where(eq(pilotos.id, pilotoId));
  if (!piloto) throw new ErrorCampo("Ese piloto ya no existe. Actualiza la página.");
  if (!piloto.activo && pilotoId !== actual) throw new ErrorCampo("Elige un piloto activo.");
}

export async function crearMovimiento(_: Estado, form: FormData) {
  return ejecutar(async () => {
    const datos = datosMovimiento(form);
    await exigirPilotoMovimiento(datos.pilotoId);
    await db.insert(movimientosPiloto).values(datos);
  });
}

export async function editarMovimiento(original: MovimientoOriginal, _: Estado, form: FormData) {
  return ejecutar(async () => {
    const datos = datosMovimiento(form);
    await exigirPilotoMovimiento(datos.pilotoId, original.pilotoId);
    const filas = await db.update(movimientosPiloto).set(datos).where(condicionMovimiento(original)).returning({ id: movimientosPiloto.id });
    if (!filas.length) throw new ErrorCampo("El movimiento cambió o ya no existe. Actualiza la página.");
  });
}

export async function borrarMovimiento(id: number) {
  await exigirSesion();
  await db.delete(movimientosPiloto).where(eq(movimientosPiloto.id, id));
  refresh();
}

// ---- Caja y cuentas ----

export async function crearMovimientoCaja(_: Estado, form: FormData) {
  return ejecutar(() => db.insert(movimientosCaja).values(datosCaja(form)));
}

export async function editarMovimientoCaja(original: CajaOriginal, _: Estado, form: FormData) {
  return ejecutar(async () => {
    const filas = await db.update(movimientosCaja).set(datosCaja(form)).where(condicionCaja(original)).returning({ id: movimientosCaja.id });
    if (!filas.length) throw new ErrorCampo("El movimiento cambió o ya no existe. Actualiza la página.");
  });
}

export async function borrarMovimientoCaja(id: number) {
  await exigirSesion();
  await db.delete(movimientosCaja).where(eq(movimientosCaja.id, id));
  refresh();
}

/** El administrador confirma un cierre real; jamás se crean cierres al migrar. */
export async function cerrarQuincena(desde: string, hasta: string, huella: string, _: Estado, form: FormData) {
  return ejecutar(async () => {
    const usuario = await exigirAdmin();
    if (!esFecha(desde) || !esFecha(hasta)) throw new ErrorCampo("Periodo inválido.");
    const q = rangoQuincena(desde);
    if (q.desde !== desde || q.hasta !== hasta || hasta > hoyISO())
      throw new ErrorCampo("Solo se puede cerrar una quincena completa que ya haya terminado.");
    if (typeof huella !== "string" || !/^[a-f0-9]{32}$/.test(huella)) throw new ErrorCampo("Actualiza la liquidación.");
    if (form.get("confirmarCierre") !== "on")
      throw new ErrorCampo("Confirma que verificaste los pagos de esta quincena.");
    await db.execute(sql`SELECT tv_cerrar_quincena(${desde}::date,${hasta}::date,${usuario.id},${huella})`);
  });
}
