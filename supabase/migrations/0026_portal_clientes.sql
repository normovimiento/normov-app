-- Portal de clientes, paso 2 de 2. Requiere 0025 (y 0009/0011 de Pedidos). Todo o nada.
--
-- · Cuenta tipo "cliente": un perfil con rol 'cliente' queda atado a UN cliente (profiles.cliente_id). No tiene
--   permisos por sección: no entra al sistema interno, solo al portal (/portal).
-- · Lo que ve un cliente lo decide la base, no la pantalla: su propio cliente, sus obras, los materiales, y sus pedidos
--   con el avance de cada material. Nada de viajes de otros, precios, costos, caja ni otros clientes.
-- · El cliente no escribe en las tablas: crea, modifica o cancela sus pedidos solo con las funciones
--   cliente_guardar_pedido() y cliente_cancelar_pedido(), que comprueban que el pedido sea suyo.
-- · Un pedido hecho por un cliente entra como 'a_confirmar' (origen 'cliente'). No aparece en el tablero ni en
--   Planeación hasta que alguien con permiso de carga en Pedidos lo confirma (pasa a 'pendiente') o lo rechaza
--   (queda 'cancelado' con una respuesta que el cliente ve).

begin;

do $$
begin
  if not exists (select 1 from pg_enum e join pg_type t on t.oid = e.enumtypid where t.typname = 'rol_usuario' and e.enumlabel = 'cliente')
     or not exists (select 1 from pg_enum e join pg_type t on t.oid = e.enumtypid where t.typname = 'estado_pedido' and e.enumlabel = 'a_confirmar') then
    raise exception 'Falta correr antes 0025_portal_clientes_enums.sql. Ejecutala y después volvé a correr esta (0026).';
  end if;
  if to_regclass('public.pedidos') is null then
    raise exception 'Falta correr antes 0009_pedidos.sql.';
  end if;
end $$;

-- ───────────── cuenta de cliente ─────────────
alter table profiles add column if not exists cliente_id uuid references clientes on delete set null;

-- El cliente de quien está conectado (null si no es una cuenta de cliente o todavía no se le asignó uno).
create or replace function mi_cliente() returns uuid
language sql stable security definer set search_path = public as $$
  select cliente_id from profiles where id = auth.uid() and rol = 'cliente'
$$;

-- Una cuenta de cliente nunca tiene permisos del sistema interno, aunque quede alguna fila en "permisos".
create or replace function nivel_en(m modulo_app) returns nivel_permiso
language sql stable security definer set search_path = public as $$
  select case rol_actual()
    when 'admin'      then 'escritura'::nivel_permiso
    when 'sin_acceso' then 'ninguno'::nivel_permiso
    when 'cliente'    then 'ninguno'::nivel_permiso
    else coalesce((select p.nivel from permisos p where p.user_id = auth.uid() and p.modulo = m), 'ninguno'::nivel_permiso)
  end
$$;

create or replace function tiene_acceso() returns boolean
language sql stable security definer set search_path = public as $$
  select case rol_actual()
    when 'admin'      then true
    when 'sin_acceso' then false
    when 'cliente'    then false
    else exists (select 1 from permisos where user_id = auth.uid() and nivel <> 'ninguno')
  end
$$;

-- ───────────── pedidos: de dónde vino y la conversación con el cliente ─────────────
alter table pedidos add column if not exists origen text not null default 'interno';
alter table pedidos drop constraint if exists pedidos_origen_check;
alter table pedidos add constraint pedidos_origen_check check (origen in ('interno', 'cliente'));
alter table pedidos add column if not exists nota text;            -- lo que escribió el cliente al pedir
alter table pedidos add column if not exists respuesta text;       -- lo que le contestamos al confirmar o rechazar
alter table pedidos add column if not exists confirmado timestamptz;
alter table pedidos add column if not exists confirmado_por text;
create index if not exists pedidos_cliente_idx on pedidos (cliente_id, creado desc);

-- ───────────── lo que lee un cliente ─────────────
drop policy if exists clientes_portal_sel on clientes;
create policy clientes_portal_sel on clientes for select using (id = (select mi_cliente()));

