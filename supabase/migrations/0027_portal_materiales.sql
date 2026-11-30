-- Portal de clientes: qué materiales se ofrecen y pedidos de un material "Otro". Requiere 0026. Todo o nada.
-- Se puede volver a correr: no pisa la lista de materiales visibles si ya se ajustó desde Precios.
--
-- · materiales.en_portal: si el material aparece en el menú del portal. Se cambia desde Precios.
-- · pedidos.materiales_otros: lo que el cliente pidió como "Otro" ([{descripcion, cantidad}], en m³). Al confirmar el
--   pedido, cada "Otro" se reemplaza por un material real (confirmar_pedido recibe esos reemplazos).

begin;

do $$
begin
  if to_regprocedure('public.cliente_guardar_pedido(uuid, uuid, text, date, jsonb, text)') is null
     and to_regprocedure('public.cliente_guardar_pedido(uuid, uuid, text, date, jsonb, jsonb, text)') is null then
    raise exception 'Falta correr antes 0026_portal_clientes.sql.';
  end if;
end $$;

-- ───────────── materiales visibles en el portal ─────────────
do $$
begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'materiales' and column_name = 'en_portal') then
    alter table materiales add column en_portal boolean not null default false;
    -- Lista inicial: los materiales que se venden habitualmente (las mezclas se piden por separado o como "Otro")
    update materiales set en_portal = true
    where upper(btrim(nombre)) in ('ARENA', '1 AL 3', 'BASE', 'BRUTO FINO', 'RECHAZO', 'TIERRA', 'TRITURADO', 'PIEDRA BOLA');
  end if;
end $$;

-- El cliente ve los materiales del portal y, además, los que ya figuran en sus pedidos (para mostrar su nombre).
drop policy if exists materiales_portal_sel on materiales;
create policy materiales_portal_sel on materiales for select using (
  (select mi_cliente()) is not null and (
    en_portal
    or exists (select 1 from pedido_items i join pedidos p on p.id = i.pedido_id
               where i.material_id = materiales.id and p.cliente_id = (select mi_cliente()))
  )
);

-- ───────────── "Otro" material ─────────────
alter table pedidos add column if not exists materiales_otros jsonb not null default '[]'::jsonb;
alter table pedidos drop constraint if exists pedidos_materiales_otros_check;
alter table pedidos add constraint pedidos_materiales_otros_check check (jsonb_typeof(materiales_otros) = 'array');

-- Valida la lista de "Otro" que manda el cliente y la devuelve limpia.
create or replace function limpiar_otros(p jsonb) returns jsonb
language plpgsql immutable as $$
declare r jsonb := '[]'::jsonb; x jsonb; d text; c numeric;
begin
  if p is null or jsonb_typeof(p) = 'null' then return r; end if;
  if jsonb_typeof(p) <> 'array' then raise exception 'Lista de materiales inválida.'; end if;
  if jsonb_array_length(p) > 10 then raise exception 'Demasiados materiales "Otro" en un solo pedido.'; end if;
  for x in select * from jsonb_array_elements(p) loop
    d := nullif(btrim(coalesce(x->>'descripcion', '')), '');
    c := nullif(x->>'cantidad', '')::numeric;
    if d is null then raise exception 'Escribí qué material necesitás en "Otro".'; end if;
    if length(d) > 120 then raise exception 'La descripción del material es demasiado larga.'; end if;
    if c is null or c <= 0 or c > 100000 then raise exception 'Cada material necesita una cantidad mayor a cero.'; end if;
    r := r || jsonb_build_array(jsonb_build_object('descripcion', d, 'cantidad', c));
  end loop;
  return r;
end $$;

