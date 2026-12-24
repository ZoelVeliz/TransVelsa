# Edición de registros

En el panel de oficina, abre el lápiz de la fila o tarjeta móvil y cambia los valores
precargados. Guarda para corregir el registro original, no para crear otro.

- **Viajes:** el lápiz existente edita el pedido y, si ya tiene asignación, el camión y piloto.
  El icono de billete en un viaje pagado permite corregir el pago.
- **Diésel y gastos:** categoría, fecha, semana, importe, descripción, responsable y camión
  (o General). Si conservas la fecha y dejas la semana vacía, conserva la semana original.
  Si cambias la fecha, se recalcula salvo que indiques una semana explícita.
- **Caja y cuentas:** tipo, fecha, importe, descripción y cuentas. Una transferencia sigue siendo
  un único movimiento; ambos asientos conducen a la misma edición. El gasto que aparece
  en Caja se edita en Diésel y gastos.
- **Tarifario y choferes:** adelantos y préstamos, pagos por viaje y tarifas. Los precios anteriores
  de cada viaje no cambian automáticamente. No se renombra una tarifa vinculada a viajes
  pendientes. Se conservan los controles existentes de edición de pilotos y camiones.

Un pago por viaje admite fecha, importe y responsable, no cambio de beneficiario o viaje.
La forma de pago, las asociaciones y las quincenas cerradas conservan sus restricciones.
Las nuevas acciones comparan los datos que se mostraron al abrir el formulario:
si alguien corrigió o eliminó la fila antes de guardar, vuelve a cargar para revisar el cambio.

## Pruebas

`npm run test:registros` verifica validaciones y actualizaciones reales en PostgreSQL
embebido (PGlite), incluido el bloqueo de cierres, la transferencia y las ediciones
concurrentes mediante registros obsoletos. `npm run test:liquidaciones` verifica las
protecciones anteriores.

La edición no añade una migración; esta rama ya requiere la migración descrita
en [LIQUIDACIONES.md](LIQUIDACIONES.md). Antes de integrar, usar exclusivamente una base QA
aislada, crear datos ficticios y confirmar en navegador móvil y escritorio que:
1. Cada lápiz abre los valores correctos y cancelar no cambia nada.
2. Guardar un gasto cambia totales de Gastos, Caja y reportes, sin otra fila.
3. Editar una transferencia desde la entrada conserva la dirección y modifica ambos saldos.
4. Editar un adelanto o pago recalcula la liquidación abierta; una cerrada rechaza el cambio.
5. Modificar en otra sesión mientras el modal está abierto produce un error de registro cambiado.
6. Editar una tarifa no modifica viajes históricos; tampoco permite renombrar una clave pendiente.
