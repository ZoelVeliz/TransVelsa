"use client";

import {
  startTransition,
  useActionState,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useTransition,
  type InputHTMLAttributes,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import type { CamposTarifa, Estado, PreviaTarifa } from "@/lib/acciones";
import { LARGO_TEXTO_VIAJE, pagoDeTarifa, RESPONSABLES } from "@/lib/constantes";
import { formatoFecha, formatoQ } from "@/lib/formato";
import { confirmar } from "./confirmar";
import { Icono, type NombreIcono } from "./iconos";
import {
  Campo,
  claseBotonIcono,
  claseBotonPrimario,
  claseBotonSecundario,
  claseInput,
} from "./ui";

const ERROR_RED = "No se pudo guardar. Revisa tu conexión e intenta de nuevo.";

function Giro() {
  return <span aria-hidden className="size-4 shrink-0 animate-spin rounded-full border-2 border-current/30 border-t-current" />;
}

// Ventana modal con el estilo de las confirmaciones (fondo difuminado).
// Escape o un clic fuera la cierran.
function Dialogo({
  abierto,
  alCerrar,
  titulo,
  descripcion,
  icono,
  children,
}: {
  abierto: boolean;
  alCerrar: () => void;
  titulo: string;
  descripcion?: ReactNode;
  icono: NombreIcono;
  children: ReactNode;
}) {
  if (!abierto) return null;
  return (
    <VentanaAbierta alCerrar={alCerrar} titulo={titulo} descripcion={descripcion} icono={icono}>
      {children}
    </VentanaAbierta>
  );
}

// Solo existe mientras está abierta: se monta en <body> (fuera de tarjetas que
// se ocultan con display:none según el ancho) y al cerrarse devuelve el foco.
function VentanaAbierta({
  alCerrar,
  titulo,
  descripcion,
  icono,
  children,
}: {
  alCerrar: () => void;
  titulo: string;
  descripcion?: ReactNode;
  icono: NombreIcono;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  // Un clic cierra solo si empezó y terminó en el fondo (no al soltar fuera
  // una selección de texto que empezó en un campo).
  const desdeFondo = useRef(false);
  const idTitulo = useId();
  useLayoutEffect(() => {
    const d = ref.current;
    const previo = document.activeElement as HTMLElement | null;
    if (d && !d.open) d.showModal();
    return () => {
      if (d?.open) d.close();
      previo?.focus?.();
    };
  }, []);
  return createPortal(
    <dialog
      ref={ref}
      aria-labelledby={idTitulo}
      onCancel={(e) => {
        e.preventDefault();
        alCerrar();
      }}
      onPointerDown={(e) => {
        desdeFondo.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        if (desdeFondo.current && e.target === e.currentTarget) alCerrar();
        desdeFondo.current = false;
      }}
      className="confirmacion m-auto w-[calc(100%-1.5rem)] max-w-xl overflow-hidden rounded-3xl bg-white/95 p-0 text-left text-tinta shadow-[0_0_0_1px_rgb(17_24_39/0.08),0_40px_80px_-20px_rgb(17_24_39/0.5)] backdrop-blur-2xl open:animate-aparecer max-sm:mb-[max(0.75rem,env(safe-area-inset-bottom))]"
    >
      <div className="flex max-h-[min(92dvh,52rem)] flex-col">
          <header className="flex items-start gap-3 border-b border-borde px-5 pt-5 pb-4 sm:px-6">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-linear-to-b from-white to-marca-50 text-marca shadow-[inset_0_1px_0_white] ring-1 ring-marca/20">
              <Icono nombre={icono} className="size-5" />
            </span>
            <div className="min-w-0 flex-1 pt-0.5">
              <h2 id={idTitulo} className="font-display text-lg leading-snug font-semibold tracking-tight text-balance">
                {titulo}
              </h2>
              {descripcion && <div className="mt-0.5 text-sm leading-relaxed text-tenue">{descripcion}</div>}
            </div>
            <button type="button" onClick={alCerrar} aria-label="Cerrar" className={`${claseBotonIcono} -mt-1 -mr-2 shrink-0`}>
              <Icono nombre="equis" className="size-4" />
            </button>
          </header>
          <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
      </div>
    </dialog>,
    document.body,
  );
}

function MensajeError({ children }: { children: ReactNode }) {
  return (
    <p
      role="alert"
      className="col-span-2 flex items-start gap-2 rounded-control border-l-[3px] border-l-acento bg-acento-claro px-3 py-2.5 text-sm font-medium text-red-800 ring-1 ring-acento/20 ring-inset animate-aparecer"
    >
      <Icono nombre="alerta" className="mt-0.5 size-4 shrink-0" />
      <span>{children}</span>
    </p>
  );
}

const pieDialogo =
  "sticky bottom-0 flex flex-col-reverse gap-2.5 border-t border-borde bg-white/95 px-5 py-4 backdrop-blur sm:flex-row sm:justify-end sm:px-6";

// Formulario dentro del diálogo: se cierra solo cuando el servidor confirma.
// Se monta cada vez que se abre, así siempre arranca con los datos actuales.
function FormularioDialogo({
  accion,
  alGuardar,
  alCancelar,
  textoBoton,
  children,
}: {
  accion: (estado: Estado, form: FormData) => Promise<Estado>;
  alGuardar: () => void;
  alCancelar: () => void;
  textoBoton: string;
  children: ReactNode;
}) {
  const [estado, enviar, pendiente] = useActionState(async (previo: Estado, form: FormData) => {
    try {
      return await accion(previo, form);
    } catch {
      return { error: ERROR_RED };
    }
  }, {});
  const guardar = useRef(alGuardar);
  useEffect(() => {
    guardar.current = alGuardar;
  });
  useEffect(() => {
    if (estado.ok) guardar.current();
  }, [estado]);

  return (
    <form
      aria-busy={pendiente}
      onSubmit={(e) => {
        e.preventDefault();
        if (pendiente) return;
        const datos = new FormData(e.currentTarget);
        startTransition(() => enviar(datos));
      }}
    >
      <fieldset disabled={pendiente} className="grid grid-cols-2 gap-x-3 gap-y-4 px-5 py-5 sm:px-6 [&_input]:w-full [&_select]:w-full">
        {children}
        {estado.error && !pendiente && <MensajeError>{estado.error}</MensajeError>}
      </fieldset>
      <div className={pieDialogo}>
        <button type="button" onClick={alCancelar} className={claseBotonSecundario}>
          Cancelar
        </button>
        <button disabled={pendiente} className={`${claseBotonPrimario} disabled:cursor-wait`}>
          {pendiente ? <Giro /> : <Icono nombre="check" className="size-4" />}
          {pendiente ? "Guardando…" : textoBoton}
        </button>
      </div>
    </form>
  );
}

/**
 * Botón "Editar" que abre un diálogo con un formulario. Los campos llegan como
 * children (con sus defaultValue) y se envían a `accion`.
 */
export function BotonEditar({
  etiqueta,
  titulo,
  descripcion,
  accion,
  children,
  texto,
  textoBoton = "Guardar cambios",
  icono = "lapiz",
}: {
  /** Nombre accesible del botón, p. ej. "Editar el pedido 123". */
  etiqueta: string;
  titulo: string;
  descripcion?: ReactNode;
  accion: (estado: Estado, form: FormData) => Promise<Estado>;
  children: ReactNode;
  /** Con texto se muestra como botón secundario; sin él, solo el ícono. */
  texto?: string;
  textoBoton?: string;
  /** Ícono del botón y de la ventana (por defecto, el lápiz de editar). */
  icono?: NombreIcono;
}) {
  const [abierto, setAbierto] = useState(false);
  const cerrar = () => setAbierto(false);
  return (
    <>
      <button
        type="button"
        aria-label={etiqueta}
        title={etiqueta}
        aria-haspopup="dialog"
        onClick={() => setAbierto(true)}
        className={
          texto
            ? `${claseBotonSecundario} sm:h-10!`
            : `${claseBotonIcono} focus-visible:opacity-100 [@media(hover:hover)]:md:opacity-60 [@media(hover:hover)]:md:group-hover:opacity-100`
        }
      >
        <Icono nombre={icono} className="size-4" />
        {texto && <span aria-hidden>{texto}</span>}
      </button>
      <Dialogo abierto={abierto} alCerrar={cerrar} titulo={titulo} descripcion={descripcion} icono={icono}>
        <FormularioDialogo accion={accion} alGuardar={cerrar} alCancelar={cerrar} textoBoton={textoBoton}>
          {children}
        </FormularioDialogo>
      </Dialogo>
    </>
  );
}

// Monto con "Q" dentro del campo.
function EntradaQ(props: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <span className="relative flex">
      <span aria-hidden className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-sm font-medium text-suave">
        Q
      </span>
      <input
        type="number"
        inputMode="decimal"
        step="0.01"
        min="0"
        required
        {...props}
        className={`${claseInput} w-full pl-7 tabular-nums`}
      />
    </span>
  );
}

/**
 * Campos de la ventana "Pagar viaje": fecha, quién pone el dinero y el monto,
 * que arranca en pago chofer + viático del piloto (se puede cambiar).
 */
export function CamposPagoViaje({
  hoy,
  pagoChofer,
  viatico,
  aviso,
}: {
  hoy: string;
  pagoChofer: number;
  viatico: number;
  /** Advertencia antes de pagar (p. ej. viaje de una quincena anterior). */
  aviso?: string;
}) {
  const sugerido = (Math.round((pagoChofer + viatico) * 100) / 100).toFixed(2);
  return (
    <>
      {aviso && (
        <p className="col-span-2 flex items-start gap-2 rounded-interno border-l-[3px] border-l-amber-500 bg-amber-50 px-3 py-2.5 text-sm leading-5 font-medium text-amber-900 ring-1 ring-amber-200 ring-inset">
          <Icono nombre="alerta" className="mt-0.5 size-4 shrink-0" />
          {aviso}
        </p>
      )}
      <Campo etiqueta="Fecha del pago">
        <input name="fecha" type="date" required defaultValue={hoy} className={claseInput} />
      </Campo>
      <Campo etiqueta="Pagado por">
        <select name="pagadoPor" required defaultValue="" className={claseInput}>
          <option value="" disabled>
            Elige…
          </option>
          {RESPONSABLES.map((r) => (
            <option key={r.nombre}>{r.nombre}</option>
          ))}
        </select>
      </Campo>
      <div className="col-span-2">
        <Campo
          etiqueta="Monto pagado"
          ayuda={`Pago chofer ${formatoQ(pagoChofer)} + viático ${formatoQ(viatico)}`}
        >
          <EntradaQ name="monto" min="0.01" defaultValue={sugerido} />
        </Campo>
      </div>
      <p className="col-span-2 flex items-start gap-2 rounded-interno bg-marca-50/70 px-3 py-2.5 text-xs leading-5 text-marca-oscuro ring-1 ring-marca/15 ring-inset">
        <Icono nombre="info" className="mt-0.5 size-4 shrink-0" />
        Se registra en Gastos como pago a piloto, cargado al camión del viaje, y se descuenta de su
        liquidación de la quincena para no pagarlo dos veces.
      </p>
    </>
  );
}

/**
 * Forma de pago del piloto y su base. Quien cobra diario no tiene base: el
 * campo se oculta, pero conserva su valor por si vuelve a quincenal.
 */
export function CamposFormaPago({
  pagoDiario = false,
  base,
  anchoBase = "w-full",
}: {
  pagoDiario?: boolean;
  base: number | string;
  /** Ancho del campo Base (clases de Tailwind). */
  anchoBase?: string;
}) {
  const [diario, setDiario] = useState(pagoDiario);
  const ref = useRef<HTMLSelectElement>(null);
  // El formulario de alta se limpia al guardar: vuelve a la forma de pago inicial.
  useEffect(() => {
    const form = ref.current?.form;
    if (!form) return;
    const alLimpiar = () => setDiario(pagoDiario);
    form.addEventListener("reset", alLimpiar);
    return () => form.removeEventListener("reset", alLimpiar);
  }, [pagoDiario]);
  return (
    <>
      <Campo etiqueta="Forma de pago" ayuda={diario ? "Se le paga cada viaje con el botón Pagar" : undefined}>
        <select
          ref={ref}
          name="formaPago"
          defaultValue={pagoDiario ? "diario" : "quincenal"}
          onChange={(e) => setDiario(e.target.value === "diario")}
          className={claseInput}
        >
          <option value="quincenal">Quincenal (base + viajes)</option>
          <option value="diario">Diario, sin base</option>
        </select>
      </Campo>
      <div className={diario ? "hidden" : "contents"}>
        <Campo etiqueta="Base">
          <span className="relative flex">
            <span aria-hidden className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-sm font-medium text-suave">
              Q
            </span>
            <input
              name="base"
              type="number"
              inputMode="decimal"
              step="0.01"
              min="0"
              required={!diario}
              defaultValue={base}
              className={`${claseInput} ${anchoBase} pl-7 tabular-nums`}
            />
          </span>
        </Campo>
      </div>
    </>
  );
}

type TarifaOpcion = {
  id: number;
  destino: string;
  producto: string;
  monto: number;
  pagoChofer: number;
  pagoDiario: number;
};

export type ViajeEditable = {
  pedido: string;
  fecha: string;
  fechaEntrega: string | null;
  entregaProgramada: string | null;
  estatus: string;
  camionId: number | null;
  placa: string | null;
  pilotoId: number | null;
  piloto: string | null;
  planta: string;
  destino: string;
  producto: string;
  cliente: string | null;
  detalle: string | null;
  tarifaFlete: number;
  pagoChofer: number;
  /** Si su piloto cobra diario (null: sin piloto). */
  pagoDiario?: boolean | null;
};

const iguales = (a: string, b: number) => Number(a) === b;

/**
 * Campos del diálogo "Editar viaje". Al elegir otro destino se copian el flete
 * y el pago al chofer de su tarifa (se pueden cambiar a mano después). El pago
 * es el que le toca al piloto elegido (con base o diario): cambia con él.
 */
export function CamposViaje({
  viaje: v,
  camiones,
  pilotos,
  tarifas,
}: {
  viaje: ViajeEditable;
  camiones: { id: number; placa: string }[];
  pilotos: { id: number; nombre: string; pagoDiario: boolean }[];
  tarifas: TarifaOpcion[];
}) {
  const coincide = tarifas.find((t) => t.destino === v.destino && t.producto === v.producto);
  const [tarifaId, setTarifaId] = useState(coincide ? String(coincide.id) : "");
  const [pilotoId, setPilotoId] = useState(v.pilotoId);
  const [flete, setFlete] = useState(String(v.tarifaFlete));
  const [pago, setPago] = useState(String(v.pagoChofer));
  const tarifa = tarifas.find((t) => String(t.id) === tarifaId);

  // Camión o piloto que ya no está activo: se conserva como opción.
  const listaCamiones =
    v.camionId && !camiones.some((c) => c.id === v.camionId)
      ? [...camiones, { id: v.camionId, placa: `${v.placa ?? "Camión"} (inactivo)` }]
      : camiones;
  const listaPilotos =
    v.pilotoId && !pilotos.some((p) => p.id === v.pilotoId)
      ? [...pilotos, { id: v.pilotoId, nombre: `${v.piloto ?? "Piloto"} (inactivo)`, pagoDiario: v.pagoDiario === true }]
      : pilotos;
  const asignado = v.estatus !== "Por asignar";
  // Sin piloto (por asignar) se muestra el pago con base; al asignarlo se fija el suyo.
  const diario = listaPilotos.find((p) => p.id === pilotoId)?.pagoDiario === true;
  const pagoTarifa = tarifa && pagoDeTarifa(tarifa, diario);
  const distintos = tarifa && (!iguales(flete, tarifa.monto) || !iguales(pago, pagoTarifa ?? 0));

  return (
    <>
      <input type="hidden" name="estatus" value={v.estatus} />
      <Campo etiqueta="Pedido">
        <input name="pedido" required defaultValue={v.pedido} autoComplete="off" className={`${claseInput} font-mono`} />
      </Campo>
      <Campo etiqueta="Fecha de carga">
        <input name="fecha" type="date" required defaultValue={v.fecha} className={claseInput} />
      </Campo>
      <Campo etiqueta="Entrega programada" ayuda="Opcional. Día en que el cliente espera el pedido">
        <input name="entregaProgramada" type="date" defaultValue={v.entregaProgramada ?? ""} className={claseInput} />
      </Campo>
      {v.estatus === "Entregado" && (
        <div className="col-span-2 grid grid-cols-2 gap-3 rounded-interno bg-exito-claro/50 p-3 ring-1 ring-green-300/50 ring-inset">
          <Campo
            etiqueta="Fecha de entrega"
            ayuda={v.fechaEntrega ? "Con esta fecha se paga al piloto" : "Vacía: se paga por la fecha de carga"}
          >
            <input name="fechaEntrega" type="date" defaultValue={v.fechaEntrega ?? ""} className={claseInput} />
          </Campo>
          <p className="self-center text-xs leading-5 text-green-900">
            Si el viaje se entregó otro día, corrígelo aquí para que entre en la quincena correcta.
          </p>
        </div>
      )}
      {asignado ? (
        <>
          <Campo etiqueta="Placa">
            <select name="camionId" required defaultValue={v.camionId ?? ""} className={claseInput}>
              <option value="" disabled>Elige…</option>
              {listaCamiones.map((c) => (
                <option key={c.id} value={c.id}>{c.placa}</option>
              ))}
            </select>
          </Campo>
          <Campo etiqueta="Piloto">
            <select
              name="pilotoId"
              required
              defaultValue={v.pilotoId ?? ""}
              onChange={(e) => {
                const nuevo = Number(e.target.value);
                setPilotoId(nuevo);
                const p = listaPilotos.find((x) => x.id === nuevo);
                if (tarifa && p) setPago(String(pagoDeTarifa(tarifa, p.pagoDiario)));
              }}
              className={claseInput}
            >
              <option value="" disabled>Elige…</option>
              {listaPilotos.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.nombre}
                  {p.pagoDiario ? " · diario" : ""}
                </option>
              ))}
            </select>
          </Campo>
        </>
      ) : (
        <p className="col-span-2 flex items-start gap-2 rounded-control bg-orange-50 px-3 py-2.5 text-xs leading-5 text-orange-900 ring-1 ring-orange-300/60 ring-inset">
          <Icono nombre="info" className="mt-0.5 size-3.5 shrink-0" />
          Este viaje aún no tiene camión ni piloto: asígnalos con el botón Asignar de la lista.
        </p>
      )}
      <Campo etiqueta="Planta">
        <input name="planta" required defaultValue={v.planta} autoComplete="off" className={`${claseInput} font-mono`} />
      </Campo>
      <div className="col-span-2">
        <Campo etiqueta="Destino / Producto">
          <select
            name="tarifaId"
            value={tarifaId}
            onChange={(e) => {
              const id = e.target.value;
              setTarifaId(id);
              const t = tarifas.find((x) => String(x.id) === id);
              if (t) {
                setFlete(String(t.monto));
                setPago(String(pagoDeTarifa(t, diario)));
              }
            }}
            className={claseInput}
          >
            {!coincide && (
              <option value="">
                {v.destino} / {v.producto} (ya no está en el tarifario)
              </option>
            )}
            {tarifas.map((t) => (
              <option key={t.id} value={t.id}>
                {t.destino} / {t.producto}
              </option>
            ))}
          </select>
        </Campo>
      </div>
      <Campo etiqueta="Cliente" ayuda="Opcional. Ferretería, bodega…">
        <input name="cliente" defaultValue={v.cliente ?? ""} maxLength={LARGO_TEXTO_VIAJE} autoComplete="off" className={claseInput} />
      </Campo>
      <Campo etiqueta="Detalle" ayuda="Opcional. Qué se carga">
        <input name="detalle" defaultValue={v.detalle ?? ""} maxLength={LARGO_TEXTO_VIAJE} autoComplete="off" placeholder="Ej. 630 Obrero" className={claseInput} />
      </Campo>
      <Campo etiqueta="Tarifa flete">
        <EntradaQ name="tarifaFlete" value={flete} onChange={(e) => setFlete(e.target.value)} />
      </Campo>
      <Campo
        etiqueta="Pago chofer"
        ayuda={diario ? "Precio para piloto que cobra diario" : "Precio para piloto con base"}
      >
        <EntradaQ name="pagoChofer" value={pago} onChange={(e) => setPago(e.target.value)} />
      </Campo>
      {distintos && tarifa && (
        <div className="col-span-2 flex flex-wrap items-center justify-between gap-2 rounded-control bg-marca-50/80 px-3 py-2.5 text-xs leading-5 text-marca-oscuro ring-1 ring-marca/15 ring-inset">
          <span>
            Hoy la tarifa es <b className="tabular-nums">{formatoQ(tarifa.monto)}</b> de flete y{" "}
            <b className="tabular-nums">{formatoQ(pagoTarifa ?? 0)}</b> para el chofer
            {diario ? " (cobra diario)" : ""}.
          </span>
          <button
            type="button"
            onClick={() => {
              setFlete(String(tarifa.monto));
              setPago(String(pagoTarifa ?? 0));
            }}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-white px-3 font-semibold text-marca shadow-control ring-1 ring-marca/20 hover:bg-marca-50"
          >
            <Icono nombre="recargar" className="size-3.5" />
            Usar la tarifa actual
          </button>
        </div>
      )}
    </>
  );
}

