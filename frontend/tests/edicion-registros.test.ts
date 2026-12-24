import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { eq } from "drizzle-orm";
import { gastos, movimientosCaja, movimientosPiloto, tarifas } from "../lib/db/schema";
import { cajaDeAsiento, condicionCaja, condicionGasto, condicionMovimiento, condicionPago, condicionTarifa } from "../lib/edicion-registros";
import { datosCaja, datosGasto, datosMovimiento, datosPago, datosTarifa } from "../lib/formularios-registros";
import { anioSemana } from "../lib/formato";

const pg = new PGlite();
const db = drizzle(pg);
function form(datos: Record<string, string | number>) {
  const f = new FormData();
  for (const [campo, valor] of Object.entries(datos)) f.set(campo, String(valor));
  return f;
}
function esCerrada(e: unknown) {
  const causa = (e as { cause?: Error }).cause ?? e;
  return String(causa).includes("quincena cerrada");
}

before(async () => {
  await pg.exec(`
    CREATE TABLE usuarios(id integer PRIMARY KEY);
    CREATE TABLE pilotos(id integer PRIMARY KEY,nombre text,activo boolean,pago_diario boolean,base numeric(12,2),viatico_por_viaje numeric(12,2));
    CREATE TABLE camiones(id integer PRIMARY KEY);
    CREATE TABLE viajes(id integer PRIMARY KEY,piloto_id integer REFERENCES pilotos(id),camion_id integer,estatus text,fecha date,fecha_entrega date,pago_chofer numeric(12,2),destino text,producto text);
    CREATE TABLE gastos(id serial PRIMARY KEY,viaje_id integer UNIQUE REFERENCES viajes(id),camion_id integer REFERENCES camiones(id),categoria text,monto numeric(12,2),fecha date,anio int,semana int,descripcion text,pagado_por text,creado_en timestamp DEFAULT now());
    CREATE TABLE movimientos_piloto(id serial PRIMARY KEY,piloto_id integer REFERENCES pilotos(id),tipo text,fecha date,anio int,semana int,monto numeric(12,2),descripcion text,creado_en timestamp DEFAULT now());
    CREATE TABLE movimientos_caja(id serial PRIMARY KEY,fecha date,cuenta text,tipo text,monto numeric(12,2),cuenta_destino text,descripcion text,creado_en timestamp DEFAULT now());
    CREATE TABLE tarifas(id serial PRIMARY KEY,destino text,producto text,monto numeric(12,2),pago_chofer numeric(12,2),pago_diario numeric(12,2),UNIQUE(destino,producto));
    INSERT INTO usuarios VALUES (1);
    INSERT INTO pilotos VALUES (1,'QA 1',true,false,1500,75),(2,'QA 2',true,true,0,75);
    INSERT INTO camiones VALUES (1),(2);
    INSERT INTO viajes VALUES
      (1,2,1,'Entregado','2025-01-10','2025-01-10',150,'QA','Producto QA'),
      (2,1,1,'Programado','2025-02-01',NULL,150,'QA','Producto QA');
  `);
  const migracion = readFileSync(new URL("../scripts/sql/liquidaciones.sql", import.meta.url),"utf8");
  for (const s of migracion.split("-- statement-breakpoint")) if (s.trim()) await pg.exec(s);
});
after(async () => pg.close());

