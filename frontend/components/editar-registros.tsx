import {
  editarGasto,
  editarMovimiento,
  editarMovimientoCaja,
  editarPagoViaje,
  editarTarifa,
} from "@/lib/acciones";
import { CATEGORIAS_GASTO, RESPONSABLES, TIPOS_MOVIMIENTO, TIPOS_MOVIMIENTO_CAJA } from "@/lib/constantes";
import { cajaDeAsiento } from "@/lib/edicion-registros";
import type { Asiento } from "@/lib/cuentas";
import type { camiones, gastos, movimientosPiloto, pilotos, tarifas } from "@/lib/db";
import { BotonEditar } from "./dialogos";
import { Campo, claseInput } from "./ui";

const cuentas = RESPONSABLES.map((r) => r.nombre);

type Camion = Pick<typeof camiones.$inferSelect, "id" | "placa" | "activo">;
type Piloto = Pick<typeof pilotos.$inferSelect, "id" | "nombre" | "activo">;
type Gasto = typeof gastos.$inferSelect;
type Pago = Pick<Gasto, "id" | "fecha" | "monto" | "pagadoPor">;
type Movimiento = typeof movimientosPiloto.$inferSelect;

function CampoFecha({ valor }: { valor: string }) {
  return <Campo etiqueta="Fecha"><input className={claseInput} type="date" name="fecha" defaultValue={valor} required /></Campo>;
}

function CampoMonto({ valor, positivo = false }: { valor: number; positivo?: boolean }) {
  return (
    <Campo etiqueta="Monto (Q)">
      <input className={claseInput} type="number" name="monto" defaultValue={valor.toFixed(2)} required
        inputMode="decimal" step="0.01" min={positivo ? "0.01" : "0"} max="9999999999.99" />
    </Campo>
  );
}

function CampoCuenta({ valor, nombre, etiqueta }: { valor: string; nombre: string; etiqueta: string }) {
  return (
    <Campo etiqueta={etiqueta}>
      <select name={nombre} defaultValue={valor} className={claseInput} required>
        <option value="" disabled>Elige una cuenta…</option>
        {cuentas.map((c) => <option key={c}>{c}</option>)}
      </select>
    </Campo>
  );
}

export function EditarPago({ pago, titulo, desdeViajes = false }: { pago: Pago; titulo: string; desdeViajes?: boolean }) {
  return (
    <BotonEditar
      etiqueta={`Editar pago: ${titulo}`}
      icono={desdeViajes ? "billete" : "lapiz"}
      titulo="Editar pago por viaje"
      descripcion="Corrige el pago registrado sin cambiar el viaje ni el piloto. Las quincenas cerradas no se pueden modificar."
      accion={editarPagoViaje.bind(null, { id: pago.id, fecha: pago.fecha, monto: pago.monto, pagadoPor: pago.pagadoPor })}
    >
      <CampoFecha valor={pago.fecha} />
      <CampoMonto valor={pago.monto} positivo />
      <CampoCuenta valor={pago.pagadoPor} nombre="pagadoPor" etiqueta="Pagado por" />
    </BotonEditar>
  );
}

export function EditarGasto({ gasto: g, camiones: lista }: { gasto: Gasto; camiones: Camion[] }) {
  if (g.categoria === "Pago piloto") return <EditarPago pago={g} titulo={g.descripcion} />;
  return (
    <BotonEditar etiqueta={`Editar gasto: ${g.descripcion}`} titulo="Editar gasto"
      descripcion="Los cambios se reflejan en los gastos y saldos de las cuentas."
      accion={editarGasto.bind(null, {
        id: g.id, fecha: g.fecha, anio: g.anio, semana: g.semana, monto: g.monto, pagadoPor: g.pagadoPor,
        categoria: g.categoria, descripcion: g.descripcion, camionId: g.camionId,
      })}
    >
      <CampoFecha valor={g.fecha} />
      <Campo etiqueta="Tipo">
        <select name="categoria" className={claseInput} defaultValue={g.categoria}>
          {CATEGORIAS_GASTO.map((c) => <option value={c} key={c}>{c === "Diesel" ? "Diésel" : c}</option>)}
        </select>
      </Campo>
      <CampoCuenta valor={g.pagadoPor} nombre="pagadoPor" etiqueta="Pagado por" />
      <Campo etiqueta="Camión">
        <select name="camionId" className={claseInput} defaultValue={g.camionId ?? ""}>
          <option value="">General</option>
          {lista.filter((c) => c.activo || c.id === g.camionId).map((c) =>
            <option key={c.id} value={c.id}>{c.placa}{c.activo ? "" : " (inactivo)"}</option>)}
        </select>
      </Campo>
      <Campo etiqueta="Descripción" ancho><input name="descripcion" className={claseInput} defaultValue={g.descripcion} required /></Campo>
      <CampoMonto valor={g.monto} />
      <Campo etiqueta="Semana (opcional)" ayuda={`Actual: ${g.semana}. Vacía = conservar o calcular si cambia la fecha.`}>
        <input name="semana" type="number" className={claseInput} placeholder={String(g.semana)} min="1" max="53" step="1" />
      </Campo>
    </BotonEditar>
  );
}

