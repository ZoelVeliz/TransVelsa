-- Ejecutar toda la migración en una transacción. No crea cierres históricos.
CREATE TABLE IF NOT EXISTS cierres_liquidacion (
  desde date PRIMARY KEY,
  hasta date NOT NULL,
  cerrado_por integer NOT NULL CONSTRAINT cierres_liquidacion_cerrado_por_usuarios_id_fk REFERENCES usuarios(id),
  cerrado_en timestamptz NOT NULL DEFAULT now(),
  detalle jsonb NOT NULL,
  CONSTRAINT cierre_quincena CHECK (
    (extract(day from desde) = 1 AND hasta = desde + 14)
    OR (extract(day from desde) = 16 AND hasta = (date_trunc('month', desde::timestamp) + interval '1 month - 1 day')::date)
  )
);
-- statement-breakpoint
ALTER TABLE gastos ADD COLUMN IF NOT EXISTS piloto_pago_id integer CONSTRAINT gastos_piloto_pago_id_pilotos_id_fk REFERENCES pilotos(id);
-- statement-breakpoint
-- Un candado transaccional por operación de nómina: ambas aplicaciones usan
-- la misma base. BEFORE STATEMENT lo toma antes de bloquear filas.
CREATE OR REPLACE FUNCTION tv_serializar_nomina() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(129005, 1);
  RETURN NULL;
END;
$$;
-- statement-breakpoint
DO $$
DECLARE tabla text;
BEGIN
  FOREACH tabla IN ARRAY ARRAY['viajes', 'gastos', 'movimientos_piloto', 'pilotos'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS tv_nomina_serial ON %I', tabla);
    EXECUTE format('CREATE TRIGGER tv_nomina_serial BEFORE INSERT OR UPDATE OR DELETE ON %I FOR EACH STATEMENT EXECUTE FUNCTION tv_serializar_nomina()', tabla);
  END LOOP;
END;
$$;
-- statement-breakpoint
CREATE OR REPLACE FUNCTION tv_periodo_cerrado(dia date) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM cierres_liquidacion WHERE dia BETWEEN desde AND hasta);
$$;
-- statement-breakpoint
CREATE OR REPLACE FUNCTION tv_proteger_viaje() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN
    IF OLD.estatus = 'Entregado' AND tv_periodo_cerrado(coalesce(OLD.fecha_entrega, OLD.fecha)) THEN
      RAISE EXCEPTION 'TV_NOMINA: El viaje pertenece a una quincena cerrada.';
    END IF;
    IF EXISTS (SELECT 1 FROM gastos WHERE viaje_id = OLD.id) THEN
      IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'TV_NOMINA: El viaje tiene un pago registrado.';
      ELSIF NEW.piloto_id IS DISTINCT FROM OLD.piloto_id OR NEW.estatus = 'Cancelado' THEN
        RAISE EXCEPTION 'TV_NOMINA: No puedes cambiar el piloto ni cancelar un viaje pagado.';
      END IF;
    END IF;
  END IF;
  IF TG_OP <> 'DELETE' THEN
    IF NEW.estatus = 'Entregado' AND tv_periodo_cerrado(coalesce(NEW.fecha_entrega, NEW.fecha)) THEN
      RAISE EXCEPTION 'TV_NOMINA: La fecha de entrega pertenece a una quincena cerrada.';
    END IF;
    RETURN NEW;
  END IF;
  RETURN OLD;