test("gasto: cambia categoría, camión, fecha, semana, monto y responsable sin duplicar", async () => {
  const antes = datosGasto(form({fecha:"2025-01-02",semana:2,categoria:"Diesel",camionId:1,descripcion:"Original",monto:100,pagadoPor:"Zoel"}));
  const [original] = await db.insert(gastos).values(antes).returning();
  const cambios = datosGasto(form({fecha:"2025-01-20",categoria:"Repuestos",camionId:2,descripcion:"Corregido",monto:"175.25",pagadoPor:"Darwin"}),original);
  const [actual] = await db.update(gastos).set(cambios).where(condicionGasto(original)).returning();
  assert.equal(actual.id,original.id);
  assert.equal(actual.creadoEn.getTime(), original.creadoEn.getTime());
  assert.deepEqual({ ...cambios }, { fecha:actual.fecha, anio:actual.anio, semana:actual.semana,categoria:actual.categoria,camionId:actual.camionId,descripcion:actual.descripcion,monto:actual.monto,pagadoPor:actual.pagadoPor });
  assert.deepEqual(anioSemana(actual.fecha),{anio:actual.anio,semana:actual.semana});
  assert.equal((await db.update(gastos).set({monto:1}).where(condicionGasto(original)).returning()).length,0);
});

test("gasto: conserva semana existente si no cambia la fecha, valida campos y excluye pago asociado", async () => {
  const f = form({fecha:"2025-01-02",categoria:"Diesel",camionId:"",descripcion:"QA",monto:"0.00",pagadoPor:"Zoel"});
  assert.equal(datosGasto(f,{fecha:"2025-01-02",semana:3}).semana,3);
  assert.equal(datosGasto(f).camionId,null);
  f.set("semana","54"); assert.throws(()=>datosGasto(f),/semana/);
  f.delete("semana"); f.set("categoria","Pago piloto"); assert.throws(()=>datosGasto(f),/categoría|categoria/);
  f.set("categoria","Diesel"); f.set("fecha","2025-02-30"); assert.throws(()=>datosGasto(f),/fecha válida/);
  f.set("fecha","2025-01-02"); f.set("monto","100.123"); assert.throws(()=>datosGasto(f),/dos decimales/);
});

test("pago por viaje se corrige sin cambiar relación, y el cierre protege su monto", async () => {
  const pago = datosPago(form({fecha:"2025-01-10",monto:225,pagadoPor:"Zoel"}));
  const [original] = await db.insert(gastos).values({...pago,categoria:"Pago piloto",viajeId:1,pilotoPagoId:2,camionId:1,descripcion:"Viaje QA"}).returning();
  const cambios = datosPago(form({fecha:"2025-01-11",monto:215,pagadoPor:"Darwin",viajeId:2,pilotoPagoId:1,camionId:2}));
  const [actual] = await db.update(gastos).set(cambios).where(condicionPago(original)).returning();
  assert.equal(actual.id,original.id);
  assert.deepEqual([actual.viajeId,actual.pilotoPagoId,actual.camionId,actual.monto,actual.pagadoPor],[1,2,1,215,"Darwin"]);
  assert.equal((await db.update(gastos).set({monto:1}).where(condicionGasto(actual)).returning()).length,0);
  assert.equal((await db.update(gastos).set({monto:1}).where(condicionPago(original)).returning()).length,0);
  await pg.exec("SELECT tv_cerrar_quincena('2025-01-01','2025-01-15',1,md5(tv_calcular_quincena('2025-01-01','2025-01-15',true)::text))");
  await assert.rejects(db.update(gastos).set({monto:1}).where(condicionPago(actual)),esCerrada);
});

test("adelanto o préstamo: ajusta liquidación abierta, no se mueve a ni desde un periodo cerrado", async () => {
  const [original] = await db.insert(movimientosPiloto).values(datosMovimiento(form({fecha:"2025-02-01",monto:100,tipo:"Adelanto",pilotoId:1,descripcion:""}))).returning();
  const datos = datosMovimiento(form({fecha:"2025-02-02",monto:200,tipo:"Prestamo",pilotoId:2,descripcion:"Corrección"}));
  const [actual] = await db.update(movimientosPiloto).set(datos).where(condicionMovimiento(original)).returning();
  assert.equal(actual.id,original.id);
  assert.deepEqual([actual.pilotoId,actual.tipo,actual.monto,actual.descripcion],[2,"Prestamo",200,"Corrección"]);
  assert.equal((await db.update(movimientosPiloto).set({monto:1}).where(condicionMovimiento(original)).returning()).length,0);
  await assert.rejects(db.update(movimientosPiloto).set({fecha:"2025-01-10"}).where(condicionMovimiento(actual)),esCerrada);
  await pg.exec("SELECT tv_cerrar_quincena('2025-02-01','2025-02-15',1,md5(tv_calcular_quincena('2025-02-01','2025-02-15',true)::text))");
  await assert.rejects(db.update(movimientosPiloto).set({monto:1}).where(condicionMovimiento(actual)),esCerrada);
});

