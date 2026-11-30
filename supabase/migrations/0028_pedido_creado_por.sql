-- Quién hizo cada pedido. Requiere 0026. Se puede volver a correr.
--
-- · pedidos.creado_por: la cuenta que creó el pedido (se completa sola con el usuario conectado, sea del portal o del
--   personal). pedidos.autor sigue guardando su nombre tal como era en ese momento: así todos los usuarios de un mismo
--   cliente ven quién de su empresa hizo cada pedido, sin poder leer los perfiles de los demás.
-- · Cuando un cliente cancela su pedido, queda registrado quién lo canceló.

begin;

do $$
begin
  if to_regprocedure('public.cliente_cancelar_pedido(uuid)') is null then
    raise exception 'Falta correr antes 0026_portal_clientes.sql.';
  end if;
end $$;

alter table pedidos add column if not exists creado_por uuid references profiles on delete set null;

create or replace function pedidos_creado_por() returns trigger
language plpgsql as $$
begin
  if new.creado_por is null then new.creado_por := auth.uid(); end if;
  return new;
end $$;

drop trigger if exists pedidos_creado_por on pedidos;
create trigger pedidos_creado_por before insert on pedidos for each row execute function pedidos_creado_por();

-- Cancelar desde el portal: la respuesta dice quién lo canceló.
create or replace function cliente_cancelar_pedido(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_cliente uuid := mi_cliente(); v_quien text;
begin
  if v_cliente is null then raise exception 'Tu cuenta no está habilitada para hacer pedidos.'; end if;
  select coalesce(nullif(nombre, ''), email) into v_quien from profiles where id = auth.uid();
  update pedidos set estado = 'cancelado', cerrado = now(), respuesta = 'Cancelado por ' || coalesce(v_quien, 'el cliente') || '.'
  where id = p_id and cliente_id = v_cliente and estado = 'a_confirmar';
  if not found then raise exception 'Este pedido ya fue confirmado o no es tuyo: para cancelarlo, comunicate con nosotros.'; end if;
end $$;

commit;