END;
$$;
-- statement-breakpoint
DROP TRIGGER IF EXISTS tv_viaje_protegido ON viajes;
-- statement-breakpoint
CREATE TRIGGER tv_viaje_protegido BEFORE INSERT OR UPDATE OR DELETE ON viajes
FOR EACH ROW EXECUTE FUNCTION tv_proteger_viaje();
-- statement-breakpoint
CREATE OR REPLACE FUNCTION tv_proteger_pago() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v viajes%ROWTYPE;
BEGIN
  IF TG_OP <> 'INSERT' AND OLD.viaje_id IS NOT NULL THEN
    SELECT * INTO v FROM viajes WHERE id = OLD.viaje_id;
    IF v.estatus = 'Entregado' AND tv_periodo_cerrado(coalesce(v.fecha_entrega, v.fecha)) THEN
      RAISE EXCEPTION 'TV_NOMINA: El pago pertenece a una quincena cerrada.';
    END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  IF TG_OP = 'UPDATE' AND OLD.viaje_id IS NOT NULL AND (NEW.viaje_id IS DISTINCT FROM OLD.viaje_id OR NEW.piloto_pago_id IS DISTINCT FROM OLD.piloto_pago_id) THEN
    RAISE EXCEPTION 'TV_NOMINA: No se puede cambiar el beneficiario de un pago.';
  END IF;
  IF NEW.viaje_id IS NOT NULL THEN
    SELECT * INTO v FROM viajes WHERE id = NEW.viaje_id;
    IF NOT FOUND OR v.piloto_id IS NULL OR v.estatus IN ('Cancelado','Por asignar') OR NEW.categoria <> 'Pago piloto' THEN
      RAISE EXCEPTION 'TV_NOMINA: El viaje ya no es pagable.';
    END IF;
    IF v.estatus = 'Entregado' AND tv_periodo_cerrado(coalesce(v.fecha_entrega, v.fecha)) THEN
      RAISE EXCEPTION 'TV_NOMINA: El viaje ya pertenece a una quincena cerrada.';
    END IF;
    IF TG_OP = 'INSERT' THEN
      IF NEW.piloto_pago_id IS DISTINCT FROM v.piloto_id OR NOT EXISTS (
        SELECT 1 FROM pilotos WHERE id = v.piloto_id AND pago_diario
      ) THEN
        RAISE EXCEPTION 'TV_NOMINA: El piloto o su forma de pago cambió. Actualiza la pantalla.';
      END IF;
    ELSIF NEW.piloto_pago_id IS DISTINCT FROM OLD.piloto_pago_id
        OR NEW.viaje_id IS DISTINCT FROM OLD.viaje_id THEN
      RAISE EXCEPTION 'TV_NOMINA: No se puede cambiar el beneficiario de un pago.';
    END IF;
    -- También corrige el camión si se actualizó mientras se registraba el pago.
    NEW.camion_id := v.camion_id;
  ELSIF NEW.categoria = 'Pago piloto' OR NEW.piloto_pago_id IS NOT NULL THEN
    RAISE EXCEPTION 'TV_NOMINA: Un pago a piloto debe estar asociado a un viaje.';
  END IF;
  RETURN NEW;
END;
$$;
-- statement-breakpoint
DROP TRIGGER IF EXISTS tv_pago_protegido ON gastos;
-- statement-breakpoint
CREATE TRIGGER tv_pago_protegido BEFORE INSERT OR UPDATE OR DELETE ON gastos
FOR EACH ROW EXECUTE FUNCTION tv_proteger_pago();
-- statement-breakpoint
CREATE OR REPLACE FUNCTION tv_sincronizar_camion_pago() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE gastos SET camion_id = NEW.camion_id WHERE viaje_id = NEW.id;
  RETURN NEW;
END;
$$;
-- statement-breakpoint
DROP TRIGGER IF EXISTS tv_camion_pago ON viajes;
-- statement-breakpoint
CREATE TRIGGER tv_camion_pago AFTER UPDATE OF camion_id ON viajes
FOR EACH ROW WHEN (OLD.camion_id IS DISTINCT FROM NEW.camion_id)
EXECUTE FUNCTION tv_sincronizar_camion_pago();
-- statement-breakpoint
CREATE OR REPLACE FUNCTION tv_proteger_movimiento() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'INSERT' AND tv_periodo_cerrado(OLD.fecha) THEN
    RAISE EXCEPTION 'TV_NOMINA: El movimiento pertenece a una quincena cerrada.';
  END IF;
  IF TG_OP <> 'DELETE' THEN
    IF tv_periodo_cerrado(NEW.fecha) THEN
      RAISE EXCEPTION 'TV_NOMINA: La fecha pertenece a una quincena cerrada.';
    END IF;
    RETURN NEW;
  END IF;
  RETURN OLD;
