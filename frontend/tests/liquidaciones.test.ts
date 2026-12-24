import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { combinarLiquidaciones, type SegmentoLiquidacion } from "../lib/liquidaciones-calculo";

const db = new PGlite();
const migracion = readFileSync(new URL("../scripts/sql/liquidaciones.sql", import.meta.url),"utf8");
const ejecutar = async (sql: string) => db.exec(sql);
const consultar = async (desde: string, hasta: string) => {
  const { rows } = await db.query<SegmentoLiquidacion>(
    "SELECT desde::text,hasta::text,cerrado,detalle FROM tv_liquidaciones_rango($1::date,$2::date)",[desde,hasta]);
  return combinarLiquidaciones(rows);
};

before(async () => {
  // Esquema mínimo con los mismos tipos y columnas usados por la migración.
  await ejecutar(`
    CREATE TABLE usuarios(id integer PRIMARY KEY);
    CREATE TABLE pilotos(id integer PRIMARY KEY,nombre text,activo boolean,pago_diario boolean,base numeric(12,2),viatico_por_viaje numeric(12,2));
    CREATE TABLE viajes(id integer PRIMARY KEY,piloto_id integer REFERENCES pilotos(id),camion_id integer,estatus text,fecha date,fecha_entrega date,pago_chofer numeric(12,2));
    CREATE TABLE gastos(id integer PRIMARY KEY,viaje_id integer UNIQUE REFERENCES viajes(id),camion_id integer,categoria text,monto numeric(12,2),fecha date);
    CREATE TABLE movimientos_piloto(id integer PRIMARY KEY,piloto_id integer REFERENCES pilotos(id),tipo text,fecha date,monto numeric(12,2));
    INSERT INTO usuarios VALUES(1);
    INSERT INTO pilotos VALUES(1,'Piloto QA',true,false,1500,75),(2,'Diario QA',true,true,0,75),(3,'Diario 2 QA',true,true,0,75);
    INSERT INTO viajes VALUES(10,1,1,'Entregado','2025-01-10','2025-01-10',150),(20,2,1,'Entregado','2025-01-11','2025-01-11',150),(30,2,1,'Programado','2025-02-01',NULL,150);
  `);
  await db.transaction(async (tx) => {
    for (const s of migracion.split("-- statement-breakpoint")) if(s.trim()) await tx.exec(s);
  });
});
after(async () => db.close());

test("dos quincenas completas suman dos bases; rango parcial no carga base", async () => {
  const [p] = (await consultar("2025-01-01","2025-01-31")).filter(r => r.piloto.id === 1);
  assert.equal(p.calculo.base,3000);
  assert.equal(p.calculo.liquido,3225);
  const [parcial] = (await consultar("2025-01-09","2025-01-12")).filter(r => r.piloto.id === 1);
  assert.equal(parcial.calculo.base,0);
  assert.equal(parcial.calculo.liquido,225);
});

test("pago diario: beneficiario correcto, único, camión sincronizado y bloqueo de reasignación", async () => {
  await assert.rejects(ejecutar("INSERT INTO gastos(id,viaje_id,camion_id,categoria,monto,fecha,piloto_pago_id) VALUES (1,20,9,'Pago piloto',225,'2025-01-11',3)"), /piloto o su forma/);
  await ejecutar("INSERT INTO gastos(id,viaje_id,camion_id,categoria,monto,fecha,piloto_pago_id) VALUES (1,20,9,'Pago piloto',225,'2025-01-11',2)");
  await assert.rejects(ejecutar("INSERT INTO gastos(id,viaje_id,camion_id,categoria,monto,fecha,piloto_pago_id) VALUES (2,20,1,'Pago piloto',225,'2025-01-11',2)"), /duplicate key/);
  await assert.rejects(ejecutar("UPDATE viajes SET piloto_id=3 WHERE id=20"), /viaje pagado/);
  await assert.rejects(ejecutar("UPDATE viajes SET estatus='Cancelado' WHERE id=20"), /viaje pagado/);
  await ejecutar("UPDATE viajes SET camion_id=4 WHERE id=20");
  const {rows} = await db.query<{camion_id:number}>("SELECT camion_id FROM gastos WHERE id=1");
  assert.equal(rows[0].camion_id,4);
  const [p] = (await consultar("2025-01-01","2025-01-15")).filter(r => r.piloto.id===2);
  assert.equal(p.calculo.liquido,0);
  assert.equal(p.calculo.pagadoPorViaje,225);
});

test("cierre explícito conserva importes; bloquea cambios y pagos de esa quincena", async () => {
  await ejecutar("INSERT INTO movimientos_piloto VALUES (1,1,'Adelanto','2025-01-13',100)");
  const antes = await consultar("2025-01-01","2025-01-15");
  await assert.rejects(ejecutar("SELECT tv_cerrar_quincena('2025-01-01','2025-01-15',1,'obsoleto')"),/liquidación cambió/);
  await ejecutar("SELECT tv_cerrar_quincena('2025-01-01','2025-01-15',1,md5(tv_calcular_quincena('2025-01-01','2025-01-15',true)::text))");
  await ejecutar("UPDATE pilotos SET pago_diario=true,base=2500,viatico_por_viaje=100 WHERE id=1");
  assert.deepEqual(await consultar("2025-01-01","2025-01-15"),antes);
  const parcial = (await consultar("2025-01-09","2025-01-12")).find(x => x.piloto.id===1)!;
  assert.equal(parcial.calculo.viaticos,75);
  await assert.rejects(ejecutar("UPDATE viajes SET pago_chofer=500 WHERE id=10"),/quincena cerrada/);
  await assert.rejects(ejecutar("INSERT INTO gastos(id,viaje_id,categoria,monto,fecha,piloto_pago_id) VALUES (5,10,'Pago piloto',225,'2025-01-18',1)"),/quincena cerrada/);
  await assert.rejects(ejecutar("DELETE FROM gastos WHERE id=1"),/quincena cerrada/);
  await assert.rejects(ejecutar("DELETE FROM movimientos_piloto WHERE id=1"),/quincena cerrada/);
  await assert.rejects(ejecutar("SELECT tv_cerrar_quincena('2025-01-01','2025-01-15',1,'obsoleto')"),/ya está cerrada/);
  await assert.rejects(ejecutar("SELECT tv_cerrar_quincena('2025-02-01','2025-02-14',1,md5(tv_calcular_quincena('2025-02-01','2025-02-14',true)::text))"),/cierre_quincena/);
  // Una asignación futura continúa siendo editable.
  await ejecutar("UPDATE viajes SET piloto_id=3 WHERE id=30");
});

test("migración repetible y fecha de reentrega preservada", async () => {
  await db.transaction(async (tx) => {
    for (const s of migracion.split("-- statement-breakpoint")) if(s.trim()) await tx.exec(s);
  });
  await ejecutar("UPDATE viajes SET estatus='En ruta',fecha_entrega='2025-02-01' WHERE id=30");
  await ejecutar("UPDATE viajes SET estatus='Entregado',fecha_entrega=coalesce(fecha_entrega,'2025-02-16'::date) WHERE id=30");
  const {rows} = await db.query<{fecha:string}>("SELECT fecha_entrega::text AS fecha FROM viajes WHERE id=30");
  assert.equal(rows[0].fecha,"2025-02-01");
});
