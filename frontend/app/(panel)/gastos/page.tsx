import { and, asc, count, desc, eq, getTableColumns, gte, isNull, lte, sum, type SQL } from "drizzle-orm";
import type { ReactNode } from "react";
import Link from "next/link";
import { io } from "next/cache";
import { Suspense } from "react";
import { borrarGasto, crearGasto } from "@/lib/acciones";
import { contieneTexto } from "@/lib/busqueda";
import { CATEGORIAS_GASTO, RESPONSABLES } from "@/lib/constantes";
import { camiones, db, gastos } from "@/lib/db";
import {
  paginacion,
  param,
  paramFecha,
  paramNumero,
  paramTexto,
  urlCon,
  type Params,
} from "@/lib/filtros";
import { formatoFecha, formatoQ, hoyISO, cantidad } from "@/lib/formato";
import { BotonBorrar, Formulario } from "@/components/interactivos";
import { EditarGasto } from "@/components/editar-registros";
import { Paginacion } from "@/components/paginacion";
import {
  BarraHerramientas,
  BotonExcel,
  Campo,
  CampoBusqueda,
  Cargando,
  claseBotonSecundario,
  claseContenedorTabla,
  claseFila,
  claseInput,
  claseTabla,
  claseTarjetaMovil,
  claseThead,
  claseTotal,
  Encabezado,
  Filtros,
  Icono,
  Insignia,
  PanelAlta,
  Pastilla,
  Placa,
  Resumen,
  Tarjeta,
  TotalMovil,
  Vacio,
} from "@/components/ui";

type Gasto = typeof gastos.$inferSelect & { placa: string | null };

/** Valor del filtro ?camion=: el id de un camión, o "general" (gastos sin camión). */
const GENERAL = "general";

const responsable = (nombre: string) => RESPONSABLES.find((r) => r.nombre === nombre);
const colorDe = (nombre: string) => responsable(nombre)?.clase ?? "bg-slate-200";
const textoDe = (nombre: string) => responsable(nombre)?.texto ?? "text-tinta";

// Valores únicos de los datos; incluye el filtrado aunque no tenga registros,
// para que el select muestre lo que dice la URL.
const opciones = (valores: number[], actual?: number) =>
  [...new Set(actual && !valores.includes(actual) ? [actual, ...valores] : valores)];

const porcentaje = (parte: number, total: number) =>
  total > 0 ? Math.round((parte / total) * 100) : 0;

export default function Page(props: PageProps<"/gastos">) {
  return (
    <div className="space-y-6 animate-entrada">
      <Encabezado
        eyebrow="Costos"
        icono="bomba"
        titulo="Diésel y gastos"
        descripcion="Combustible, repuestos, pagos a pilotos y quién puso el dinero"
      />
      <Suspense fallback={<Cargando />}>
        <Contenido searchParams={props.searchParams} />
      </Suspense>
    </div>
  );
}

