import { and, asc, between, count, desc, eq, isNotNull, sum } from "drizzle-orm";
import { io } from "next/cache";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import {
  actualizarMontoTarifa,
  actualizarPagoChoferTarifa,
  actualizarPagoDiarioTarifa,
  aplicarTarifaAViajes,
  borrarGasto,
  borrarMovimiento,
  borrarTarifa,
  cambiarActivoCamion,
  cambiarActivoPiloto,
  cerrarQuincena,
  crearCamion,
  crearMovimiento,
  crearPiloto,
  crearTarifa,
  editarCamion,
  editarPiloto,
  generarEnlaceChofer,
  previsualizarTarifa,
  quitarEnlaceChofer,
} from "@/lib/acciones";
import { TIPOS_MOVIMIENTO } from "@/lib/constantes";
import {
  camiones,
  db,
  gastos,
  movimientosPiloto,
  pilotos,
  tarifas,
  viajes,
} from "@/lib/db";
import { paginacion, paramFecha, type Params } from "@/lib/filtros";
import { movimientosEntreFechas, obtenerLiquidaciones } from "@/lib/liquidacion";
import type { Liquidacion, PilotoRecibo } from "@/lib/liquidaciones-calculo";
import { usuarioActual } from "@/lib/sesion";
import {
  cantidad,
  formatoFecha,
  formatoQ,
  hoyISO,
  rangoQuincena,
  rangoSemana,
  textoRango,
} from "@/lib/formato";
import {
  BotonBorrar,
  EnlaceChofer,
  Formulario,
  MontoEditable,
} from "@/components/interactivos";
import { AplicarTarifa, BotonActivo, BotonEditar, CamposFormaPago } from "@/components/dialogos";
import { EditarAdelanto, EditarPago, EditarTarifa } from "@/components/editar-registros";
import { Paginacion } from "@/components/paginacion";
import {
  Avatar,
  Campo,
  Cargando,
  claseContenedorTabla,
  claseFila,
  claseInput,
  claseTabla,
  claseTarjetaMovil,
  claseThead,
  Encabezado,
  Filtros,
  Icono,
  Insignia,
  Monto,
  Nota,
  PanelAlta,
  Pastilla,
  Tarjeta,
  Vacio,
} from "@/components/ui";

export default function Page(props: PageProps<"/choferes">) {
  return (
    <div className="space-y-6 animate-entrada">
      <Encabezado
        eyebrow="Personal y flota"
        icono="usuarios"
        titulo="Tarifario y choferes"
        descripcion="Liquidación de pilotos, tarifas por destino y flota"
      />
      <Suspense fallback={<Cargando />}>
        <Contenido searchParams={props.searchParams} />
      </Suspense>
    </div>
  );
}

// Input de monto con prefijo "Q" dentro del campo.
function EntradaQ({ children }: { children: ReactNode }) {
  return (
    <span className="relative flex sm:inline-flex">
      <span
        aria-hidden
        className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-sm font-medium text-suave"
      >
        Q
      </span>
      {children}
    </span>
  );
}

const claseEntradaQ = `${claseInput} w-32 pl-7 tabular-nums max-sm:w-full`;

// Etiqueta pequeña en mayúsculas (cabeceras de grupo, montos en tarjetas).
function Etiqueta({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <p className={`text-eyebrow font-semibold uppercase tracking-[0.1em] text-tenue ${className}`}>{children}</p>
  );
}

// Dirección pública de la app de choferes; cada chofer entra con <url>/c/<token>.
function urlAppChoferes() {
  return (process.env.CHOFERES_URL || "http://localhost:3001").replace(/\/+$/, "");
}

