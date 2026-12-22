import { asc } from "drizzle-orm";
import type { Metadata } from "next";
import { io } from "next/cache";
import { Suspense, type ReactNode } from "react";
import { Actualizar } from "@/components/actualizar";
import { ProveedorAvisos } from "@/components/avisos";
import { FiltroPeriodo } from "@/components/filtro-periodo";
import { FormularioPedido } from "@/components/formulario-pedido";
import { Icono, type NombreIcono } from "@/components/iconos";
import { Cabecera, Logo, PantallaAviso } from "@/components/marca";
import { db, tarifas } from "@/lib/db";
import { TarjetaPlan } from "@/components/tarjeta-plan";
import { hoyISO } from "@/lib/fechas";
import { tokenPedidosValido } from "@/lib/pedidos";
import { leerPeriodo } from "@/lib/periodo";
import { MAX_VIAJES, viajesDelPeriodo } from "@/lib/planificacion";
import { crearPedido } from "./acciones";

export const metadata: Metadata = { title: "Pedidos · TransVelsa" };

export default function PaginaPedidos({ params, searchParams }: PageProps<"/p/[token]">) {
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
  params: PageProps<"/p/[token]">["params"];
  searchParams: PageProps<"/p/[token]">["searchParams"];
}) {
  const { token } = await params;
  if (!tokenPedidosValido(token)) return <EnlaceInvalido />;

  // "Hoy" se calcula por visita, nunca en el prerender (Cache Components).
  await io();
  const hoy = hoyISO();
  const periodo = leerPeriodo(await searchParams, hoy);

  // Solo destino y producto: los montos del tarifario no se muestran aquí.
  // Los entregados no se listan: esta pantalla sigue lo que falta por salir.
  const [listaTarifas, lista] = await Promise.all([
    db
      .select({ id: tarifas.id, destino: tarifas.destino, producto: tarifas.producto })
      .from(tarifas)
      .orderBy(asc(tarifas.destino), asc(tarifas.producto)),
    viajesDelPeriodo(periodo, ["Por asignar", "Programado", "En ruta"], { porAsignarFuturos: true }),
  ]);
  const secciones: { titulo: string; icono: NombreIcono; vacio: string; viajes: typeof lista }[] = [
    {
      titulo: "Pendientes de asignar",
      icono: "info",
      vacio: "No hay pedidos esperando. Cuando TransVelsa asigna uno, pasa a Programados.",
      viajes: lista.filter((v) => v.estatus === "Por asignar"),
    },
    {
      titulo: "Programados",
      icono: "calendario",
      vacio: "No hay viajes programados en este periodo.",
      viajes: lista.filter((v) => v.estatus === "Programado"),
    },
    {
      titulo: "En ruta",
      icono: "camion",
      vacio: "Ningún camión va en camino. Al entregarse, el viaje sale de esta pantalla.",
      viajes: lista.filter((v) => v.estatus === "En ruta"),
    },
  ];

  return (
    <ProveedorAvisos>
      <Cabecera>
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <Logo tamano={44} prioridad />
            <p className="truncate font-display text-lg font-semibold tracking-tight">
              TransVelsa <span className="text-plata">Pedidos</span>
            </p>
          </div>
          <Actualizar />
        </div>
        <h1 className="mt-7 bg-linear-to-b from-white to-white/70 bg-clip-text font-display text-[2.375rem] leading-[1.05] font-semibold tracking-[-0.03em] text-transparent">Nuevo viaje</h1>
        <p className="mt-1.5 text-lg text-slate-300">Tú envías el pedido; TransVelsa asigna el camión y el piloto.</p>
        <ol aria-label="Cómo funciona" className="mt-5 grid grid-cols-3 gap-2 text-sm">
          {[
            { n: 1, t: "Envías el pedido" },
            { n: 2, t: "La oficina asigna" },
            { n: 3, t: "Sale el camión" },
          ].map((p) => (
            <li
              key={p.n}
              className="rounded-2xl bg-white/[0.07] px-3 pt-2.5 pb-3 font-medium text-slate-200 shadow-[inset_0_1px_0_rgb(255_255_255/0.12)] ring-1 ring-white/10 backdrop-blur-md"
            >
              <span className="cifra grid size-6 place-items-center rounded-full bg-blue-500/25 text-xs font-semibold text-blue-200 ring-1 ring-blue-300/30">
                {p.n}
              </span>
              <span className="mt-1.5 block leading-snug">{p.t}</span>
            </li>
          ))}
        </ol>
      </Cabecera>

      <main className="mx-auto w-full max-w-xl space-y-8 px-[max(1rem,env(safe-area-inset-left))] pt-6 pb-[calc(6rem+env(safe-area-inset-bottom))]">
        {listaTarifas.length === 0 ? (
          <section className="rounded-tarjeta bg-superficie px-6 py-10 text-center shadow-tarjeta ring-1 ring-borde">
            <h2 className="font-display text-[1.625rem] leading-tight font-semibold">Aún no hay destinos</h2>
            <p className="mx-auto mt-2 max-w-xs text-base text-tenue">
              TransVelsa todavía no ha cargado los destinos. Avísales para poder enviar pedidos.
            </p>
          </section>
        ) : (
          <FormularioPedido accion={crearPedido.bind(null, token)} tarifas={listaTarifas} hoy={hoy} />
        )}

        <section aria-label="Viajes" className="space-y-6">
          <h2 className="px-1 font-display text-[1.625rem] font-semibold tracking-tight">Tus viajes</h2>
          <FiltroPeriodo ruta={`/p/${encodeURIComponent(token)}`} periodo={periodo} hoy={hoy} />
          {secciones.map((sec) => (
            <Seccion key={sec.titulo} titulo={sec.titulo} icono={sec.icono} n={sec.viajes.length}>
              {sec.viajes.length === 0 ? (
                <p className="px-1 text-base text-tenue">{sec.vacio}</p>
              ) : (
                <ul className="space-y-2.5">
                  {sec.viajes.map((v) => (
                    <TarjetaPlan key={v.id} viaje={v} hoy={hoy} />
                  ))}
                </ul>
              )}
            </Seccion>
          ))}
          {lista.length === MAX_VIAJES && (
            <p className="px-1 text-sm text-tenue">
              Se muestran los primeros {MAX_VIAJES} viajes. Elige un periodo más corto para ver el resto.
            </p>
          )}
        </section>
      </main>
    </ProveedorAvisos>
  );
}

