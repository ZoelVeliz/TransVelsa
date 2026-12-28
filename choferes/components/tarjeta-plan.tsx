import type { ViajePlan } from "@/lib/planificacion";
import { diaYMes, etiquetaDia, horaCorta } from "@/lib/fechas";
import { PillEstatus } from "./estatus";
import { Icono } from "./iconos";

const MES_CORTO = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const DIA_CORTO = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];

// "2026-12-02" -> "mié 2 dic"
function diaCorto(iso: string) {
  const [a, m, d] = iso.split("-").map(Number);
  return `${DIA_CORTO[new Date(Date.UTC(a, m - 1, d)).getUTCDay()]} ${d} ${MES_CORTO[m - 1]}`;
}

/**
 * Tarjeta de solo lectura de un viaje (pantallas de pedidos y planificación):
 * fecha de carga en el bloque de calendario, entrega programada, camión,
 * piloto y horas de salida/entrega marcadas por el chofer.
 */
export function TarjetaPlan({ viaje: v, hoy }: { viaje: ViajePlan; hoy: string }) {
  const { dia, mes } = diaYMes(v.fecha);
  const etiqueta = etiquetaDia(v.fecha, hoy);
  const atrasado = (v.estatus === "Por asignar" || v.estatus === "Programado") && v.fecha < hoy;
  return (
    <li
      className={`flex items-start gap-3.5 rounded-tarjeta bg-superficie p-3.5 shadow-tarjeta ${
        v.estatus === "En ruta" ? "ring-2 ring-amber-500/50" : "ring-1 ring-borde"
      }`}
    >
      {/* Bloque de calendario con la fecha de carga */}
      <div className="w-14 shrink-0 text-center">
        <div className="overflow-hidden rounded-xl bg-white shadow-[0_1px_2px_rgb(17_24_39/0.06)] ring-1 ring-borde">
          <p className="bg-marca py-0.5 text-xs font-semibold tracking-wide text-white uppercase">{mes}</p>
          <p className="cifra py-1 text-[1.5rem] leading-tight font-semibold text-tinta">{dia}</p>
        </div>
        <p className="mt-1 text-[11px] font-semibold tracking-wide text-tenue uppercase">Carga</p>
      </div>
      <div className="min-w-0 flex-1">
        <p className="font-display text-xl leading-tight font-semibold break-words">{v.destino}</p>
        {v.cliente && v.cliente !== v.destino && <p className="mt-0.5 text-base font-semibold break-words text-tinta">{v.cliente}</p>}
        <p className="mt-0.5 text-base text-tenue">
          {v.detalle ?? v.producto} · Pedido <span className="cifra font-semibold text-tinta">{v.pedido}</span>
        </p>
        {v.entregaProgramada && (
          <p className="mt-1 text-sm text-tenue">
            Entrega programada{" "}
            <span className="cifra font-semibold text-tinta">{diaCorto(v.entregaProgramada)}</span>
          </p>
        )}
        {v.estatus === "Por asignar" ? (
          <p className="mt-1.5 text-sm text-tenue">TransVelsa aún no asigna camión ni piloto.</p>
        ) : (
          <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-tenue">
            <span className="inline-flex items-center gap-1.5">
              <Icono nombre="camion" className="size-4" />
              <span className="cifra font-semibold tracking-wide text-tinta">{v.placa ?? "Sin camión"}</span>
            </span>
            <span className="font-medium text-tinta">{v.piloto ?? "Sin piloto"}</span>
          </p>
        )}
        {(v.enRutaEn || v.entregadoEn) && (
          <p className="mt-1 flex flex-wrap gap-x-3 text-sm text-tenue">
            {v.enRutaEn && (
              <span>
                Salió <span className="cifra font-semibold text-tinta">{horaCorta(v.enRutaEn, hoy)}</span>
              </span>
            )}
            {v.entregadoEn && (
              <span>
                Entregado <span className="cifra font-semibold text-tinta">{horaCorta(v.entregadoEn, hoy)}</span>
              </span>
            )}
          </p>
        )}
        <p className="mt-1.5 flex flex-wrap items-center gap-2 text-sm text-tenue">
          {atrasado ? (
            <span className="rounded-md bg-peligro px-1.5 py-0.5 text-xs font-semibold text-white">Atrasado</span>
          ) : (
            etiqueta && <span className="rounded-md bg-tinta px-1.5 py-0.5 text-xs font-semibold text-white">{etiqueta}</span>
          )}
          Planta {v.planta}
          <PillEstatus estatus={v.estatus} />
        </p>
      </div>
    </li>
  );
}