drop policy if exists obras_portal_sel on obras;
create policy obras_portal_sel on obras for select using (cliente_id is not null and cliente_id = (select mi_cliente()));

drop policy if exists materiales_portal_sel on materiales;
create policy materiales_portal_sel on materiales for select using ((select mi_cliente()) is not null);

drop policy if exists pedidos_portal_sel on pedidos;
create policy pedidos_portal_sel on pedidos for select using (cliente_id = (select mi_cliente()));

drop policy if exists pedido_items_portal_sel on pedido_items;
create policy pedido_items_portal_sel on pedido_items for select
  using (exists (select 1 from pedidos p where p.id = pedido_id and p.cliente_id = (select mi_cliente())));

-- El avance por material también lo ve el cliente dueño del pedido (la vista corre con permisos del dueño,
-- por eso el filtro va acá adentro).
create or replace view v_pedido_avance as
select i.id as item_id, i.pedido_id, i.material_id, i.cantidad as pedido,
       greatest(i.entregado_declarado, v.s)::numeric(14,2) as entregado,
       i.entregado_declarado as declarado,
       v.s::numeric(14,2) as con_remito
from pedido_items i
left join lateral (
  select coalesce(sum(r.cantidad), 0) as s
  from pedido_remitos pr join remitos r on r.id = pr.remito_id
  where pr.pedido_id = i.pedido_id and r.material_id = i.material_id
) v on true
where (select puede_ver('pedidos'::modulo_app))
   or exists (select 1 from pedidos p where p.id = i.pedido_id and p.cliente_id = (select mi_cliente()));