/** Activar / desactivar un piloto o camión, con confirmación. */
export function BotonActivo({
  activo,
  nombre,
  accion,
  consecuencia,
}: {
  activo: boolean;
  nombre: string;
  /** Ya enlazada con el valor nuevo (!activo). */
  accion: () => Promise<void>;
  /** Qué pasa al desactivar. */
  consecuencia: string;
}) {
  const [pendiente, iniciar] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="inline-flex flex-col items-start gap-1">
      <button
        type="button"
        disabled={pendiente}
        aria-busy={pendiente}
        onClick={async () => {
          const ok = await confirmar(
            activo
              ? {
                  titulo: `¿Desactivar a ${nombre}?`,
                  mensaje: `${consecuencia} Su historial se conserva y puedes activarlo de nuevo cuando quieras.`,
                  confirmar: "Desactivar",
                  tono: "aviso",
                  icono: "energia",
                }
              : {
                  titulo: `¿Activar a ${nombre}?`,
                  mensaje: "Volverá a aparecer en las listas para registrar viajes.",
                  confirmar: "Activar",
                  tono: "marca",
                  icono: "energia",
                },
          );
          if (!ok) return;
          setError(null);
          iniciar(async () => {
            try {
              await accion();
            } catch {
              setError(ERROR_RED);
            }
          });
        }}
        className={`${claseBotonSecundario} sm:h-10! disabled:cursor-wait ${activo ? "" : "text-marca"}`}
      >
        {pendiente ? <Giro /> : <Icono nombre="energia" className="size-4" />}
        {activo ? "Desactivar" : "Activar"}
      </button>
      {error && (
        <span role="alert" className="text-xs font-medium text-peligro">
          {error}
        </span>
      )}
    </span>
  );
}