async function Contenido({ searchParams }: { searchParams: Promise<Params> }) {
  const sp = await searchParams;
  // La fecha de hoy se lee por visita, no en el prerender (Cache Components).
  await io();
  // Si las fechas vienen al revés se intercambian.
  let fechaDesde = paramFecha(sp, "fechaDesde");
  let fechaHasta = paramFecha(sp, "fechaHasta");
  if (fechaDesde && fechaHasta && fechaDesde > fechaHasta)
    [fechaDesde, fechaHasta] = [fechaHasta, fechaDesde];
  const filtro = {
    anio: paramNumero(sp, "anio"),
    semana: paramNumero(sp, "semana"),
    fechaDesde,
    fechaHasta,
    pagadoPor: RESPONSABLES.find((r) => r.nombre === param(sp, "pagadoPor"))?.nombre,
    camion: param(sp, "camion"),
    buscar: paramTexto(sp, "buscar"),
  };
  const listaCamiones = await db.select().from(camiones).orderBy(asc(camiones.placa));
  // Solo se acepta "general" o el id de un camión que exista.
  const camionFiltrado = listaCamiones.find((c) => String(c.id) === filtro.camion);
  const filtroCamion = filtro.camion === GENERAL ? GENERAL : camionFiltrado ? String(camionFiltrado.id) : undefined;

  // Periodo (año, semana, fechas) y búsqueda por descripción: aplican a todo lo de la página.
  const condicionesPeriodo: SQL[] = [];
  if (filtro.anio) condicionesPeriodo.push(eq(gastos.anio, filtro.anio));
  if (filtro.semana) condicionesPeriodo.push(eq(gastos.semana, filtro.semana));
  if (filtro.fechaDesde) condicionesPeriodo.push(gte(gastos.fecha, filtro.fechaDesde));
  if (filtro.fechaHasta) condicionesPeriodo.push(lte(gastos.fecha, filtro.fechaHasta));
  if (filtro.buscar) condicionesPeriodo.push(contieneTexto(gastos.descripcion, filtro.buscar));

  // Todos los filtros: cifras de arriba y tablas.
  const condiciones: SQL[] = [...condicionesPeriodo];
  if (filtro.pagadoPor) condiciones.push(eq(gastos.pagadoPor, filtro.pagadoPor));
  if (filtroCamion === GENERAL) condiciones.push(isNull(gastos.camionId));
  else if (camionFiltrado) condiciones.push(eq(gastos.camionId, camionFiltrado.id));

  const donde = and(...condiciones);
  const [semanas, agrupado] = await Promise.all([
    db
      .selectDistinct({ anio: gastos.anio, semana: gastos.semana })
      .from(gastos)
      .orderBy(desc(gastos.anio), desc(gastos.semana)),
    // Totales del periodo agrupados; los filtros de persona y camión se aplican
    // abajo, para que cada tarjeta ignore el suyo propio (ver más abajo).
    db
      .select({
        categoria: gastos.categoria,
        pagadoPor: gastos.pagadoPor,
        camionId: gastos.camionId,
        n: count(),
        monto: sum(gastos.monto).mapWith(Number),
      })
      .from(gastos)
      .where(and(...condicionesPeriodo))
      .groupBy(gastos.categoria, gastos.pagadoPor, gastos.camionId),
  ]);

  type Grupo = (typeof agrupado)[number];
  const coincidePago = (x: Grupo) => !filtro.pagadoPor || x.pagadoPor === filtro.pagadoPor;
  const coincideCamion = (x: Grupo) =>
    filtroCamion === GENERAL ? x.camionId === null : camionFiltrado ? x.camionId === camionFiltrado.id : true;
  const sumarEn = (grupos: Grupo[]) => (f: (x: Grupo) => boolean, campo: "n" | "monto") =>
    grupos.filter(f).reduce((s, x) => s + (x[campo] ?? 0), 0);
  // Cifras de arriba y tablas: todos los filtros.
  const sumar = sumarEn(agrupado.filter((x) => coincidePago(x) && coincideCamion(x)));
  // "Quién pagó" no aplica su propio filtro de persona, y "Gasto por camión"
  // no aplica el de camión: así al elegir uno se siguen viendo los demás.
  const sumarPersonas = sumarEn(agrupado.filter(coincideCamion));
  const sumarCamiones = sumarEn(agrupado.filter(coincidePago));
  const totalDiesel = sumar((x) => x.categoria === "Diesel", "monto");
  const totalRepuestos = sumar((x) => x.categoria === "Repuestos", "monto");
  // Pagos de viajes a pilotos que cobran diario (botón Pagar en Viajes).
  const totalPagos = sumar((x) => x.categoria === "Pago piloto", "monto");
  const total = totalDiesel + totalRepuestos + totalPagos;
  const nDiesel = sumar((x) => x.categoria === "Diesel", "n");
  const nRepuestos = sumar((x) => x.categoria === "Repuestos", "n");
  const nPagos = sumar((x) => x.categoria === "Pago piloto", "n");
  const porPersona = Object.fromEntries(
    RESPONSABLES.map((r) => [r.nombre, sumarPersonas((x) => x.pagadoPor === r.nombre, "monto")]),
  );
  // Por camión (los sin camión van en "General"). La suma de todos = total.
  const porCamion = [
    ...listaCamiones.map((c) => ({ clave: String(c.id), placa: c.placa as string | null, activo: c.activo })),
    { clave: GENERAL, placa: null, activo: true },
  ].map((c) => {
    const de = (x: Grupo) => (c.clave === GENERAL ? x.camionId === null : String(x.camionId) === c.clave);
    return {
      ...c,
      diesel: sumarCamiones((x) => de(x) && x.categoria === "Diesel", "monto"),
      repuestos: sumarCamiones((x) => de(x) && x.categoria === "Repuestos", "monto"),
      pilotos: sumarCamiones((x) => de(x) && x.categoria === "Pago piloto", "monto"),
      n: sumarCamiones(de, "n"),
    };
  });
  // Cada tarjeta calcula sus porcentajes sobre su propio total.
  const totalPersonas = Object.values(porPersona).reduce((s, v) => s + v, 0);
  const totalCamiones = porCamion.reduce((s, c) => s + c.diesel + c.repuestos + c.pilotos, 0);

  // Cada tabla pagina por su cuenta: ?paginaDiesel=2&paginaRepuestos=1&paginaPagos=1
  const claves = ["paginaDiesel", "paginaRepuestos", "paginaPagos"];
  const pagDiesel = paginacion(sp, "paginaDiesel");
  const pagRepuestos = paginacion(sp, "paginaRepuestos");
  const pagPagos = paginacion(sp, "paginaPagos");
  const { porPagina } = pagDiesel;
  const acotar = (p: number, n: number) => Math.min(p, Math.max(1, Math.ceil(n / porPagina)));
  const paginaDiesel = acotar(pagDiesel.pagina, nDiesel);
  const paginaRepuestos = acotar(pagRepuestos.pagina, nRepuestos);
  const paginaPagos = acotar(pagPagos.pagina, nPagos);
  const listar = (categoria: Gasto["categoria"], pagina: number) =>
    db
      .select({ ...getTableColumns(gastos), placa: camiones.placa })
      .from(gastos)
      .leftJoin(camiones, eq(gastos.camionId, camiones.id))
      .where(and(donde, eq(gastos.categoria, categoria)))
      .orderBy(asc(gastos.fecha), asc(gastos.id))
      .limit(porPagina)
      .offset((pagina - 1) * porPagina);
  const [diesel, repuestos, pagos] = await Promise.all([
    listar("Diesel", paginaDiesel),
    listar("Repuestos", paginaRepuestos),
    listar("Pago piloto", paginaPagos),
  ]);

  const hayFiltros = Boolean(
    filtro.anio ||
      filtro.semana ||
      filtro.fechaDesde ||
      filtro.fechaHasta ||
      filtro.pagadoPor ||
      filtroCamion ||
      filtro.buscar,
  );
  const nTotal = nDiesel + nRepuestos + nPagos;
  // El Excel de gastos y cuentas usa el periodo (año, semana y fechas); los
  // filtros de persona, camión y descripción no aplican: trae todo.
  const paramsExcel = new URLSearchParams();
  if (filtro.anio) paramsExcel.set("anio", String(filtro.anio));
  if (filtro.anio && filtro.semana) paramsExcel.set("semana", String(filtro.semana));
  if (filtro.fechaDesde) paramsExcel.set("fechaDesde", filtro.fechaDesde);
  if (filtro.fechaHasta) paramsExcel.set("fechaHasta", filtro.fechaHasta);
  const urlExcel = `/movimientos/excel${paramsExcel.size ? `?${paramsExcel}` : ""}`;

  // Resumen legible de lo que se está viendo.
  const contexto: string[] = [];
  if (filtro.semana) contexto.push(`Semana ${filtro.semana}`);
  if (filtro.anio) contexto.push(String(filtro.anio));
  if (filtro.fechaDesde && filtro.fechaHasta)
    contexto.push(`${formatoFecha(filtro.fechaDesde)} – ${formatoFecha(filtro.fechaHasta)}`);
  else if (filtro.fechaDesde) contexto.push(`Desde ${formatoFecha(filtro.fechaDesde)}`);
  else if (filtro.fechaHasta) contexto.push(`Hasta ${formatoFecha(filtro.fechaHasta)}`);
  if (filtro.buscar) contexto.push(`Descripción: “${filtro.buscar}”`);
  if (filtro.pagadoPor) contexto.push(`Pagó ${filtro.pagadoPor}`);
  if (filtroCamion === GENERAL) contexto.push("Gastos generales");
  else if (camionFiltrado) contexto.push(`Camión ${camionFiltrado.placa}`);

  const tablas = [
    {
      categoria: "Diesel" as const,
      titulo: "Diésel",
      filas: diesel,
      total: totalDiesel,
      n: nDiesel,
      pagina: paginaDiesel,
      clave: "paginaDiesel",
    },
    {
      categoria: "Repuestos" as const,
      titulo: "Repuestos",
      filas: repuestos,
      total: totalRepuestos,
      n: nRepuestos,
      pagina: paginaRepuestos,
      clave: "paginaRepuestos",
    },
    {
      categoria: "Pago piloto" as const,
      titulo: "Pagos a pilotos",
      filas: pagos,
      total: totalPagos,
      n: nPagos,
      pagina: paginaPagos,
      clave: "paginaPagos",
    },
  ];

  return (
    <>
      <Resumen
        datos={[
          {
            etiqueta: "Diésel",
            valor: formatoQ(totalDiesel),
            icono: "bomba",
            tono: "acento",
            nota: `${porcentaje(totalDiesel, total)}% del total`,
            progreso: porcentaje(totalDiesel, total),
          },
          {
            etiqueta: "Repuestos",
            valor: formatoQ(totalRepuestos),
            icono: "llave",
            nota: `${porcentaje(totalRepuestos, total)}% del total`,
            progreso: porcentaje(totalRepuestos, total),
          },
          {
            etiqueta: "Pagos a pilotos",
            valor: formatoQ(totalPagos),
            icono: "billete",
            nota: `${cantidad(nPagos, "viaje pagado", "viajes pagados")} · ${porcentaje(totalPagos, total)}%`,
            progreso: porcentaje(totalPagos, total),
          },
          {
            etiqueta: "Total gastos",
            valor: formatoQ(total),
            icono: "monedas",
            destacado: true,
            nota: hayFiltros
              ? `${contexto.join(" · ")}`
              : `${cantidad(nTotal, "registro", "registros")}: ${nDiesel} diésel · ${nRepuestos} repuestos · ${nPagos} pagos`,
          },
        ]}
      />

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_22rem] 2xl:grid-cols-[minmax(0,1fr)_24rem]">
        <Tarjeta
          id="nuevo-gasto"
          titulo="Nuevo gasto"
          icono="mas"
          descripcion="Diésel o repuestos, con quién puso el dinero"
        >
          <PanelAlta>
            <Formulario accion={crearGasto} textoBoton="Agregar gasto">
              <Campo etiqueta="Fecha" ancho>
                <input
                  name="fecha"
                  type="date"
                  required
                  defaultValue={hoyISO()}
                  className={`${claseInput} sm:w-40`}
                />
              </Campo>
              <Campo etiqueta="Tipo">
                <select name="categoria" className={`${claseInput} sm:w-36`}>
                  {CATEGORIAS_GASTO.map((c) => (
                    <option key={c} value={c}>{c === "Diesel" ? "Diésel" : c}</option>
                  ))}
                </select>
              </Campo>
              <Campo etiqueta="Pagado por">
                <select name="pagadoPor" className={`${claseInput} sm:w-36`}>
                  {RESPONSABLES.map((r) => (
                    <option key={r.nombre}>{r.nombre}</option>
                  ))}
                </select>
              </Campo>
              <Campo etiqueta="Camión" ayuda="Vacío = gasto general">
                <select
                  name="camionId"
                  defaultValue={camionFiltrado?.activo ? camionFiltrado.id : ""}
                  className={`${claseInput} sm:w-40`}
                >
                  <option value="">General</option>
                  {listaCamiones
                    .filter((c) => c.activo)
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.placa}
                      </option>
                    ))}
                </select>
              </Campo>
              <Campo etiqueta="Descripción" ancho>
                <input
                  name="descripcion"
                  required
                  autoComplete="off"
                  enterKeyHint="done"
                  placeholder="Ej. Carga en Escuintla"
                  className={`${claseInput} sm:w-72`}
                />
              </Campo>
              <Campo etiqueta="Costo">
                <span className="relative block sm:w-32">
                  <span
                    aria-hidden
                    className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-sm font-medium text-tenue"
                  >
                    Q
                  </span>
                  <input
                    name="monto"
                    type="number"
                    autoComplete="off"
                    inputMode="decimal"
                    step="0.01"
                    min="0"
                    required
                    placeholder="0.00"
                    aria-label="Costo en quetzales"
                    className={`${claseInput} w-full pl-7 text-right tabular-nums`}
                  />
                </span>
              </Campo>
              <Campo etiqueta="Semana">
                <input
                  name="semana"
                  type="number"
                  autoComplete="off"
                  inputMode="numeric"
                  min="1"
                  max="53"
                  placeholder="Auto"
                  aria-describedby="ayuda-semana"
                  title="Si lo dejas vacío se calcula con la fecha"
                  className={`${claseInput} sm:w-24`}
                />
              </Campo>
            </Formulario>
            <p id="ayuda-semana" className="mt-3 flex items-center gap-1.5 text-xs text-tenue">
              <Icono nombre="info" className="size-3.5 shrink-0" />
              Si dejas la semana vacía, se calcula con la fecha.
            </p>
          </PanelAlta>
        </Tarjeta>

        <QuienPago sp={sp} porPersona={porPersona} total={totalPersonas} activo={filtro.pagadoPor} />
      </div>

      <PorCamion sp={sp} filas={porCamion} total={totalCamiones} activo={filtroCamion} />

      <BarraHerramientas>
        <Filtros action="/gastos" activos={hayFiltros} plegable>
          {porPagina !== 20 && <input type="hidden" name="porPagina" value={porPagina} />}
          <CampoBusqueda defaultValue={filtro.buscar} placeholder="Ej. latas, cochero" />
          <Campo etiqueta="Año">
            <select name="anio" defaultValue={filtro.anio ?? ""} className={`${claseInput} sm:w-28`}>
              <option value="">Todos</option>
              {opciones(semanas.map((s) => s.anio), filtro.anio).map((a) => (
                <option key={a} value={a}>{a}</option>
              ))}
            </select>
          </Campo>
          <Campo etiqueta="Semana">
            <select name="semana" defaultValue={filtro.semana ?? ""} className={`${claseInput} sm:w-36`}>
              <option value="">Todas</option>
              {opciones(semanas.map((s) => s.semana), filtro.semana).map((s) => (
                <option key={s} value={s}>Semana {s}</option>
              ))}
            </select>
          </Campo>
          <Campo etiqueta="Fecha desde" ancho>
            <input name="fechaDesde" type="date" defaultValue={filtro.fechaDesde} className={claseInput} />
          </Campo>
          <Campo etiqueta="Fecha hasta" ancho>
            <input name="fechaHasta" type="date" defaultValue={filtro.fechaHasta} className={claseInput} />
          </Campo>
          <Campo etiqueta="Pagado por">
            <select name="pagadoPor" defaultValue={filtro.pagadoPor ?? ""} className={`${claseInput} sm:w-36`}>
              <option value="">Todos</option>
              {RESPONSABLES.map((r) => (
                <option key={r.nombre}>{r.nombre}</option>
              ))}
            </select>
          </Campo>
          <Campo etiqueta="Camión">
            <select name="camion" defaultValue={filtroCamion ?? ""} className={`${claseInput} sm:w-36`}>
              <option value="">Todos</option>
              <option value={GENERAL}>General</option>
              {listaCamiones.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.placa}
                </option>
              ))}
            </select>
          </Campo>
        </Filtros>
        <div className="flex flex-wrap items-center gap-2 max-sm:w-full">
          {hayFiltros ? (
            // En celular el botón "Filtros" ya resume lo aplicado; aquí no se repite.
            <span className="contents max-sm:hidden">
              {contexto.map((c) => (
                <Insignia key={c} tono="marca" punto>
                  {c}
                </Insignia>
              ))}
            </span>
          ) : (
            <Insignia tono="neutro" icono="calendario">
              Todo el historial
            </Insignia>
          )}
          <span className="text-xs text-tenue tabular-nums">
            {cantidad(nTotal, "registro", "registros")}
          </span>
        </div>
        <BotonExcel
          url={urlExcel}
          etiqueta="Descargar reporte de gastos y cuentas en Excel (XLSX)"
          nota={`Gastos y cuentas · ${paramsExcel.size ? "el periodo filtrado" : "todo el historial"}`}
        />
      </BarraHerramientas>

      {/* Lado a lado solo en pantallas muy anchas: con el menú lateral, a 1440px las tablas no caben completas. */}
      <div className="grid gap-6 2xl:grid-cols-2">
        {tablas.map((t) => (
          <TablaGastos
            key={t.clave}
            categoria={t.categoria}
            titulo={t.titulo}
            filas={t.filas}
            listaCamiones={listaCamiones}
            total={t.total}
            n={t.n}
            participacion={porcentaje(t.total, total)}
            hayFiltros={hayFiltros}
            paginacion={
              <Paginacion
                ruta="/gastos"
                sp={sp}
                total={t.n}
                pagina={t.pagina}
                porPagina={porPagina}
                clave={t.clave}
                reiniciar={claves}
              />
            }
          />
        ))}
      </div>
    </>
  );
}

