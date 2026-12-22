import Link from "next/link";
import { Icono } from "./iconos";
import { urlPeriodo, type Periodo, type Vista } from "@/lib/periodo";

const VISTAS: { vista: Vista; texto: string }[] = [
  { vista: "dia", texto: "Día" },
  { vista: "semana", texto: "Semana" },
  { vista: "mes", texto: "Mes" },
];

const claseFlecha =
  "grid size-12 shrink-0 place-items-center rounded-full bg-white text-tinta shadow-tarjeta ring-1 ring-borde active:bg-fondo";

/**
 * Filtro por fecha de carga: Día / Semana / Mes, con flechas para moverse y
 * "Hoy" para volver. Solo enlaces (cambia la URL), así se puede compartir.
 */
export function FiltroPeriodo({ ruta, periodo, hoy }: { ruta: string; periodo: Periodo; hoy: string }) {
  return (
    <nav aria-label="Periodo" className="space-y-3">
      <div className="grid grid-cols-3 gap-1 rounded-full bg-white/80 p-1 shadow-tarjeta ring-1 ring-borde">
        {VISTAS.map((v) => {
          const activa = v.vista === periodo.vista;
          return (
            <Link
              key={v.vista}
              href={urlPeriodo(ruta, v.vista, periodo.fecha)}
              aria-current={activa ? "page" : undefined}
              replace
              scroll={false}
              className={`flex min-h-11 items-center justify-center rounded-full text-base font-semibold transition-colors ${
                activa ? "bg-tinta text-white shadow-[0_4px_12px_-4px_rgb(17_24_39/0.5)]" : "text-tenue active:bg-fondo"
              }`}
            >
              {v.texto}
            </Link>
          );
        })}
      </div>
      <div className="flex items-center gap-2">
        <Link
          href={urlPeriodo(ruta, periodo.vista, periodo.anterior)}
          aria-label="Periodo anterior"
          replace
          scroll={false}
          className={claseFlecha}
        >
          <Icono nombre="anterior" className="size-5" />
        </Link>
        <div className="min-w-0 flex-1 text-center">
          <p className="truncate font-display text-lg leading-tight font-semibold">{periodo.titulo}</p>
          {periodo.contieneHoy ? (
            <p className="text-sm text-tenue">Por fecha de carga</p>
          ) : (
            <Link
              href={urlPeriodo(ruta, periodo.vista, hoy)}
              replace
              scroll={false}
              className="text-sm font-semibold text-marca underline-offset-2 active:underline"
            >
              Volver a hoy
            </Link>
          )}
        </div>
        <Link
          href={urlPeriodo(ruta, periodo.vista, periodo.siguiente)}
          aria-label="Periodo siguiente"
          replace
          scroll={false}
          className={claseFlecha}
        >
          <Icono nombre="siguiente" className="size-5" />
        </Link>
      </div>
    </nav>
  );
}
