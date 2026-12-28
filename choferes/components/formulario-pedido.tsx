"use client";

import { startTransition, useActionState, useEffect, useRef } from "react";
import type { EstadoPedido } from "@/app/p/[token]/acciones";
import { LARGO_TEXTO } from "@/lib/limites";
import { useAvisar } from "./avisos";
import { Icono } from "./iconos";

const claseCampo =
  "min-h-14 w-full rounded-control border border-borde-fuerte bg-white/90 px-4 text-lg text-tinta shadow-[inset_0_1px_2px_rgb(17_24_39/0.05)] transition-[border-color,box-shadow] focus:border-marca focus:bg-white focus:outline-none focus:ring-4 focus:ring-marca/15";

/** Alta de un viaje sin camión ni piloto. Solo se limpia si se guardó bien. */
export function FormularioPedido({
  accion,
  tarifas,
  hoy,
}: {
  accion: (estado: EstadoPedido, form: FormData) => Promise<EstadoPedido>;
  tarifas: { id: number; destino: string; producto: string }[];
  hoy: string;
}) {
  const [estado, enviar, pendiente] = useActionState(async (previo: EstadoPedido, form: FormData) => {
    try {
      return await accion(previo, form);
    } catch {
      return { error: "No se pudo guardar. Revisa tu conexión e intenta de nuevo." };
    }
  }, {});
  const ref = useRef<HTMLFormElement>(null);
  const avisar = useAvisar();

  useEffect(() => {
    if (!estado.ok) return;
    ref.current?.reset();
    avisar(`Pedido ${estado.pedido} enviado`);
  }, [estado, avisar]);

  return (
    <form
      ref={ref}
      aria-busy={pendiente}
      onSubmit={(e) => {
        e.preventDefault();
        if (pendiente) return;
        const datos = new FormData(e.currentTarget);
        startTransition(() => enviar(datos));
      }}
      className="relative isolate space-y-4 overflow-hidden rounded-tarjeta bg-superficie p-4 shadow-elevada ring-1 ring-borde sm:p-5"
    >
      <div aria-hidden className="absolute -top-24 -right-20 -z-10 size-64 rounded-full bg-[radial-gradient(closest-side,rgb(36_80_230/0.12),transparent)]" />
      <div className="flex items-center gap-3 border-b border-borde pb-4">
        <span className="grid size-10 place-items-center rounded-xl bg-linear-to-b from-blue-500 to-marca text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.25),0_8px_18px_-8px_rgb(36_80_230/0.8)]">
          <Icono nombre="paquete" className="size-5" />
        </span>
        <div>
          <h2 className="font-display text-xl leading-tight font-semibold">Datos del pedido</h2>
          <p className="text-sm text-tenue">Cliente y detalle son opcionales</p>
        </div>
      </div>
      <Campo etiqueta="Número de pedido">
        <input name="pedido" required maxLength={60} autoComplete="off" className={`${claseCampo} cifra`} />
      </Campo>
      <Campo etiqueta="Destino / producto">
        <select name="tarifaId" required defaultValue="" className={claseCampo}>
          <option value="" disabled>
            Elige el destino…
          </option>
          {tarifas.map((t) => (
            <option key={t.id} value={t.id}>
              {t.destino} / {t.producto}
            </option>
          ))}
        </select>
      </Campo>
      <Campo etiqueta="Cliente (opcional)">
        <input name="cliente" maxLength={LARGO_TEXTO} autoComplete="off" placeholder="Ej. Ferretería Krisly" className={claseCampo} />
      </Campo>
      <Campo etiqueta="Detalle (opcional)">
        <input name="detalle" maxLength={LARGO_TEXTO} autoComplete="off" placeholder="Ej. 420 UGC - 210 Obrero" className={claseCampo} />
      </Campo>
      <div className="grid grid-cols-2 gap-3">
        <Campo etiqueta="Fecha de carga">
          <input name="fecha" type="date" required min="2000-01-01" defaultValue={hoy} className={`${claseCampo} cifra px-3`} />
        </Campo>
        <Campo etiqueta="Fecha de entrega">
          <input name="entregaProgramada" type="date" required min="2000-01-01" className={`${claseCampo} cifra px-3`} />
        </Campo>
      </div>
      <div className="w-32">
        <Campo etiqueta="Planta">
          <input name="planta" required defaultValue="SM" maxLength={20} className={`${claseCampo} uppercase`} />
        </Campo>
      </div>

      {estado.error && !pendiente && (
        <p
          role="alert"
          className="flex items-start gap-2 rounded-control bg-peligro-claro/80 px-4 py-3 text-base font-medium text-peligro ring-1 ring-peligro/25 ring-inset"
        >
          <Icono nombre="alerta" className="mt-0.5 size-5 shrink-0" />
          {estado.error}
        </p>
      )}

      <button
        disabled={pendiente}
        className="presionable inline-flex min-h-14 w-full items-center justify-center gap-2 rounded-control bg-marca bg-linear-to-b from-white/20 to-transparent px-5 text-lg font-bold text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.25),0_12px_28px_-10px_rgb(36_80_230/0.8)] active:bg-marca-oscuro disabled:opacity-80"
      >
        <Icono nombre={pendiente ? "cargando" : "check"} className={`size-6 ${pendiente ? "animate-spin" : ""}`} />
        {pendiente ? "Enviando…" : "Enviar pedido"}
      </button>
    </form>
  );
}

function Campo({ etiqueta, children }: { etiqueta: string; children: React.ReactNode }) {
  return (
    <label className="block min-w-0 space-y-1.5">
      <span className="block text-[0.9375rem] font-medium text-tenue">{etiqueta}</span>
      {children}
    </label>
  );
}
