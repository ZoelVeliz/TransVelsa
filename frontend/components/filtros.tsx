"use client";

import Form from "next/form";
import { useRouter } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  useTransition,
  type ChangeEvent,
  type FormEvent,
  type ReactNode,
} from "react";
import { Icono } from "./iconos";

// next/form navega sin transición, así que no hay forma de saber que está cargando.
// Aquí se arma la misma URL que un formulario GET nativo y se navega dentro de una
// transición: el botón muestra "Cargando…" y el plegable se cierra al terminar.
const CargandoFiltros = createContext(false);

export function useCargandoFiltros() {
  return useContext(CargandoFiltros);
}

// El formulario (Filtrar) y su buscador anotan aquí la búsqueda a la que navegan.
const AnotarDestino = createContext<(busqueda: string) => void>(() => {});

export function FormFiltros({
  action,
  className,
  children,
}: {
  action: string;
  className?: string;
  children: ReactNode;
}) {
  const router = useRouter();
  const [cargando, iniciar] = useTransition();

  // Los campos usan defaultValue y la página sigue montada cuando solo cambia la
  // URL, así que un <select> se quedaría mostrando el filtro viejo tras "Limpiar",
  // una tarjeta que filtra o atrás/adelante (y el buscador lo volvería a aplicar).
  // Si la URL cambió por fuera, el formulario se vuelve a montar con los valores
  // nuevos. Si la cambió el propio formulario ya muestra eso y no se toca: así el
  // buscador no pierde el foco mientras escribes. Se revisa cuando llegan los
  // campos nuevos del servidor (children), no al cambiar la URL: en atrás/adelante
  // la URL cambia antes y se montaría con los valores viejos.
  const [version, setVersion] = useState(0);
  const vista = useRef<string | null>(null);
  const propias = useRef<string[]>([]);
  useEffect(() => {
    const actual = new URLSearchParams(window.location.search).toString();
    if (vista.current === null || vista.current === actual) {
      vista.current = actual;
      return;
    }
    vista.current = actual;
    const i = propias.current.indexOf(actual);
    // Las navegaciones terminan en orden: la que llegó y las anteriores ya se usaron.
    if (i >= 0) propias.current = propias.current.slice(i + 1);
    else {
      propias.current = [];
      setVersion((v) => v + 1);
    }
  }, [children]);
  const anotar = useCallback((destino: string) => {
    propias.current = [...propias.current.slice(-9), destino];
  }, []);

  function alEnviar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const url = new URL(action, window.location.href);
    url.search = "";
    for (const [nombre, valor] of new FormData(e.currentTarget)) {
      url.searchParams.append(nombre, typeof valor === "string" ? valor : valor.name);
    }
    if (url.searchParams.toString() !== new URLSearchParams(window.location.search).toString())
      anotar(url.searchParams.toString());
    iniciar(() => router.push(`${url.pathname}${url.search}`));
  }

  return (
    <CargandoFiltros.Provider value={cargando}>
      <AnotarDestino.Provider value={anotar}>
        <Form key={version} action={action} onSubmit={alEnviar} aria-busy={cargando} className={className}>
          {children}
        </Form>
      </AnotarDestino.Provider>
    </CargandoFiltros.Provider>
  );
}

const ESPERA_BUSQUEDA_MS = 400;

/**
 * Buscador de texto dentro de <Filtros>: aplica solo cuando dejas de escribir,
 * sin tocar "Filtrar". Usa los valores de todo el formulario, como "Filtrar".
 * Va en su propia transición (y con replace, sin scroll): en celular el plegable
 * no se cierra mientras escribes, el historial no se llena con cada letra y la
 * página no salta hacia arriba.
 */
export function BuscadorFiltro({
  name,
  defaultValue,
  placeholder,
  maxLength,
  className,
  ancho = "sm:w-56",
}: {
  name: string;
  defaultValue?: string;
  placeholder?: string;
  maxLength?: number;
  /** Clase del <input> (claseInput). */
  className: string;
  /** Ancho desde sm; en celular ocupa toda la fila. */
  ancho?: string;
}) {
  const router = useRouter();
  const anotar = useContext(AnotarDestino);
  const [buscando, iniciar] = useTransition();
  const espera = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => () => clearTimeout(espera.current), []);

  function aplicar(form: HTMLFormElement) {
    const url = new URL(form.action, window.location.href);
    url.search = "";
    for (const [nombre, valor] of new FormData(form)) {
      if (typeof valor === "string" && valor.trim()) url.searchParams.append(nombre, valor);
    }
    const destino = url.searchParams.toString();
    if (destino === new URLSearchParams(window.location.search).toString()) return;
    anotar(destino);
    iniciar(() => router.replace(`${url.pathname}${url.search}`, { scroll: false }));
  }

  function alCambiar(e: ChangeEvent<HTMLInputElement>) {
    const form = e.currentTarget.form;
    clearTimeout(espera.current);
    if (form) espera.current = setTimeout(() => aplicar(form), ESPERA_BUSQUEDA_MS);
  }

  return (
    <span className={`relative block ${ancho}`}>
      <span aria-hidden className="pointer-events-none absolute top-1/2 left-3 grid -translate-y-1/2 text-suave">
        {buscando ? (
          <span className="size-4 animate-spin rounded-full border-2 border-current border-r-transparent" />
        ) : (
          <Icono nombre="buscar" className="size-4" />
        )}
      </span>
      <input
        name={name}
        type="search"
        defaultValue={defaultValue}
        maxLength={maxLength}
        placeholder={placeholder}
        autoComplete="off"
        enterKeyHint="search"
        aria-busy={buscando || undefined}
        onChange={alCambiar}
        // Con Enter el formulario se envía ya; no hace falta esperar.
        onKeyDown={(e) => e.key === "Enter" && clearTimeout(espera.current)}
        className={`${className} w-full pl-9`}
      />
    </span>
  );
}

export function BotonFiltrar({ className, children }: { className: string; children: ReactNode }) {
  const cargando = useCargandoFiltros();
  return (
    <button type="submit" aria-disabled={cargando} className={`${className} aria-disabled:cursor-wait`}>
      {/* Mismo tamaño en ambos estados: el ícono se cambia por el giro. */}
      {cargando ? (
        <span aria-hidden className="size-4 shrink-0 animate-spin rounded-full border-2 border-current border-r-transparent" />
      ) : (
        <Icono nombre="filtro" />
      )}
      <span className="grid">
        <span className={`col-start-1 row-start-1 ${cargando ? "invisible" : ""}`}>{children}</span>
        <span className={`col-start-1 row-start-1 ${cargando ? "" : "invisible"}`}>Cargando…</span>
      </span>
    </button>
  );
}
