-- Cobros y pagos semanales (viernes a jueves): liquidación de viajes a proveedores. Requiere 0006 y 0007. Todo o nada.
--
-- Como en la planilla de Diego (Cta Cte Proveedores):
--   · Liquidar = marcar los viajes de una semana (o anotados tarde) de una cantera / proveedor y cargar UNA compra
--     (Debe) por el costo de material de esos viajes.
--   · Pagar = cargar pagos (Haber) imputados a esa liquidación, con forma de pago, cheque y fecha de pago.
--   · Un viaje queda en una sola liquidación vigente: no se paga dos veces.
--   · "Ya liquidado en la planilla": marca los viajes sin cargar la compra (para lo que Diego ya anotó a mano).
-- Los movimientos (Debe y Haber) los inserta la app con el mismo source_hash que usa el sync, así cuando vuelven
-- desde la planilla se reconocen como la misma fila y no se duplican.
-- Permisos: ver = Saldos de proveedores; liquidar y pagar = cargar en Saldos de proveedores y ver Viajes.

begin;

do $$
begin
  if not exists (select 1 from information_schema.columns where table_name = 'remitos' and column_name = 'id_viaje')
     or not exists (select 1 from information_schema.columns where table_name = 'movimientos_proveedor' and column_name = 'origen') then
    raise exception 'Faltan migraciones anteriores: corré primero 0006_cargar.sql y 0007_id_viaje.sql.';
  end if;
end $$;

-- ───────────── tablas ─────────────
create table liquidaciones_proveedor (
  id            uuid primary key default gen_random_uuid(),
  numero        bigint generated always as identity unique,
  proveedor_id  uuid not null references proveedores on delete restrict,
  desde         date not null,
  hasta         date not null,
  fecha         date not null,                       -- fecha de la compra (Debe)
  total         numeric(14,2) not null check (total >= 0),
  viajes        integer not null,
  sin_movimiento boolean not null default false,     -- ya estaba en la planilla: solo se marcan los viajes
  observaciones text,
  autor         text,
  creado_por    uuid references profiles on delete set null,
  creado        timestamptz not null default now(),
  anulada       boolean not null default false,
  anulada_en    timestamptz,
  check (hasta >= desde)
);
create index liq_prov_idx on liquidaciones_proveedor (proveedor_id, fecha);

create table liquidacion_items (
  liquidacion_id uuid not null references liquidaciones_proveedor on delete cascade,
  remito_id      uuid not null references remitos on delete restrict,
  monto          numeric(14,2) not null check (monto >= 0),
  activo         boolean not null default true,       -- false si la liquidación se anula
  primary key (liquidacion_id, remito_id)
);
-- Un viaje en una sola liquidación vigente, aunque dos personas liquiden a la vez.
create unique index liq_items_remito_activo on liquidacion_items (remito_id) where activo;

-- La compra (Debe) y los pagos (Haber) de una liquidación son movimientos comunes de la cuenta corriente.
alter table movimientos_proveedor add column liquidacion_id uuid references liquidaciones_proveedor on delete set null;
create index mov_prov_liq_idx on movimientos_proveedor (liquidacion_id) where liquidacion_id is not null;

-- ───────────── permisos ─────────────
alter table liquidaciones_proveedor enable row level security;
alter table liquidacion_items       enable row level security;
-- Se crean y anulan solo con las funciones de abajo; acá solo se leen.
create policy liq_sel       on liquidaciones_proveedor for select using ((select puede_ver('proveedores'::modulo_app)));
create policy liq_items_sel on liquidacion_items       for select using ((select puede_ver('proveedores'::modulo_app)));

-- ───────────── estado de cada liquidación ─────────────
create view v_liquidaciones with (security_invoker = true) as
select l.*, p.nombre as proveedor,
       coalesce(x.pagado, 0)::numeric(14,2) as pagado,
       (case when l.sin_movimiento or l.anulada then 0 else l.total - coalesce(x.pagado, 0) end)::numeric(14,2) as pendiente