// Reparto por quién puso el dinero. Cada fila filtra por esa persona (o quita el filtro).
function QuienPago({
  sp,
  porPersona,
  total,
  activo,
}: {
  sp: Params;
  porPersona: Record<string, number>;
  total: number;
  activo?: string;
}) {
  const conMonto = RESPONSABLES.filter((r) => (porPersona[r.nombre] ?? 0) > 0);
  const descripcionBarra =
    total > 0
      ? conMonto
          .map((r) => `${r.nombre} ${porcentaje(porPersona[r.nombre] ?? 0, total)}%`)
          .join(", ")
      : "Sin gastos en este periodo";
  return (
    <Tarjeta
      titulo="Quién pagó"
      icono="billetera"
      descripcion={activo ? "Toca de nuevo para ver a todos" : "Toca un nombre para filtrar"}
    >
      <div
        role="img"
        aria-label={`Reparto del gasto: ${descripcionBarra}`}
        className="flex h-3 gap-0.5 overflow-hidden rounded-full bg-fondo-2 ring-1 ring-borde ring-inset"
      >
        {total > 0 &&
          conMonto.map((r) => (
            <span
              key={r.nombre}
              className={`h-full first:rounded-l-full last:rounded-r-full ${r.clase}`}
              style={{ width: `${((porPersona[r.nombre] ?? 0) / total) * 100}%` }}
            />
          ))}
      </div>
      <ul aria-label="Total por quién pagó" className="mt-4 -mx-2 space-y-0.5">
        {RESPONSABLES.map((r) => {
          const monto = porPersona[r.nombre] ?? 0;
          const esActivo = activo === r.nombre;
          return (
            <li key={r.nombre}>
              <Link
                href={urlCon("/gastos", sp, {
                  pagadoPor: esActivo ? undefined : r.nombre,
                  paginaDiesel: undefined,
                  paginaRepuestos: undefined,
                  paginaPagos: undefined,
                })}
                scroll={false}
                aria-current={esActivo ? "true" : undefined}
                aria-label={`${r.nombre}: ${formatoQ(monto)}${esActivo ? " (filtro aplicado, quitar)" : ", filtrar"}`}
                className="group flex min-h-11 items-center gap-3 rounded-control px-2 py-1.5 text-sm transition-colors hover:bg-fondo focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-marca aria-[current=true]:bg-marca-50 aria-[current=true]:ring-1 aria-[current=true]:ring-marca/20 sm:min-h-10"
              >
                <span aria-hidden className={`size-3.5 shrink-0 rounded ring-1 ring-black/10 ${r.clase}`} />
                <span className="min-w-0 flex-1 truncate font-medium text-tinta">{r.nombre}</span>
                {esActivo && <Icono nombre="equis" className="size-3.5 shrink-0 text-marca-oscuro" />}
                <span className="w-10 text-right text-xs text-tenue tabular-nums">
                  {porcentaje(monto, total)}%
                </span>
                <span
                  className={`w-24 text-right font-semibold whitespace-nowrap tabular-nums ${monto > 0 ? "text-tinta" : "text-suave"}`}
                >
                  {formatoQ(monto)}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </Tarjeta>
  );
}

const preguntaBorrar = (g: Gasto) => `¿Borrar el gasto “${g.descripcion}”?`;

// Ficha del gasto en la confirmación de borrado.
const detallesGasto = (g: Gasto) => [
  { etiqueta: "Tipo", valor: nombreCategoria(g.categoria) },
  { etiqueta: "Fecha", valor: `${formatoFecha(g.fecha)} · Sem. ${g.semana}` },
  { etiqueta: "Camión", valor: g.placa ?? "General" },
  { etiqueta: "Pagó", valor: g.pagadoPor },
  { etiqueta: "Costo", valor: formatoQ(g.monto) },
  ...(g.viajeId ? [{ etiqueta: "Después", valor: "El viaje queda sin pagar y vuelve a cobrarse en la quincena" }] : []),
];

function nombreCategoria(c: Gasto["categoria"]) {
  return c === "Diesel" ? "Diésel" : c === "Pago piloto" ? "Pago a piloto" : c;
}

// Ícono, color y textos de cada tipo de gasto.
const ESTILO_CATEGORIA = {
  Diesel: { icono: "bomba", tono: "acento", pastilla: "peligro", vacio: "Sin cargas de diésel" },
  Repuestos: { icono: "llave", tono: "marca", pastilla: "marca", vacio: "Sin repuestos" },
  "Pago piloto": { icono: "billete", tono: "marca", pastilla: "exito", vacio: "Sin pagos a pilotos" },
} as const;

function ChipResponsable({ nombre }: { nombre: string }) {
  return (
    <span
      data-responsable={nombre}
      className={`inline-flex items-center whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-medium ring-1 ring-black/5 ${colorDe(nombre)} ${textoDe(nombre)}`}
    >
      {nombre}
    </span>
  );
}

function TablaGastos({
  categoria,
  titulo,
  filas,
  listaCamiones,
  total,
  n,
  participacion,
  hayFiltros,
  paginacion,
}: {
  categoria: Gasto["categoria"];
  titulo: string;
  filas: Gasto[];
  listaCamiones: (typeof camiones.$inferSelect)[];
  total: number;
  n: number;
  participacion: number;
  hayFiltros: boolean;
  paginacion: ReactNode;
}) {
  const estilo = ESTILO_CATEGORIA[categoria];
  const icono = estilo.icono;
  const esPago = categoria === "Pago piloto";
  return (
    <Tarjeta
      titulo={titulo}
      icono={icono}
      tono={estilo.tono}
      flush
      descripcion={
        n > 0
          ? `${cantidad(n, "registro", "registros")} · ${participacion}% del total`
          : "Sin registros"
      }
      acciones={
        <p className="text-right">
          <span className="block text-eyebrow font-semibold uppercase tracking-[0.1em] text-tenue">Total</span>
          <span className="text-lg font-semibold text-tinta tabular-nums">{formatoQ(total)}</span>
        </p>
      }
      extra={n > 0 ? <Pastilla tono={estilo.pastilla}>{n}</Pastilla> : undefined}
    >
      {filas.length === 0 ? (
        <Vacio
          icono={icono}
          titulo={estilo.vacio}
          accion={
            hayFiltros ? (
              <Link href="/gastos" className={claseBotonSecundario}>
                <Icono nombre="equis" />
                Quitar filtros
              </Link>
            ) : esPago ? (
              <Link href="/viajes" className={claseBotonSecundario}>
                <Icono nombre="camion" />
                Ir a viajes
              </Link>
            ) : (
              <a href="#nuevo-gasto" className={claseBotonSecundario}>
                <Icono nombre="mas" />
                Registrar gasto
              </a>
            )
          }
        >
          {hayFiltros
            ? "No hay gastos de este tipo con los filtros aplicados."
            : esPago
              ? "Se registran con el botón Pagar de cada viaje, para los pilotos que cobran diario."
              : "Cuando registres un gasto de este tipo aparecerá aquí."}
        </Vacio>
      ) : (
        <>
          <ul className="space-y-2.5 bg-fondo/60 p-3 sm:p-4 md:hidden">
            {filas.map((g) => (
              <li key={g.id} className={`${claseTarjetaMovil} pl-4`}>
                <span aria-hidden className={`absolute inset-y-0 left-0 w-1 ${colorDe(g.pagadoPor)}`} />
                <div className="flex items-start gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium leading-snug wrap-break-word text-tinta">
                      {g.descripcion}
                    </p>
                    <p className="mt-1 text-xs text-tenue tabular-nums">
                      {formatoFecha(g.fecha)} · Sem. {g.semana}
                    </p>
                  </div>
                  <span className="pt-px text-base font-semibold whitespace-nowrap text-tinta tabular-nums">
                    {formatoQ(g.monto)}
                  </span>
                </div>
                <div className="mt-2 flex items-center justify-between gap-2">
                  <span className="inline-flex flex-wrap items-center gap-1.5 text-xs text-tenue">
                    Pagó <ChipResponsable nombre={g.pagadoPor} />
                    <ChipCamion placa={g.placa} />
                  </span>
                  <span className="-my-1.5 -mr-1.5 flex shrink-0">
                    <EditarGasto gasto={g} camiones={listaCamiones} />
                    <BotonBorrar accion={borrarGasto.bind(null, g.id)} pregunta={preguntaBorrar(g)} detalles={detallesGasto(g)} />
                  </span>
                </div>
              </li>
            ))}
            <li>
              <TotalMovil etiqueta={`Total ${titulo.toLowerCase()}`} valor={formatoQ(total)} />
            </li>
          </ul>
          <div className={`hidden md:block ${claseContenedorTabla}`}>
            {/* Anchos fijos: Diésel y Repuestos quedan alineadas una bajo la otra. */}
            <table className={`${claseTabla} lg:table-fixed`}>
              <colgroup>
                <col className="lg:w-32" />
                <col />
                <col className="lg:w-28" />
                <col className="lg:w-28" />
                <col className="lg:w-32" />
                <col className="w-24" />
              </colgroup>
              <thead className={claseThead}>
                <tr>
                  <th>Fecha</th>
                  <th>Descripción</th>
                  <th>Camión</th>
                  <th>Pagó</th>
                  <th className="text-right">Costo</th>
                  <th className="w-24">
                    <span className="sr-only">Acciones</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {filas.map((g) => (
                  <tr key={g.id} className={claseFila}>
                    <td className="whitespace-nowrap">
                      <span className="block font-medium text-tinta tabular-nums">{formatoFecha(g.fecha)}</span>
                      <span className="block text-xs text-tenue tabular-nums">
                        Sem. {g.semana} · {g.anio}
                      </span>
                    </td>
                    <td className="min-w-48 font-medium text-tinta">{g.descripcion}</td>
                    <td>
                      <ChipCamion placa={g.placa} />
                    </td>
                    <td>
                      <ChipResponsable nombre={g.pagadoPor} />
                    </td>
                    <td className="whitespace-nowrap text-right font-semibold text-tinta tabular-nums">
                      {formatoQ(g.monto)}
                    </td>
                    <td className="text-right whitespace-nowrap">
                      <EditarGasto gasto={g} camiones={listaCamiones} />
                      <BotonBorrar accion={borrarGasto.bind(null, g.id)} pregunta={preguntaBorrar(g)} detalles={detallesGasto(g)} />
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className={claseTotal}>
                  <td colSpan={4}>
                    <span className="text-eyebrow uppercase tracking-[0.1em] text-tenue">
                      Total {titulo.toLowerCase()}
                    </span>
                    <span className="ml-2 text-xs font-normal text-tenue">
                      {cantidad(n, "registro", "registros")}
                    </span>
                  </td>
                  <td className="whitespace-nowrap text-right text-base tabular-nums">{formatoQ(total)}</td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
          {paginacion}
        </>
      )}
    </Tarjeta>
  );
}

// Placa del camión del gasto, o "General" si no se cargó a ningún camión.
function ChipCamion({ placa }: { placa: string | null }) {
  return placa ? (
    <Placa placa={placa} />
  ) : (
    <span className="inline-flex items-center rounded-md bg-slate-900/[0.05] px-1.5 py-0.5 text-xs font-medium text-tenue ring-1 ring-borde">
      General
    </span>
  );
}

type FilaCamion = {
  clave: string;
  placa: string | null;
  activo: boolean;
  diesel: number;
  repuestos: number;
  pilotos: number;
  n: number;
};

// Cuánto se ha gastado en cada camión (y en "General"). Cada mosaico filtra la
// página por ese camión. La suma de todos los mosaicos es el total de gastos.
function PorCamion({
  sp,
  filas,
  total,
  activo,
}: {
  sp: Params;
  filas: FilaCamion[];
  total: number;
  activo?: string;
}) {
  // Camiones dados de baja sin gastos en lo filtrado no se muestran.
  const visibles = filas
    .filter((f) => f.activo || f.n > 0 || f.clave === activo)
    .sort((a, b) => {
      if (a.clave === GENERAL) return 1;
      if (b.clave === GENERAL) return -1;
      return b.diesel + b.repuestos + b.pilotos - (a.diesel + a.repuestos + a.pilotos);
    });
  const conCamion = filas
    .filter((f) => f.clave !== GENERAL)
    .reduce((s, f) => s + f.diesel + f.repuestos + f.pilotos, 0);
  return (
    <Tarjeta
      titulo="Gasto por camión"
      icono="camion"
      descripcion={
        activo
          ? "Toca de nuevo para ver todos los camiones"
          : `${porcentaje(conCamion, total)}% del gasto está cargado a un camión · toca uno para filtrar`
      }
      extra={<Pastilla>{visibles.length - 1}</Pastilla>}
    >
      <ul className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
        {visibles.map((f) => {
          const monto = f.diesel + f.repuestos + f.pilotos;
          const esActivo = activo === f.clave;
          const general = f.clave === GENERAL;
          const nombre = general ? "Gastos generales" : `Camión ${f.placa}`;
          return (
            <li key={f.clave}>
              <Link
                href={urlCon("/gastos", sp, {
                  camion: esActivo ? undefined : f.clave,
                  paginaDiesel: undefined,
                  paginaRepuestos: undefined,
                  paginaPagos: undefined,
                })}
                scroll={false}
                data-destello
                aria-current={esActivo ? "true" : undefined}
                aria-label={`${nombre}: ${formatoQ(monto)}, ${porcentaje(monto, total)}% del total${esActivo ? " (filtro aplicado, quitar)" : ", filtrar"}`}
                className={`group relative flex h-full flex-col overflow-hidden rounded-interno p-3.5 ring-1 transition-[box-shadow,translate,background-color] duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-marca aria-[current=true]:bg-marca-50/80 aria-[current=true]:ring-2 aria-[current=true]:ring-marca [@media(hover:hover)]:hover:-translate-y-0.5 [@media(hover:hover)]:hover:shadow-elevada ${
                  general ? "border border-dashed border-borde-fuerte bg-white/40 ring-transparent" : "bg-white/70 ring-borde"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  {general ? (
                    <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-tenue">
                      <Icono nombre="caja" className="size-4" />
                      General
                    </span>
                  ) : (
                    <Placa placa={f.placa ?? ""} grande />
                  )}
                  {esActivo ? (
                    <Icono nombre="equis" className="size-4 shrink-0 text-marca-oscuro" />
                  ) : (
                    <span className="text-xs text-tenue tabular-nums">{porcentaje(monto, total)}%</span>
                  )}
                </div>
                <p className={`mt-3 text-xl font-semibold tracking-tight tabular-nums ${monto > 0 ? "text-tinta" : "text-suave"}`}>
                  {formatoQ(monto)}
                </p>
                {/* Reparto diésel / repuestos / pagos a pilotos de este camión */}
                <div
                  aria-hidden
                  className="mt-2.5 flex h-1.5 gap-px overflow-hidden rounded-full bg-slate-900/[0.06]"
                >
                  {monto > 0 && (
                    <>
                      <span className="h-full bg-acento" style={{ width: `${(f.diesel / monto) * 100}%` }} />
                      <span className="h-full bg-marca" style={{ width: `${(f.repuestos / monto) * 100}%` }} />
                      <span className="h-full bg-exito" style={{ width: `${(f.pilotos / monto) * 100}%` }} />
                    </>
                  )}
                </div>
                <dl className="mt-2.5 grid grid-cols-3 gap-2 text-xs">
                  <div className="min-w-0">
                    <dt className="flex items-center gap-1 text-tenue">
                      <span aria-hidden className="size-2 rounded-sm bg-acento" />
                      Diésel
                    </dt>
                    <dd className="truncate font-medium text-tinta tabular-nums">{formatoQ(f.diesel)}</dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="flex items-center gap-1 text-tenue">
                      <span aria-hidden className="size-2 rounded-sm bg-marca" />
                      Repuestos
                    </dt>
                    <dd className="truncate font-medium text-tinta tabular-nums">{formatoQ(f.repuestos)}</dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="flex items-center gap-1 text-tenue">
                      <span aria-hidden className="size-2 rounded-sm bg-exito" />
                      Pilotos
                    </dt>
                    <dd className="truncate font-medium text-tinta tabular-nums">{formatoQ(f.pilotos)}</dd>
                  </div>
                </dl>
                {!f.activo && <p className="mt-2 text-[11px] text-suave">Camión inactivo</p>}
              </Link>
            </li>
          );
        })}
      </ul>
    </Tarjeta>
  );
}
