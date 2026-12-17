-- Los certificados armados en la app se publican en la Planilla NORMOV 2026 (REGISTRO CERTIFICADOS + CERT_ITEMS + estado
-- de los viajes en PRINCIPAL) por sheet_cola, tipo 'certificado'. Requiere 0020 y 0036. Todo o nada.
--
--   · El Apps Script le da el próximo N° de la planilla y lo escribe con Ref = id del certificado en la app.
--   · Al confirmar, la app renumera su certificado con ese N° y lo pasa a origen 'planilla': desde ahí aprobar, anular y
--     cobrar viajan a la planilla igual que con los que se emiten allá.
--   · Si el sync de la planilla llega antes que la confirmación, importar_certificados lo reconoce por la columna Ref
--     y hace lo mismo, sin duplicarlo.

begin;

do $$
begin
  if to_regprocedure('public.importar_certificados(jsonb)') is null then
    raise exception 'Falta correr antes 0020_registro_certificados.sql.';
  end if;
end $$;

-- Mientras se publica en la planilla no se puede aprobar ni anular (todavía no tiene su N° de la planilla).
alter table certificados add column if not exists planilla_pendiente boolean not null default false;

alter table sheet_cola drop constraint if exists sheet_cola_tipo_check;
alter table sheet_cola add constraint sheet_cola_tipo_check
  check (tipo in ('viaje', 'viajeEditar', 'viajeBorrar', 'combustible', 'proveedor', 'cheque', 'certEstado', 'cliente', 'horas', 'frenteViaje', 'certificado'));

drop policy if exists sheet_cola_insert on sheet_cola;
create policy sheet_cola_insert on sheet_cola for insert to authenticated
  with check (
    case tipo
      when 'viaje'       then puede_editar('viajes'::modulo_app)
      when 'viajeEditar' then puede_editar('viajes'::modulo_app)
      when 'viajeBorrar' then puede_editar('viajes'::modulo_app)
      when 'combustible' then puede_editar('combustible'::modulo_app)
      when 'proveedor'   then puede_editar('proveedores'::modulo_app)
      when 'cheque'      then puede_editar('cheques'::modulo_app)
      when 'certEstado'  then puede_editar('certificados'::modulo_app)
      when 'certificado' then puede_editar('certificados'::modulo_app)
      when 'cliente'     then puede_editar('clientes'::modulo_app)
      when 'horas'       then puede_editar('frentes'::modulo_app)
      when 'frenteViaje' then puede_editar('frentes'::modulo_app)
      else false
    end
  );

-- La confirmación del Apps Script (service role): el certificado de la app toma el N° que le dio la planilla.
create or replace function cert_publicado(p_cert uuid, p_numero integer, p_cliente text) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  update certificados set numero = p_numero, origen = 'planilla', planilla_pendiente = false,
         cliente_planilla = coalesce(nullif(p_cliente, ''), cliente_planilla)
   where id = p_cert and origen = 'app';
  return found;
end $$;
revoke all on function cert_publicado(uuid, integer, text) from public, anon, authenticated;
grant execute on function cert_publicado(uuid, integer, text) to service_role;