async function Contenido({ searchParams }: { searchParams: Promise<Params> }) {
  const sp = await searchParams;
  // La fecha de hoy se lee por visita, no en el prerender (Cache Components).
  await io();

  // A los pilotos se les paga cada 15 y fin de mes: por defecto, la quincena de hoy.
  const hoy = hoyISO();
  const quincena = rangoQuincena(hoy);
  // Si falta alguna fecha o no es válida, se usa la quincena completa.
  const pedidaA = paramFecha(sp, "fechaDesde");
  const pedidaB = paramFecha(sp, "fechaHasta");
  const [fechaA, fechaB] =
    pedidaA && pedidaB ? [pedidaA, pedidaB] : [quincena.desde, quincena.hasta];
  const [desde, hasta] = fechaA <= fechaB ? [fechaA, fechaB] : [fechaB, fechaA];

  // Tarifario y adelantos/préstamos se traen por páginas; pilotos y camiones
  // son pocos (la flota) y se usan completos en los selectores.
  const enPeriodo = movimientosEntreFechas(desde, hasta);
  // Pagos por viaje (gasto "Pago piloto" de un viaje) hechos en el periodo.
  const pagosEnPeriodo = and(isNotNull(gastos.viajeId), between(gastos.fecha, desde, hasta));
  const [listaPilotos, listaCamiones, [{ nTarifas }], { liquidaciones, segmentos }, usuario, [resumenMovs], [resumenPagos]] =
    await Promise.all([
      db.select().from(pilotos).orderBy(asc(pilotos.nombre)),
      db.select().from(camiones).orderBy(asc(camiones.placa)),
      db.select({ nTarifas: count() }).from(tarifas),
      obtenerLiquidaciones(desde, hasta),
      usuarioActual(),
      db
        .select({ n: count(), monto: sum(movimientosPiloto.monto).mapWith(Number) })
        .from(movimientosPiloto)
        .where(enPeriodo),
      db
        .select({ n: count(), monto: sum(gastos.monto).mapWith(Number) })
        .from(gastos)
        .where(pagosEnPeriodo),
    ]);

  // Páginas: ?paginaTarifas=2 y ?paginaAdelantos=3 (cada lista por su cuenta).
  const pagTarifas = paginacion(sp, "paginaTarifas");
  const pagMovs = paginacion(sp, "paginaAdelantos");
  const pagPagos = paginacion(sp, "paginaPagos");
  const { porPagina } = pagTarifas;
  const acotar = (p: number, n: number) => Math.min(p, Math.max(1, Math.ceil(n / porPagina)));
  const paginaTarifas = acotar(pagTarifas.pagina, nTarifas);
  const paginaMovs = acotar(pagMovs.pagina, resumenMovs.n);
  const paginaPagos = acotar(pagPagos.pagina, resumenPagos.n);
  const [listaTarifas, movimientos, pagosViaje] = await Promise.all([
    db
      .select()
      .from(tarifas)
      .orderBy(asc(tarifas.destino), asc(tarifas.producto))
      .limit(porPagina)
      .offset((paginaTarifas - 1) * porPagina),
    db
      .select()
      .from(movimientosPiloto)
      .where(enPeriodo)
      .orderBy(desc(movimientosPiloto.fecha), desc(movimientosPiloto.id))
      .limit(porPagina)
      .offset((paginaMovs - 1) * porPagina),
    db
      .select({
        id: gastos.id,
        fecha: gastos.fecha,
        monto: gastos.monto,
        pagadoPor: gastos.pagadoPor,
        pedido: viajes.pedido,
        destino: viajes.destino,
        estatus: viajes.estatus,
        piloto: pilotos.nombre,
      })
      .from(gastos)
      .innerJoin(viajes, eq(gastos.viajeId, viajes.id))
      .leftJoin(pilotos, eq(viajes.pilotoId, pilotos.id))
      .where(pagosEnPeriodo)
      .orderBy(desc(gastos.fecha), desc(gastos.id))
      .limit(porPagina)
      .offset((paginaPagos - 1) * porPagina),
  ]);
  const clavesPagina = ["paginaTarifas", "paginaAdelantos", "paginaPagos"];


  const appChoferes = urlAppChoferes();
  const enlaceDe = (p: typeof pilotos.$inferSelect) =>
    p.token ? `${appChoferes}/c/${p.token}` : null;
  const controlEnlace = (p: typeof pilotos.$inferSelect) => (
    <EnlaceChofer
      nombre={p.nombre}
      enlace={enlaceDe(p)}
      generar={generarEnlaceChofer.bind(null, p.id)}
      quitar={quitarEnlaceChofer.bind(null, p.id)}
    />
  );

  const periodoCompleto = rangoQuincena(desde);
  const unaQuincena = periodoCompleto.desde === desde && periodoCompleto.hasta === hasta;
  const cerrado = segmentos.length > 0 && segmentos.every((s) => s.cerrado);
  const pilotosActivos = listaPilotos.filter((p) => p.activo);
  const totalLiquido = liquidaciones.reduce((s, l) => s + l.calculo.liquido, 0);
  const totalViajes = liquidaciones.reduce((s, l) => s + l.calculo.cantidadViajes, 0);
  const totalDescuentos = liquidaciones.reduce(
    (s, l) => s + l.calculo.adelantos + l.calculo.prestamos + l.calculo.pagadoPorViaje,
    0,
  );
  const rango = textoRango(desde, hasta);
  const semana = rangoSemana(hoy);
  const aplicarTarifa = (t: typeof tarifas.$inferSelect) => (
    <AplicarTarifa
      destino={t.destino}
      producto={t.producto}
      monto={t.monto}
      pagoChofer={t.pagoChofer}
      pagoDiario={t.pagoDiario}
      desde={desde}
      hasta={hasta}
      previsualizar={previsualizarTarifa.bind(null, t.id)}
      aplicar={aplicarTarifaAViajes.bind(null, t.id)}
    />
  );
  const accionesPiloto = (p: typeof pilotos.$inferSelect) => (
    <div className="flex flex-wrap gap-2">
      <BotonEditar
        texto="Editar"
        etiqueta={`Editar a ${p.nombre}`}
        titulo={`Editar a ${p.nombre}`}
        descripcion="El viático, la forma de pago y la base se usan en liquidaciones abiertas. Los cierres anteriores conservan sus valores. Si cambias la forma de pago, sus viajes programados o en ruta pasan al precio que le toca."
        accion={editarPiloto.bind(null, p.id)}
      >
        <div className="col-span-2">
          <Campo etiqueta="Nombre">
            <input name="nombre" required defaultValue={p.nombre} autoComplete="off" autoCapitalize="words" className={claseInput} />
          </Campo>
        </div>
        <Campo etiqueta="Viático por viaje">
          <EntradaQ>
            <input name="viaticoPorViaje" type="number" inputMode="decimal" step="0.01" min="0" required defaultValue={p.viaticoPorViaje} className={claseEntradaQ} />
          </EntradaQ>
        </Campo>
        <CamposFormaPago pagoDiario={p.pagoDiario} base={p.base} />
      </BotonEditar>
      <BotonActivo
        activo={p.activo}
        nombre={p.nombre}
        accion={cambiarActivoPiloto.bind(null, p.id, !p.activo)}
        consecuencia="No aparecerá para viajes nuevos ni adelantos y su enlace a la app dejará de abrir. Sus viajes pendientes siguen asignados: cámbialos con Editar si hace falta."
      />
    </div>
  );
  const atajos = [
    { texto: "Esta quincena", corto: "Quincena", ...quincena },
    { texto: "Quincena anterior", corto: "Anterior", ...rangoQuincena(hoy, -1) },
    { texto: "Esta semana", corto: "Semana", desde: semana.lunes, hasta: semana.domingo },
  ];

  return (
    <>
      <Tarjeta
        titulo="Liquidación de pilotos"
        icono="billetera"
        descripcion={`Del ${formatoFecha(desde)} al ${formatoFecha(hasta)}`}
        acciones={
          <Filtros
            key={`${desde}|${hasta}`}
            action="/choferes"
            boton="Calcular"
            activos={desde !== quincena.desde || hasta !== quincena.hasta}
          >
            <Campo etiqueta="Desde">
              <input name="fechaDesde" type="date" required defaultValue={desde} className={claseInput} />
            </Campo>
            <Campo etiqueta="Hasta">
              <input name="fechaHasta" type="date" required defaultValue={hasta} className={claseInput} />
            </Campo>
          </Filtros>
        }
      >
        <div className="space-y-5">
          <nav aria-label="Periodos rápidos" className="grid grid-cols-3 gap-2 sm:flex sm:flex-wrap">
            {atajos.map((a) => {
              const actual = a.desde === desde && a.hasta === hasta;
              return (
                <Link
                  key={a.texto}
                  href={`/choferes?fechaDesde=${a.desde}&fechaHasta=${a.hasta}`}
                  aria-current={actual ? "true" : undefined}
                  className={`flex min-h-11 flex-col items-center justify-center rounded-interno px-2 py-1.5 text-center text-sm leading-tight font-medium ring-1 ring-inset transition-colors sm:min-h-10 sm:flex-row sm:gap-1.5 sm:rounded-full sm:px-3.5 sm:py-0 ${
                    actual
                      ? "panel-oscuro text-white ring-transparent"
                      : "bg-superficie text-suave shadow-tarjeta ring-borde [@media(hover:hover)]:hover:bg-white [@media(hover:hover)]:hover:text-tinta"
                  }`}
                >
                  <span className="sm:hidden">{a.corto}</span>
                  <span className="max-sm:hidden">{a.texto}</span>
                  <span className={`whitespace-nowrap text-xs tabular-nums ${actual ? "text-plata" : "text-tenue"}`}>
                    {textoRango(a.desde, a.hasta).replace(/ \d{4}/g, "")}
                  </span>
                </Link>
              );
            })}
          </nav>

          <Nota>
            {cerrado ? "Periodo cerrado: los cálculos guardados no pueden cambiar." : "Cálculo provisional: las quincenas abiertas aún pueden cambiar."}
            {" "}La base se suma por cada quincena completa; los rangos parciales no incluyen base.
          </Nota>
          {usuario?.esAdmin && unaQuincena && segmentos.length === 1 && !cerrado && hasta <= hoy && (
            <BotonEditar
              etiqueta="Cerrar quincena"
              texto="Cerrar quincena"
              icono="check"
              titulo="Confirmar cierre de liquidación"
              descripcion="Confirma únicamente si ya verificaste y liquidaste a los pilotos. Se guardan los importes y se bloquean cambios a viajes, pagos y adelantos de esta quincena."
              accion={cerrarQuincena.bind(null, desde, hasta, segmentos[0].huella)}
              textoBoton="Cerrar quincena"
            >
              <label className="col-span-2 flex items-center gap-2 text-sm">
                <input type="checkbox" name="confirmarCierre" required />
                Confirmo que verifiqué y liquidé este periodo.
              </label>
            </BotonEditar>
          )}
          {liquidaciones.length > 0 && (
            <dl className="grid grid-cols-2 overflow-hidden rounded-interno bg-white/50 ring-1 ring-borde ring-inset sm:grid-cols-3">
              <div className="panel-oscuro relative isolate col-span-2 overflow-hidden px-4 py-3.5 text-white sm:col-span-1">
                <div aria-hidden className="franjas-diagonales absolute inset-y-0 right-0 -z-10 w-2/3 opacity-70" />
                <dt className="text-eyebrow font-semibold uppercase tracking-[0.1em] text-plata">
                  Líquido a pagar
                </dt>
                <dd className="mt-1 text-kpi font-semibold tracking-tight tabular-nums">
                  {totalLiquido < 0 ? "−" : ""}
                  {formatoQ(Math.abs(totalLiquido))}
                </dd>
                <span aria-hidden className="franja-marca absolute inset-x-4 bottom-0 h-px" />
              </div>
              <div className="px-4 py-3.5">
                <dt className="text-eyebrow font-semibold uppercase tracking-[0.1em] text-tenue">Entregados</dt>
                <dd className="mt-1 text-xl font-semibold tracking-tight text-tinta tabular-nums sm:text-kpi">
                  {totalViajes}{" "}
                  <span className="text-sm font-medium tracking-normal text-tenue">
                    {totalViajes === 1 ? "viaje" : "viajes"}
                  </span>
                </dd>
              </div>
              <div className="border-l border-borde px-4 py-3.5">
                <dt className="text-eyebrow font-semibold uppercase tracking-[0.1em] text-tenue">Descuentos</dt>
                <dd className="mt-1 text-xl tracking-tight sm:text-kpi">
                  {totalDescuentos > 0 ? (
                    <Monto valor={totalDescuentos} tipo="salida" />
                  ) : (
                    <span className="font-semibold text-tinta tabular-nums">{formatoQ(0)}</span>
                  )}
                </dd>
              </div>
            </dl>
          )}

          <Nota>
            Solo cuentan los viajes <b>Entregados</b>, en el periodo del <b>día en que se entregaron</b>;
            cada uno se paga según el tarifario de su destino. Adelantos y préstamos se descuentan
            según su fecha, y los viajes que ya se pagaron por día (botón Pagar en Viajes) se
            descuentan para no pagarlos dos veces. Los pilotos que <b>cobran diario</b> no llevan base
            y solo tienen recibo si hubo viajes o descuentos en el periodo.
          </Nota>

          <div className={liquidaciones.length === 1 ? "grid items-start gap-5 lg:grid-cols-2" : "space-y-5"}>
          {liquidaciones.length === 0 ? (
            pilotosActivos.length > 0 ? (
              <Vacio icono="usuarios" titulo="Nada que liquidar en este periodo">
                Los pilotos activos cobran diario y no tienen viajes entregados ni descuentos en estas fechas.
              </Vacio>
            ) : (
              <Vacio icono="usuarios" titulo="Sin pilotos activos">
                Agrega pilotos en la sección Pilotos para calcular su liquidación.
              </Vacio>
            )
          ) : liquidaciones.length === 1 ? (
            <Recibo
              piloto={liquidaciones[0].piloto}
              calculo={liquidaciones[0].calculo}
              rango={rango}
            />
          ) : (
            <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
              {liquidaciones.map((l) => (
                <Recibo
                  key={l.piloto.id}
                  piloto={l.piloto}
                  calculo={l.calculo}
                  rango={rango}
                />
              ))}
            </div>
          )}

          {listaPilotos.length > 0 && (
            <div className="space-y-5">
            {pilotosActivos.length > 0 && (
            <PanelAlta
              titulo="Registrar adelanto o préstamo"
              descripcion="Se descuenta de la liquidación del periodo en que cae su fecha."
            >
              <Formulario accion={crearMovimiento} textoBoton="Registrar">
                <Campo etiqueta="Piloto">
                  <select name="pilotoId" required defaultValue="" className={`${claseInput} sm:min-w-40`}>
                    <option value="" disabled>Elige…</option>
                    {pilotosActivos.map((p) => (
                      <option key={p.id} value={p.id}>{p.nombre}</option>
                    ))}
                  </select>
                </Campo>
                <Campo etiqueta="Tipo">
                  <select name="tipo" className={claseInput}>
                    {TIPOS_MOVIMIENTO.map((t) => (
                      <option key={t} value={t}>
                        {t === "Adelanto" ? "Adelanto" : "Préstamo"}
                      </option>
                    ))}
                  </select>
                </Campo>
                <Campo etiqueta="Fecha" ancho>
                  <input name="fecha" type="date" required defaultValue={hoyISO()} className={claseInput} />
                </Campo>
                <Campo etiqueta="Monto">
                  <EntradaQ>
                    <input
                      name="monto"
                      type="number"
                      inputMode="decimal"
                      step="0.01"
                      min="0.01"
                      required
                      placeholder="0.00"
                      className={claseEntradaQ}
                    />
                  </EntradaQ>
                </Campo>
                <Campo etiqueta="Nota">
                  <input name="descripcion" placeholder="Opcional" autoComplete="off" className={`${claseInput} w-48`} />
                </Campo>
              </Formulario>
            </PanelAlta>
            )}
            <ListaMovimientos
              movimientos={movimientos}
              pilotos={listaPilotos}
              rango={rango}
              total={resumenMovs.n}
              monto={resumenMovs.monto ?? 0}
              paginacion={
                <Paginacion
                  ruta="/choferes"
                  sp={sp}
                  total={resumenMovs.n}
                  pagina={paginaMovs}
                  porPagina={porPagina}
                  clave="paginaAdelantos"
                  reiniciar={clavesPagina}
                />
              }
            />
            <ListaPagosViaje
              pagos={pagosViaje}
              rango={rango}
              total={resumenPagos.n}
              monto={resumenPagos.monto ?? 0}
              paginacion={
                <Paginacion
                  ruta="/choferes"
                  sp={sp}
                  total={resumenPagos.n}
                  pagina={paginaPagos}
                  porPagina={porPagina}
                  clave="paginaPagos"
                  reiniciar={clavesPagina}
                />
              }
            />
            </div>
          )}
          </div>
        </div>
      </Tarjeta>

      <Tarjeta
        titulo="Tarifario"
        icono="pin"
        flush
        extra={nTarifas > 0 ? <Pastilla>{nTarifas}</Pastilla> : undefined}
      >
        {nTarifas === 0 ? (
          <Vacio icono="pin" titulo="Sin tarifas">
            Agrega el primer destino con el formulario de abajo.
          </Vacio>
        ) : (
          <>
            {/* Celular: una tarjeta por destino con sus dos montos. */}
            <ul className="space-y-2.5 p-3 sm:hidden">
              {listaTarifas.map((t) => (
                <li key={t.id} className={`${claseTarjetaMovil} space-y-3`}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-start gap-2.5">
                      <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg bg-marca-50 text-marca ring-1 ring-marca/15">
                        <Icono nombre="pin" className="size-4" />
                      </span>
                      <div className="min-w-0">
                        <p className="font-semibold leading-snug text-tinta wrap-break-word">{t.destino}</p>
                        <p className="text-xs leading-5 text-tenue wrap-break-word">{t.producto}</p>
                      </div>
                    </div>
                    <span className="-mt-1 -mr-1 flex shrink-0">
                      {aplicarTarifa(t)}
                      <EditarTarifa tarifa={t} />
                      <BotonBorrar
                        accion={borrarTarifa.bind(null, t.id)}
                        pregunta={`¿Borrar la tarifa a ${t.destino} (${t.producto})?`}
                      />
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5 border-t border-dashed border-borde pt-3">
                    <div className="col-span-2 min-w-0 space-y-1.5 [&>span]:w-full [&_input]:w-full">
                      <Etiqueta>Tarifa flete</Etiqueta>
                      <MontoEditable
                        monto={t.monto}
                        etiqueta={`Tarifa flete a ${t.destino}, ${t.producto}`}
                        accion={actualizarMontoTarifa.bind(null, t.id)}
                      />
                    </div>
                    <div className="min-w-0 space-y-1.5 [&>span]:w-full [&_input]:w-full">
                      <Etiqueta>Chofer con base</Etiqueta>
                      <MontoEditable
                        monto={t.pagoChofer}
                        etiqueta={`Pago a chofer con base a ${t.destino}, ${t.producto}`}
                        accion={actualizarPagoChoferTarifa.bind(null, t.id)}
                      />
                    </div>
                    <div className="min-w-0 space-y-1.5 [&>span]:w-full [&_input]:w-full">
                      <Etiqueta>Chofer diario</Etiqueta>
                      <MontoEditable
                        monto={t.pagoDiario}
                        etiqueta={`Pago a chofer diario a ${t.destino}, ${t.producto}`}
                        accion={actualizarPagoDiarioTarifa.bind(null, t.id)}
                      />
                    </div>
                  </div>
                </li>
              ))}
            </ul>
            <div className={`${claseContenedorTabla} max-sm:hidden`}>
              <table className={claseTabla}>
                <thead className={claseThead}>
                  <tr>
                    <th>Destino</th>
                    <th>Producto</th>
                    <th className="text-right">Tarifa flete</th>
                    <th className="text-right">Chofer con base</th>
                    <th className="text-right">Chofer diario</th>
                    <th className="w-32">
                      <span className="sr-only">Acciones</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {listaTarifas.map((t) => (
                    <tr key={t.id} className={claseFila}>
                      <td>
                        <span className="inline-flex items-center gap-2.5 font-semibold text-tinta">
                          <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-marca-50 text-marca ring-1 ring-marca/15">
                            <Icono nombre="pin" className="size-3.5" />
                          </span>
                          {t.destino}
                        </span>
                      </td>
                      <td className="text-tenue">{t.producto}</td>
                      <td className="text-right">
                        <MontoEditable
                          monto={t.monto}
                          etiqueta={`Tarifa flete a ${t.destino}, ${t.producto}`}
                          accion={actualizarMontoTarifa.bind(null, t.id)}
                        />
                      </td>
                      <td className="text-right">
                        <MontoEditable
                          monto={t.pagoChofer}
                          etiqueta={`Pago a chofer con base a ${t.destino}, ${t.producto}`}
                          accion={actualizarPagoChoferTarifa.bind(null, t.id)}
                        />
                      </td>
                      <td className="text-right">
                        <MontoEditable
                          monto={t.pagoDiario}
                          etiqueta={`Pago a chofer diario a ${t.destino}, ${t.producto}`}
                          accion={actualizarPagoDiarioTarifa.bind(null, t.id)}
                        />
                      </td>
                      <td className="w-32 text-right whitespace-nowrap">
                        {aplicarTarifa(t)}
                        <EditarTarifa tarifa={t} />
                        <BotonBorrar
                          accion={borrarTarifa.bind(null, t.id)}
                          pregunta={`¿Borrar la tarifa a ${t.destino} (${t.producto})?`}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Paginacion
              ruta="/choferes"
              sp={sp}
              total={nTarifas}
              pagina={paginaTarifas}
              porPagina={porPagina}
              clave="paginaTarifas"
              reiniciar={clavesPagina}
            />
          </>
        )}
        <div className="space-y-3 border-t border-borde p-4 sm:p-5">
          <PanelAlta titulo="Nueva tarifa">
            <Formulario accion={crearTarifa} textoBoton="Agregar tarifa">
              <Campo etiqueta="Destino">
                <input name="destino" required autoComplete="off" className={`${claseInput} w-44`} />
              </Campo>
              <Campo etiqueta="Producto">
                <input name="producto" required autoComplete="off" className={`${claseInput} w-40`} />
              </Campo>
              <Campo etiqueta="Tarifa flete">
                <EntradaQ>
                  <input
                    name="monto"
                    type="number"
                    inputMode="decimal"
                    step="0.01"
                    min="0"
                    required
                    placeholder="0.00"
                    className={claseEntradaQ}
                  />
                </EntradaQ>
              </Campo>
              <Campo etiqueta="Chofer con base">
                <EntradaQ>
                  <input
                    name="pagoChofer"
                    type="number"
                    inputMode="decimal"
                    step="0.01"
                    min="0"
                    required
                    defaultValue="150"
                    className={claseEntradaQ}
                  />
                </EntradaQ>
              </Campo>
              <Campo etiqueta="Chofer diario">
                <EntradaQ>
                  <input
                    name="pagoDiario"
                    type="number"
                    inputMode="decimal"
                    step="0.01"
                    min="0"
                    required
                    defaultValue="150"
                    className={claseEntradaQ}
                  />
                </EntradaQ>
              </Campo>
            </Formulario>
          </PanelAlta>
          <Nota tono="ayuda">
            Cada viaje toma el pago <b>con base</b> o <b>diario</b> según cómo cobra su piloto, al
            registrarlo o asignarlo. Cambiar la tarifa solo afecta a los viajes nuevos. Para corregir viajes ya
            registrados usa el botón <Icono nombre="recargar" className="inline size-3.5 align-[-2px]" /> de
            cada tarifa.
          </Nota>
        </div>
      </Tarjeta>

      <div className="grid items-start gap-6 xl:grid-cols-2">
        <Tarjeta
          titulo="Pilotos"
          icono="usuarios"
          flush
          extra={<Pastilla>{listaPilotos.length}</Pastilla>}
        >
          {listaPilotos.length === 0 ? (
            <Vacio icono="usuarios" titulo="Sin pilotos">
              Registra al primer piloto con el formulario de abajo.
            </Vacio>
          ) : (
            <>
              {/* Celular: lista compacta. */}
              <ul className="divide-y divide-borde sm:hidden">
                {listaPilotos.map((p) => (
                  <li key={p.id} className={`space-y-3 px-4 py-3.5 ${p.activo ? "" : "bg-fondo"}`}>
                    <div className="flex items-center gap-3">
                      <Avatar nombre={p.nombre} />
                      <div className="min-w-0 flex-1">
                        <p className="font-medium leading-snug text-tinta wrap-break-word">{p.nombre}</p>
                        {!p.activo && (
                          <span className="mt-1 inline-block">
                            <Insignia>Inactivo</Insignia>
                          </span>
                        )}
                      </div>
                      <dl className="shrink-0 space-y-0.5 text-right text-xs">
                        <div className="flex items-baseline justify-end gap-1.5">
                          <dt className="text-tenue">Viático</dt>
                          <dd className="font-semibold text-tinta tabular-nums">{formatoQ(p.viaticoPorViaje)}</dd>
                        </div>
                        <div className="flex items-baseline justify-end gap-1.5">
                          <dt className="text-tenue">Base</dt>
                          <dd className="font-semibold text-tinta tabular-nums">
                            {p.pagoDiario ? <SinBase /> : formatoQ(p.base)}
                          </dd>
                        </div>
                      </dl>
                    </div>
                    {p.activo && controlEnlace(p)}
                    {accionesPiloto(p)}
                  </li>
                ))}
              </ul>
              <div className={`${claseContenedorTabla} max-sm:hidden`}>
                <table className={claseTabla}>
                  <thead className={claseThead}>
                    <tr>
                      <th>Nombre</th>
                      <th className="text-right">Viático/viaje</th>
                      <th className="text-right">Base</th>
                    </tr>
                  </thead>
                  {listaPilotos.map((p) => (
                    <tbody key={p.id} className={`${claseFila} ${p.activo ? "" : "bg-fondo"}`}>
                      <tr className="[&>td]:pb-2!">
                        <td>
                          <span className="inline-flex flex-wrap items-center gap-2 font-medium text-tinta">
                            <Avatar nombre={p.nombre} />
                            {p.nombre}
                            {!p.activo && <Insignia>Inactivo</Insignia>}
                          </span>
                        </td>
                        <td className="whitespace-nowrap text-right font-medium tabular-nums">{formatoQ(p.viaticoPorViaje)}</td>
                        <td className="whitespace-nowrap text-right font-medium tabular-nums">
                          {p.pagoDiario ? <SinBase /> : formatoQ(p.base)}
                        </td>
                      </tr>
                      <tr>
                        <td colSpan={3} className="space-y-3 pt-0! pb-3.5!">
                          {p.activo && controlEnlace(p)}
                          {accionesPiloto(p)}
                        </td>
                      </tr>
                    </tbody>
                  ))}
                </table>
              </div>
            </>
          )}
          <div className="border-t border-borde p-4 sm:p-5">
            <PanelAlta titulo="Nuevo piloto">
              <Formulario accion={crearPiloto} textoBoton="Agregar piloto">
                <Campo etiqueta="Nombre" ancho>
                  <input name="nombre" required autoComplete="off" autoCapitalize="words" className={`${claseInput} w-44`} />
                </Campo>
                <Campo etiqueta="Viático por viaje">
                  <EntradaQ>
                    <input
                      name="viaticoPorViaje"
                      type="number"
                      inputMode="decimal"
                      step="0.01"
                      min="0"
                      defaultValue="75"
                      className={`${claseInput} w-28 pl-7 tabular-nums max-sm:w-full`}
                    />
                  </EntradaQ>
                </Campo>
                <CamposFormaPago base="1500" anchoBase="w-28 max-sm:w-full" />
              </Formulario>
            </PanelAlta>
          </div>
        </Tarjeta>

        <Tarjeta
          titulo="Camiones"
          icono="camion"
          extra={<Pastilla>{listaCamiones.length}</Pastilla>}
        >
          <div className="space-y-4">
            {listaCamiones.length === 0 ? (
              <Vacio icono="camion" titulo="Sin camiones">
                Registra la placa del primer camión de la flota.
              </Vacio>
            ) : (
              <ul className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                {listaCamiones.map((c) => (
                  <li
                    key={c.id}
                    className={`flex flex-col items-center gap-2.5 rounded-interno px-3 pt-3.5 pb-3 ring-1 ring-borde ${c.activo ? "bg-linear-to-b from-white to-fondo" : "bg-fondo"}`}
                  >
                    <PlacaGuatemala placa={c.placa} />
                    {c.activo ? (
                      <span className="inline-flex items-center gap-1.5 text-xs text-tenue">
                        <Icono nombre="camion" className="size-3.5 text-suave" />
                        Camión
                      </span>
                    ) : (
                      <Insignia>Inactivo</Insignia>
                    )}
                    <div className="flex flex-col items-center gap-1.5">
                      <BotonEditar
                        texto="Editar"
                        etiqueta={`Editar el camión ${c.placa}`}
                        titulo={`Editar camión ${c.placa}`}
                        descripcion="La placa nueva se ve también en los viajes y gastos que ya tiene."
                        accion={editarCamion.bind(null, c.id)}
                      >
                        <div className="col-span-2">
                          <Campo etiqueta="Placa">
                            <input
                              name="placa"
                              required
                              defaultValue={c.placa}
                              autoComplete="off"
                              autoCapitalize="characters"
                              spellCheck={false}
                              className={`${claseInput} font-mono tracking-wider uppercase`}
                            />
                          </Campo>
                        </div>
                      </BotonEditar>
                      <BotonActivo
                        activo={c.activo}
                        nombre={`el camión ${c.placa}`}
                        accion={cambiarActivoCamion.bind(null, c.id, !c.activo)}
                        consecuencia="No aparecerá para viajes ni gastos nuevos. Sus viajes pendientes siguen asignados: cámbialos con Editar si hace falta."
                      />
                    </div>
                  </li>
                ))}
              </ul>
            )}
            <PanelAlta titulo="Nuevo camión">
              <Formulario accion={crearCamion} textoBoton="Agregar camión">
                <Campo etiqueta="Placa" ancho>
                  <input
                    name="placa"
                    required
                    placeholder="C123ABC"
                    autoComplete="off"
                    autoCapitalize="characters"
                    spellCheck={false}
                    className={`${claseInput} w-36 font-mono tracking-wider uppercase`}
                  />
                </Campo>
              </Formulario>
            </PanelAlta>
          </div>
        </Tarjeta>
      </div>
    </>
  );
}

// Placa estilo Guatemala: banda azul superior con el nombre del país.
function PlacaGuatemala({ placa }: { placa: string }) {
  return (
    <span className="inline-flex w-full max-w-36 flex-col overflow-hidden rounded-md bg-white shadow-control ring-[1.5px] ring-tinta/70">
      <span
        aria-hidden
        className="bg-marca py-0.5 text-center text-[8px] leading-3 font-bold tracking-[0.3em] text-white"
      >
        GUATEMALA
      </span>
      <span className="px-2 py-1.5 text-center font-mono text-lg leading-6 font-bold tracking-[0.14em] whitespace-nowrap text-tinta">
        {placa}
      </span>
    </span>
  );
}

// Marca en la cabecera oscura del recibo (Inactivo, Cobra diario).
function ChipRecibo({ children }: { children: ReactNode }) {
  return (
    <span className="shrink-0 rounded-full bg-white/15 px-2 py-0.5 text-[11px] font-semibold tracking-normal text-plata ring-1 ring-white/20">
      {children}
    </span>
  );
}

// En la lista de pilotos, en lugar de la base de quien cobra diario.
function SinBase() {
  return (
    <span className="font-medium text-tenue" title="Cobra cada viaje con el botón Pagar en Viajes; no lleva base">
      Cobra diario
    </span>
  );
}

// Línea de recibo: etiqueta, guía punteada y monto.
function LineaRecibo({
  etiqueta,
  detalle,
  children,
}: {
  etiqueta: string;
  detalle?: string;
  children: ReactNode;
}) {
  return (
    <div className="py-1.5">
      <div className="flex items-baseline gap-2">
        <dt className="min-w-0 text-sm text-tinta">{etiqueta}</dt>
        <span aria-hidden className="min-w-4 flex-1 border-b border-dotted border-borde-fuerte" />
        <dd className="shrink-0 text-sm whitespace-nowrap tabular-nums">{children}</dd>
      </div>
      {detalle && <p className="text-xs leading-4 text-tenue tabular-nums">{detalle}</p>}
    </div>
  );
}

function Recibo({
  piloto,
  calculo,
  rango,
}: {
  piloto: PilotoRecibo;
  rango: string;
  calculo: Liquidacion;
}) {
  const { cantidadViajes, pagoViajes, viaticos, base, total, adelantos, prestamos, viajesPagados, pagadoPorViaje, liquido } =
    calculo;
  const descuentos = adelantos + prestamos + pagadoPorViaje;
  const pct = (v: number) => (total > 0 ? Math.min(100, Math.max(0, (v / total) * 100)) : 0);
  const negativo = liquido < 0;
  const descuento = (monto: number) =>
    monto > 0 ? (
      <Monto valor={monto} tipo="salida" className="font-medium" />
    ) : (
      <span className="text-tenue">{formatoQ(0)}</span>
    );

  return (
    <article
      data-destello
      className="revelar relative flex flex-col overflow-hidden rounded-interno bg-superficie shadow-tarjeta ring-1 ring-borde transition-[box-shadow,translate] duration-300 [@media(hover:hover)]:hover:-translate-y-0.5 [@media(hover:hover)]:hover:shadow-elevada"
    >
      <header className="panel-oscuro relative isolate flex items-center gap-3 overflow-hidden px-4 py-3.5 text-white">
        <div aria-hidden className="franjas-diagonales absolute inset-y-0 right-0 -z-10 w-2/3 opacity-70" />
        <Avatar nombre={piloto.nombre} oscuro />
        <div className="min-w-0 flex-1">
          <h3 className="flex items-center gap-2 font-display text-lg leading-tight font-semibold tracking-tight">
            <span className="truncate">{piloto.nombre}</span>
            {!piloto.activo && <ChipRecibo>Inactivo</ChipRecibo>}
            {piloto.pagoDiario && <ChipRecibo>Cobra diario</ChipRecibo>}
          </h3>
          <p className="mt-0.5 text-xs leading-snug text-plata">
            <span className="tabular-nums">{cantidad(cantidadViajes, "viaje entregado", "viajes entregados")}</span>
            {" · "}
            {rango}
          </p>
        </div>
        <div aria-hidden className="franja-marca absolute inset-x-0 bottom-0 h-px" />
      </header>

      <div className="px-4 pt-3.5 pb-3">
        <Etiqueta>Devengado</Etiqueta>
        <dl className="mt-1">
          <LineaRecibo etiqueta="Pago por viajes" detalle="Según destino">
            <span className="font-medium text-tinta">{formatoQ(pagoViajes)}</span>
          </LineaRecibo>
          <LineaRecibo
            etiqueta="Viáticos"
            detalle="Según quincena"
          >
            <span className="font-medium text-tinta">{formatoQ(viaticos)}</span>
          </LineaRecibo>
          <LineaRecibo etiqueta="Base" detalle={piloto.pagoDiario ? "Cobra diario: no lleva base" : "Quincenas completas"}>
            {piloto.pagoDiario ? (
              <span className="text-tenue">No aplica</span>
            ) : (
              <span className="font-medium text-tinta">{formatoQ(base)}</span>
            )}
          </LineaRecibo>
        </dl>
        <div className="mt-1.5 flex items-baseline justify-between gap-3 border-t border-borde pt-2.5">
          <span className="text-sm font-semibold text-tinta">Total devengado</span>
          <span className="text-base font-semibold text-tinta tabular-nums">{formatoQ(total)}</span>
        </div>

        <Etiqueta className="mt-4">Descuentos</Etiqueta>
        <dl className="mt-1">
          <LineaRecibo etiqueta="Adelanto de viático">{descuento(adelantos)}</LineaRecibo>
          <LineaRecibo etiqueta="Descuento de préstamo">{descuento(prestamos)}</LineaRecibo>
          {viajesPagados > 0 && (
            <LineaRecibo
              etiqueta="Ya pagado por viaje"
              detalle={`${viajesPagados} de ${cantidad(cantidadViajes, "viaje", "viajes")} pagados el día`}
            >
              {descuento(pagadoPorViaje)}
            </LineaRecibo>
          )}
        </dl>

        {total > 0 && descuentos > 0 && (
          <div className="mt-3">
            <div
              className="flex h-1.5 overflow-hidden rounded-full bg-fondo-2"
              role="img"
              aria-label={`Líquido ${Math.round(pct(Math.max(0, liquido)))}%, descuentos ${Math.round(pct(descuentos))}% del total devengado`}
            >
              <div className="h-full bg-marca" style={{ width: `${pct(Math.max(0, liquido))}%` }} />
              <div className="h-full bg-acento" style={{ width: `${pct(descuentos)}%` }} />
            </div>
            <p className="mt-1.5 text-xs text-tenue">
              {descuentos > total ? (
                <>
                  Los descuentos superan el total devengado por{" "}
                  <span className="font-medium tabular-nums text-peligro">{formatoQ(descuentos - total)}</span>
                </>
              ) : (
                <>
                  Se descuenta el <span className="font-medium tabular-nums text-tinta">{Math.round(pct(descuentos))}%</span> del total devengado
                </>
              )}
            </p>
          </div>
        )}
      </div>

      {/* Corte de recibo: muescas laterales y línea perforada. */}
      <div aria-hidden className="relative mt-auto h-4">
        <span className="absolute top-1/2 -left-2 size-4 -translate-y-1/2 rounded-full bg-fondo shadow-[inset_-1px_0_0_var(--color-borde)]" />
        <span className="absolute top-1/2 -right-2 size-4 -translate-y-1/2 rounded-full bg-fondo shadow-[inset_1px_0_0_var(--color-borde)]" />
        <span className="absolute inset-x-3 top-1/2 border-t-2 border-dashed border-borde" />
      </div>

      <div
        className={`relative isolate mx-3 mb-3 overflow-hidden rounded-control px-4 py-3 text-white ${negativo ? "bg-linear-to-br from-acento to-red-900" : "bg-linear-to-br from-blue-500 via-marca to-indigo-800"} shadow-boton`}
      >
        <div aria-hidden className="franjas-diagonales absolute inset-y-0 right-0 -z-10 w-1/3 opacity-15" />
        <div className="flex flex-wrap items-end justify-between gap-x-3 gap-y-1">
          <div>
            <p className="text-eyebrow font-semibold uppercase tracking-[0.1em] text-blue-100">
              {negativo ? "Saldo en contra" : "Total líquido"}
            </p>
            <p className="mt-0.5 text-xs text-white/80">{negativo ? "Debe a la empresa" : "A pagar al piloto"}</p>
          </div>
          <p className="text-kpi font-semibold tracking-tight tabular-nums">
            {negativo ? "−" : ""}
            {formatoQ(Math.abs(liquido))}
          </p>
        </div>
      </div>

      {adelantos + prestamos > 0 && (
        <a
          href="#adelantos"
          className="flex min-h-11 items-center justify-between gap-2 border-t border-borde px-4 py-2.5 text-xs font-semibold text-tenue transition-colors hover:bg-white/70 hover:text-tinta focus-visible:ring-2 focus-visible:ring-marca focus-visible:outline-none focus-visible:ring-inset"
        >
          <span className="inline-flex items-center gap-2">
            <Icono nombre="lista" className="size-4" />
            Ver o borrar adelantos y préstamos
          </span>
          <Icono nombre="chevronDer" className="size-4 shrink-0" />
        </a>
      )}
      {viajesPagados > 0 && (
        <a
          href="#pagos-viaje"
          className="flex min-h-11 items-center justify-between gap-2 border-t border-borde px-4 py-2.5 text-xs font-semibold text-tenue transition-colors hover:bg-white/70 hover:text-tinta focus-visible:ring-2 focus-visible:ring-marca focus-visible:outline-none focus-visible:ring-inset"
        >
          <span className="inline-flex items-center gap-2">
            <Icono nombre="billete" className="size-4" />
            Ver pagos por viaje
          </span>
          <Icono nombre="chevronDer" className="size-4 shrink-0" />
        </a>
      )}
    </article>
  );
}

type Movimiento = typeof movimientosPiloto.$inferSelect;

// Ficha del adelanto/préstamo en la confirmación de borrado.
function detallesMovimiento(m: Movimiento, piloto: string) {
  return [
    { etiqueta: "Piloto", valor: piloto },
    { etiqueta: "Tipo", valor: m.tipo === "Adelanto" ? "Adelanto de viático" : "Préstamo" },
    { etiqueta: "Fecha", valor: formatoFecha(m.fecha) },
    ...(m.descripcion ? [{ etiqueta: "Nota", valor: m.descripcion }] : []),
    { etiqueta: "Monto", valor: formatoQ(m.monto) },
  ];
}

// Todos los adelantos y préstamos del periodo, a la vista y con su botón de
// borrar (incluye los de pilotos inactivos, que no tienen recibo arriba).
function ListaMovimientos({
  movimientos,
  pilotos: lista,
  rango,
  total,
  monto,
  paginacion,
}: {
  /** Solo la página visible. */
  movimientos: Movimiento[];
  pilotos: (typeof pilotos.$inferSelect)[];
  rango: string;
  /** Cuántos hay en todo el periodo y cuánto suman (no solo esta página). */
  total: number;
  monto: number;
  paginacion: ReactNode;
}) {
  const nombreDe = (id: number) => lista.find((p) => p.id === id)?.nombre ?? "Piloto";
  return (
    <section
      id="adelantos"
      aria-labelledby="titulo-movimientos"
      className="overflow-hidden rounded-interno bg-white/50 ring-1 ring-borde ring-inset"
    >
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-borde px-4 py-3">
        <div>
          <h3 id="titulo-movimientos" className="flex items-center gap-2 font-display text-[15px] font-semibold tracking-tight text-tinta">
            Adelantos y préstamos
            <Pastilla>{total}</Pastilla>
          </h3>
          <p className="text-xs text-tenue">Del periodo {rango} · cambia las fechas arriba para ver otros</p>
        </div>
        {total > 0 && <Monto valor={monto} tipo="salida" className="text-sm" />}
      </header>
      {movimientos.length === 0 ? (
        <p className="px-4 py-6 text-center text-sm text-tenue">No hay adelantos ni préstamos en este periodo.</p>
      ) : (
        <ul className="divide-y divide-borde">
          {movimientos.map((m) => {
            const adelanto = m.tipo === "Adelanto";
            const piloto = nombreDe(m.pilotoId);
            return (
              <li key={m.id} className="group flex items-center gap-3 px-4 py-2.5 transition-colors hover:bg-white/70">
                <Avatar nombre={piloto} />
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                    <span className="font-medium text-tinta">{piloto}</span>
                    <Insignia tono={adelanto ? "alerta" : "peligro"}>{adelanto ? "Adelanto" : "Préstamo"}</Insignia>
                  </p>
                  <p className="mt-0.5 truncate text-xs text-tenue">
                    <span className="tabular-nums">{formatoFecha(m.fecha)}</span>
                    {m.descripcion ? ` · ${m.descripcion}` : ""}
                  </p>
                </div>
                <Monto valor={m.monto} tipo="salida" className="shrink-0 text-sm" />
                <EditarAdelanto movimiento={m} pilotos={lista} />
                <BotonBorrar
                  accion={borrarMovimiento.bind(null, m.id)}
                  pregunta={`¿Borrar este ${adelanto ? "adelanto" : "préstamo"} de ${piloto}?`}
                  detalles={detallesMovimiento(m, piloto)}
                />
              </li>
            );
          })}
        </ul>
      )}
      {paginacion}
    </section>
  );
}

type PagoViaje = {
  id: number;
  fecha: string;
  monto: number;
  pagadoPor: string;
  pedido: string;
  destino: string;
  estatus: (typeof viajes.$inferSelect)["estatus"];
  piloto: string | null;
};

// Viajes pagados por día en el periodo (por la fecha del pago). Borrar un pago
// borra su gasto y el viaje vuelve a quedar sin pagar (y a cobrarse en la quincena).
function ListaPagosViaje({
  pagos,
  rango,
  total,
  monto,
  paginacion,
}: {
  /** Solo la página visible. */
  pagos: PagoViaje[];
  rango: string;
  /** Cuántos hay en todo el periodo y cuánto suman (no solo esta página). */
  total: number;
  monto: number;
  paginacion: ReactNode;
}) {
  return (
    <section
      id="pagos-viaje"
      aria-labelledby="titulo-pagos-viaje"
      className="overflow-hidden rounded-interno bg-white/50 ring-1 ring-borde ring-inset"
    >
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-borde px-4 py-3">
        <div>
          <h3 id="titulo-pagos-viaje" className="flex items-center gap-2 font-display text-[15px] font-semibold tracking-tight text-tinta">
            Pagos por viaje
            <Pastilla>{total}</Pastilla>
          </h3>
          <p className="text-xs text-tenue">
            Pagados el día en el periodo {rango} · se registran con el botón Pagar de cada viaje
          </p>
        </div>
        {total > 0 && <Monto valor={monto} tipo="salida" className="text-sm" />}
      </header>
      {pagos.length === 0 ? (
        <p className="px-4 py-6 text-center text-sm text-tenue">No se pagaron viajes por día en este periodo.</p>
      ) : (
        <ul className="divide-y divide-borde">
          {pagos.map((p) => {
            const piloto = p.piloto ?? "Piloto";
            return (
              <li key={p.id} className="group flex items-center gap-3 px-4 py-2.5 transition-colors hover:bg-white/70">
                <Avatar nombre={piloto} />
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                    <span className="font-medium text-tinta">{piloto}</span>
                    <span className="font-mono text-xs font-semibold text-tenue">#{p.pedido}</span>
                    {p.estatus !== "Entregado" && (
                      <Insignia tono={p.estatus === "Cancelado" ? "peligro" : "alerta"}>{p.estatus}</Insignia>
                    )}
                  </p>
                  <p className="mt-0.5 truncate text-xs text-tenue">
                    <span className="tabular-nums">{formatoFecha(p.fecha)}</span> · {p.destino} · pagó {p.pagadoPor}
                  </p>
                </div>
                <Monto valor={p.monto} tipo="salida" className="shrink-0 text-sm" />
                <EditarPago pago={p} titulo={`Pedido #${p.pedido}`} />
                <BotonBorrar
                  accion={borrarGasto.bind(null, p.id)}
                  pregunta={`¿Borrar el pago del pedido ${p.pedido} a ${piloto}?`}
                  detalles={[
                    { etiqueta: "Piloto", valor: piloto },
                    { etiqueta: "Viaje", valor: `#${p.pedido} · ${p.destino}` },
                    { etiqueta: "Fecha del pago", valor: formatoFecha(p.fecha) },
                    { etiqueta: "Pagó", valor: p.pagadoPor },
                    { etiqueta: "Monto", valor: formatoQ(p.monto) },
                    { etiqueta: "Después", valor: "Se borra su gasto y el viaje queda sin pagar" },
                  ]}
                />
              </li>
            );
          })}
        </ul>
      )}
      {paginacion}
    </section>
  );
}