/**
 * Pone el flete y/o el pago al chofer actuales de una tarifa en los viajes ya
 * registrados de un rango de fechas. Primero muestra cuántos cambian y en
 * cuánto; solo después deja aplicar.
 */
export function AplicarTarifa({
  destino,
  producto,
  monto,
  pagoChofer,
  pagoDiario,
  desde: desdeInicial,
  hasta: hastaInicial,
  previsualizar,
  aplicar,
}: {
  destino: string;
  producto: string;
  monto: number;
  pagoChofer: number;
  pagoDiario: number;
  desde: string;
  hasta: string;
  previsualizar: (desde: string, hasta: string, campos: CamposTarifa) => Promise<PreviaTarifa>;
  aplicar: (desde: string, hasta: string, campos: CamposTarifa) => Promise<{ n: number; error?: string }>;
}) {
  const [abierto, setAbierto] = useState(false);
  const [desde, setDesde] = useState(desdeInicial);
  const [hasta, setHasta] = useState(hastaInicial);
  const [campos, setCampos] = useState<CamposTarifa>({ flete: false, pago: true });
  const [previa, setPrevia] = useState<PreviaTarifa | null>(null);
  const [hecho, setHecho] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pendiente, iniciar] = useTransition();

  const reiniciar = () => {
    setPrevia(null);
    setHecho(null);
    setError(null);
  };
  const cerrar = () => {
    setAbierto(false);
    reiniciar();
  };
  const ejecutar = (fn: () => Promise<void>) =>
    iniciar(async () => {
      setError(null);
      try {
        await fn();
      } catch {
        setError(ERROR_RED);
      }
    });
  const etiqueta = `Aplicar la tarifa a ${destino} (${producto}) a viajes ya registrados`;
  const diferencia = (v: number) => (
    <b className={`tabular-nums ${v < 0 ? "text-peligro" : v > 0 ? "text-green-800" : ""}`}>
      {v > 0 ? "+" : v < 0 ? "−" : ""}
      {formatoQ(Math.abs(v))}
    </b>
  );

  return (
    <>
      <button
        type="button"
        aria-label={etiqueta}
        title={etiqueta}
        aria-haspopup="dialog"
        onClick={() => {
          // Arranca siempre con el periodo que se está viendo en la liquidación.
          setDesde(desdeInicial);
          setHasta(hastaInicial);
          reiniciar();
          setAbierto(true);
        }}
        className={`${claseBotonIcono} focus-visible:opacity-100 [@media(hover:hover)]:md:opacity-60 [@media(hover:hover)]:md:group-hover:opacity-100`}
      >
        <Icono nombre="recargar" className="size-4" />
      </button>
      <Dialogo
        abierto={abierto}
        alCerrar={cerrar}
        icono="recargar"
        titulo="Aplicar tarifa a viajes ya registrados"
        descripcion={
          <>
            <b className="font-semibold text-tinta">{destino}</b> · {producto}. Los viajes guardan el monto que tenía
            la tarifa al crearlos; esto les pone el de hoy. El pago al chofer va según cómo cobra el piloto de
            cada viaje.
          </>
        }
      >
        {hecho !== null ? (
          <div className="space-y-4 px-5 py-6 text-center sm:px-6">
            <span className="mx-auto grid size-12 place-items-center rounded-2xl bg-exito-claro text-green-700 ring-1 ring-green-300/60">
              <Icono nombre="checkCirculo" className="size-6" />
            </span>
            <p className="font-display text-lg font-semibold">
              {hecho === 1 ? "Se actualizó 1 viaje" : `Se actualizaron ${hecho} viajes`}
            </p>
            <p className="text-sm text-tenue">Las liquidaciones y reportes de esas fechas ya usan los montos nuevos.</p>
            <button type="button" onClick={cerrar} className={`${claseBotonPrimario} w-full sm:w-auto`}>
              Listo
            </button>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-x-3 gap-y-4 px-5 py-5 sm:px-6 [&_input[type=date]]:w-full">
              <Campo etiqueta="Viajes liquidados desde" ayuda="Por fecha de entrega">
                <input
                  type="date"
                  required
                  value={desde}
                  onChange={(e) => {
                    setDesde(e.target.value);
                    reiniciar();
                  }}
                  className={claseInput}
                />
              </Campo>
              <Campo etiqueta="Hasta">
                <input
                  type="date"
                  required
                  value={hasta}
                  onChange={(e) => {
                    setHasta(e.target.value);
                    reiniciar();
                  }}
                  className={claseInput}
                />
              </Campo>
              <fieldset className="col-span-2 space-y-2">
                <legend className="mb-1.5 text-xs font-medium text-tenue">Qué monto actualizar</legend>
                {(
                  [
                    ["pago", "Pago al chofer", `${formatoQ(pagoChofer)} · diario ${formatoQ(pagoDiario)}`],
                    ["flete", "Tarifa flete", formatoQ(monto)],
                  ] as const
                ).map(([clave, texto, valor]) => (
                  <label
                    key={clave}
                    className="flex min-h-11 cursor-pointer items-center gap-3 rounded-control bg-white/80 px-3 ring-1 ring-borde ring-inset has-checked:bg-marca-50/70 has-checked:ring-marca/30"
                  >
                    <input
                      type="checkbox"
                      checked={campos[clave]}
                      onChange={(e) => {
                        setCampos((c) => ({ ...c, [clave]: e.target.checked }));
                        reiniciar();
                      }}
                      className="size-4 accent-marca"
                    />
                    <span className="flex-1 text-sm font-medium text-tinta">{texto}</span>
                    <span className="text-right text-sm tabular-nums text-tenue">{valor}</span>
                  </label>
                ))}
              </fieldset>

              {previa && !previa.error && (
                <div role="status" className="col-span-2 rounded-interno bg-fondo/80 p-3.5 text-sm ring-1 ring-borde ring-inset">
                  {previa.n === 0 ? (
                    <p className="flex items-center gap-2 text-tenue">
                      <Icono nombre="checkCirculo" className="size-4 text-exito" />
                      Ningún viaje del {formatoFecha(desde)} al {formatoFecha(hasta)} tiene otro monto. No hay nada que cambiar.
                    </p>
                  ) : (
                    <div className="space-y-1.5">
                      <p className="font-semibold text-tinta">
                        {previa.n === 1 ? "Cambia 1 viaje" : `Cambian ${previa.n} viajes`}
                      </p>
                      {campos.pago && <p className="text-tenue">Pago a choferes: {diferencia(previa.difPago)}</p>}
                      {campos.flete && <p className="text-tenue">Fletes: {diferencia(previa.difFlete)}</p>}
                      <p className="pt-1 text-xs text-amber-800">
                        Cambia las liquidaciones de esas fechas. Si alguna ya se pagó, revisa la diferencia con el piloto.
                      </p>
                    </div>
                  )}
                </div>
              )}
              {(error || previa?.error) && <MensajeError>{error ?? previa?.error}</MensajeError>}
            </div>
            <div className={pieDialogo}>
              <button type="button" onClick={cerrar} className={claseBotonSecundario}>
                Cancelar
              </button>
              {previa && !previa.error && previa.n > 0 ? (
                <button
                  type="button"
                  disabled={pendiente}
                  onClick={() =>
                    ejecutar(async () => {
                      const r = await aplicar(desde, hasta, campos);
                      if (r.error) setError(r.error);
                      else setHecho(r.n);
                    })
                  }
                  className={`${claseBotonPrimario} disabled:cursor-wait`}
                >
                  {pendiente ? <Giro /> : <Icono nombre="check" className="size-4" />}
                  {pendiente ? "Aplicando…" : `Aplicar a ${previa.n === 1 ? "1 viaje" : `${previa.n} viajes`}`}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={pendiente || !desde || !hasta || (!campos.pago && !campos.flete)}
                  onClick={() => ejecutar(async () => setPrevia(await previsualizar(desde, hasta, campos)))}
                  className={`${claseBotonPrimario} disabled:cursor-wait`}
                >
                  {pendiente ? <Giro /> : <Icono nombre="buscar" className="size-4" />}
                  {pendiente ? "Revisando…" : "Ver qué viajes cambian"}
                </button>
              )}
            </div>
          </>
        )}
      </Dialogo>
    </>
  );
}