-- ───────────── el cliente crea / modifica un pedido ─────────────
-- p_id nulo = crear. Solo se puede modificar mientras está "a confirmar".
-- La obra es una de las suyas (p_obra) o una nueva que se crea con el nombre que escribió (p_obra_nueva).
create or replace function cliente_guardar_pedido(p_id uuid, p_obra uuid, p_obra_nueva text, p_fecha date, p_items jsonb, p_nota text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_cliente uuid := mi_cliente();
  v_id      uuid := p_id;
  v_obra    uuid := p_obra;
  v_autor   text;
  v_hoy     date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
  v_nombre  text := nullif(btrim(coalesce(p_obra_nueva, '')), '');
begin
  if v_cliente is null then raise exception 'Tu cuenta no está habilitada para hacer pedidos.'; end if;
  if p_fecha is null then raise exception 'Elegí la fecha estimada de entrega.'; end if;
  if p_fecha < v_hoy then raise exception 'La fecha de entrega no puede ser anterior a hoy.'; end if;
  if p_fecha > v_hoy + 365 then raise exception 'La fecha de entrega es demasiado lejana.'; end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'El pedido necesita al menos un material.';
  end if;
  if jsonb_array_length(p_items) > 20 then raise exception 'Demasiados materiales en un solo pedido.'; end if;
  if exists (select 1 from jsonb_array_elements(p_items) x
             where (x->>'cantidad') is null or (x->>'cantidad')::numeric <= 0 or (x->>'cantidad')::numeric > 100000) then
    raise exception 'Cada material necesita una cantidad mayor a cero.';
  end if;
  if exists (select 1 from jsonb_array_elements(p_items) x
             where not exists (select 1 from materiales m where m.id = (x->>'material_id')::uuid)) then
    raise exception 'Hay un material que no existe.';
  end if;
  if (select count(distinct x->>'material_id') from jsonb_array_elements(p_items) x) <> jsonb_array_length(p_items) then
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
    insert into pedidos (cliente_id, obra_id, prioridad, fecha_entrega, estado, origen, nota, autor)
    values (v_cliente, v_obra, 'normal', p_fecha, 'a_confirmar', 'cliente', nullif(btrim(coalesce(p_nota, '')), ''), v_autor)
    returning id into v_id;
  else
    update pedidos set obra_id = v_obra, fecha_entrega = p_fecha, nota = nullif(btrim(coalesce(p_nota, '')), '')
    where id = v_id and cliente_id = v_cliente and estado = 'a_confirmar';
    if not found then raise exception 'Este pedido ya fue confirmado o no es tuyo: para cambiarlo, comunicate con nosotros.'; end if;
    delete from pedido_items where pedido_id = v_id
      and material_id not in (select (x->>'material_id')::uuid from jsonb_array_elements(p_items) x);
  end if;

  insert into pedido_items (pedido_id, material_id, cantidad)
  select v_id, (x->>'material_id')::uuid, (x->>'cantidad')::numeric from jsonb_array_elements(p_items) x
  on conflict (pedido_id, material_id) do update set cantidad = excluded.cantidad;
  return v_id;
end $$;

-- El cliente cancela su pedido mientras todavía está "a confirmar".
create or replace function cliente_cancelar_pedido(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_cliente uuid := mi_cliente();
begin
  if v_cliente is null then raise exception 'Tu cuenta no está habilitada para hacer pedidos.'; end if;
  update pedidos set estado = 'cancelado', cerrado = now(), respuesta = coalesce(respuesta, 'Cancelado por el cliente.')
  where id = p_id and cliente_id = v_cliente and estado = 'a_confirmar';
  if not found then raise exception 'Este pedido ya fue confirmado o no es tuyo: para cancelarlo, comunicate con nosotros.'; end if;
end $$;

-- ───────────── nosotros confirmamos o rechazamos ─────────────
-- Confirmar: pasa a "pendiente" (entra al tablero y a Planeación) con la fecha, prioridad y segmento que se decidan.
create or replace function confirmar_pedido(p_id uuid, p_fecha date, p_prioridad prioridad_pedido, p_segmento text, p_respuesta text, p_autor text)
returns void language plpgsql as $$
begin
  if not puede_editar('pedidos'::modulo_app) then raise exception 'No tenés permiso para cargar en Pedidos.'; end if;
  if p_segmento is not null and p_segmento not in ('minorista', 'mayorista') then raise exception 'Segmento inválido.'; end if;
  update pedidos set estado = 'pendiente', fecha_entrega = coalesce(p_fecha, fecha_entrega), prioridad = p_prioridad,
         segmento = coalesce(p_segmento, segmento), respuesta = nullif(btrim(coalesce(p_respuesta, '')), ''),
         confirmado = now(), confirmado_por = p_autor
  where id = p_id and estado = 'a_confirmar';
  if not found then raise exception 'El pedido ya no está a confirmar (otra persona lo confirmó o el cliente lo canceló).'; end if;
end $$;

-- Rechazar: queda cancelado, con el motivo que ve el cliente.
create or replace function rechazar_pedido(p_id uuid, p_respuesta text, p_autor text)
returns void language plpgsql as $$
begin
  if not puede_editar('pedidos'::modulo_app) then raise exception 'No tenés permiso para cargar en Pedidos.'; end if;
  if nullif(btrim(coalesce(p_respuesta, '')), '') is null then raise exception 'Escribí el motivo: el cliente lo va a ver.'; end if;
  update pedidos set estado = 'cancelado', cerrado = now(), respuesta = btrim(p_respuesta), confirmado_por = p_autor
  where id = p_id and estado = 'a_confirmar';
  if not found then raise exception 'El pedido ya no está a confirmar (otra persona lo resolvió o el cliente lo canceló).'; end if;
end $$;

revoke execute on function cliente_guardar_pedido(uuid, uuid, text, date, jsonb, text) from public, anon;
revoke execute on function cliente_cancelar_pedido(uuid) from public, anon;
revoke execute on function confirmar_pedido(uuid, date, prioridad_pedido, text, text, text) from public, anon;
revoke execute on function rechazar_pedido(uuid, text, text) from public, anon;
grant execute on function cliente_guardar_pedido(uuid, uuid, text, date, jsonb, text) to authenticated;
grant execute on function cliente_cancelar_pedido(uuid) to authenticated;
grant execute on function confirmar_pedido(uuid, date, prioridad_pedido, text, text, text) to authenticated;
grant execute on function rechazar_pedido(uuid, text, text) to authenticated;

commit;