function Seccion({ titulo, icono, n, children }: { titulo: string; icono: NombreIcono; n: number; children: ReactNode }) {
  return (
    <section aria-label={titulo} className="revelar space-y-3">
      <h3 className="flex items-center gap-2.5 px-1 font-display text-[1.375rem] font-semibold tracking-tight">
        <span className="grid size-9 place-items-center rounded-xl bg-white/80 text-marca shadow-tarjeta ring-1 ring-borde">
          <Icono nombre={icono} className="size-5" />
        </span>
        {titulo}
        <span className="cifra ml-auto rounded-full bg-white/80 px-2.5 py-0.5 font-sans text-base font-semibold text-tinta shadow-tarjeta ring-1 ring-borde">
          {n}
        </span>
      </h3>
      {children}
    </section>
  );
}

function EnlaceInvalido() {
  return (
    <PantallaAviso icono="alerta" titulo="Enlace no válido o desactivado">
      <p>Pide el enlace de pedidos actualizado a TransVelsa.</p>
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
            TransVelsa <span className="text-plata">Pedidos</span>
          </p>
        </div>
        <div className="mt-6 h-10 w-52 rounded-lg bg-white/10" />
        <div className="mt-2 h-6 w-64 rounded-lg bg-white/10" />
      </Cabecera>
      <div className="mx-auto w-full max-w-xl space-y-4 px-4 pt-6">
        <div className="esqueleto h-96 rounded-tarjeta" />
      </div>
    </div>
  );
}