test("transferencia: desde el asiento de entrada se edita el mismo movimiento y respeta origen y destino", async () => {
  const [original] = await db.insert(movimientosCaja).values(datosCaja(form({
    fecha:"2025-01-10",cuenta:"Zoel",cuentaDestino:"Darwin",tipo:"Transferencia",monto:200,descripcion:"QA",
  }))).returning();
  const base = {movimientoId: original.id, fecha:original.fecha, tipo:"Transferencia" as const, descripcion:"QA", saldo:0};
  const origen = cajaDeAsiento({...base, clave:"m1", cuenta:"Zoel", otra:"Darwin", monto:-200});
  const destino = cajaDeAsiento({...base, clave:"d1", cuenta:"Darwin", otra:"Zoel", monto:200});
  assert.deepEqual(origen,destino);
  assert.ok(destino);
  const [actual] = await db.update(movimientosCaja).set(datosCaja(form({
    fecha:"2025-01-11",cuenta:"Zoel",cuentaDestino:"Mama",tipo:"Transferencia",monto:300,descripcion:"Corrección",
  }))).where(condicionCaja(destino)).returning();
  assert.equal(actual.id,original.id);
  assert.deepEqual([actual.cuenta,actual.cuentaDestino,actual.monto],["Zoel","Mama",300]);
  assert.equal((await db.select().from(movimientosCaja)).length,1);
  assert.equal((await db.update(movimientosCaja).set({monto:1}).where(condicionCaja(destino)).returning()).length,0);
  const egreso = datosCaja(form({fecha:"2025-01-11",cuenta:"Zoel",cuentaDestino:"Mama",tipo:"Egreso",monto:300,descripcion:"QA"}));
  assert.equal(egreso.cuentaDestino,null);
  assert.throws(()=>datosCaja(form({fecha:"2025-01-11",cuenta:"Zoel",cuentaDestino:"Zoel",tipo:"Transferencia",monto:1,descripcion:"QA"})),/otra cuenta/);
  assert.throws(()=>datosCaja(form({fecha:"2025-01-11",cuenta:"Zoel",tipo:"Ingreso",monto:0,descripcion:"QA"})),/mayor que cero/);
});

test("tarifa: permite cambiar precios; impide renombrar con viajes pendientes y no modifica históricos", async () => {
  const [original] = await db.insert(tarifas).values(datosTarifa(form({destino:"QA",producto:"Producto QA",monto:800,pagoChofer:150,pagoDiario:160}))).returning();
  const [actual] = await db.update(tarifas).set({monto:900}).where(condicionTarifa(original,false)).returning();
  assert.equal(actual.monto,900);
  assert.equal((await db.update(tarifas).set({destino:"Renombrado"}).where(condicionTarifa(actual,true)).returning()).length,0);
  await pg.exec("UPDATE viajes SET estatus='Cancelado' WHERE id=2");
  assert.equal((await db.update(tarifas).set({destino:"Renombrado"}).where(condicionTarifa(actual,true)).returning()).length,1);
  const {rows} = await pg.query<{destino:string}>("SELECT destino FROM viajes WHERE id=1");
  assert.equal(rows[0].destino,"QA");
  assert.equal((await db.select().from(tarifas).where(eq(tarifas.id,original.id)))[0].destino,"Renombrado");
});
