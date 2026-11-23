"use client";

import { useEffect, useRef, useState } from "react";
import { Icono, type NombreIcono } from "./iconos";

/**
 * Confirmación con el diseño del panel (reemplaza el confirm() del navegador).
 *   if (!(await confirmar({ titulo: "¿Borrar este gasto?", tono: "peligro" }))) return;
 * <Confirmador /> vive una sola vez en el layout del panel.
 */

export type OpcionesConfirmar = {
  titulo: string;
  /** Explicación de lo que va a pasar. */
  mensaje?: string;
  /** Ficha con los datos del registro afectado. */
  detalles?: { etiqueta: string; valor: string }[];
  /** Texto del botón de confirmar. */
  confirmar?: string;
  /** peligro: borrar o quitar algo; aviso: cambia algo importante; marca: neutral. */
  tono?: "peligro" | "aviso" | "marca";
  icono?: NombreIcono;
};

type Pendiente = OpcionesConfirmar & { responder: (ok: boolean) => void };

let abrir: ((o: OpcionesConfirmar) => Promise<boolean>) | null = null;

export function confirmar(opciones: OpcionesConfirmar): Promise<boolean> {
  // Respaldo por si el componente aún no se montó (no debería pasar en el panel).
  if (!abrir) return Promise.resolve(window.confirm([opciones.titulo, opciones.mensaje].filter(Boolean).join("\n\n")));
  return abrir(opciones);
}

const TONO = {
  peligro: {
    icono: "basura" as NombreIcono,
    circulo: "bg-linear-to-b from-red-50 to-acento-claro text-acento-oscuro ring-acento/20",
    halo: "bg-acento/15",
    boton:
      "bg-acento bg-linear-to-b from-white/15 to-transparent text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.2),0_8px_20px_-8px_rgb(229_50_62/0.8)] hover:bg-acento-oscuro focus-visible:ring-acento",
  },
  aviso: {
    icono: "alerta" as NombreIcono,
    circulo: "bg-linear-to-b from-amber-50 to-alerta-claro text-amber-700 ring-amber-500/25",
    halo: "bg-amber-400/15",
    boton:
      "bg-tinta bg-linear-to-b from-white/12 to-transparent text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.15),0_8px_20px_-8px_rgb(11_13_18/0.7)] hover:bg-cabina-3 focus-visible:ring-tinta",
  },
  marca: {
    icono: "info" as NombreIcono,
    circulo: "bg-linear-to-b from-white to-marca-50 text-marca ring-marca/20",
    halo: "bg-marca/15",
    boton:
      "bg-marca bg-linear-to-b from-white/18 to-transparent text-white shadow-boton hover:bg-marca-oscuro focus-visible:ring-marca",
  },
};

export function Confirmador() {
  const dialogo = useRef<HTMLDialogElement>(null);
  const cancelar = useRef<HTMLButtonElement>(null);
  const [actual, setActual] = useState<Pendiente | null>(null);

  useEffect(() => {
    abrir = (o) =>
      new Promise<boolean>((responder) => {
        setActual({ ...o, responder });
      });
    return () => {
      abrir = null;
    };
  }, []);

  useEffect(() => {
    if (!actual) return;
    const d = dialogo.current;
    if (d && !d.open) d.showModal();
    // Foco en "Cancelar": lo seguro si alguien presiona Enter sin leer.
    cancelar.current?.focus();
  }, [actual]);

  const responder = (ok: boolean) => {
    actual?.responder(ok);
    dialogo.current?.close();
    setActual(null);
  };

  const tono = TONO[actual?.tono ?? "peligro"];

  return (
    <dialog
      ref={dialogo}
      aria-labelledby="confirmar-titulo"
      aria-describedby={actual?.mensaje ? "confirmar-mensaje" : undefined}
      onCancel={(e) => {
        e.preventDefault();
        responder(false);
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) responder(false);
      }}
      className="confirmacion m-auto w-[calc(100%-2rem)] max-w-md overflow-hidden rounded-3xl bg-white/95 p-0 text-tinta shadow-[0_0_0_1px_rgb(17_24_39/0.08),0_40px_80px_-20px_rgb(17_24_39/0.5)] backdrop-blur-2xl open:animate-aparecer max-sm:mb-[max(0.75rem,env(safe-area-inset-bottom))] max-sm:w-[calc(100%-1.5rem)]"
    >
      {actual && (
        <div className="relative isolate p-6 sm:p-7">
          {/* Halo del color de la acción */}
          <div aria-hidden className={`absolute -top-16 left-1/2 -z-10 size-56 -translate-x-1/2 rounded-full blur-3xl ${tono.halo}`} />

          <div className="flex flex-col items-center text-center">
            <span className="relative grid size-14 place-items-center">
              <span aria-hidden className={`absolute inset-0 rounded-2xl ${tono.halo} motion-safe:animate-ping [animation-iteration-count:1]`} />
              <span
                className={`relative grid size-14 place-items-center rounded-2xl shadow-[inset_0_1px_0_white,0_8px_20px_-10px_rgb(17_24_39/0.35)] ring-1 ${tono.circulo}`}
              >
                <Icono nombre={actual.icono ?? tono.icono} className="size-6" />
              </span>
            </span>
            <h2 id="confirmar-titulo" className="mt-4 font-display text-xl leading-snug font-semibold tracking-tight text-balance">
              {actual.titulo}
            </h2>
            {actual.mensaje && (
              <p id="confirmar-mensaje" className="mt-1.5 text-sm leading-relaxed text-tenue text-pretty">
                {actual.mensaje}
              </p>
            )}
          </div>

          {actual.detalles && actual.detalles.length > 0 && (
            <dl className="mt-5 divide-y divide-borde overflow-hidden rounded-2xl bg-slate-900/[0.03] text-sm ring-1 ring-borde">
              {actual.detalles.map((d) => (
                <div key={d.etiqueta} className="flex items-baseline justify-between gap-4 px-4 py-2.5">
                  <dt className="shrink-0 text-tenue">{d.etiqueta}</dt>
                  <dd className="min-w-0 text-right font-medium wrap-break-word text-tinta tabular-nums">{d.valor}</dd>
                </div>
              ))}
            </dl>
          )}

          <div className="mt-6 grid grid-cols-2 gap-2.5">
            <button
              ref={cancelar}
              type="button"
              onClick={() => responder(false)}
              className="h-11 rounded-xl bg-white text-sm font-semibold text-tinta shadow-[inset_0_1px_0_white,0_1px_2px_rgb(17_24_39/0.06)] ring-1 ring-borde-fuerte transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-marca"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={() => responder(true)}
              className={`h-11 rounded-xl text-sm font-semibold transition-[background-color,transform] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 active:scale-[0.98] ${tono.boton}`}
            >
              {actual.confirmar ?? "Confirmar"}
            </button>
          </div>
        </div>
      )}
    </dialog>
  );
}