from liquidaciones_proveedor l
join proveedores p on p.id = l.proveedor_id
left join lateral (
  select sum(m.haber) as pagado from movimientos_proveedor m where m.liquidacion_id = l.id and m.haber > 0
) x on true;

-- ───────────── liquidar ─────────────
-- p_remitos: ids de los viajes. El monto de cada uno es su costo de material (remitos.costo), leído acá.
-- p_total: lo que calculó la app (con eso armó el source_hash); si no coincide, alguien cambió un costo en el medio.
-- p_mov: datos de la compra a insertar en movimientos_proveedor (null si sin_movimiento).
create function crear_liquidacion(
  p_proveedor_id uuid, p_desde date, p_hasta date, p_fecha date, p_remitos uuid[], p_total numeric,
  p_sin_movimiento boolean, p_obs text, p_mov jsonb, p_autor text
) returns liquidaciones_proveedor
language plpgsql security definer set search_path = public as $$
declare
  v_liq liquidaciones_proveedor;
  v_total numeric;
  v_n int;
begin
  if not puede_editar('proveedores'::modulo_app) or not puede_ver('viajes'::modulo_app) then
    raise exception 'Para liquidar viajes necesitás cargar en Saldos de proveedores y ver Viajes.';
  end if;
  if p_remitos is null or cardinality(p_remitos) = 0 then raise exception 'Marcá al menos un viaje.'; end if;
  if p_fecha is null or p_desde is null or p_hasta is null then raise exception 'Faltan las fechas.'; end if;
  if not exists (select 1 from proveedores where id = p_proveedor_id) then raise exception 'No se encontró el proveedor.'; end if;

  select count(*), coalesce(sum(costo), 0) into v_n, v_total from remitos where id = any(p_remitos);
  if v_n <> cardinality(p_remitos) then raise exception 'Algún viaje ya no existe. Recargá la página.'; end if;
  if abs(v_total - coalesce(p_total, -1)) > 0.005 then
    raise exception 'El costo de algún viaje cambió mientras liquidabas. Recargá la página y volvé a marcar.';
  end if;

  insert into liquidaciones_proveedor (proveedor_id, desde, hasta, fecha, total, viajes, sin_movimiento, observaciones, autor, creado_por)
  values (p_proveedor_id, least(p_desde, p_hasta), greatest(p_desde, p_hasta), p_fecha, round(v_total, 2), v_n,
          coalesce(p_sin_movimiento, false), nullif(btrim(p_obs), ''), p_autor, auth.uid())
  returning * into v_liq;

  begin
    insert into liquidacion_items (liquidacion_id, remito_id, monto)
    select v_liq.id, r.id, r.costo from remitos r where r.id = any(p_remitos);
  exception when unique_violation then
    raise exception 'Algún viaje ya está en otra liquidación vigente. Recargá la página.';
  end;

  if not coalesce(p_sin_movimiento, false) then
    if p_mov is null then raise exception 'Faltan los datos de la compra.'; end if;
    insert into movimientos_proveedor (proveedor_id, fecha, centro_costo, unidad_negocio, rubro, subrubro, detalle, nro_factura,
                                       debe, haber, observaciones, source_hash, origen, creado_por, autor, liquidacion_id)
    values (p_proveedor_id, p_fecha, p_mov->>'centro', nullif(p_mov->>'unidad', ''), p_mov->>'rubro', p_mov->>'subrubro',
            p_mov->>'detalle', nullif(p_mov->>'factura', ''), round(v_total, 2), 0, nullif(p_mov->>'obs', ''),
            p_mov->>'source_hash', 'app', auth.uid(), p_autor, v_liq.id);
  end if;

  return v_liq;
end $$;
revoke all on function crear_liquidacion(uuid, date, date, date, uuid[], numeric, boolean, text, jsonb, text) from public, anon;
grant execute on function crear_liquidacion(uuid, date, date, date, uuid[], numeric, boolean, text, jsonb, text) to authenticated;