export function EditarAdelanto({ movimiento: m, pilotos: lista }: { movimiento: Movimiento; pilotos: Piloto[] }) {
  return (
    <BotonEditar etiqueta={`Editar ${m.tipo.toLowerCase()}: ${lista.find((p) => p.id === m.pilotoId)?.nombre ?? "Piloto"}`}
      titulo="Editar adelanto o préstamo"
      descripcion="La liquidación se recalcula si el periodo sigue abierto."
      accion={editarMovimiento.bind(null, {
        id: m.id, pilotoId: m.pilotoId, tipo: m.tipo, fecha: m.fecha, monto: m.monto, descripcion: m.descripcion,
      })}
    >
      <Campo etiqueta="Piloto">
        <select name="pilotoId" defaultValue={m.pilotoId} className={claseInput} required>
          {lista.filter((p) => p.activo || p.id === m.pilotoId).map((p) =>
            <option key={p.id} value={p.id}>{p.nombre}{p.activo ? "" : " (inactivo)"}</option>)}
        </select>
      </Campo>
      <Campo etiqueta="Tipo">
        <select name="tipo" defaultValue={m.tipo} className={claseInput}>
          {TIPOS_MOVIMIENTO.map((t) => <option key={t} value={t}>{t === "Prestamo" ? "Préstamo" : t}</option>)}
        </select>
      </Campo>
      <CampoFecha valor={m.fecha} />
      <CampoMonto valor={m.monto} />
      <Campo etiqueta="Descripción (opcional)" ancho><input name="descripcion" defaultValue={m.descripcion ?? ""} className={claseInput} /></Campo>
    </BotonEditar>
  );
}

export function EditarCaja({ asiento: a }: { asiento: Asiento }) {
  const original = cajaDeAsiento(a);
  if (!original) return null;
  const { cuenta, cuentaDestino } = original;
  return (
    <BotonEditar etiqueta={`Editar movimiento: ${a.descripcion}`} titulo="Editar movimiento de caja"
      descripcion="Corrige el registro original. Si es una transferencia, se actualizan ambos saldos."
      accion={editarMovimientoCaja.bind(null, original)}
    >
      <Campo etiqueta="Tipo">
        <select name="tipo" defaultValue={a.tipo} className={claseInput}>
          {TIPOS_MOVIMIENTO_CAJA.map((t) => <option key={t}>{t}</option>)}
        </select>
      </Campo>
      <CampoFecha valor={a.fecha} />
      <CampoCuenta valor={cuenta} nombre="cuenta" etiqueta="Cuenta (origen)" />
      <Campo etiqueta="Cuenta de destino" ayuda="Solo para transferencias">
        <select name="cuentaDestino" defaultValue={cuentaDestino ?? ""} className={claseInput}>
          <option value="">Sin destino</option>
          {cuentas.map((c) => <option key={c}>{c}</option>)}
        </select>
      </Campo>
      <CampoMonto valor={Math.abs(a.monto)} positivo />
      <Campo etiqueta="Descripción" ancho><input name="descripcion" defaultValue={a.descripcion} className={claseInput} required /></Campo>
    </BotonEditar>
  );
}

export function EditarTarifa({ tarifa: t }: { tarifa: typeof tarifas.$inferSelect }) {
  return (
    <BotonEditar etiqueta={`Editar tarifa de ${t.destino} (${t.producto})`} titulo="Editar tarifa"
      descripcion="Los viajes guardados conservan sus montos. No se permite cambiar destino o producto si hay viajes pendientes con esta tarifa."
      accion={editarTarifa.bind(null, t)}
    >
      <Campo etiqueta="Destino"><input name="destino" defaultValue={t.destino} className={claseInput} required /></Campo>
      <Campo etiqueta="Producto"><input name="producto" defaultValue={t.producto} className={claseInput} required /></Campo>
      <Campo etiqueta="Tarifa flete (Q)">
        <input name="monto" type="number" step="0.01" min="0" max="9999999999.99" defaultValue={t.monto.toFixed(2)} className={claseInput} required />
      </Campo>
      <Campo etiqueta="Pago con base (Q)">
        <input name="pagoChofer" type="number" step="0.01" min="0" max="9999999999.99" defaultValue={t.pagoChofer.toFixed(2)} className={claseInput} required />
      </Campo>
      <Campo etiqueta="Pago diario (Q)">
        <input name="pagoDiario" type="number" step="0.01" min="0" max="9999999999.99" defaultValue={t.pagoDiario.toFixed(2)} className={claseInput} required />
      </Campo>
    </BotonEditar>
  );
}