-- El cliente crea / modifica su pedido: ahora acepta "Otro" (p_otros) y solo materiales visibles en el portal.
drop function if exists cliente_guardar_pedido(uuid, uuid, text, date, jsonb, text);
create or replace function cliente_guardar_pedido(p_id uuid, p_obra uuid, p_obra_nueva text, p_fecha date, p_items jsonb, p_otros jsonb, p_nota text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_cliente uuid := mi_cliente();
  v_id      uuid := p_id;
  v_obra    uuid := p_obra;
  v_autor   text;
  v_hoy     date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
  v_nombre  text := nullif(btrim(coalesce(p_obra_nueva, '')), '');
  v_items   jsonb := coalesce(p_items, '[]'::jsonb);
  v_otros   jsonb;
begin
  if v_cliente is null then raise exception 'Tu cuenta no está habilitada para hacer pedidos.'; end if;
  if p_fecha is null then raise exception 'Elegí la fecha estimada de entrega.'; end if;
  if p_fecha < v_hoy then raise exception 'La fecha de entrega no puede ser anterior a hoy.'; end if;
  if p_fecha > v_hoy + 365 then raise exception 'La fecha de entrega es demasiado lejana.'; end if;
  if jsonb_typeof(v_items) <> 'array' then raise exception 'Lista de materiales inválida.'; end if;
  v_otros := limpiar_otros(p_otros);
  if jsonb_array_length(v_items) + jsonb_array_length(v_otros) = 0 then
    raise exception 'El pedido necesita al menos un material.';
  end if;
  if jsonb_array_length(v_items) > 20 then raise exception 'Demasiados materiales en un solo pedido.'; end if;
  if exists (select 1 from jsonb_array_elements(v_items) x
             where (x->>'cantidad') is null or (x->>'cantidad')::numeric <= 0 or (x->>'cantidad')::numeric > 100000) then
    raise exception 'Cada material necesita una cantidad mayor a cero.';
  end if;
  if exists (select 1 from jsonb_array_elements(v_items) x
             where not exists (select 1 from materiales m where m.id = (x->>'material_id')::uuid and m.en_portal)) then
    raise exception 'Hay un material que no se puede pedir desde el portal. Elegí "Otro" y escribí cuál necesitás.';
  end if;
  if (select count(distinct x->>'material_id') from jsonb_array_elements(v_items) x) <> jsonb_array_length(v_items) then
    raise exception 'Hay un material repetido.';
  end if;
  if length(coalesce(p_nota, '')) > 1000 then raise exception 'La nota es demasiado larga.'; end if;

  -- obra: una existente del mismo cliente, o una nueva
  if v_nombre is not null then
    if length(v_nombre) > 120 then raise exception 'El nombre de la obra es demasiado largo.'; end if;
    select id into v_obra from obras where cliente_id = v_cliente and lower(nombre) = lower(v_nombre) limit 1;
    if v_obra is null then
      insert into obras (cliente_id, nombre) values (v_cliente, upper(v_nombre)) returning id into v_obra;
    end if;
  elsif v_obra is not null and not exists (select 1 from obras where id = v_obra and cliente_id = v_cliente) then
    raise exception 'La obra elegida no es tuya.';
  end if;

  select coalesce(nullif(nombre, ''), email) into v_autor from profiles where id = auth.uid();

  if v_id is null then
    insert into pedidos (cliente_id, obra_id, prioridad, fecha_entrega, estado, origen, nota, autor, materiales_otros)
    values (v_cliente, v_obra, 'normal', p_fecha, 'a_confirmar', 'cliente', nullif(btrim(coalesce(p_nota, '')), ''), v_autor, v_otros)
    returning id into v_id;
  else
    update pedidos set obra_id = v_obra, fecha_entrega = p_fecha, nota = nullif(btrim(coalesce(p_nota, '')), ''), materiales_otros = v_otros
    where id = v_id and cliente_id = v_cliente and estado = 'a_confirmar';
    if not found then raise exception 'Este pedido ya fue confirmado o no es tuyo: para cambiarlo, comunicate con nosotros.'; end if;
    delete from pedido_items where pedido_id = v_id
      and material_id not in (select (x->>'material_id')::uuid from jsonb_array_elements(v_items) x);
  end if;

  insert into pedido_items (pedido_id, material_id, cantidad)
  select v_id, (x->>'material_id')::uuid, (x->>'cantidad')::numeric from jsonb_array_elements(v_items) x
  on conflict (pedido_id, material_id) do update set cantidad = excluded.cantidad;
  return v_id;
end $$;

-- Confirmar: además, cada "Otro" se reemplaza por un material real (p_reemplazos: [{material_id, cantidad}], uno por cada
-- "Otro", en el mismo orden). Si el material ya estaba en el pedido, se suman las cantidades.
drop function if exists confirmar_pedido(uuid, date, prioridad_pedido, text, text, text);
create or replace function confirmar_pedido(p_id uuid, p_fecha date, p_prioridad prioridad_pedido, p_segmento text, p_respuesta text, p_autor text, p_reemplazos jsonb default '[]'::jsonb)
returns void language plpgsql as $$
declare v_otros jsonb; v_reemp jsonb := coalesce(p_reemplazos, '[]'::jsonb);
begin
  if not puede_editar('pedidos'::modulo_app) then raise exception 'No tenés permiso para cargar en Pedidos.'; end if;
  if p_segmento is not null and p_segmento not in ('minorista', 'mayorista') then raise exception 'Segmento inválido.'; end if;
  select materiales_otros into v_otros from pedidos where id = p_id and estado = 'a_confirmar' for update;
  if not found then raise exception 'El pedido ya no está a confirmar (otra persona lo confirmó o el cliente lo canceló).'; end if;
  if jsonb_typeof(v_reemp) <> 'array' or jsonb_array_length(v_reemp) <> jsonb_array_length(v_otros) then
    raise exception 'Elegí qué material corresponde a cada "Otro" que pidió el cliente.';
  end if;
  if exists (select 1 from jsonb_array_elements(v_reemp) x
             where not exists (select 1 from materiales m where m.id = (x->>'material_id')::uuid)
                or (x->>'cantidad') is null or (x->>'cantidad')::numeric <= 0) then
    raise exception 'Elegí qué material corresponde a cada "Otro" y su cantidad.';
  end if;

  insert into pedido_items (pedido_id, material_id, cantidad)
  select p_id, (x->>'material_id')::uuid, sum((x->>'cantidad')::numeric) from jsonb_array_elements(v_reemp) x group by 2
  on conflict (pedido_id, material_id) do update set cantidad = pedido_items.cantidad + excluded.cantidad;

  update pedidos set estado = 'pendiente', fecha_entrega = coalesce(p_fecha, fecha_entrega), prioridad = p_prioridad,
         segmento = coalesce(p_segmento, segmento), respuesta = nullif(btrim(coalesce(p_respuesta, '')), ''),
         confirmado = now(), confirmado_por = p_autor, materiales_otros = '[]'::jsonb
  where id = p_id;
  if not exists (select 1 from pedido_items where pedido_id = p_id) then
    raise exception 'El pedido necesita al menos un material.';
  end if;
end $$;

revoke execute on function cliente_guardar_pedido(uuid, uuid, text, date, jsonb, jsonb, text) from public, anon;
revoke execute on function confirmar_pedido(uuid, date, prioridad_pedido, text, text, text, jsonb) from public, anon;
grant execute on function cliente_guardar_pedido(uuid, uuid, text, date, jsonb, jsonb, text) to authenticated;
grant execute on function confirmar_pedido(uuid, date, prioridad_pedido, text, text, text, jsonb) to authenticated;

commit;
