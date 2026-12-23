import type { NextRequest } from "next/server";
import { respuestaExcel } from "@/lib/excel";
import { libroGastosYCuentas, periodoDeParams } from "@/lib/excel-cuentas";
import { hoyISO } from "@/lib/formato";
import { exigirSesion, SinSesion } from "@/lib/sesion";

// Excel de gastos y cuentas: resumen, gastos, movimientos y el estado de cuenta
// de cada persona. Se descarga desde Caja y cuentas y desde Diésel y gastos.
export async function GET(request: NextRequest) {
  try {
    await exigirSesion();
  } catch (e) {
    if (e instanceof SinSesion) return new Response("Sesión vencida", { status: 401 });
    throw e;
  }
  const sp = Object.fromEntries(request.nextUrl.searchParams);
  const { libro, nombre } = await libroGastosYCuentas(periodoDeParams(sp), hoyISO());
  return respuestaExcel(libro, nombre);
}