-- ───────────── pagar ─────────────
create function pagar_liquidacion(
  p_liq uuid, p_fecha date, p_monto numeric, p_forma text, p_cheque text, p_fecha_pago date, p_obs text, p_source_hash text, p_autor text
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_liq v_liquidaciones%rowtype;
  v_id uuid;
begin
  if not puede_editar('proveedores'::modulo_app) then raise exception 'No tenés permiso para cargar pagos a proveedores.'; end if;
  select * into v_liq from v_liquidaciones where id = p_liq;
  if not found then raise exception 'No se encontró la liquidación.'; end if;
  perform 1 from liquidaciones_proveedor where id = p_liq for update;
  if v_liq.anulada then raise exception 'La liquidación está anulada.'; end if;
  if v_liq.sin_movimiento then raise exception 'Esta liquidación ya estaba en la planilla: el pago se carga ahí.'; end if;
  if p_monto is null or p_monto <= 0 then raise exception 'El monto pagado tiene que ser mayor a cero.'; end if;
  if p_fecha is null then raise exception 'Falta la fecha del pago.'; end if;
  if round(p_monto, 2) > v_liq.pendiente + 0.005 then
    raise exception 'A la liquidación N° % solo le faltan pagar %.', v_liq.numero, v_liq.pendiente;
  end if;

  insert into movimientos_proveedor (proveedor_id, fecha, centro_costo, rubro, subrubro, detalle, debe, haber, forma_pago, nro_cheque,
                                     fecha_pago, observaciones, source_hash, origen, creado_por, autor, liquidacion_id)
  select v_liq.proveedor_id, p_fecha, m.centro_costo, m.rubro, m.subrubro, m.detalle, 0, round(p_monto, 2), nullif(btrim(p_forma), ''),
         nullif(btrim(p_cheque), ''), p_fecha_pago, nullif(btrim(p_obs), ''), p_source_hash, 'app', auth.uid(), p_autor, p_liq
  from (select null) z
  left join lateral (select * from movimientos_proveedor where liquidacion_id = p_liq and debe > 0 order by creado limit 1) m on true
  returning id into v_id;
  return v_id;
end $$;
revoke all on function pagar_liquidacion(uuid, date, numeric, text, text, date, text, text, text) from public, anon;
grant execute on function pagar_liquidacion(uuid, date, numeric, text, text, date, text, text, text) to authenticated;

-- ───────────── anular ─────────────
-- Libera los viajes y borra la compra cargada desde la app. Con pagos cargados no se puede: anulalos antes.
create function anular_liquidacion(p_liq uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not puede_editar('proveedores'::modulo_app) then raise exception 'No tenés permiso para anular liquidaciones.'; end if;
  perform 1 from liquidaciones_proveedor where id = p_liq and not anulada for update;
  if not found then raise exception 'La liquidación no existe o ya estaba anulada.'; end if;
  if exists (select 1 from movimientos_proveedor where liquidacion_id = p_liq and haber > 0) then
    raise exception 'La liquidación tiene pagos cargados: anulalos primero.';
  end if;
  delete from movimientos_proveedor where liquidacion_id = p_liq and origen = 'app';
  update liquidacion_items set activo = false where liquidacion_id = p_liq;
  update liquidaciones_proveedor set anulada = true, anulada_en = now() where id = p_liq;
end $$;
revoke all on function anular_liquidacion(uuid) from public, anon;
grant execute on function anular_liquidacion(uuid) to authenticated;

-- Un pago cargado desde la app se anula borrándolo (la fila copiada a la planilla se borra a mano).
create function anular_pago_liquidacion(p_mov uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not puede_editar('proveedores'::modulo_app) then raise exception 'No tenés permiso para anular pagos.'; end if;
  delete from movimientos_proveedor where id = p_mov and liquidacion_id is not null and haber > 0 and origen = 'app';
  if not found then raise exception 'No se encontró el pago (solo se anulan acá los cargados desde la app).'; end if;
end $$;
revoke all on function anular_pago_liquidacion(uuid) from public, anon;
grant execute on function anular_pago_liquidacion(uuid) to authenticated;

commit;
