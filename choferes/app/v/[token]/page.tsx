import type { Metadata } from "next";
import { io } from "next/cache";
import { Suspense, type ReactNode } from "react";
import { Actualizar } from "@/components/actualizar";
import { FiltroPeriodo } from "@/components/filtro-periodo";
import { Icono, type NombreIcono } from "@/components/iconos";
import { Cabecera, Logo, PantallaAviso } from "@/components/marca";
import { TarjetaPlan } from "@/components/tarjeta-plan";
import { etiquetaDia, fechaLarga, hoyISO } from "@/lib/fechas";
import { tokenPlanificacionValido } from "@/lib/pedidos";
import { leerPeriodo } from "@/lib/periodo";
import { MAX_VIAJES, viajesDelPeriodo, type ViajePlan } from "@/lib/planificacion";

export const metadata: Metadata = { title: "Planificación · TransVelsa" };

/**
 * Planificación para los dueños de las ferreterías: solo lectura, sin montos.
 * Un solo enlace secreto (PLANIFICACION_TOKEN) para todos.
 */
export default function PaginaPlanificacion({ params, searchParams }: PageProps<"/v/[token]">) {
  return (
    <Suspense fallback={<Esqueleto />}>
      <Inicio params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Inicio({
  params,
  searchParams,
}: {
  params: PageProps<"/v/[token]">["params"];
  searchParams: PageProps<"/v/[token]">["searchParams"];
}) {
  const { token } = await params;
  if (!tokenPlanificacionValido(token)) return <EnlaceInvalido />;

  // "Hoy" se calcula por visita, nunca en el prerender (Cache Components).
  await io();
  const hoy = hoyISO();
  const periodo = leerPeriodo(await searchParams, hoy);
  const lista = await viajesDelPeriodo(periodo, ["Por asignar", "Programado", "En ruta", "Entregado"]);

  // Con el periodo de hoy, arriba lo urgente: lo que va en camino y lo atrasado.
  const enRuta = periodo.contieneHoy ? lista.filter((v) => v.estatus === "En ruta") : [];
  const atrasados = periodo.contieneHoy
    ? lista.filter((v) => (v.estatus === "Por asignar" || v.estatus === "Programado") && v.fecha < hoy)
    : [];
  const aparte = new Set([...enRuta, ...atrasados]);
  // El resto, agrupado por fecha de carga.
  const dias = new Map<string, ViajePlan[]>();
  for (const v of lista) {
    if (aparte.has(v)) continue;
    dias.set(v.fecha, [...(dias.get(v.fecha) ?? []), v]);
  }

  const contar = (e: ViajePlan["estatus"]) => lista.filter((v) => v.estatus === e).length;
  const resumen = [
    { t: "Por asignar", n: contar("Por asignar") },
    { t: "Programados", n: contar("Programado") },
    { t: "En ruta", n: contar("En ruta") },
    { t: "Entregados", n: contar("Entregado") },
  ];
  const ruta = `/v/${encodeURIComponent(token)}`;

  return (
    <>
      <Cabecera>
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <Logo tamano={44} prioridad />
            <p className="truncate font-display text-lg font-semibold tracking-tight">
              TransVelsa <span className="text-plata">Planificación</span>
            </p>
          </div>
          <Actualizar />
        </div>
        <h1 className="mt-7 bg-linear-to-b from-white to-white/70 bg-clip-text font-display text-[2.375rem] leading-[1.05] font-semibold tracking-[-0.03em] text-transparent">
          Planificación de viajes
        </h1>
        <p className="mt-1.5 text-lg text-slate-300">
          Hoy es {fechaLarga(hoy)}. Solo consulta; se actualiza sola.
        </p>
        <dl className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {resumen.map((r) => (
            <div
              key={r.t}
              className="rounded-2xl bg-white/[0.07] px-3 pt-2.5 pb-3 shadow-[inset_0_1px_0_rgb(255_255_255/0.12)] ring-1 ring-white/10 backdrop-blur-md"
            >
              <dt className="text-sm font-medium text-slate-300">{r.t}</dt>
              <dd className="cifra mt-0.5 font-display text-[1.75rem] leading-none font-semibold text-white">{r.n}</dd>
            </div>
          ))}
        </dl>
      </Cabecera>

      <main className="mx-auto w-full max-w-xl space-y-8 px-[max(1rem,env(safe-area-inset-left))] pt-6 pb-[calc(6rem+env(safe-area-inset-bottom))]">
        <FiltroPeriodo ruta={ruta} periodo={periodo} hoy={hoy} />

        {lista.length === 0 && (
          <p className="rounded-tarjeta bg-superficie px-6 py-10 text-center text-base text-tenue shadow-tarjeta ring-1 ring-borde">
            No hay viajes con carga en este periodo.
          </p>
        )}

        {enRuta.length > 0 && (
          <Seccion titulo="En ruta ahora" icono="camion" n={enRuta.length}>
            {enRuta.map((v) => (
              <TarjetaPlan key={v.id} viaje={v} hoy={hoy} />
            ))}
          </Seccion>
        )}

        {atrasados.length > 0 && (
          <Seccion
            titulo="Atrasados"
            icono="alerta"
            n={atrasados.length}
            nota="Tenían carga antes de hoy y todavía no salen."
          >
            {atrasados.map((v) => (
              <TarjetaPlan key={v.id} viaje={v} hoy={hoy} />
            ))}
          </Seccion>
        )}

        {[...dias].map(([fecha, viajesDia]) => {
          const etiqueta = etiquetaDia(fecha, hoy);
          const largo = fechaLarga(fecha);
          return (
            <Seccion
              key={fecha}
              titulo={etiqueta ? `${etiqueta}, ${largo}` : largo.replace(/^./, (c) => c.toUpperCase())}
              icono="calendario"
              n={viajesDia.length}
            >
              {viajesDia.map((v) => (
                <TarjetaPlan key={v.id} viaje={v} hoy={hoy} />
              ))}
            </Seccion>
          );
        })}

        {lista.length === MAX_VIAJES && (
          <p className="px-1 text-sm text-tenue">
            Se muestran los primeros {MAX_VIAJES} viajes. Elige un periodo más corto para ver el resto.
          </p>
        )}
      </main>
    </>
  );
}

function Seccion({
  titulo,
  icono,
  n,
  nota,
  children,
}: {
  titulo: string;
  icono: NombreIcono;
  n: number;
  nota?: string;
  children: ReactNode;
}) {
  return (
    <section aria-label={titulo} className="revelar space-y-3">
      <h2 className="flex items-center gap-2.5 px-1 font-display text-[1.375rem] leading-tight font-semibold tracking-tight">
        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-white/80 text-marca shadow-tarjeta ring-1 ring-borde">
          <Icono nombre={icono} className="size-5" />
        </span>
        <span className="min-w-0">{titulo}</span>
        <span className="cifra ml-auto rounded-full bg-white/80 px-2.5 py-0.5 font-sans text-base font-semibold text-tinta shadow-tarjeta ring-1 ring-borde">
          {n}
        </span>
      </h2>
      {nota && <p className="px-1 text-base text-tenue">{nota}</p>}
      <ul className="space-y-2.5">{children}</ul>
    </section>
  );
}

function EnlaceInvalido() {
  return (
    <PantallaAviso icono="alerta" titulo="Enlace no válido o desactivado">
      <p>Pide el enlace de planificación actualizado a TransVelsa.</p>
    </PantallaAviso>
  );
}

function Esqueleto() {
  return (
    <div aria-busy="true" aria-label="Cargando">
      <Cabecera>
        <div className="flex items-center gap-2.5">
          <Logo tamano={44} prioridad />
          <p className="font-display text-lg font-semibold tracking-tight">
            TransVelsa <span className="text-plata">Planificación</span>
          </p>
        </div>
        <div className="mt-6 h-10 w-64 rounded-lg bg-white/10" />
        <div className="mt-2 h-6 w-52 rounded-lg bg-white/10" />
      </Cabecera>
      <div className="mx-auto w-full max-w-xl space-y-4 px-4 pt-6">
        <div className="esqueleto h-24 rounded-tarjeta" />
        <div className="esqueleto h-32 rounded-tarjeta" />
        <div className="esqueleto h-32 rounded-tarjeta" />
      </div>
    </div>
  );
}
