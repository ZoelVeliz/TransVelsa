# Cierres de liquidación y pago por viaje

## Antes de desplegar
1. Crear una **rama de Neon de QA** con el esquema anterior y datos ficticios. Confirmar que las dos aplicaciones de QA apuntan exclusivamente a esa rama. No usar una URL de producción en pruebas.
2. Verificar que existen `viajes.fecha_entrega`, `viajes.entrega_programada`, `gastos.viaje_id`, `gastos_viaje_id_unico`, `pilotos.pago_diario` y `tarifas.pago_diario` (migraciones anteriores). También debe existir `gastos.camion_id` con su FK.
3. Con la URL de QA en `.env` de **frontend**, ejecutar en ese directorio:
   ```sh
   npm ci
   npm run test:liquidaciones
   npm run db:liquidaciones
   ```
   La migración es transaccional y repetible. Crea el registro de cierres, columna de beneficiario y funciones/triggers; **no** modifica ni marca como pagado ningún dato existente.
   No sustituirla por `db:push`: este no instala funciones ni triggers.
4. Desplegar ambas aplicaciones en QA y probar: pedido → asignación → pago por viaje → cambio de estado → liquidación → Excel. Desde dos sesiones, intentar pagar y reasignar simultáneamente un viaje sintético: solo una operación incompatible debe completarse, y el pago debe conservar el piloto correcto. Revisar también desconexión, reintento y selección de quincena.
5. Tras aprobación, hacer respaldo y aplicar primero la migración a Neon de producción en ventana de mantenimiento. Publicar ambas apps juntas, porque la versión previa del panel no enviaba el beneficiario esperado de nuevos pagos. No ejecutar cierres durante esa ventana. La aplicación nueva requiere las funciones instaladas.

## Reglas
- El administrador puede cerrar una quincena calendario completa que ya llegó a su último día, después de verificar que los pilotos fueron liquidados. No se ejecuta un pago: registra el cierre explícito y congela los montos y parámetros históricos. Una huella de la vista evita cerrar datos que cambiaron desde la revisión.
- No hay cierre automático de quincenas previas. Si ya se pagaron en el sistema anterior, reconciliar previamente los importes con los comprobantes reales; la aplicación no puede reconstruir configuraciones históricas que no existían.
- La base se suma por cada quincena calendario completa incluida en el rango. Un rango parcial (por ejemplo, una semana) muestra viajes y descuentos pero no base; se etiqueta como provisional si hay periodos abiertos. Confirmar esta regla con administración antes de pasar a producción.
- Los viajes entregados de un periodo cerrado y sus pagos, así como los adelantos y préstamos del periodo, quedan bloqueados. Las diferencias posteriores requieren un ajuste contable explícito aprobado; no se incluye reapertura destructiva.
- Al pagar, se comprueba el beneficiario visto por el operador y se persiste su identificador. Los pagos preexistentes conservan su estado y no se infiere un beneficiario histórico nuevo. El índice único sigue evitando pagar dos veces un mismo viaje.
- Cambiar el camión de un viaje con pago actualiza su gasto en la misma transacción. El candado transaccional de nómina serializa las operaciones incompatibles antes de tomar bloqueos de fila.
- Reabrir un viaje no cambia la primera fecha de entrega. Una corrección explícita de fecha solo se permite en periodos abiertos.

## Verificación y reversión
El test `npm run test:liquidaciones` usa PostgreSQL embebido con tablas y datos ficticios, sin DATABASE_URL. Incluye cierres, base por intervalo, duplicados, pago y reasignación, migración repetible y fecha de reentrega. La prueba de dos sesiones independientes en Neon QA sigue siendo requisito.

Para revertir antes de aceptar cierres: restaurar versión anterior de ambas aplicaciones y retirar los triggers nuevos coordinadamente en mantenimiento o restaurar la rama desde el respaldo. Una vez que existan cierres reales, no borrar tablas ni registros de cierres ni volver a la versión anterior que no los respeta; cualquier reversión requiere plan de conservación de datos y de controles.