END;
$$;
-- statement-breakpoint
DROP TRIGGER IF EXISTS tv_movimiento_protegido ON movimientos_piloto;
-- statement-breakpoint
CREATE TRIGGER tv_movimiento_protegido BEFORE INSERT OR UPDATE OR DELETE ON movimientos_piloto
FOR EACH ROW EXECUTE FUNCTION tv_proteger_movimiento();
-- statement-breakpoint
-- Cada cálculo cubre como máximo una quincena. Con datos históricos se toman
-- los parámetros guardados del piloto, no su configuración de hoy.
CREATE OR REPLACE FUNCTION tv_calcular_quincena(
  p_desde date, p_hasta date, base_completa boolean, historico jsonb DEFAULT NULL
) RETURNS jsonb LANGUAGE sql AS $$
WITH personal AS (
  SELECT id, nombre, activo, pago_diario, base, viatico_por_viaje FROM pilotos WHERE historico IS NULL
  UNION ALL
  SELECT id, nombre, activo, pago_diario, base, viatico_por_viaje
  FROM jsonb_to_recordset(coalesce(historico, '[]'::jsonb))
    AS p(id integer, nombre text, activo boolean, pago_diario boolean, base numeric, viatico_por_viaje numeric)
), entregados AS (
  SELECT v.piloto_id, count(*) AS cantidad, coalesce(sum(v.pago_chofer),0) AS pago,
         count(g.id) AS pagados, coalesce(sum(g.monto),0) AS pagado
  FROM viajes v LEFT JOIN gastos g ON g.viaje_id = v.id
  WHERE v.estatus = 'Entregado' AND coalesce(v.fecha_entrega,v.fecha) BETWEEN p_desde AND p_hasta
  GROUP BY v.piloto_id
), descuentos AS (
  SELECT piloto_id, coalesce(sum(monto) FILTER (WHERE tipo = 'Adelanto'),0) AS adelantos,
         coalesce(sum(monto) FILTER (WHERE tipo = 'Prestamo'),0) AS prestamos
  FROM movimientos_piloto WHERE fecha BETWEEN p_desde AND p_hasta GROUP BY piloto_id
), calculo AS (
  SELECT p.*, (p.activo AND NOT p.pago_diario OR e.piloto_id IS NOT NULL OR d.piloto_id IS NOT NULL) AS incluido,
    coalesce(e.cantidad,0) AS cantidad, coalesce(e.pago,0) AS pago,
    coalesce(e.cantidad,0) * p.viatico_por_viaje AS viaticos,
    CASE WHEN NOT p.pago_diario AND base_completa THEN p.base ELSE 0 END AS base_periodo,
    coalesce(d.adelantos,0) AS adelantos, coalesce(d.prestamos,0) AS prestamos,
    coalesce(e.pagados,0) AS pagados, coalesce(e.pagado,0) AS pagado
  FROM personal p LEFT JOIN entregados e ON e.piloto_id = p.id
  LEFT JOIN descuentos d ON d.piloto_id = p.id
)
SELECT coalesce(jsonb_agg(jsonb_build_object(
  'id',id,'nombre',nombre,'activo',activo,'pago_diario',pago_diario,
  'base',base,'viatico_por_viaje',viatico_por_viaje,'incluido',incluido,
  'cantidadViajes',cantidad,'pagoViajes',pago,'viaticos',viaticos,'basePeriodo',base_periodo,
  'total',pago+viaticos+base_periodo,'adelantos',adelantos,'prestamos',prestamos,
  'viajesPagados',pagados,'pagadoPorViaje',pagado,
  'liquido',pago+viaticos+base_periodo-adelantos-prestamos-pagado
) ORDER BY id),'[]'::jsonb) FROM calculo;
$$;
-- statement-breakpoint
CREATE OR REPLACE FUNCTION tv_cerrar_quincena(p_desde date, p_hasta date, p_usuario integer, p_previa text)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE calculo jsonb;
BEGIN
  PERFORM pg_advisory_xact_lock(129005, 1);
  IF p_hasta > (now() AT TIME ZONE 'America/Guatemala')::date THEN
    RAISE EXCEPTION 'TV_NOMINA: La quincena aún no termina.';
  END IF;
  IF EXISTS (SELECT 1 FROM cierres_liquidacion WHERE desde = p_desde) THEN
    RAISE EXCEPTION 'TV_NOMINA: Esta quincena ya está cerrada.';
  END IF;
  calculo := tv_calcular_quincena(p_desde,p_hasta,true);
  IF p_previa IS DISTINCT FROM md5(calculo::text) THEN
    RAISE EXCEPTION 'TV_NOMINA: La liquidación cambió. Actualiza y verifica los importes antes de cerrar.';
  END IF;
  INSERT INTO cierres_liquidacion(desde,hasta,cerrado_por,detalle)
  VALUES (p_desde,p_hasta,p_usuario,calculo);
END;
$$;
-- statement-breakpoint
-- Una sola consulta para rangos largos. En periodos cerrados completos devuelve
-- exactamente el cálculo guardado, no una reconstrucción.
CREATE OR REPLACE FUNCTION tv_liquidaciones_rango(p_desde date,p_hasta date)
RETURNS TABLE(desde date,hasta date,cerrado boolean,detalle jsonb) LANGUAGE sql AS $$
WITH meses AS (
  SELECT mes::date AS mes FROM generate_series(date_trunc('month',p_desde::timestamp),date_trunc('month',p_hasta::timestamp),interval '1 month') mes
), quincenas AS (
  SELECT mes AS inicio, mes+14 AS fin FROM meses
  UNION ALL SELECT mes+15,(mes+interval '1 month - 1 day')::date FROM meses
), segmentos AS (
  SELECT inicio,fin,greatest(inicio,p_desde) AS a,least(fin,p_hasta) AS b
  FROM quincenas WHERE inicio<=p_hasta AND fin>=p_desde
)
SELECT s.a,s.b,c.desde IS NOT NULL,
  CASE WHEN c.desde IS NOT NULL AND s.a=s.inicio AND s.b=s.fin THEN c.detalle
    ELSE tv_calcular_quincena(s.a,s.b,s.a=s.inicio AND s.b=s.fin,c.detalle) END
FROM segmentos s LEFT JOIN cierres_liquidacion c ON c.desde=s.inicio ORDER BY s.a;
$$;
