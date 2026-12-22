"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useTransition } from "react";

const CADA = 30_000;
const MINIMO_ENTRE_RECARGAS = 10_000;

/**
 * ¿La persona está a media tarea? Entonces no se recarga: escribiendo en un
 * campo, con una ventana (dialog) abierta o con el menú de comandos activo.
 * `router.refresh()` conserva lo escrito, pero mover la lista bajo el cursor
 * mientras alguien elige o edita confunde.
 */
function ocupado() {
  const activo = document.activeElement;
  if (activo instanceof HTMLElement && activo.closest("input, textarea, select, [contenteditable='true']")) {
    return true;
  }
  return document.querySelector("dialog[open]") !== null;
}

/**
 * Recarga los datos del panel (sin recargar la página) cada 30 segundos con la
 * pestaña visible, al volver a ella y al recuperar la conexión. Así lo que
 * hacen los choferes o los demás usuarios aparece sin tocar nada.
 */
export function AutoActualizar() {
  const router = useRouter();
  const [pendiente, startTransition] = useTransition();
  const ultima = useRef(0);
  const enCurso = useRef(false);
  useEffect(() => {
    enCurso.current = pendiente;
  }, [pendiente]);

  useEffect(() => {
    ultima.current = Date.now();
    const recargar = () => {
      if (document.visibilityState !== "visible" || !navigator.onLine) return;
      if (enCurso.current || ocupado()) return;
      if (Date.now() - ultima.current < MINIMO_ENTRE_RECARGAS) return;
      ultima.current = Date.now();
      startTransition(() => router.refresh());
    };
    const intervalo = setInterval(recargar, CADA);
    document.addEventListener("visibilitychange", recargar);
    window.addEventListener("focus", recargar);
    window.addEventListener("online", recargar);
    return () => {
      clearInterval(intervalo);
      document.removeEventListener("visibilitychange", recargar);
      window.removeEventListener("focus", recargar);
      window.removeEventListener("online", recargar);
    };
  }, [router]);

  return null;
}
