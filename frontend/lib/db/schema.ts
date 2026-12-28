import { sql } from "drizzle-orm";
import {
  boolean,
  date,
  integer,
  jsonb,
  check,
  numeric,
  pgEnum,
  pgTable,
  serial,
  text,
  index,
  timestamp,
  unique,
  uniqueIndex,
} from "drizzle-orm/pg-core";

const dinero = (name: string) =>
  numeric(name, { precision: 12, scale: 2, mode: "number" });

// "Por asignar": pedido hecho desde la pantalla de pedidos (app de choferes,
// /p/<token>) que aún no tiene camión ni piloto; la oficina se los asigna.
export const estatusViaje = pgEnum("estatus_viaje", [
  "Por asignar",
  "Programado",
  "En ruta",
  "Entregado",
  "Cancelado",
]);

// "Pago piloto": pago de un viaje al piloto el mismo día (pilotos que cobran
// diario). No se registra a mano: lo crea el botón Pagar de cada viaje.
export const categoriaGasto = pgEnum("categoria_gasto", [
  "Diesel",
  "Repuestos",
  "Pago piloto",
]);

export const tipoMovimiento = pgEnum("tipo_movimiento", [
  "Adelanto",
  "Prestamo",
]);

export const tipoMovimientoCaja = pgEnum("tipo_movimiento_caja", [
  "Ingreso",
  "Egreso",
  "Transferencia",
]);

export const pilotos = pgTable("pilotos", {
  id: serial("id").primaryKey(),
  nombre: text("nombre").notNull().unique(),
  viaticoPorViaje: dinero("viatico_por_viaje").notNull().default(75),
  base: dinero("base").notNull().default(1500),
  // Cobra cada viaje el mismo día (botón Pagar en Viajes): no lleva base en la
  // liquidación. La base guardada se conserva por si vuelve a quincenal.
  pagoDiario: boolean("pago_diario").notNull().default(false),
  activo: boolean("activo").notNull().default(true),
  // Secreto del enlace personal a la app de choferes; null = sin acceso.
  token: text("token").unique(),
});

export const camiones = pgTable("camiones", {
  id: serial("id").primaryKey(),
  placa: text("placa").notNull().unique(),
  activo: boolean("activo").notNull().default(true),
});

export const tarifas = pgTable(
  "tarifas",
  {
    id: serial("id").primaryKey(),
    destino: text("destino").notNull(),
    producto: text("producto").notNull(),
    monto: dinero("monto").notNull(),
    // Lo que se le paga por un viaje a este destino al piloto con base (quincenal)...
    pagoChofer: dinero("pago_chofer").notNull().default(150),
    // ...y al que cobra diario. El viaje copia uno u otro según su piloto.
    pagoDiario: dinero("pago_diario").notNull().default(150),
  },
  (t) => [unique().on(t.destino, t.producto)],
);

export const viajes = pgTable("viajes", {
  id: serial("id").primaryKey(),
  pedido: text("pedido").notNull().unique(),
  fecha: date("fecha").notNull(),
  anio: integer("anio").notNull(),
  semana: integer("semana").notNull(),
  // Ambos quedan vacíos solo mientras el viaje está "Por asignar".
  camionId: integer("camion_id").references(() => camiones.id),
  pilotoId: integer("piloto_id").references(() => pilotos.id),
  planta: text("planta").notNull().default("SM"),
  destino: text("destino").notNull(),
  producto: text("producto").notNull(),
  estatus: estatusViaje("estatus").notNull().default("Programado"),
  // Copia de la tarifa al momento de crear el viaje, para que cambios
  // posteriores en el tarifario no alteren viajes ya hechos. El pago al chofer
  // es el de su piloto (con base o diario) y se vuelve a fijar al asignarlo.
  tarifaFlete: dinero("tarifa_flete").notNull(),
  pagoChofer: dinero("pago_chofer").notNull().default(150),
  // Cuándo el chofer marcó el viaje En ruta / Entregado desde su app.
  enRutaEn: timestamp("en_ruta_en"),
  entregadoEn: timestamp("entregado_en"),
  // Día (hora de Guatemala) en que se entregó, lo marque el chofer o la oficina.
  // La liquidación usa este día; si está vacío (viajes anteriores), la fecha programada.
  fechaEntrega: date("fecha_entrega"),
  // Día en que el cliente espera recibir el pedido (la `fecha` es la de carga).
  // Solo informativo: no se usa para liquidar.
  entregaProgramada: date("entrega_programada"),
  // A quién se entrega (ferretería, bodega...) y qué se carga ("630 Obrero").
  // Solo informativos: el flete sale del destino/producto del tarifario.
  cliente: text("cliente"),
  detalle: text("detalle"),
  creadoEn: timestamp("creado_en").notNull().defaultNow(),
});