-- Igual que en 0020, más: un N° que la app todavía no conoce pero cuya Ref es un certificado de la app → es ese mismo.
create or replace function importar_certificados(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  c jsonb;
  i jsonb;
  v_id uuid;
  v_origen text;
  v_cliente uuid;
  v_num integer;
  v_remito uuid;
  v_remito_num text;
  v_pendiente boolean;
  v_nuevos int := 0;
  v_actualizados int := 0;
  v_repetidos int := 0;
  v_conflictos int[] := '{}';
begin
  for c in select * from jsonb_array_elements(coalesce(p, '[]'::jsonb)) loop
    v_num := (c->>'numero')::int;
    v_id := null; v_origen := null;
    select id, origen into v_id, v_origen from certificados where numero = v_num;
    if v_origen = 'app' then v_conflictos := v_conflictos || v_num; continue; end if;

    if v_id is null and coalesce(c->>'ref', '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      update certificados set numero = v_num, origen = 'planilla', planilla_pendiente = false
       where id = (c->>'ref')::uuid and origen = 'app'
      returning id into v_id;
    end if;

    insert into clientes (razon_social) values (c->>'cliente') on conflict (razon_social) do nothing;
    select id into v_cliente from clientes where razon_social = c->>'cliente';

    -- Si desde la app se pidió un cambio de estado que la planilla todavía no escribió, no se pisa con lo viejo.
    v_pendiente := exists (select 1 from sheet_cola q where q.tipo = 'certEstado' and q.enviado is null and q.intentos < 5
                            and (q.datos->>'numero')::int = v_num);

    if v_id is null then
      insert into certificados (numero, origen, cliente_id, desde, hasta, unidad, emision, estado)
      values (v_num, 'planilla', v_cliente, (c->>'desde')::date, (c->>'hasta')::date, (c->>'unidad')::unidad_medida,
              (c->>'emision')::date, (c->>'estado')::estado_certificado)
      returning id into v_id;
      v_pendiente := false;
      v_nuevos := v_nuevos + 1;
    else
      delete from certificado_items where certificado_id = v_id;
      v_actualizados := v_actualizados + 1;
    end if;

    update certificados set
      cliente_id = v_cliente, desde = (c->>'desde')::date, hasta = (c->>'hasta')::date, unidad = (c->>'unidad')::unidad_medida,
      emision = (c->>'emision')::date,
      estado = case when v_pendiente then estado else (c->>'estado')::estado_certificado end,
      fecha_aprobacion = case when v_pendiente then fecha_aprobacion else (c->>'fecha_aprobacion')::date end,
      fecha_pago = case when v_pendiente then fecha_pago else (c->>'fecha_pago')::date end,
      forma_pago = case when v_pendiente then forma_pago else c->>'forma_pago' end,
      cantidad = (c->>'cantidad')::numeric, total = (c->>'total')::numeric,
      cliente_planilla = c->>'cliente_planilla', obra = c->>'obra', con_iva = (c->>'con_iva')::boolean, neto = (c->>'neto')::numeric, iva = (c->>'iva')::numeric,
      adicionales = coalesce((c->>'adicionales')::numeric, 0), viajes = (c->>'viajes')::int,
      unidad_negocio = c->>'unidad_negocio', observaciones = c->>'observaciones', cargado_por = c->>'cargado_por'
    where id = v_id;

    for i in select * from jsonb_array_elements(coalesce(c->'items', '[]'::jsonb)) loop
      if coalesce((i->>'cantidad')::numeric, 0) <= 0 or coalesce((i->>'precio')::numeric, 0) < 0 then continue; end if;
      v_remito := null; v_remito_num := null;
      if nullif(i->>'id_viaje', '') is not null then
        select id, numero into v_remito, v_remito_num from remitos where id_viaje = i->>'id_viaje' limit 1;
      end if;
      v_remito_num := coalesce(v_remito_num, nullif(i->>'remito', ''), nullif(i->>'id_viaje', ''), 'S/N');
      begin
        insert into certificado_items (certificado_id, remito_id, remito_numero, fecha, cantidad, precio, total, origen)
        values (v_id, v_remito, v_remito_num, (i->>'fecha')::date, (i->>'cantidad')::numeric, (i->>'precio')::numeric, (i->>'total')::numeric, 'planilla');
      exception when unique_violation then
        insert into certificado_items (certificado_id, remito_id, remito_numero, fecha, cantidad, precio, total, origen, sin_bloqueo)
        values (v_id, v_remito, v_remito_num, (i->>'fecha')::date, (i->>'cantidad')::numeric, (i->>'precio')::numeric, (i->>'total')::numeric, 'planilla', true);
        v_repetidos := v_repetidos + 1;
      end;
    end loop;
  end loop;

  return jsonb_build_object('nuevos', v_nuevos, 'actualizados', v_actualizados, 'repetidos', v_repetidos, 'conflictos', to_jsonb(v_conflictos));
end $$;
revoke all on function importar_certificados(jsonb) from public, anon, authenticated;
grant execute on function importar_certificados(jsonb) to service_role;

commit;