export const gastos = pgTable(
  "gastos",
  {
    id: serial("id").primaryKey(),
    categoria: categoriaGasto("categoria").notNull(),
    fecha: date("fecha").notNull(),
    anio: integer("anio").notNull(),
    semana: integer("semana").notNull(),
    descripcion: text("descripcion").notNull(),
    monto: dinero("monto").notNull(),
    pagadoPor: text("pagado_por").notNull(),
    // Camión al que se carga el gasto. Vacío = gasto "General" (no es de un
    // camión en particular). Con o sin camión, todo suma al total de gastos.
    camionId: integer("camion_id").references(() => camiones.id),
    // Solo en "Pago piloto": el viaje que se pagó (uno por viaje). La
    // liquidación descuenta este pago para no pagar el viaje dos veces.
    viajeId: integer("viaje_id").references(() => viajes.id),
    pilotoPagoId: integer("piloto_pago_id").references(() => pilotos.id),
    creadoEn: timestamp("creado_en").notNull().defaultNow(),
  },
  (t) => [
    index("gastos_camion_id_idx").on(t.camionId),
    uniqueIndex("gastos_viaje_id_unico").on(t.viajeId),
  ],
);

export const movimientosPiloto = pgTable("movimientos_piloto", {
  id: serial("id").primaryKey(),
  pilotoId: integer("piloto_id")
    .notNull()
    .references(() => pilotos.id),
  tipo: tipoMovimiento("tipo").notNull(),
  fecha: date("fecha").notNull(),
  anio: integer("anio").notNull(),
  semana: integer("semana").notNull(),
  monto: dinero("monto").notNull(),
  descripcion: text("descripcion"),
  creadoEn: timestamp("creado_en").notNull().defaultNow(),
});

// Entradas y salidas de dinero de cada cuenta (Caja chica, Zoel, Darwin...).
// Los gastos también restan del saldo de quien los pagó (ver lib/cuentas.ts).
export const movimientosCaja = pgTable("movimientos_caja", {
  id: serial("id").primaryKey(),
  fecha: date("fecha").notNull(),
  cuenta: text("cuenta").notNull(),
  tipo: tipoMovimientoCaja("tipo").notNull(),
  monto: dinero("monto").notNull(),
  // Solo en transferencias: la cuenta que recibe el dinero.
  cuentaDestino: text("cuenta_destino"),
  descripcion: text("descripcion").notNull(),
  creadoEn: timestamp("creado_en").notNull().defaultNow(),
});

// ---- Acceso al panel de oficina ----

// Cuentas de la oficina. Solo un administrador las crea (no hay registro libre).
// La contraseña nunca se guarda: solo su hash scrypt (ver lib/contrasenas.ts).
export const usuarios = pgTable("usuarios", {
  id: serial("id").primaryKey(),
  // Nombre de usuario para entrar, siempre en minúsculas.
  usuario: text("usuario").notNull().unique(),
  nombre: text("nombre").notNull(),
  passwordHash: text("password_hash").notNull(),
  esAdmin: boolean("es_admin").notNull().default(false),
  activo: boolean("activo").notNull().default(true),
  // Freno contra adivinar contraseñas: tras varios fallos seguidos se bloquea un rato.
  intentosFallidos: integer("intentos_fallidos").notNull().default(0),
  bloqueadoHasta: timestamp("bloqueado_hasta"),
  ultimoAcceso: timestamp("ultimo_acceso"),
  creadoEn: timestamp("creado_en").notNull().defaultNow(),
});

// Sesiones abiertas. La cookie lleva un token aleatorio; aquí solo su SHA-256,
// así que quien lea la base no puede usarlas. Borrar la fila cierra la sesión.
export const sesiones = pgTable(
  "sesiones",
  {
    id: serial("id").primaryKey(),
    tokenHash: text("token_hash").notNull().unique(),
    usuarioId: integer("usuario_id")
      .notNull()
      .references(() => usuarios.id, { onDelete: "cascade" }),
    vence: timestamp("vence").notNull(),
    creadoEn: timestamp("creado_en").notNull().defaultNow(),
  },
  (t) => [index("sesiones_usuario_id_idx").on(t.usuarioId)],
);

// Cierre explícito e inmutable de una quincena. El detalle incluye los
// parámetros históricos y el cálculo de cada piloto.
export const cierresLiquidacion = pgTable("cierres_liquidacion", {
  desde: date("desde").primaryKey(),
  hasta: date("hasta").notNull(),
  cerradoPor: integer("cerrado_por").notNull().references(() => usuarios.id),
  cerradoEn: timestamp("cerrado_en", { withTimezone: true }).notNull().defaultNow(),
  detalle: jsonb("detalle").notNull(),
}, (t) => [
  check("cierre_quincena", sql`(extract(day from ${t.desde}) = 1 AND ${t.hasta} = ${t.desde} + 14)
    OR (extract(day from ${t.desde}) = 16 AND ${t.hasta} = (date_trunc('month', ${t.desde}::timestamp) + interval '1 month - 1 day')::date)`),
]);
